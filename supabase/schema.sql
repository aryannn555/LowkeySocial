-- Off Campus complete PostgreSQL schema reference (Production Synchronized)
-- Last Updated: 2026-05-27
-- Synchronized with migrations up to: 20260527000200_restrict_swipe_quota_rls.sql

-- Enable extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_cron;

-- =========================================================================
-- 1. TABLES DEFINITIONS
-- =========================================================================

-- 1. Colleges Table
CREATE TABLE IF NOT EXISTS public.colleges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  domain text UNIQUE NOT NULL,
  city text NOT NULL,
  active boolean DEFAULT true,
  founded_by uuid,
  created_at timestamptz DEFAULT now()
);

-- 2. Profiles Table (References auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  college_id uuid REFERENCES public.colleges(id) ON DELETE RESTRICT NOT NULL,
  email text UNIQUE NOT NULL,
  name text NOT NULL,
  branch text,
  year int CHECK (year BETWEEN 1 AND 5),
  bio text,
  photo_url text,
  gender text CHECK (gender IN ('male', 'female', 'other')),
  looking_for text CHECK (looking_for IN ('male', 'female', 'everyone')),
  interests text[] DEFAULT '{}'::text[],
  is_profile_complete boolean DEFAULT false,
  is_active boolean DEFAULT true,
  is_verified boolean DEFAULT false,
  created_at timestamptz DEFAULT now()
);

-- 3. Swipes Table
CREATE TABLE IF NOT EXISTS public.swipes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  swiper_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  swiped_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  direction text CHECK (direction IN ('left', 'right')) NOT NULL,
  college_id uuid REFERENCES public.colleges(id) ON DELETE CASCADE NOT NULL,
  created_at timestamptz DEFAULT now(),
  UNIQUE(swiper_id, swiped_id),
  CONSTRAINT cannot_swipe_self CHECK (swiper_id <> swiped_id)
);

-- 4. Matches Table
CREATE TABLE IF NOT EXISTS public.matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user1_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  user2_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  college_id uuid REFERENCES public.colleges(id) ON DELETE CASCADE NOT NULL,
  created_at timestamptz DEFAULT now(),
  UNIQUE(user1_id, user2_id),
  CONSTRAINT user1_id_smaller CHECK (user1_id < user2_id)
);

-- 5. Crushes Table
CREATE TABLE IF NOT EXISTS public.crushes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  crusher_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  crushee_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  college_id uuid REFERENCES public.colleges(id) ON DELETE CASCADE NOT NULL,
  revealed boolean DEFAULT false,
  is_mutual boolean DEFAULT false,
  mutual_since timestamptz,
  reveal_mode_at timestamptz,
  revealed_at timestamptz,
  created_at timestamptz DEFAULT now(),
  UNIQUE(crusher_id, crushee_id),
  CONSTRAINT cannot_crush_self CHECK (crusher_id <> crushee_id)
);

-- 6. Messages Table
CREATE TABLE IF NOT EXISTS public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid REFERENCES public.matches(id) ON DELETE CASCADE NOT NULL,
  sender_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  content text NOT NULL,
  read boolean DEFAULT false,
  created_at timestamptz DEFAULT now()
);

-- 7. Swipe Quota Table
CREATE TABLE IF NOT EXISTS public.swipe_quota (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE UNIQUE NOT NULL,
  free_used int DEFAULT 0 CHECK (free_used >= 0),
  bonus_remaining int DEFAULT 0 CHECK (bonus_remaining >= 0),
  last_reset date DEFAULT current_date NOT NULL
);

-- 8. Payments Table
CREATE TABLE IF NOT EXISTS public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  razorpay_order_id text NOT NULL,
  razorpay_payment_id text,
  amount int NOT NULL, -- represented in Paisa
  swipes_added int DEFAULT 10 CHECK (swipes_added > 0),
  status text DEFAULT 'pending' CHECK (status IN ('pending', 'success', 'failed')) NOT NULL,
  created_at timestamptz DEFAULT now()
);

-- 9. Push Tokens Table (Isolated for Privacy)
CREATE TABLE IF NOT EXISTS public.push_tokens (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  token text NOT NULL,
  updated_at timestamptz DEFAULT now()
);

