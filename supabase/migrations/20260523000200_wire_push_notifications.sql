-- Migration: 20260523000200_wire_push_notifications.sql
-- Description: Wire up backend push notifications for matches, messages, and mutual crushes using Expo.

-- 1. Safety check to ensure pg_net is enabled
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_extension WHERE extname = 'pg_net'
  ) THEN
    RAISE EXCEPTION 'pg_net extension is not available. Enable it in Supabase Dashboard → Database → Extensions → pg_net before running this migration.';
  END IF;
END $$;

-- 2. Core helper function to send push notifications via Expo API
CREATE OR REPLACE FUNCTION public.send_push_notification(
  recipient_token text,
  title text,
  body text,
  data jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF recipient_token IS NULL OR recipient_token = '' THEN
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := 'https://exp.host/--/api/v2/push/send',
    body := json_build_object(
      'to', recipient_token,
      'title', title,
      'body', body,
      'sound', 'default',
      'data', data
    )::text,
    headers := '{"Content-Type": "application/json"}'::jsonb
  );
END;
$$;

-- 3. Trigger function for new chat messages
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

  -- Fetch recipient push token
  SELECT push_token INTO recipient_token FROM public.profiles WHERE id = recipient_id;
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

CREATE OR REPLACE TRIGGER trigger_new_message_push
  AFTER INSERT ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_message_push();

-- 4. Trigger function for new matches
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
  -- Fetch tokens and names for both users
  SELECT push_token, name INTO user1_token, user1_name FROM public.profiles WHERE id = NEW.user1_id;
  SELECT push_token, name INTO user2_token, user2_name FROM public.profiles WHERE id = NEW.user2_id;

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

CREATE OR REPLACE TRIGGER trigger_new_match_push
  AFTER INSERT ON public.matches
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_match_push();

-- 5. Trigger function for mutual crushes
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

       -- Fetch tokens and names
       SELECT push_token, name INTO crusher_token, crusher_name FROM public.profiles WHERE id = NEW.crusher_id;
       SELECT push_token, name INTO crushee_token, crushee_name FROM public.profiles WHERE id = NEW.crushee_id;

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

CREATE OR REPLACE TRIGGER trigger_mutual_crush_push
  AFTER INSERT OR UPDATE ON public.crushes
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_mutual_crush_push();
