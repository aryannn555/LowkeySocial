-- Migration: 20260524000200_create_app_stats.sql
-- Description: Create app_stats table to track APK download counts.

CREATE TABLE IF NOT EXISTS public.app_stats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  apk_downloads int NOT NULL DEFAULT 0,
  created_at timestamptz DEFAULT now()
);

-- Enable Row Level Security (RLS)
ALTER TABLE public.app_stats ENABLE ROW LEVEL SECURITY;

-- Allow select access publicly
DROP POLICY IF EXISTS select_stats ON public.app_stats;
CREATE POLICY select_stats ON public.app_stats
  FOR SELECT TO anon, authenticated
  USING (true);

-- Create a SECURITY DEFINER function to securely increment the downloads counter
CREATE OR REPLACE FUNCTION public.increment_downloads()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Insert the single stats row if it doesn't exist, otherwise increment
  INSERT INTO public.app_stats (id, apk_downloads)
  VALUES ('00000000-0000-0000-0000-000000000000'::uuid, 1)
  ON CONFLICT (id)
  DO UPDATE SET apk_downloads = public.app_stats.apk_downloads + 1;
END;
$$;