-- 10. User Locations Table (For Proximity Checking)
CREATE TABLE IF NOT EXISTS public.user_locations (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  location geography(Point, 4326) NOT NULL,
  updated_at timestamptz DEFAULT now()
);

-- 11. Waitlist Table
CREATE TABLE IF NOT EXISTS public.waitlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  domain text NOT NULL,
  created_at timestamptz DEFAULT now()
);

-- 12. Rate Limits Table (For Server-Side Throttling)
CREATE TABLE IF NOT EXISTS public.rate_limits (
  identifier text NOT NULL,
  action text NOT NULL,
  window_start timestamptz NOT NULL,
  request_count int NOT NULL DEFAULT 1,
  PRIMARY KEY (identifier, action, window_start)
);

-- =========================================================================
-- 2. INDEXES
-- =========================================================================

CREATE INDEX IF NOT EXISTS idx_profiles_college_id ON public.profiles(college_id);
CREATE INDEX IF NOT EXISTS idx_swipes_swiper_id ON public.swipes(swiper_id);
CREATE INDEX IF NOT EXISTS idx_swipes_swiped_id ON public.swipes(swiped_id);
CREATE INDEX IF NOT EXISTS idx_crushes_crusher_id ON public.crushes(crusher_id);
CREATE INDEX IF NOT EXISTS idx_crushes_crushee_id ON public.crushes(crushee_id);
CREATE INDEX IF NOT EXISTS idx_matches_user1_id ON public.matches(user1_id);
CREATE INDEX IF NOT EXISTS idx_matches_user2_id ON public.matches(user2_id);
CREATE INDEX IF NOT EXISTS idx_messages_match_id ON public.messages(match_id);
CREATE INDEX IF NOT EXISTS user_locations_location_idx ON public.user_locations USING GIST (location);
CREATE INDEX IF NOT EXISTS idx_rate_limits_lookup ON public.rate_limits (identifier, action, window_start);

-- =========================================================================
-- 3. ROW LEVEL SECURITY (RLS) ACTIVATION
-- =========================================================================

ALTER TABLE public.colleges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.swipes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crushes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.swipe_quota ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.waitlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;

-- =========================================================================
-- 4. RLS POLICIES
-- =========================================================================

-- Colleges
CREATE POLICY select_active_colleges ON public.colleges FOR SELECT TO authenticated USING (active = true);

-- Profiles Helper Function to break recursion
CREATE OR REPLACE FUNCTION public.get_user_college_id()
RETURNS uuid SECURITY DEFINER SET search_path = public LANGUAGE plpgsql AS $$
BEGIN
  RETURN (SELECT college_id FROM public.profiles WHERE id = auth.uid());
END;
$$;

-- Profiles
CREATE POLICY select_college_profiles ON public.profiles
  FOR SELECT TO authenticated USING (id = auth.uid() OR college_id = public.get_user_college_id());

CREATE POLICY insert_own_profile ON public.profiles FOR INSERT TO authenticated WITH CHECK (id = auth.uid());

CREATE POLICY update_own_profile ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (
    id = auth.uid() AND
    college_id = (SELECT college_id FROM public.profiles WHERE id = auth.uid()) AND
    is_active = (SELECT is_active FROM public.profiles WHERE id = auth.uid())
  );

-- Swipes (Client can only READ their swipes; inserts occur securely via server-side Edge Function)
CREATE POLICY select_own_swipes ON public.swipes FOR SELECT TO authenticated USING (swiper_id = auth.uid());

-- Matches
CREATE POLICY select_own_matches ON public.matches FOR SELECT TO authenticated USING (user1_id = auth.uid() OR user2_id = auth.uid());

-- Crushes
CREATE POLICY select_own_crushes ON public.crushes FOR SELECT TO authenticated USING (crusher_id = auth.uid() OR (crushee_id = auth.uid() AND revealed = true));
CREATE POLICY insert_own_crushes ON public.crushes FOR INSERT TO authenticated WITH CHECK (crusher_id = auth.uid());

