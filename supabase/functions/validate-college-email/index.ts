// Supabase Edge Function: validate-college-email
// Validates email domains, auto-registers new colleges, and waitlists applicants.
// Location: supabase/functions/validate-college-email/index.ts

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";

// Standard CORS headers for cross-origin mobile and web requests
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// Comprehensive list of common/personal/free email domains to block
const FREE_EMAIL_PROVIDERS = new Set([
  "gmail.com",
  "gmail.co.in",
  "gmail.in",
  "googlemail.com",
  "yahoo.com",
  "yahoo.co.in",
  "yahoo.in",
  "hotmail.com",
  "hotmail.co.in",
  "hotmail.in",
  "outlook.com",
  "outlook.in",
  "live.com",
  "live.in",
  "msn.com",
  "rediffmail.com",
  "rediff.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "zoho.com",
  "zoho.in",
  "protonmail.com",
  "protonmail.ch",
  "proton.me",
  "mail.com",
  "gmx.com",
  "gmx.net",
  "yandex.com",
  "yandex.ru",
  "aol.com",
  "fastmail.com",
  "hushmail.com",
  "tutanota.com"
]);

Deno.serve(async (req) => {
  // Handle CORS preflight options check
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    // 1. Receive and Parse Request Body
    if (req.method !== "POST") {
      return new Response(JSON.stringify({ error: "Method not allowed. Use POST." }), {
        status: 405,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { email } = await req.json().catch(() => ({ email: null }));

    if (!email || typeof email !== "string") {
      return new Response(JSON.stringify({ error: "Email parameter is required in the JSON body." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 2. Validate email structure
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email.trim())) {
      return new Response(JSON.stringify({ error: "Invalid email format." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Extract domain from email (everything after @)
    const emailParts = email.split("@");
    const domain = emailParts[emailParts.length - 1].trim().toLowerCase();

    if (!domain || !domain.includes(".")) {
      return new Response(JSON.stringify({ error: "Failed to extract a valid domain name." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 3. Block free/personal email providers (strictly no Gmail, Yahoo, etc.)
    if (FREE_EMAIL_PROVIDERS.has(domain)) {
      return new Response(
        JSON.stringify({
          allowed: false,
          reason: "personal_email",
          message: "Please use your college email address.",
        }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // 3.5. Validate that the domain belongs to an educational institution
    // Accept domains like: .edu, .edu.in, .ac.in, .ac.uk, .university, .in, .org, etc.
    const EDU_DOMAIN_PATTERNS = [
      /\.edu$/i,
      /\.edu\.[a-z]{2,}$/i,     // .edu.in, .edu.pk, .edu.au, etc.
      /\.ac\.[a-z]{2,}$/i,      // .ac.in, .ac.uk, .ac.jp, etc.
      /\.university$/i,
      /\.ernet\.in$/i,          // Indian academic network
      /\.res\.in$/i,            // Indian research institutions
      /\.iit[a-z]*\.ac\.in$/i,  // IITs
      /\.nit[a-z]*\.ac\.in$/i,  // NITs
      /\.iiit[a-z]*\.ac\.in$/i, // IIITs
      /\.in$/i,                 // Indian institutional domains (e.g. acropolis.in, christuniversity.in)
      /\.org(\.[a-z]{2,})?$/i,  // Educational trusts and non-profits
    ];

    const isEducationalDomain = EDU_DOMAIN_PATTERNS.some((pattern) => pattern.test(domain));

    if (!isEducationalDomain) {
      return new Response(
        JSON.stringify({
          allowed: false,
          reason: 'not_educational',
          message: 'Please use your official college/university email address (e.g., name@college.edu or name@college.ac.in).',
        }),
        {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    // 4. Initialize Supabase Client with Service Role Key
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!supabaseUrl || !supabaseServiceKey) {
      console.error("Missing database environment keys inside Edge runtime.");
      return new Response(JSON.stringify({ error: "Internal server configuration error." }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: {
        persistSession: false,
      },
    });

    // 4.5. Enforce IP-based rate limiting (Max 5 requests per 60 seconds)
    const clientIP = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
    const { error: limitError } = await supabase.rpc("check_rate_limit", {
      p_identifier: clientIP,
      p_action: "validate_email",
      p_max_requests: 5,
      p_window_seconds: 60,
    });

    if (limitError) {
      console.warn(`Rate limit triggered for IP ${clientIP}: ${limitError.message}`);
      return new Response(
        JSON.stringify({
          error: "Too many validation attempts. Please try again in a minute.",
          reason: "rate_limit_exceeded",
        }),
        {
          status: 429,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // 5. Query colleges table for matching domain
    const { data: college, error: fetchError } = await supabase
      .from("colleges")
      .select("id, name, active")
      .eq("domain", domain)
      .maybeSingle();

    if (fetchError) {
      console.error("Database query failed:", fetchError);
      return new Response(JSON.stringify({ error: "Database lookup failed." }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 6. Evaluate College Status
    if (college) {
      if (!college.active) {
        // College found but inactive
        return new Response(
          JSON.stringify({
            allowed: false,
            reason: "coming_soon",
            message: "Your college is coming soon!",
          }),
          {
            status: 200,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          }
        );
      }

      // College found and active
      return new Response(
        JSON.stringify({
          allowed: true,
          college_id: college.id,
          college_name: college.name,
          domain,
        }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // 7. College NOT found: Auto-create college + Waitlist user
    // Derive name from domain prefix e.g., acropolis.ac.in -> acropolis -> Acropolis
    const domainPrefix = domain.split(".")[0];
    const collegeName = domainPrefix.charAt(0).toUpperCase() + domainPrefix.slice(1);

    // Insert college with active=true
    const { data: newCollege, error: insertCollegeError } = await supabase
      .from("colleges")
      .insert({
        name: collegeName,
        domain: domain,
        city: "India", // Satisfies schema.sql NOT NULL constraint
        active: false,
      })
      .select("id, name")
      .single();

    if (insertCollegeError) {
      console.error("Failed to auto-create college record:", insertCollegeError);
      return new Response(JSON.stringify({ error: "Failed to initialize college ecosystem." }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Insert user into waitlist table
    const { error: waitlistError } = await supabase
      .from("waitlist")
      .insert({
        email: email,
        domain: domain,
      });

    if (waitlistError) {
      // Log waitlist error but do not fail the request since college was successfully created
      console.error("Failed to waitlist user:", waitlistError);
    }

    // Return waitlisted warning with the new college_id to allow signup
    return new Response(
      JSON.stringify({
        allowed: false,
        reason: "college_not_found",
        message: "Your college isn't on Off Campus yet. We've registered it and it's pending approval. You'll be notified when it's live!",
        college_id: newCollege.id,
        college_name: newCollege.name,
        domain,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );

  } catch (error) {
    console.error("Unhandled Edge Function Exception:", error);
    return new Response(JSON.stringify({ error: "An unexpected error occurred." }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
