-- Allow users to delete their own matches (unmatch)
CREATE POLICY delete_own_matches ON public.matches
  FOR DELETE TO authenticated USING (
    user1_id = auth.uid() OR user2_id = auth.uid()
  );
