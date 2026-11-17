-- 1. Add is_verified to profiles
ALTER TABLE public.profiles
ADD COLUMN is_verified boolean DEFAULT false;

-- 2. Create the id_cards storage bucket
INSERT INTO storage.buckets (id, name, public)
VALUES ('id_cards', 'id_cards', false)
ON CONFLICT (id) DO NOTHING;

-- 3. Storage Policies for id_cards bucket
-- Users can only upload their own ID card
CREATE POLICY "Users can upload their own ID card" 
ON storage.objects FOR INSERT 
TO authenticated 
WITH CHECK (bucket_id = 'id_cards' AND auth.uid()::text = (storage.foldername(name))[1]);

-- Users can view their own ID card (mostly for the app to show a preview if needed)
CREATE POLICY "Users can view their own ID card" 
ON storage.objects FOR SELECT 
TO authenticated 
USING (bucket_id = 'id_cards' AND auth.uid()::text = (storage.foldername(name))[1]);

-- Users can delete their own ID card
CREATE POLICY "Users can delete their own ID card" 
ON storage.objects FOR DELETE 
TO authenticated 
USING (bucket_id = 'id_cards' AND auth.uid()::text = (storage.foldername(name))[1]);

-- 4. Set up an automated cleanup for ID cards older than 1 week
-- Enable pg_cron if it's not already enabled (this requires superuser, usually enabled in Supabase by default)
CREATE EXTENSION IF NOT EXISTS pg_cron;

-- Create a function to clean up old ID cards from storage
CREATE OR REPLACE FUNCTION public.cleanup_old_id_cards()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  -- Delete from storage.objects where bucket is 'id_cards' and created_at < 1 week ago
  -- Note: Supabase handles actual file deletion via trigger when the row in storage.objects is deleted
  DELETE FROM storage.objects
  WHERE bucket_id = 'id_cards'
  AND created_at < (now() - interval '7 days');
END;
$$;

-- Schedule the cleanup function to run daily at midnight
SELECT cron.schedule(
  'cleanup_old_id_cards_cron',
  '0 0 * * *',
  $$ SELECT public.cleanup_old_id_cards() $$
);
