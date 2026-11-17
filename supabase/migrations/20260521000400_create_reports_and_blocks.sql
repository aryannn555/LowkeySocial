-- Migration: Create reports and blocks tables, and update profile select policy to exclude blocks
-- Created: 2026-05-21

-- 1. Create public.reports table
CREATE TABLE IF NOT EXISTS public.reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  reported_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  reason text NOT NULL,
  created_at timestamptz DEFAULT now(),
  CONSTRAINT cannot_report_self CHECK (reporter_id <> reported_id)
);

-- 2. Create public.blocks table
CREATE TABLE IF NOT EXISTS public.blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  blocker_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  blocked_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  created_at timestamptz DEFAULT now(),
  UNIQUE(blocker_id, blocked_id),
  CONSTRAINT cannot_block_self CHECK (blocker_id <> blocked_id)
);

-- 3. Enable RLS
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blocks ENABLE ROW LEVEL SECURITY;

-- 4. Set RLS Policies
DROP POLICY IF EXISTS select_own_reports ON public.reports;
CREATE POLICY select_own_reports ON public.reports
  FOR SELECT TO authenticated USING (reporter_id = auth.uid());

DROP POLICY IF EXISTS insert_own_reports ON public.reports;
CREATE POLICY insert_own_reports ON public.reports
  FOR INSERT TO authenticated WITH CHECK (reporter_id = auth.uid());

DROP POLICY IF EXISTS select_own_blocks ON public.blocks;
CREATE POLICY select_own_blocks ON public.blocks
  FOR SELECT TO authenticated USING (blocker_id = auth.uid());

DROP POLICY IF EXISTS insert_own_blocks ON public.blocks;
CREATE POLICY insert_own_blocks ON public.blocks
  FOR INSERT TO authenticated WITH CHECK (blocker_id = auth.uid());

DROP POLICY IF EXISTS delete_own_blocks ON public.blocks;
CREATE POLICY delete_own_blocks ON public.blocks
  FOR DELETE TO authenticated USING (blocker_id = auth.uid());

-- 5. Modify profiles select policy to auto-exclude blocked and blocking users
DROP POLICY IF EXISTS select_college_profiles ON public.profiles;

CREATE POLICY select_college_profiles ON public.profiles
  FOR SELECT TO authenticated USING (
    id = auth.uid() OR (
      college_id = public.get_user_college_id() AND
      NOT EXISTS (
        SELECT 1 FROM public.blocks
        WHERE (blocker_id = auth.uid() AND blocked_id = public.profiles.id)
           OR (blocked_id = auth.uid() AND blocker_id = public.profiles.id)
      )
    )
  );