-- Messages
CREATE POLICY select_match_messages ON public.messages
  FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.matches WHERE matches.id = match_id AND (matches.user1_id = auth.uid() OR matches.user2_id = auth.uid())));

CREATE POLICY insert_match_messages ON public.messages
  FOR INSERT TO authenticated WITH CHECK (sender_id = auth.uid() AND EXISTS (SELECT 1 FROM public.matches WHERE matches.id = match_id AND (matches.user1_id = auth.uid() OR matches.user2_id = auth.uid())));

-- Swipe Quotas (Client can only READ their quotas; updates are restricted to server-side Edge Functions)
CREATE POLICY select_own_quota ON public.swipe_quota FOR SELECT TO authenticated USING (user_id = auth.uid());

-- Payments
CREATE POLICY select_own_payments ON public.payments FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY insert_own_payments ON public.payments FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());

-- Push Tokens
CREATE POLICY manage_own_token ON public.push_tokens FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- User Locations
CREATE POLICY insert_own_location ON public.user_locations FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY update_own_location ON public.user_locations FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY select_own_location ON public.user_locations FOR SELECT TO authenticated USING (user_id = auth.uid());

-- Waitlist
CREATE POLICY insert_waitlist ON public.waitlist FOR INSERT TO anon, authenticated WITH CHECK (true);

-- =========================================================================
-- 5. STORAGE CONFIGURATIONS
-- =========================================================================

INSERT INTO storage.buckets (id, name, public) VALUES ('profile-photos', 'profile-photos', true) ON CONFLICT (id) DO NOTHING;
INSERT INTO storage.buckets (id, name, public) VALUES ('id_cards', 'id_cards', false) ON CONFLICT (id) DO NOTHING;

-- profile-photos bucket policies
CREATE POLICY "Allow public read access to profile photos" ON storage.objects FOR SELECT USING ( bucket_id = 'profile-photos' );
CREATE POLICY "Allow authenticated users to upload profile photos" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'profile-photos' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "Allow users to update their own profile photos" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'profile-photos' AND (storage.foldername(name))[1] = auth.uid()::text) WITH CHECK (bucket_id = 'profile-photos' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "Allow users to delete their own profile photos" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'profile-photos' AND (storage.foldername(name))[1] = auth.uid()::text);

-- id_cards bucket policies
CREATE POLICY "Users can upload their own ID card" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'id_cards' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "Users can view their own ID card" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'id_cards' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "Users can delete their own ID card" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'id_cards' AND auth.uid()::text = (storage.foldername(name))[1]);

-- =========================================================================
-- 6. CORE DATABASE FUNCTIONS & TRIGGERS
-- =========================================================================

-- Trigger function: check_and_create_match()
CREATE OR REPLACE FUNCTION public.check_and_create_match()
RETURNS trigger SECURITY DEFINER SET search_path = public LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.direction = 'right' THEN
    IF EXISTS (
      SELECT 1 FROM public.swipes
      WHERE swiper_id = NEW.swiped_id
        AND swiped_id = NEW.swiper_id
        AND direction = 'right'
    ) THEN
      INSERT INTO public.matches (user1_id, user2_id, college_id)
      VALUES (
        LEAST(NEW.swiper_id, NEW.swiped_id),
        GREATEST(NEW.swiper_id, NEW.swiped_id),
        NEW.college_id
      )
      ON CONFLICT (user1_id, user2_id) DO NOTHING;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trigger_check_and_create_match
AFTER INSERT ON public.swipes
FOR EACH ROW EXECUTE FUNCTION public.check_and_create_match();

-- Trigger function: check_mutual_crush()
CREATE OR REPLACE FUNCTION public.check_mutual_crush()
RETURNS trigger SECURITY DEFINER SET search_path = public LANGUAGE plpgsql AS $$
DECLARE
  reverse_crush_id uuid;
  random_days int;
