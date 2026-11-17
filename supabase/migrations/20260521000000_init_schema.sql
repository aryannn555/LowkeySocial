-- Off Campus database initialization migration
-- Created: 2026-05-21
-- Targets: Supabase Local Development / Production PostgreSQL

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- =========================================================================
-- 1. TABLES DEFINITIONS
-- =========================================================================

-- 1. Colleges Table
CREATE TABLE public.colleges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  domain text UNIQUE NOT NULL,
  city text NOT NULL,
  active boolean DEFAULT true,
  founded_by uuid,
  created_at timestamptz DEFAULT now()
);

-- 2. Profiles Table (References auth.users)
CREATE TABLE public.profiles (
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
  created_at timestamptz DEFAULT now()
);

-- 3. Swipes Table
CREATE TABLE public.swipes (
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
CREATE TABLE public.matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user1_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  user2_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  college_id uuid REFERENCES public.colleges(id) ON DELETE CASCADE NOT NULL,
  created_at timestamptz DEFAULT now(),
  UNIQUE(user1_id, user2_id),
  CONSTRAINT user1_id_smaller CHECK (user1_id < user2_id) -- Enforces a single stable row per match (e.g. UUID comparison)
);

-- 5. Crushes Table
CREATE TABLE public.crushes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  crusher_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  crushee_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  college_id uuid REFERENCES public.colleges(id) ON DELETE CASCADE NOT NULL,
  revealed boolean DEFAULT false,
  created_at timestamptz DEFAULT now(),
  UNIQUE(crusher_id, crushee_id),
  CONSTRAINT cannot_crush_self CHECK (crusher_id <> crushee_id)
);

-- 6. Messages Table
CREATE TABLE public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid REFERENCES public.matches(id) ON DELETE CASCADE NOT NULL,
  sender_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  content text NOT NULL,
  read boolean DEFAULT false,
  created_at timestamptz DEFAULT now()
);

-- 7. Swipe Quota Table
CREATE TABLE public.swipe_quota (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE UNIQUE NOT NULL,
  free_used int DEFAULT 0 CHECK (free_used >= 0),
  bonus_remaining int DEFAULT 0 CHECK (bonus_remaining >= 0),
  last_reset date DEFAULT current_date NOT NULL
);

-- 8. Payments Table
CREATE TABLE public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  razorpay_order_id text NOT NULL,
  razorpay_payment_id text,
  amount int NOT NULL, -- represented in Paisa (e.g. 50000 = Rs 500.00)
  swipes_added int DEFAULT 10 CHECK (swipes_added > 0),
  status text DEFAULT 'pending' CHECK (status IN ('pending', 'success', 'failed')) NOT NULL,
  created_at timestamptz DEFAULT now()
);

-- =========================================================================
-- 2. INDEXES
-- =========================================================================

CREATE INDEX idx_profiles_college_id ON public.profiles(college_id);
CREATE INDEX idx_swipes_swiper_id ON public.swipes(swiper_id);
CREATE INDEX idx_swipes_swiped_id ON public.swipes(swiped_id);
CREATE INDEX idx_crushes_crusher_id ON public.crushes(crusher_id);
CREATE INDEX idx_crushes_crushee_id ON public.crushes(crushee_id);
CREATE INDEX idx_matches_user1_id ON public.matches(user1_id);
CREATE INDEX idx_matches_user2_id ON public.matches(user2_id);
CREATE INDEX idx_messages_match_id ON public.messages(match_id);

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

-- =========================================================================
-- 4. RLS POLICIES & RECURSION BREAKERS
-- =========================================================================

-- Helper function to fetch the college_id of the currently logged-in user.
-- Marked as SECURITY DEFINER so it runs with database administrator rights,
-- bypassing row level policies on profiles to break infinite recursion.
CREATE OR REPLACE FUNCTION public.get_user_college_id()
RETURNS uuid
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql AS $$
BEGIN
  RETURN (SELECT college_id FROM public.profiles WHERE id = auth.uid());
END;
$$;

-- 1. Colleges Policies
CREATE POLICY select_active_colleges ON public.colleges
  FOR SELECT TO authenticated USING (active = true);

-- 2. Profiles Policies
-- SELECT: only other profiles matching own college_id, or own profile
CREATE POLICY select_college_profiles ON public.profiles
  FOR SELECT TO authenticated USING (
    id = auth.uid() OR college_id = public.get_user_college_id()
  );

CREATE POLICY insert_own_profile ON public.profiles
  FOR INSERT TO authenticated WITH CHECK (
    id = auth.uid()
  );

CREATE POLICY update_own_profile ON public.profiles
  FOR UPDATE TO authenticated USING (
    id = auth.uid()
  ) WITH CHECK (
    id = auth.uid()
  );

