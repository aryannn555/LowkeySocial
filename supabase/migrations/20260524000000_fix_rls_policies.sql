-- Migration: 20260524000000_fix_rls_policies.sql
-- Description: Improve security by tightening profiles RLS, enabling waitlist signup, isolating push tokens into a separate table, and refactoring trigger functions.

-- 1. Replace the update_own_profile policy with a column-restricted version:
DROP POLICY IF EXISTS update_own_profile ON public.profiles;

CREATE POLICY update_own_profile ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (
    id = auth.uid() AND
    -- Prevent changing college_id (would allow infiltrating other colleges)
    college_id = (SELECT college_id FROM public.profiles WHERE id = auth.uid()) AND
    -- Prevent self-restoring banned accounts
    is_active = (SELECT is_active FROM public.profiles WHERE id = auth.uid())
  );

-- 2. Add waitlist INSERT policy (currently zero policies = all denied):
DROP POLICY IF EXISTS insert_waitlist ON public.waitlist;
CREATE POLICY insert_waitlist ON public.waitlist
  FOR INSERT TO anon, authenticated
  WITH CHECK (true);

-- 3. Lock push_token updates to own row only — prevent reading other users' tokens:
DROP POLICY IF EXISTS select_own_profile_full ON public.profiles;
CREATE POLICY select_own_profile_full ON public.profiles
  FOR SELECT TO authenticated
  USING (
    -- Own profile: see everything
    id = auth.uid()
    OR
    -- Other profiles: college_id must match (existing isolation)
    college_id = (SELECT college_id FROM public.profiles WHERE id = auth.uid())
  );

