import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

    if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceKey) {
      console.error("Missing database environment keys inside Edge runtime.");
      return new Response(JSON.stringify({ error: "Internal server configuration error." }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Client using user JWT to verify identity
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

    // Admin client to perform deletions (to bypass RLS and delete auth user)
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false },
    });

    // Rate limit: max 3 delete attempts per 300 seconds (very strict)
    const { error: limitError } = await supabaseAdmin.rpc('check_rate_limit', {
      p_identifier: user_id,
      p_action: 'delete_account',
      p_max_requests: 3,
      p_window_seconds: 300,
    });

    if (limitError) {
      console.warn(`Delete rate limit triggered for user ${user_id}: ${limitError.message}`);
      return new Response(
        JSON.stringify({ error: 'Too many deletion attempts. Please try again later.', reason: 'rate_limit_exceeded' }),
        { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log(`Executing hard delete for user: ${user_id}`);

    // Execute in the exact requested order:

    // 1. Delete messages where sender_id = user_id
    const { error: err1 } = await supabaseAdmin
      .from("messages")
      .delete()
      .eq("sender_id", user_id);
    if (err1) console.error("Error deleting user messages:", err1);

    // 2. Delete messages where match_id IN (SELECT id FROM matches WHERE user1_id = user_id OR user2_id = user_id)
    // Fetch matched IDs first
    const { data: matchedRows, error: fetchMatchesErr } = await supabaseAdmin
      .from("matches")
      .select("id")
      .or(`user1_id.eq.${user_id},user2_id.eq.${user_id}`);

    if (fetchMatchesErr) {
      console.error("Error fetching matches:", fetchMatchesErr);
    } else if (matchedRows && matchedRows.length > 0) {
      const matchIds = matchedRows.map(row => row.id);
      const { error: err2 } = await supabaseAdmin
        .from("messages")
        .delete()
        .in("match_id", matchIds);
      if (err2) console.error("Error deleting match messages:", err2);
    }

    // 3. Delete matches where user1_id = user_id OR user2_id = user_id
    const { error: err3 } = await supabaseAdmin
      .from("matches")
      .delete()
      .or(`user1_id.eq.${user_id},user2_id.eq.${user_id}`);
    if (err3) console.error("Error deleting matches:", err3);

    // 4. Delete crushes where crusher_id = user_id OR crushee_id = user_id
    const { error: err4 } = await supabaseAdmin
      .from("crushes")
      .delete()
      .or(`crusher_id.eq.${user_id},crushee_id.eq.${user_id}`);
    if (err4) console.error("Error deleting crushes:", err4);

    // 5. Delete swipes where swiper_id = user_id OR swiped_id = user_id
    const { error: err5 } = await supabaseAdmin
      .from("swipes")
      .delete()
      .or(`swiper_id.eq.${user_id},swiped_id.eq.${user_id}`);
    if (err5) console.error("Error deleting swipes:", err5);

    // 6. Delete daily_interest_picks where user_id = user_id
    const { error: err6 } = await supabaseAdmin
      .from("daily_interest_picks")
      .delete()
      .eq("user_id", user_id);
    if (err6) console.error("Error deleting daily_interest_picks:", err6);

    // 7. Delete swipe_quota where user_id = user_id
    const { error: err7 } = await supabaseAdmin
      .from("swipe_quota")
      .delete()
      .eq("user_id", user_id);
    if (err7) console.error("Error deleting swipe_quota:", err7);

    // 8. Delete payments where user_id = user_id
    const { error: err8 } = await supabaseAdmin
      .from("payments")
      .delete()
      .eq("user_id", user_id);
    if (err8) console.error("Error deleting payments:", err8);

    // 9. Delete from storage: profile-photos/{user_id}/ bucket folder
    try {
      const { data: files, error: listError } = await supabaseAdmin.storage
        .from("profile-photos")
        .list(user_id);

      if (listError) {
        console.error("Error listing storage files:", listError);
      } else if (files && files.length > 0) {
        const filePaths = files.map((file) => `${user_id}/${file.name}`);
        const { error: removeStorageError } = await supabaseAdmin.storage
          .from("profile-photos")
          .remove(filePaths);
        if (removeStorageError) {
          console.error("Error removing storage files:", removeStorageError);
        } else {
          console.log(`Successfully removed ${filePaths.length} storage files.`);
        }
      }
    } catch (storageErr) {
      console.error("Storage delete exception:", storageErr);
    }

    // 10. Delete profile where id = user_id
    const { error: err10 } = await supabaseAdmin
      .from("profiles")
      .delete()
      .eq("id", user_id);
    if (err10) {
      console.error("Error deleting profile:", err10);
      throw err10;
    }

    // 11. Delete auth user
    const { error: err11 } = await supabaseAdmin.auth.admin.deleteUser(user_id);
    if (err11) {
      console.error("Error deleting auth user:", err11);
      throw err11;
    }

    console.log(`Successfully hard deleted user: ${user_id}`);

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  } catch (error: any) {
    console.error("Unhandled delete-account exception:", error);
    return new Response(JSON.stringify({ error: "An unexpected error occurred." }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
