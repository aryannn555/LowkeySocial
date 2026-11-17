// Supabase Edge Function: create-razorpay-order
// Creates a Razorpay order and logs the pending payment record in Supabase.
// Location: supabase/functions/create-razorpay-order/index.ts

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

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

    const { amount, package_type } = await req.json().catch(() => ({ amount: null, package_type: null }));

    // Server-side pricing validation — prevents users from paying 1 paisa for 10 swipes
    const PACKAGES: Record<string, { amount: number; swipes: number }> = {
      'basic': { amount: 2900, swipes: 10 },     // ₹29
      'popular': { amount: 4900, swipes: 25 },   // ₹49
      'premium': { amount: 9900, swipes: 60 },   // ₹99
    };

    if (!package_type || typeof package_type !== 'string' || !PACKAGES[package_type]) {
      return new Response(JSON.stringify({ error: 'Invalid package type. Choose basic, popular, or premium.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const selectedPackage = PACKAGES[package_type];

    if (!amount || typeof amount !== 'number' || amount !== selectedPackage.amount) {
      return new Response(JSON.stringify({ error: 'Amount does not match the selected package price.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Connect to Supabase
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

    // Fetch Razorpay credentials
    const razorpayKeyId = Deno.env.get("RAZORPAY_KEY_ID");
    const razorpayKeySecret = Deno.env.get("RAZORPAY_KEY_SECRET");

    if (!razorpayKeyId || !razorpayKeySecret) {
      console.error("Missing Razorpay API keys (RAZORPAY_KEY_ID or RAZORPAY_KEY_SECRET) inside Edge runtime.");
      return new Response(JSON.stringify({ error: "Razorpay payment integration is not configured on the server." }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false },
    });

    // 0.5. Enforce user-based rate limiting (Max 5 payment orders per 60 seconds)
    const { error: limitError } = await supabase.rpc("check_rate_limit", {
      p_identifier: user_id,
      p_action: "create_razorpay_order",
      p_max_requests: 5,
      p_window_seconds: 60,
    });

    if (limitError) {
      console.warn(`Rate limit triggered for user ${user_id}: ${limitError.message}`);
      return new Response(
        JSON.stringify({
          error: "Too many payment attempts. Please try again in a minute.",
          reason: "rate_limit_exceeded",
        }),
        {
          status: 429,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // 1. Create a Razorpay order via POST https://api.razorpay.com/v1/orders
    const basicAuth = btoa(`${razorpayKeyId}:${razorpayKeySecret}`);
    const receiptId = `rcpt_${user_id.substring(0, 8)}_${Date.now()}`;

    const razorpayResponse = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Basic ${basicAuth}`,
      },
      body: JSON.stringify({
        amount: selectedPackage.amount,
        currency: "INR",
        receipt: receiptId,
      }),
    });

    if (!razorpayResponse.ok) {
      const errorText = await razorpayResponse.text();
      console.error("Razorpay order creation API call failed:", errorText);
      return new Response(
        JSON.stringify({
          error: "Razorpay order creation failed.",
        }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    const razorpayOrder = await razorpayResponse.json();
    const razorpayOrderId = razorpayOrder.id;

    // 2. Insert a pending payment row into the payments table
    const { error: insertError } = await supabase
      .from("payments")
      .insert({
        user_id: user_id,
        razorpay_order_id: razorpayOrderId,
        amount: amount,
        swipes_added: selectedPackage.swipes,
        status: "pending",
      });

    if (insertError) {
      console.error("Failed to insert pending record into payments table:", insertError);
      return new Response(JSON.stringify({ error: "Failed to record pending transaction." }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 3. Return successful response
    return new Response(
      JSON.stringify({
        razorpay_order_id: razorpayOrderId,
        amount: amount,
        currency: "INR",
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );

  } catch (error) {
    console.error("Unhandled create-razorpay-order exception:", error);
    return new Response(JSON.stringify({ error: "An unexpected error occurred." }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