-- 4. Move push_token to a separate private table for absolute isolation:
CREATE TABLE IF NOT EXISTS public.push_tokens (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  token text NOT NULL,
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE public.push_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS manage_own_token ON public.push_tokens;
CREATE POLICY manage_own_token ON public.push_tokens
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- Migrate existing tokens before dropping column:
INSERT INTO public.push_tokens (user_id, token)
  SELECT id, push_token FROM public.profiles WHERE push_token IS NOT NULL AND push_token <> ''
  ON CONFLICT (user_id) DO UPDATE SET token = EXCLUDED.token, updated_at = now();

-- Drop push_token column from profiles:
ALTER TABLE public.profiles DROP COLUMN IF EXISTS push_token;

-- 5. Redefine trigger functions to fetch from public.push_tokens instead of profiles:

-- A. Message Notification trigger function
CREATE OR REPLACE FUNCTION public.handle_new_message_push()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  recipient_id uuid;
  recipient_token text;
  sender_name text;
  m_row record;
  truncated_content text;
BEGIN
  -- Get the match row to identify the partner
  SELECT * INTO m_row FROM public.matches WHERE id = NEW.match_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  -- Identify the recipient_id (the partner in the match)
  IF NEW.sender_id = m_row.user1_id THEN
    recipient_id := m_row.user2_id;
  ELSE
    recipient_id := m_row.user1_id;
  END IF;

  -- Guard so the sender does NOT get a push notification for their own message
  IF recipient_id = NEW.sender_id THEN
    RETURN NEW;
  END IF;

  -- Fetch recipient push token from private push_tokens table
  SELECT token INTO recipient_token FROM public.push_tokens WHERE user_id = recipient_id;
  IF recipient_token IS NULL OR recipient_token = '' THEN
    RETURN NEW;
  END IF;

  -- Fetch sender name
  SELECT name INTO sender_name FROM public.profiles WHERE id = NEW.sender_id;

  -- Truncate message body to 100 chars max
  truncated_content := SUBSTRING(NEW.content, 1, 100);
  IF LENGTH(NEW.content) > 100 THEN
    truncated_content := SUBSTRING(NEW.content, 1, 97) || '...';
  END IF;

  -- Send push notification using Expo
  PERFORM public.send_push_notification(
    recipient_token,
    COALESCE(sender_name, 'CampusConnect'),
    truncated_content,
    jsonb_build_object(
      'type', 'new_message',
      'matchId', NEW.match_id,
      'partnerName', COALESCE(sender_name, 'My Match')
    )
  );

  RETURN NEW;
END;
$$;

-- B. Match Notification trigger function
CREATE OR REPLACE FUNCTION public.handle_new_match_push()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  user1_token text;
  user2_token text;
  user1_name text;
  user2_name text;
  body1 text;
  body2 text;
BEGIN
  -- Fetch tokens from push_tokens and names from profiles
  SELECT token INTO user1_token FROM public.push_tokens WHERE user_id = NEW.user1_id;
  SELECT name INTO user1_name FROM public.profiles WHERE id = NEW.user1_id;
  
  SELECT token INTO user2_token FROM public.push_tokens WHERE user_id = NEW.user2_id;
  SELECT name INTO user2_name FROM public.profiles WHERE id = NEW.user2_id;

  -- Truncate match body messages to 100 chars max
  body1 := 'You matched with ' || COALESCE(user2_name, 'someone') || '!';
  body2 := 'You matched with ' || COALESCE(user1_name, 'someone') || '!';
  
  IF LENGTH(body1) > 100 THEN
    body1 := SUBSTRING(body1, 1, 97) || '...';
  END IF;
  IF LENGTH(body2) > 100 THEN
    body2 := SUBSTRING(body2, 1, 97) || '...';
  END IF;

  -- Send notification to user1 about user2
  IF user1_token IS NOT NULL AND user1_token <> '' THEN
    PERFORM public.send_push_notification(
      user1_token,
      'New Match! 🎉',
      body1,
      jsonb_build_object(
        'type', 'new_match',
        'matchId', NEW.id,
        'partnerName', COALESCE(user2_name, 'My Match')
      )
    );
  END IF;

  -- Send notification to user2 about user1
  IF user2_token IS NOT NULL AND user2_token <> '' THEN
    PERFORM public.send_push_notification(
      user2_token,
      'New Match! 🎉',
      body2,
      jsonb_build_object(
        'type', 'new_match',
        'matchId', NEW.id,
        'partnerName', COALESCE(user1_name, 'My Match')
      )
    );
  END IF;

  RETURN NEW;
END;
$$;

-- C. Crush Notification trigger function
CREATE OR REPLACE FUNCTION public.handle_mutual_crush_push()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  crusher_token text;
  crushee_token text;
  crusher_name text;
  crushee_name text;
BEGIN
  -- Only fire when revealed flips from false to true
  -- AND only for the row that was just inserted (NEW), not the 
  -- existing row that got updated via the UPDATE SET revealed=true
  IF (TG_OP = 'INSERT' AND NEW.revealed = true) OR
     (TG_OP = 'UPDATE' AND OLD.revealed = false AND NEW.revealed = true) THEN
     
     -- Transaction-level deduplication to ensure exactly one notification is sent
     IF current_setting('request.mutual_crush_sent', true) IS DISTINCT FROM 'true' THEN
       PERFORM set_config('request.mutual_crush_sent', 'true', true);

       -- Fetch tokens from push_tokens and names from profiles
       SELECT token INTO crusher_token FROM public.push_tokens WHERE user_id = NEW.crusher_id;
       SELECT name INTO crusher_name FROM public.profiles WHERE id = NEW.crusher_id;

       SELECT token INTO crushee_token FROM public.push_tokens WHERE user_id = NEW.crushee_id;
       SELECT name INTO crushee_name FROM public.profiles WHERE id = NEW.crushee_id;

       -- Send notification to crusher
       IF crusher_token IS NOT NULL AND crusher_token <> '' THEN
         PERFORM public.send_push_notification(
           crusher_token,
           'It''s a Mutual Crush! ❤️',
           'Someone you added as a crush added you back! Tap to see who.',
           jsonb_build_object(
             'type', 'mutual_crush'
           )
         );
       END IF;

       -- Send notification to crushee
       IF crushee_token IS NOT NULL AND crushee_token <> '' THEN
         PERFORM public.send_push_notification(
           crushee_token,
           'It''s a Mutual Crush! ❤️',
           'Someone you added as a crush added you back! Tap to see who.',
           jsonb_build_object(
             'type', 'mutual_crush'
           )
         );
       END IF;
     END IF;
  END IF;

  RETURN NEW;
END;
$$;
