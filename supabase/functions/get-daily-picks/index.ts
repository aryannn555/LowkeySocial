// Supabase Edge Function: get-daily-picks
// Generates and manages daily curated profile recommendations based on shared interests.
// Location: supabase/functions/get-daily-picks/index.ts

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  // Handle CORS preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Unauthorized: Missing Authorization header" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

    const supabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    // Admin client to bypass RLS for inserts
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false },
    });

    // Get the current user
    const {
      data: { user },
      error: userError,
    } = await supabaseClient.auth.getUser();

    if (userError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Rate limit: max 10 daily picks requests per 60 seconds
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const rateLimitClient = createClient(supabaseUrl, supabaseServiceKey, { auth: { persistSession: false } });
    
    const { error: limitError } = await rateLimitClient.rpc('check_rate_limit', {
      p_identifier: user.id,
      p_action: 'get_daily_picks',
      p_max_requests: 10,
      p_window_seconds: 60,
    });

    if (limitError) {
      console.warn(`Rate limit triggered for user ${user.id}: ${limitError.message}`);
      return new Response(
        JSON.stringify({ error: 'Too many requests. Please try again in a minute.', reason: 'rate_limit_exceeded' }),
        { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Next refresh at midnight IST
    const now = new Date();
    const utcTime = now.getTime() + now.getTimezoneOffset() * 60000;
    const istOffset = 5.5 * 60 * 60 * 1000;
    const istTime = new Date(utcTime + istOffset);
    const istMidnight = new Date(istTime);
    istMidnight.setHours(24, 0, 0, 0);
    
    // Convert back to UTC for the response
    const nextRefreshAt = new Date(istMidnight.getTime() - istOffset).toISOString();

    // 1. Check if the user already has daily picks created after last midnight IST
    const lastMidnightIST = new Date(istMidnight.getTime() - 24 * 60 * 60 * 1000 - istOffset).toISOString();

    const { data: existingPicks, error: fetchError } = await supabaseAdmin
      .from("daily_interest_picks")
      .select("picked_profile_id, score, exhausted, profiles:picked_profile_id(id, name, branch, year, photo_url, interests, is_verified)")
      .eq("user_id", user.id)
      .gte("created_at", lastMidnightIST)
      .order("score", { ascending: false });

    if (fetchError) {
      throw fetchError;
    }

    if (existingPicks && existingPicks.length > 0) {
      // Fetch active swipes and blocks to filter them out in real-time
      const { data: swipedData, error: swipesError } = await supabaseAdmin
        .from("swipes")
        .select("swiped_id")
        .eq("swiper_id", user.id);

      if (swipesError) throw swipesError;
      const swipedIds = new Set(swipedData?.map((s) => s.swiped_id) || []);

      const { data: blockedData, error: blocksError } = await supabaseAdmin
        .from("blocks")
        .select("blocker_id, blocked_id")
        .or(`blocker_id.eq.${user.id},blocked_id.eq.${user.id}`);

      if (blocksError) throw blocksError;
      const blockedIds = new Set(blockedData?.flatMap((b) => [b.blocker_id, b.blocked_id]) || []);

      // Filter out profiles that are swiped or blocked
      const filteredPicks = existingPicks.filter(p => 
        p.profiles && 
        !swipedIds.has(p.picked_profile_id) && 
        !blockedIds.has(p.picked_profile_id)
      );

      const isExhausted = existingPicks[0].exhausted;
      const profiles = filteredPicks.map(p => p.profiles).filter(Boolean);
      
      return new Response(
        JSON.stringify({
          picks: profiles,
          exhausted: isExhausted,
          nextRefreshAt,
        }),
        {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // 2. Generate new picks
    // Call our RPC function
    const { data: candidates, error: rpcError } = await supabaseAdmin
      .rpc("get_interest_candidates", { p_user_id: user.id });

    if (rpcError) {
      throw rpcError;
    }

    const today = new Date().toISOString().split("T")[0];
    const nextMidnightIST = new Date(istMidnight.getTime() - istOffset);

    if (!candidates || candidates.length === 0) {
      return new Response(
        JSON.stringify({
          picks: [],
          date: today,
          exhausted: true,
          message: "No matches yet — invite friends to campus! 🎓",
          next_refresh_at: nextMidnightIST.toISOString()
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    interface Candidate {
      candidate_id: string;
      score: number;
    }

    // Take top 5
    const topCandidates: Candidate[] = candidates ? candidates.slice(0, 5) : [];
    const isExhausted = candidates ? candidates.length < 5 : true;

    if (topCandidates.length > 0) {
      // Insert into daily_interest_picks
      const insertData = topCandidates.map((c: Candidate) => ({
        user_id: user.id,
        picked_profile_id: c.candidate_id,
        score: c.score,
        exhausted: isExhausted
      }));

      const { error: insertError } = await supabaseAdmin
        .from("daily_interest_picks")
        .insert(insertData);

      if (insertError) {
        console.error("Error inserting daily picks:", insertError);
      }

      // Fetch the actual profiles for the response
      const profileIds = topCandidates.map((c: Candidate) => c.candidate_id);
      const { data: profiles, error: profileError } = await supabaseAdmin
        .from("profiles")
        .select("id, name, branch, year, photo_url, interests, is_verified")
        .in("id", profileIds);
      
      if (profileError) throw profileError;

      // Sort the profiles to match the topCandidates order
      const sortedProfiles = topCandidates.map((c: Candidate) => 
        profiles.find((p) => p.id === c.candidate_id)
      ).filter(Boolean);

      return new Response(
        JSON.stringify({
          picks: sortedProfiles,
          exhausted: isExhausted,
          nextRefreshAt,
        }),
        {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    } else {
      // No candidates found
      return new Response(
        JSON.stringify({
          picks: [],
          exhausted: true,
          nextRefreshAt,
        }),
        {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

  } catch (error: any) {
    console.error("get-daily-picks error:", error);
    return new Response(
      JSON.stringify({ error: "Internal server error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
