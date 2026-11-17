// Supabase Edge Function: record-swipe
// Deducts a swipe from the user's daily free quota or bonus pool.
// Location: supabase/functions/record-swipe/index.ts

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const FREE_SWIPES_PER_DAY = 8;

// Robust helper to format date in Asia/Kolkata timezone (IST) as YYYY-MM-DD
function getISTDateString(date: Date): string {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = formatter.formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  const day = parts.find((p) => p.type === "day")?.value;
  return `${year}-${month}-${day}`;
}

Deno.serve(async (req) => {
  // CORS Preflight Options check
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    if (req.method !== "POST") {
      return new Response(JSON.stringify({ error: "Method not allowed. Use POST." }), {
        status: 405,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceKey) {
      console.error("Missing database environment keys inside Edge runtime.");
      return new Response(JSON.stringify({ error: "Internal server configuration error." }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const {
      data: { user },
      error: authError,
    } = await supabaseClient.auth.getUser();

    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const user_id = user.id;

    // Parse swipe parameters from request JSON body (supports backwards compatibility)
    const { swiped_id, direction, college_id } = await req.json().catch(() => ({}));

    if (!swiped_id || !direction || !college_id) {
      return new Response(JSON.stringify({ error: 'Missing required fields: swiped_id, direction, college_id' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (typeof swiped_id !== 'string' || typeof direction !== 'string' || typeof college_id !== 'string') {
      return new Response(JSON.stringify({ error: 'Invalid parameter types.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (direction !== 'left' && direction !== 'right') {
      return new Response(JSON.stringify({ error: "Direction must be 'left' or 'right'." }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    // Prevent self-swipe
    if (swiped_id === user_id) {
      return new Response(JSON.stringify({ error: 'Cannot swipe on yourself.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false },
    });

    // Validate that the user belongs to the specified college
    const { data: userProfile, error: profileError } = await supabase
      .from('profiles')
      .select('college_id')
      .eq('id', user_id)
      .single();

    if (profileError || !userProfile) {
      return new Response(JSON.stringify({ error: 'User profile not found.' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (userProfile.college_id !== college_id) {
      return new Response(JSON.stringify({ error: 'College ID mismatch.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Rate limit: max 30 swipes per 60 seconds per user
    const { error: limitError } = await supabase.rpc('check_rate_limit', {
      p_identifier: user_id,
      p_action: 'record_swipe',
      p_max_requests: 30,
      p_window_seconds: 60,
    });

    if (limitError) {
      console.warn(`Swipe rate limit triggered for user ${user_id}: ${limitError.message}`);
      return new Response(
        JSON.stringify({ error: 'Too many swipes. Please slow down.', reason: 'rate_limit_exceeded' }),
        { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const now = new Date();
    const todayISTStr = getISTDateString(now); // e.g. "2026-05-21"

    let activeQuota = null;
    let finalQuota = null;
    let attempts = 0;
    const maxAttempts = 5;
    let updateSuccess = false;

    // Use a retry loop with Optimistic Concurrency Control (OCC) to handle race conditions
    while (attempts < maxAttempts) {
      attempts++;

      // 1. Query for existing swipe quota row
      const { data: quota, error: fetchError } = await supabase
        .from("swipe_quota")
        .select("id, user_id, free_used, bonus_remaining, last_reset")
        .eq("user_id", user_id)
        .maybeSingle();

      if (fetchError) {
        console.error(`[Attempt ${attempts}] Failed to query swipe_quota table:`, fetchError);
        return new Response(JSON.stringify({ error: "Database query failed." }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      activeQuota = quota;

      // 2. If quota does not exist, initialize a new row
      if (!activeQuota) {
        const { data: newQuota, error: createError } = await supabase
          .from("swipe_quota")
          .insert({
            user_id: user_id,
            free_used: 0,
            bonus_remaining: 0,
            last_reset: todayISTStr,
          })
          .select()
          .single();

        if (createError) {
          // If concurrent insert occurred, loop again to fetch it
          if (createError.code === "23505") {
            console.log(`[Attempt ${attempts}] Unique key conflict on creation, retrying...`);
            await new Promise((resolve) => setTimeout(resolve, Math.random() * 50));
            continue;
          }
          console.error(`[Attempt ${attempts}] Failed to initialize swipe_quota record:`, createError);
          return new Response(JSON.stringify({ error: "Failed to initialize swipe quota." }), {
            status: 500,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }

        activeQuota = newQuota;
      }

      // 3. If quota exists, check if last_reset is not today's date in IST. Apply reset first.
      const lastResetDate = activeQuota.last_reset;

      if (lastResetDate !== todayISTStr) {
        const { data: resetQuota, error: resetError } = await supabase
          .from("swipe_quota")
          .update({
            free_used: 0,
            last_reset: todayISTStr,
          })
          .eq("id", activeQuota.id)
          .eq("last_reset", lastResetDate) // OCC filter on last_reset date
          .select()
          .single();

        if (resetError) {
          // If reset failed due to concurrent update, loop again
          if (resetError.code === "PGRST116") {
            console.log(`[Attempt ${attempts}] Reset collision detected, retrying...`);
            await new Promise((resolve) => setTimeout(resolve, Math.random() * 50));
            continue;
          }
          console.error(`[Attempt ${attempts}] Failed to reset daily swipe_quota:`, resetError);
          return new Response(JSON.stringify({ error: "Failed to execute daily quota reset." }), {
            status: 500,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }

        activeQuota = resetQuota;
      }

      // 4. Quota Deductions logic
      let updatedFreeUsed = activeQuota.free_used;
      let updatedBonusRemaining = activeQuota.bonus_remaining;

      if (activeQuota.free_used < FREE_SWIPES_PER_DAY) {
        // Deduct from free quota
        updatedFreeUsed += 1;
      } else if (activeQuota.bonus_remaining > 0) {
        // Free quota fully utilized, deduct from bonus remaining
        updatedBonusRemaining -= 1;
      } else {
        // No swipes left
        return new Response(
          JSON.stringify({
            error: "no_swipes_left",
            message: "You have run out of swipes for today! Purchase premium swipes or wait until midnight.",
          }),
          {
            status: 403,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          }
        );
      }

      // 5. Update the swipe_quota row with the new values using Optimistic Concurrency Control (OCC)
      const { data: updatedQuota, error: updateError } = await supabase
        .from("swipe_quota")
        .update({
          free_used: updatedFreeUsed,
          bonus_remaining: updatedBonusRemaining,
        })
        .eq("id", activeQuota.id)
        .eq("free_used", activeQuota.free_used)
        .eq("bonus_remaining", activeQuota.bonus_remaining)
        .select("id, user_id, free_used, bonus_remaining, last_reset")
        .single();

      if (updateError) {
        // If OCC conflict (0 rows matched), retry
        if (updateError.code === "PGRST116") {
          console.log(`[Attempt ${attempts}] Concurrency conflict on deduct, retrying...`);
          await new Promise((resolve) => setTimeout(resolve, Math.random() * 50));
          continue;
        }
        console.error(`[Attempt ${attempts}] Failed to update swipe_quota record:`, updateError);
        return new Response(JSON.stringify({ error: "Failed to update swipe quota." }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      finalQuota = updatedQuota;
      updateSuccess = true;
      break;
    }

    if (!updateSuccess) {
      return new Response(JSON.stringify({ error: "Transaction aborted. Too many concurrent updates." }), {
        status: 409,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 6. Record the Swipe in the Database (Service role bypasses RLS)
    let swipeData = null;
    if (swiped_id && direction && college_id) {
      const { data: newSwipe, error: swipeInsertError } = await supabase
        .from("swipes")
        .insert({
          swiper_id: user_id,
          swiped_id: swiped_id,
          direction: direction,
          college_id: college_id,
        })
        .select()
        .single();

      if (swipeInsertError) {
        if (swipeInsertError.code === "23505") {
          console.warn(`Duplicate swipe ignored for user ${user_id} -> ${swiped_id}`);
        } else {
          console.error("Failed to insert swipe inside edge function:", swipeInsertError);
          return new Response(JSON.stringify({ error: 'Failed to record swipe.' }), {
            status: 500,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      } else {
        swipeData = newSwipe;
      }
    }

    // Return successful response
    return new Response(
      JSON.stringify({
        success: true,
        quota: finalQuota,
        swipe: swipeData ? { id: swipeData.id } : null,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );

  } catch (error) {
    console.error("Unhandled record swipe exception:", error);
    return new Response(JSON.stringify({ error: "An unexpected error occurred." }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
