-- Migration: Create daily_interest_picks table

CREATE TABLE public.daily_interest_picks (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  picked_profile_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  score numeric NOT NULL,
  exhausted boolean DEFAULT false,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
  UNIQUE(user_id, picked_profile_id)
);

CREATE INDEX idx_daily_interest_picks_user_id ON public.daily_interest_picks(user_id);
CREATE INDEX idx_daily_interest_picks_created_at ON public.daily_interest_picks(created_at);

ALTER TABLE public.daily_interest_picks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read own daily picks"
ON public.daily_interest_picks
FOR SELECT
USING (auth.uid() = user_id);

-- RPC for finding eligible candidates for daily picks.
-- This function computes the overlap score and excludes recent picks/swipes/blocks.
CREATE OR REPLACE FUNCTION get_interest_candidates(p_user_id uuid)
RETURNS TABLE (
  candidate_id uuid,
  shared_count int,
  score numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_user_college_id uuid;
  v_user_interests text[];
  v_user_looking_for text;
  v_user_gender text;
BEGIN
  SELECT college_id, interests, looking_for, gender
  INTO v_user_college_id, v_user_interests, v_user_looking_for, v_user_gender
  FROM public.profiles
  WHERE id = p_user_id;

  RETURN QUERY
  WITH user_swipes AS (
    SELECT swiped_id FROM public.swipes WHERE swiper_id = p_user_id
  ),
  user_blocks AS (
    SELECT blocked_id FROM public.blocks WHERE blocker_id = p_user_id
    UNION
    SELECT blocker_id FROM public.blocks WHERE blocked_id = p_user_id
  ),
  recent_picks AS (
    SELECT picked_profile_id FROM public.daily_interest_picks
    WHERE user_id = p_user_id AND created_at > now() - interval '30 days'
  )
  SELECT 
    p.id as candidate_id,
    (SELECT count(*)::int FROM (SELECT unnest(p.interests) INTERSECT SELECT unnest(v_user_interests)) AS t) AS shared_count,
    -- Score = (overlap count * 10) + random() * 5
    ((SELECT count(*)::int FROM (SELECT unnest(p.interests) INTERSECT SELECT unnest(v_user_interests)) AS t) * 10) + (random() * 5)::numeric AS score
  FROM public.profiles p
  WHERE p.college_id = v_user_college_id
    AND p.id != p_user_id
    AND p.is_profile_complete = true
    AND p.is_active = true
    AND (v_user_looking_for = 'everyone' OR p.gender = v_user_looking_for)
    AND (p.looking_for = 'everyone' OR p.looking_for = v_user_gender)
    AND p.interests && v_user_interests -- At least 1 shared interest
    AND p.id NOT IN (SELECT swiped_id FROM user_swipes)
    AND p.id NOT IN (SELECT blocked_id FROM user_blocks)
    AND p.id NOT IN (SELECT picked_profile_id FROM recent_picks)
  ORDER BY score DESC;
END;
$$;

-- Edge function will use service role key to insert, so we don't need an insert policy for users.
