-- Migration: Add database-level rate limiting schema, trigger functions, and triggers
-- Date: 2026-05-27

-- 1. Create rate_limits table
CREATE TABLE IF NOT EXISTS public.rate_limits (
  identifier text NOT NULL, -- user_id (for authenticated users) or IP hash (for anonymous edge functions)
  action text NOT NULL,      -- e.g., 'send_message', 'validate_email', 'record_swipe', 'create_razorpay_order'
  window_start timestamptz NOT NULL,
  request_count int NOT NULL DEFAULT 1,
  PRIMARY KEY (identifier, action, window_start)
);

-- Enable RLS on rate_limits table (keep it fully internal, no direct client reads/writes allowed)
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;

-- 2. Index for quick lookups and expiration cleanups
CREATE INDEX IF NOT EXISTS idx_rate_limits_lookup ON public.rate_limits (identifier, action, window_start);

-- 3. Core sliding-window rate limit checker function
CREATE OR REPLACE FUNCTION public.check_rate_limit(
  p_identifier text,
  p_action text,
  p_max_requests int,
  p_window_seconds int
)
RETURNS boolean
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql AS $$
DECLARE
  v_window_start timestamptz;
  v_current_count int;
BEGIN
  -- Align the timestamp to a block of p_window_seconds to group requests in a time bucket
  v_window_start := to_timestamp(
    floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds
  );

  -- Clean up expired rate limit buckets in the background to keep the table size small
  DELETE FROM public.rate_limits 
  WHERE window_start < (now() - (p_window_seconds || ' seconds')::interval);

  -- Upsert current bucket count
  INSERT INTO public.rate_limits (identifier, action, window_start, request_count)
  VALUES (p_identifier, p_action, v_window_start, 1)
  ON CONFLICT (identifier, action, window_start)
  DO UPDATE SET request_count = rate_limits.request_count + 1
  RETURNING request_count INTO v_current_count;

  -- Verify count and block if limits exceeded
  IF v_current_count > p_max_requests THEN
    RAISE EXCEPTION 'RATE_LIMIT_EXCEEDED: Too many requests for action "%". Limit is % per % seconds. Please try again later.', 
      p_action, p_max_requests, p_window_seconds;
  END IF;

  RETURN TRUE;
END;
$$;

-- 4. Trigger functions for automatic enforcement on core tables

-- Chat messages trigger (Max 60 messages per 60 seconds)
CREATE OR REPLACE FUNCTION public.enforce_message_rate_limit()
RETURNS trigger AS $$
BEGIN
  -- Restrict the authenticated user (auth.uid())
  PERFORM public.check_rate_limit(auth.uid()::text, 'send_message', 60, 60);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_enforce_message_rate_limit ON public.messages;
CREATE TRIGGER trigger_enforce_message_rate_limit
BEFORE INSERT ON public.messages
FOR EACH ROW
EXECUTE FUNCTION public.enforce_message_rate_limit();

-- Swipes trigger (Max 120 swipes per 60 seconds)
CREATE OR REPLACE FUNCTION public.enforce_swipe_rate_limit()
RETURNS trigger AS $$
BEGIN
  -- Restrict the authenticated user (auth.uid())
  PERFORM public.check_rate_limit(auth.uid()::text, 'record_swipe', 120, 60);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_enforce_swipe_rate_limit ON public.swipes;
CREATE TRIGGER trigger_enforce_swipe_rate_limit
BEFORE INSERT ON public.swipes
FOR EACH ROW
EXECUTE FUNCTION public.enforce_swipe_rate_limit();

-- Crush trigger (Max 10 crushes per 60 seconds)
CREATE OR REPLACE FUNCTION public.enforce_crush_rate_limit()
RETURNS trigger AS $$
BEGIN
  -- Restrict the authenticated user (auth.uid())
  PERFORM public.check_rate_limit(auth.uid()::text, 'submit_crush', 10, 60);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_enforce_crush_rate_limit ON public.crushes;
CREATE TRIGGER trigger_enforce_crush_rate_limit
BEFORE INSERT ON public.crushes
FOR EACH ROW
EXECUTE FUNCTION public.enforce_crush_rate_limit();
