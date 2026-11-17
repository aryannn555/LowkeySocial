-- Migration to create the profile-photos storage bucket and setup policies
-- Created: 2026-05-21

-- Create storage bucket for profile photos if not exists
INSERT INTO storage.buckets (id, name, public)
VALUES ('profile-photos', 'profile-photos', true)
ON CONFLICT (id) DO NOTHING;

-- Enable public select/read permissions for anyone
DROP POLICY IF EXISTS "Allow public read access to profile photos" ON storage.objects;
CREATE POLICY "Allow public read access to profile photos"
  ON storage.objects FOR SELECT
  USING ( bucket_id = 'profile-photos' );

-- Enable authenticated users to upload their own avatar JPGs
DROP POLICY IF EXISTS "Allow authenticated users to upload profile photos" ON storage.objects;
CREATE POLICY "Allow authenticated users to upload profile photos"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'profile-photos' AND
    (storage.foldername(name))[1] = auth.uid()::text
  );

-- Enable users to update their own uploaded files
DROP POLICY IF EXISTS "Allow users to update their own profile photos" ON storage.objects;
CREATE POLICY "Allow users to update their own profile photos"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'profile-photos' AND
    (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'profile-photos' AND
    (storage.foldername(name))[1] = auth.uid()::text
  );

-- Enable users to delete their own uploaded files
DROP POLICY IF EXISTS "Allow users to delete their own profile photos" ON storage.objects;
CREATE POLICY "Allow users to delete their own profile photos"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'profile-photos' AND
    (storage.foldername(name))[1] = auth.uid()::text
  );

