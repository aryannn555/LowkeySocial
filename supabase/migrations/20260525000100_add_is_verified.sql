-- Migration: 20260525000100_add_is_verified.sql
-- Description: Add is_verified column to profiles table and update the RLS update_own_profile policy

ALTER TABLE public.profiles 
ADD COLUMN IF NOT EXISTS is_verified boolean DEFAULT false;

-- Redefine update_own_profile policy to ensure it properly permits updating is_verified and matches user expectation
DROP POLICY IF EXISTS update_own_profile ON public.profiles;

CREATE POLICY update_own_profile ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (
    id = auth.uid() AND
    college_id = public.get_user_college_id() AND
    is_active = public.get_user_is_active()
  );