BEGIN
  SELECT id INTO reverse_crush_id FROM public.crushes
  WHERE crusher_id = NEW.crushee_id AND crushee_id = NEW.crusher_id;

  IF reverse_crush_id IS NOT NULL THEN
    random_days := floor(random() * 5) + 10; -- 10-14 days
    NEW.is_mutual := true;
    NEW.mutual_since := now();
    NEW.reveal_mode_at := now() + (random_days || ' days')::interval;
    NEW.revealed := false;

    UPDATE public.crushes
    SET is_mutual = true, mutual_since = now(), reveal_mode_at = now() + (random_days || ' days')::interval, revealed = false
    WHERE id = reverse_crush_id;

    RAISE NOTICE 'MUTUAL_CRUSH_SILENT: crusher_id=%, crushee_id=%', NEW.crusher_id, NEW.crushee_id;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trigger_check_mutual_crush
BEFORE INSERT ON public.crushes
FOR EACH ROW EXECUTE FUNCTION public.check_mutual_crush();

-- Secure function for proximity check ST_Distance
CREATE OR REPLACE FUNCTION public.check_crush_proximity(lat double precision, lng double precision)
RETURNS jsonb SECURITY DEFINER SET search_path = public LANGUAGE plpgsql AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_point geography(Point, 4326);
  v_proximity_result jsonb := '[]'::jsonb;
  v_nearby_crush RECORD;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  v_point := ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography;

  INSERT INTO public.user_locations (user_id, location, updated_at)
  VALUES (v_user_id, v_point, now())
  ON CONFLICT (user_id) DO UPDATE SET location = EXCLUDED.location, updated_at = EXCLUDED.updated_at;

  FOR v_nearby_crush IN
    SELECT c.id as crush_id, c.crushee_id as target_id, c.reveal_mode_at, ST_Distance(v_point, ul.location) as distance_meters
    FROM public.crushes c
    JOIN public.user_locations ul ON c.crushee_id = ul.user_id
    WHERE c.crusher_id = v_user_id AND c.is_mutual = true AND c.revealed = false
      AND ST_Distance(v_point, ul.location) <= 30
      AND ul.updated_at > now() - interval '5 minutes'
  LOOP
    v_proximity_result := v_proximity_result || jsonb_build_object(
      'crush_id', v_nearby_crush.crush_id,
      'target_id', v_nearby_crush.target_id,
      'reveal_mode_active', v_nearby_crush.reveal_mode_at <= now(),
      'distance', v_nearby_crush.distance_meters
    );

    IF v_nearby_crush.reveal_mode_at <= now() AND v_nearby_crush.distance_meters <= 1.0 THEN
       UPDATE public.crushes SET revealed = true, revealed_at = now() 
       WHERE (crusher_id = v_user_id AND crushee_id = v_nearby_crush.target_id)
          OR (crusher_id = v_nearby_crush.target_id AND crushee_id = v_user_id);
    END IF;
  END LOOP;

  RETURN v_proximity_result;
END;
$$;

-- Function: cleanup_old_id_cards()
CREATE OR REPLACE FUNCTION public.cleanup_old_id_cards()
RETURNS void SECURITY DEFINER AS $$
BEGIN
  DELETE FROM storage.objects WHERE bucket_id = 'id_cards' AND created_at < (now() - interval '7 days');
END;
$$ LANGUAGE plpgsql;

-- Sliding-window rate limiter function check_rate_limit
CREATE OR REPLACE FUNCTION public.check_rate_limit(p_identifier text, p_action text, p_max_requests int, p_window_seconds int)
RETURNS boolean SECURITY DEFINER SET search_path = public LANGUAGE plpgsql AS $$
DECLARE
  v_window_start timestamptz;
  v_current_count int;
BEGIN
  v_window_start := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);

  DELETE FROM public.rate_limits WHERE window_start < (now() - (p_window_seconds || ' seconds')::interval);

  INSERT INTO public.rate_limits (identifier, action, window_start, request_count)
  VALUES (p_identifier, p_action, v_window_start, 1)
  ON CONFLICT (identifier, action, window_start)
  DO UPDATE SET request_count = rate_limits.request_count + 1
  RETURNING request_count INTO v_current_count;

  IF v_current_count > p_max_requests THEN
    RAISE EXCEPTION 'RATE_LIMIT_EXCEEDED: Too many requests for action "%". Limit is % per % seconds. Please try again later.', 
      p_action, p_max_requests, p_window_seconds;
  END IF;

  RETURN TRUE;
END;
$$;
