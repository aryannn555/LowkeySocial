-- Migration: 20260523000100_add_match_delete_policy.sql
-- Description: Add RLS DELETE policy for the matches table so users can delete their own matches (unmatch).

CREATE POLICY delete_own_matches ON public.matches
  FOR DELETE TO authenticated USING (
    user1_id = auth.uid() OR user2_id = auth.uid()
  );
