// Supabase Edge Function: verify-payment
// Verifies a Razorpay payment signature using Web Crypto HMAC SHA-256,
// marks the transaction as successful, and credits paid swipes to the user's quota.
// Location: supabase/functions/verify-payment/index.ts

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// Verifies a signature using the Web Cryptography API (crypto.subtle)
async function verifyRazorpaySignature(
  orderId: string,
  paymentId: string,
  signature: string,
  secret: string
): Promise<boolean> {
  const encoder = new TextEncoder();
  const keyData = encoder.encode(secret);
  const messageData = encoder.encode(`${orderId}|${paymentId}`);

  // Import the secret key for HMAC SHA-256
  const key = await crypto.subtle.importKey(
    "raw",
    keyData,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  // Compute signature signature buffer
  const signatureBuffer = await crypto.subtle.sign("HMAC", key, messageData);

  // Hex encode signature array
  const signatureArray = Array.from(new Uint8Array(signatureBuffer));
  const calculatedHex = signatureArray
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  return calculatedHex.toLowerCase() === signature.toLowerCase();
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

    const { razorpay_payment_id, razorpay_order_id, razorpay_signature } =
      await req.json().catch(() => ({}));

    // Input Validation
    if (!razorpay_payment_id || !razorpay_order_id || !razorpay_signature) {
      return new Response(JSON.stringify({ error: "Missing required parameters in JSON body." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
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

    // Retrieve Razorpay Secret
    const razorpayKeySecret = Deno.env.get("RAZORPAY_KEY_SECRET");

    if (!razorpayKeySecret) {
      console.error("Missing RAZORPAY_KEY_SECRET key inside Edge runtime.");
      return new Response(JSON.stringify({ error: "Razorpay configuration missing on server." }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false },
    });

    // Rate limiting: prevent brute-force or replay abuse
    const { error: limitError } = await supabase.rpc('check_rate_limit', {
      p_identifier: user_id,
      p_action: 'verify_payment',
      p_max_requests: 10,
      p_window_seconds: 60,
    });

    if (limitError) {
      console.warn(`Rate limit triggered for user ${user_id}: ${limitError.message}`);
      return new Response(
        JSON.stringify({ error: 'Too many verification attempts. Please try again in a minute.', reason: 'rate_limit_exceeded' }),
        { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 1. Verify the Razorpay signature using Web Crypto HMAC SHA-256
    const isSignatureValid = await verifyRazorpaySignature(
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      razorpayKeySecret
    );

    if (!isSignatureValid) {
      console.warn(`Payment verification failed. Invalid signature received for order ${razorpay_order_id}.`);
      return new Response(JSON.stringify({ error: "invalid_signature" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Signature is valid. We now execute database updates.
    // If database updates fail, we MUST still return success to the client (to prevent double-charges/errors),
    // but log the error critically for manual reconciliation.

    // Replay attack prevention: verify payment is still pending and belongs to the current user
    const { data: pendingPayment, error: fetchPaymentError } = await supabase
      .from('payments')
      .select('id, status, swipes_added, user_id')
      .eq('razorpay_order_id', razorpay_order_id)
      .eq('user_id', user_id)
      .single();

    if (fetchPaymentError || !pendingPayment) {
      return new Response(JSON.stringify({ error: 'Payment record not found for this user.' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (pendingPayment.status !== 'pending') {
      return new Response(JSON.stringify({ error: 'Payment has already been processed.' }), {
        status: 409,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const swipesAdded = pendingPayment.swipes_added;
    let newBonusTotal = swipesAdded;
    let dbUpdateFailed = false;

    try {
      // A. Update the transaction state in the payments table
      const { error: paymentError } = await supabase
        .from("payments")
        .update({
          status: "success",
          razorpay_payment_id: razorpay_payment_id,
        })
        .eq("razorpay_order_id", razorpay_order_id)
        .eq("user_id", user_id);

      if (paymentError) {
        throw paymentError;
      }

      // B. Update swipe_quota for user_id (upsert or increment)
      const { data: quota, error: quotaFetchError } = await supabase
        .from("swipe_quota")
        .select("id, bonus_remaining")
        .eq("user_id", user_id)
        .maybeSingle();

      if (quotaFetchError) {
        throw quotaFetchError;
      }

      if (quota) {
        // Quota row exists. Add to bonus_remaining.
        newBonusTotal = quota.bonus_remaining + swipesAdded;
        const { error: quotaUpdateError } = await supabase
          .from("swipe_quota")
          .update({
            bonus_remaining: newBonusTotal,
          })
          .eq("id", quota.id);

        if (quotaUpdateError) {
          throw quotaUpdateError;
        }
      } else {
        // Quota row does not exist. Initialize it!
        // Format today's date in IST format YYYY-MM-DD
        const now = new Date();
        const formatter = new Intl.DateTimeFormat("en-US", {
          timeZone: "Asia/Kolkata",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        });
        const parts = formatter.formatToParts(now);
        const year = parts.find((p) => p.type === "year")?.value;
        const month = parts.find((p) => p.type === "month")?.value;
        const day = parts.find((p) => p.type === "day")?.value;
        const todayISTStr = `${year}-${month}-${day}`;

        const { data: newQuota, error: quotaInsertError } = await supabase
          .from("swipe_quota")
          .insert({
            user_id: user_id,
            free_used: 0,
            bonus_remaining: swipesAdded,
            last_reset: todayISTStr,
          })
          .select()
          .single();

        if (quotaInsertError) {
          // If a concurrent insert occurred, retry update
          if (quotaInsertError.code === "23505") {
            const { data: retryQuota, error: retryFetchError } = await supabase
              .from("swipe_quota")
              .select("id, bonus_remaining")
              .eq("user_id", user_id)
              .single();

            if (retryFetchError || !retryQuota) {
              throw retryFetchError || new Error("Failed to retrieve quota record during concurrent insert retry.");
            }

            newBonusTotal = retryQuota.bonus_remaining + swipesAdded;
            const { error: retryUpdateError } = await supabase
              .from("swipe_quota")
              .update({
                bonus_remaining: newBonusTotal,
              })
              .eq("id", retryQuota.id);

            if (retryUpdateError) {
              throw retryUpdateError;
            }
          } else {
            throw quotaInsertError;
          }
        } else {
          newBonusTotal = newQuota.bonus_remaining;
        }
      }
    } catch (dbError) {
      console.error(
        `CRITICAL: Razorpay payment signature was verified successfully, but database updates failed to execute. User ID: ${user_id}, Order ID: ${razorpay_order_id}, Payment ID: ${razorpay_payment_id}. Error details:`,
        dbError
      );
      dbUpdateFailed = true;
      // Default to returning swipesAdded if we couldn't fetch the real total
      newBonusTotal = -1; 
    }

    // 3. Return successful response (even if DB updates failed after signature verification)
    return new Response(
      JSON.stringify({
        success: true,
        swipes_added: swipesAdded,
        new_bonus_total: newBonusTotal,
        db_warning: dbUpdateFailed ? "Database synchronization delayed. Balance will reconcile shortly." : undefined,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );

  } catch (error) {
    console.error("Unhandled verify-payment exception:", error);
    return new Response(JSON.stringify({ error: "An unexpected error occurred." }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