-- 3. Swipes Policies
CREATE POLICY select_own_swipes ON public.swipes
  FOR SELECT TO authenticated USING (
    swiper_id = auth.uid()
  );

CREATE POLICY insert_own_swipes ON public.swipes
  FOR INSERT TO authenticated WITH CHECK (
    swiper_id = auth.uid()
  );

-- 4. Matches Policies
CREATE POLICY select_own_matches ON public.matches
  FOR SELECT TO authenticated USING (
    user1_id = auth.uid() OR user2_id = auth.uid()
  );

-- 5. Crushes Policies
-- Select: user can select their own crushes, OR crushes made on them ONLY AFTER it is mutually revealed.
CREATE POLICY select_own_crushes ON public.crushes
  FOR SELECT TO authenticated USING (
    crusher_id = auth.uid() OR (crushee_id = auth.uid() AND revealed = true)
  );

CREATE POLICY insert_own_crushes ON public.crushes
  FOR INSERT TO authenticated WITH CHECK (
    crusher_id = auth.uid()
  );

-- 6. Messages Policies
-- User must belong to the match to see messages or insert a message
CREATE POLICY select_match_messages ON public.messages
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.matches
      WHERE matches.id = match_id
      AND (matches.user1_id = auth.uid() OR matches.user2_id = auth.uid())
    )
  );

CREATE POLICY insert_match_messages ON public.messages
  FOR INSERT TO authenticated WITH CHECK (
    sender_id = auth.uid() AND
    EXISTS (
      SELECT 1 FROM public.matches
      WHERE matches.id = match_id
      AND (matches.user1_id = auth.uid() OR matches.user2_id = auth.uid())
    )
  );

-- 7. Swipe Quota Policies
CREATE POLICY select_own_quota ON public.swipe_quota
  FOR SELECT TO authenticated USING (
    user_id = auth.uid()
  );

CREATE POLICY update_own_quota ON public.swipe_quota
  FOR UPDATE TO authenticated USING (
    user_id = auth.uid()
  ) WITH CHECK (
    user_id = auth.uid()
  );

-- 8. Payments Policies
CREATE POLICY select_own_payments ON public.payments
  FOR SELECT TO authenticated USING (
    user_id = auth.uid()
  );

CREATE POLICY insert_own_payments ON public.payments
  FOR INSERT TO authenticated WITH CHECK (
    user_id = auth.uid()
  );

-- =========================================================================
-- 5. TRIGGER FUNCTIONS & TRIGGERS
-- =========================================================================

-- Trigger 1: check_and_create_match()
-- Executes AFTER INSERT on swipes. If reciprocal swipe is 'right', insert a Match.
CREATE OR REPLACE FUNCTION public.check_and_create_match()
RETURNS trigger
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.direction = 'right' THEN
    -- Check for matching reverse swipe
    IF EXISTS (
      SELECT 1 FROM public.swipes
      WHERE swiper_id = NEW.swiped_id
        AND swiped_id = NEW.swiper_id
        AND direction = 'right'
    ) THEN
      -- Insert a new Match. Order user1_id and user2_id lexicographically to prevent double matching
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

CREATE TRIGGER trigger_check_and_create_match
AFTER INSERT ON public.swipes
FOR EACH ROW
EXECUTE FUNCTION public.check_and_create_match();


-- Trigger 2: check_mutual_crush()
-- Executes BEFORE INSERT on crushes. If reverse crush exists, reveal both crushes and notify!
CREATE OR REPLACE FUNCTION public.check_mutual_crush()
RETURNS trigger
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql AS $$
DECLARE
  reverse_crush_id uuid;
BEGIN
  -- Query to see if the target (crushee) has already crushed the initiator (crusher)
  SELECT id INTO reverse_crush_id FROM public.crushes
  WHERE crusher_id = NEW.crushee_id
    AND crushee_id = NEW.crusher_id;

  IF reverse_crush_id IS NOT NULL THEN
    -- A mutual crush exists! Mark the current inserted record as revealed
    NEW.revealed := true;

    -- Update the pre-existing reverse crush row to also be revealed
    UPDATE public.crushes
    SET revealed = true
    WHERE id = reverse_crush_id;

    -- Emit notice with both user IDs to be caught in client connections, backend logs, or RPC routines
    RAISE NOTICE 'MUTUAL_CRUSH_REVEALED: crusher_id=%, crushee_id=%', NEW.crusher_id, NEW.crushee_id;
  END IF;
  
  RETURN NEW;
END;
$$;

CREATE TRIGGER trigger_check_mutual_crush
BEFORE INSERT ON public.crushes
FOR EACH ROW
EXECUTE FUNCTION public.check_mutual_crush();
