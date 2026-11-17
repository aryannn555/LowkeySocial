// Supabase Edge Function: check-swipe-quota
// Checks or initializes a user's daily swiping quota using Indian Standard Time resets.
// Location: supabase/functions/check-swipe-quota/index.ts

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

    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false },
    });

    // Rate limit: max 10 quota checks per 60 seconds
    const { error: limitError } = await supabase.rpc('check_rate_limit', {
      p_identifier: user_id,
      p_action: 'check_swipe_quota',
      p_max_requests: 10,
      p_window_seconds: 60,
    });

    if (limitError) {
      console.warn(`Rate limit triggered for user ${user_id}: ${limitError.message}`);
      return new Response(
        JSON.stringify({ error: 'Too many requests. Please try again in a minute.', reason: 'rate_limit_exceeded' }),
        { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Time calculations using Asia/Kolkata Timezone (IST: UTC+5:30)
    const now = new Date();
    const todayISTStr = getISTDateString(now); // e.g. "2026-05-21"

    // Calculate next midnight in Asia/Kolkata (beginning of tomorrow in India)
    const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const tomorrowISTStr = getISTDateString(tomorrow); // e.g. "2026-05-22"
    const nextMidnightIST = new Date(`${tomorrowISTStr}T00:00:00.000+05:30`);
    const resetsAtISO = nextMidnightIST.toISOString();

    // Query for existing swipe quota row
    const { data: quota, error: fetchError } = await supabase
      .from("swipe_quota")
      .select("id, user_id, free_used, bonus_remaining, last_reset")
      .eq("user_id", user_id)
      .maybeSingle();

    if (fetchError) {
      console.error("Failed to query swipe_quota table:", fetchError);
      return new Response(JSON.stringify({ error: "Database query failed." }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let activeQuota = quota;

    if (!activeQuota) {
      // 1. Quota does not exist yet. Initialize a new row.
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
        // Handle concurrent insert race condition (unique constraint violation code '23505')
        if (createError.code === "23505") {
          console.log("Concurrent initialization detected, fetching existing quota row...");
          const { data: retryQuota, error: retryError } = await supabase
            .from("swipe_quota")
            .select("id, user_id, free_used, bonus_remaining, last_reset")
            .eq("user_id", user_id)
            .maybeSingle();

          if (retryError || !retryQuota) {
            console.error("Failed to fetch swipe_quota after concurrent insert:", retryError);
            return new Response(JSON.stringify({ error: "Failed to initialize swipe quota." }), {
              status: 500,
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
          }
          activeQuota = retryQuota;
        } else {
          console.error("Failed to create swipe_quota record:", createError);
          return new Response(JSON.stringify({ error: "Failed to initialize swipe quota." }), {
            status: 500,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      } else {
        activeQuota = newQuota;
      }
    }

    // 2. Quota exists. Check if last_reset is not today's date in IST.
    const lastResetDate = activeQuota.last_reset; // comes back as 'YYYY-MM-DD' from Postgres

    if (lastResetDate !== todayISTStr) {
      // Daily reset required
      const { data: resetQuota, error: resetError } = await supabase
        .from("swipe_quota")
        .update({
          free_used: 0,
          last_reset: todayISTStr,
        })
        .eq("id", activeQuota.id)
        .select()
        .single();

      if (resetError) {
        // If a concurrent reset update occurred, check if it already reset successfully
        if (resetError.code === "PGRST116") {
          const { data: retryQuota, error: retryError } = await supabase
            .from("swipe_quota")
            .select("id, user_id, free_used, bonus_remaining, last_reset")
            .eq("id", activeQuota.id)
            .single();

          if (!retryError && retryQuota && retryQuota.last_reset === todayISTStr) {
            activeQuota = retryQuota;
          } else {
            console.error("Failed to verify daily swipe_quota reset:", retryError);
            return new Response(JSON.stringify({ error: "Failed to execute daily quota reset." }), {
              status: 500,
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
          }
        } else {
          console.error("Failed to reset daily swipe_quota:", resetError);
          return new Response(JSON.stringify({ error: "Failed to execute daily quota reset." }), {
            status: 500,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      } else {
        activeQuota = resetQuota;
      }
    }

    // 3. Compute remaining swipes
    const freeLeft = Math.max(0, FREE_SWIPES_PER_DAY - activeQuota.free_used);
    const bonusLeft = activeQuota.bonus_remaining;
    const totalLeft = freeLeft + bonusLeft;
    const canSwipe = totalLeft > 0;

    return new Response(
      JSON.stringify({
        can_swipe: canSwipe,
        free_left: freeLeft,
        bonus_left: bonusLeft,
        total_left: totalLeft,
        resets_at: resetsAtISO,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );

  } catch (error) {
    console.error("Unhandled quota function exception:", error);
    return new Response(JSON.stringify({ error: "An unexpected error occurred." }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
