-- Migration: 20260522000000_fix_picks_constraint.sql
-- Description: Drop the aggressive UNIQUE(user_id, picked_profile_id) constraint on daily_interest_picks.

ALTER TABLE public.daily_interest_picks
DROP CONSTRAINT IF EXISTS daily_interest_picks_user_id_picked_profile_id_key;
