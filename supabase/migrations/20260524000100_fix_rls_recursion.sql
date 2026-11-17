-- Migration: 20260524000100_fix_rls_recursion.sql
-- Description: Break infinite RLS recursion by using SECURITY DEFINER helper functions for college_id and is_active checks.

-- 1. Create helper function for is_active check if it does not exist
CREATE OR REPLACE FUNCTION public.get_user_is_active()
RETURNS boolean
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql AS $$
BEGIN
  RETURN COALESCE((SELECT is_active FROM public.profiles WHERE id = auth.uid()), true);
END;
$$;

-- 2. Update select_own_profile_full to use public.get_user_college_id() to break recursion
DROP POLICY IF EXISTS select_own_profile_full ON public.profiles;
CREATE POLICY select_own_profile_full ON public.profiles
  FOR SELECT TO authenticated
  USING (
    -- Own profile: see everything
    id = auth.uid()
    OR
    -- Other profiles: college_id must match
    college_id = public.get_user_college_id()
  );

-- 3. Update update_own_profile to use get_user_college_id() and get_user_is_active()
DROP POLICY IF EXISTS update_own_profile ON public.profiles;
CREATE POLICY update_own_profile ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (
    id = auth.uid() AND
    -- Prevent changing college_id
    college_id = public.get_user_college_id() AND
    -- Prevent self-restoring banned accounts
    is_active = public.get_user_is_active()
  );
