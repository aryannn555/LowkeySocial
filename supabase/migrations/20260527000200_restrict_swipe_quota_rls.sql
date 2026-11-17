-- Migration: Restrict swipe and quota mutations to server-side/service-role contexts only
-- Date: 2026-05-27

-- 1. Remove the permissive client-side insert policy for swipes
-- This forces all swipe creation to route through the secure record-swipe Edge Function.
DROP POLICY IF EXISTS insert_own_swipes ON public.swipes;

-- 2. Remove the permissive client-side update policy for swipe quotas
-- This prevents client-side quota tampering (e.g. bypass validation / inject unlimited swipes).
DROP POLICY IF EXISTS update_own_quota ON public.swipe_quota;
