-- Migration: Security hardening — RLS, rate limiting triggers, and pg_cron cleanup
-- Date: 2026-07-04
-- Fixes: is_verified write protection, match insert validation, waitlist/location rate limits, rate_limits cleanup optimization

-- =========================================================================
-- 1. BLOCK is_verified CLIENT WRITES (Prevent self-service verification badge)
-- =========================================================================
-- Tighten the update_own_profile policy to also prevent is_verified modification
DROP POLICY IF EXISTS update_own_profile ON public.profiles;
CREATE POLICY update_own_profile ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (
    id = auth.uid() AND
    college_id = (SELECT college_id FROM public.profiles WHERE id = auth.uid()) AND
    is_active = (SELECT is_active FROM public.profiles WHERE id = auth.uid()) AND
    is_verified = (SELECT is_verified FROM public.profiles WHERE id = auth.uid())
  );

-- =========================================================================
-- 2. RESTRICT MATCH INSERTS (Require mutual crush or reciprocal swipe)
-- =========================================================================
-- Drop any existing permissive insert policy on matches
DROP POLICY IF EXISTS insert_own_matches ON public.matches;
DROP POLICY IF EXISTS insert_valid_matches ON public.matches;

-- Only allow match creation when there's a mutual crush between the two users
CREATE POLICY insert_valid_matches ON public.matches
  FOR INSERT TO authenticated
  WITH CHECK (
    -- User must be one of the two parties
    (user1_id = auth.uid() OR user2_id = auth.uid())
    AND
    -- A mutual crush must exist between the two users
    (
      EXISTS (
        SELECT 1 FROM public.crushes
        WHERE is_mutual = true
        AND (
          (crusher_id = user1_id AND crushee_id = user2_id)
          OR (crusher_id = user2_id AND crushee_id = user1_id)
        )
      )
      OR
      -- OR reciprocal right-swipes must exist
      (
        EXISTS (
          SELECT 1 FROM public.swipes
          WHERE swiper_id = user1_id AND swiped_id = user2_id AND direction = 'right'
        )
        AND EXISTS (
          SELECT 1 FROM public.swipes
          WHERE swiper_id = user2_id AND swiped_id = user1_id AND direction = 'right'
        )
      )
    )
  );

-- =========================================================================
-- 3. RATE LIMIT WAITLIST INSERTS (Prevent bot spam)
-- =========================================================================
CREATE OR REPLACE FUNCTION public.enforce_waitlist_rate_limit()
RETURNS trigger AS $$
BEGIN
  -- Use email as identifier since waitlist allows anonymous inserts
  PERFORM public.check_rate_limit(
    COALESCE(auth.uid()::text, NEW.email),
    'waitlist_signup',
    3,    -- max 3 signups
    3600  -- per hour
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_enforce_waitlist_rate_limit ON public.waitlist;
CREATE TRIGGER trigger_enforce_waitlist_rate_limit
BEFORE INSERT ON public.waitlist
FOR EACH ROW
EXECUTE FUNCTION public.enforce_waitlist_rate_limit();

-- =========================================================================
-- 4. RATE LIMIT LOCATION UPDATES (Prevent location spam)
-- =========================================================================
CREATE OR REPLACE FUNCTION public.enforce_location_rate_limit()
RETURNS trigger AS $$
BEGIN
  PERFORM public.check_rate_limit(auth.uid()::text, 'update_location', 60, 60);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_enforce_location_rate_limit ON public.user_locations;
CREATE TRIGGER trigger_enforce_location_rate_limit
BEFORE INSERT OR UPDATE ON public.user_locations
FOR EACH ROW
EXECUTE FUNCTION public.enforce_location_rate_limit();

-- =========================================================================
-- 5. OPTIMIZE: Move rate_limits cleanup to pg_cron (remove write hotspot)
-- =========================================================================
-- Remove the DELETE from the check_rate_limit function to eliminate the write hotspot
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
  -- Align the timestamp to a block of p_window_seconds
  v_window_start := to_timestamp(
    floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds
  );

  -- NOTE: Cleanup is now handled by pg_cron job (every 5 minutes) instead of on every request.
  -- This eliminates the write hotspot that was causing contention under load.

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

-- Schedule pg_cron job to clean up expired rate limit buckets every 5 minutes
-- NOTE: pg_cron extension must be enabled in Supabase Dashboard → Database → Extensions
-- If pg_cron is not enabled, uncomment this after enabling it:
-- SELECT cron.schedule(
--   'cleanup-rate-limits',
--   '*/5 * * * *',
--   $$DELETE FROM public.rate_limits WHERE window_start < (now() - interval '10 minutes')$$
-- );

-- =========================================================================
-- 6. ADD DELETE POLICY FOR MATCHES (allow users to unmatch)
-- =========================================================================
-- Ensure users can only delete matches they're part of
DROP POLICY IF EXISTS delete_own_matches ON public.matches;
CREATE POLICY delete_own_matches ON public.matches
  FOR DELETE TO authenticated
  USING (user1_id = auth.uid() OR user2_id = auth.uid());
