-- Enable PostGIS extension for geography features
CREATE EXTENSION IF NOT EXISTS postgis;

-- 1. Modify Crushes Table
ALTER TABLE public.crushes
ADD COLUMN is_mutual boolean DEFAULT false,
ADD COLUMN mutual_since timestamptz,
ADD COLUMN reveal_mode_at timestamptz,
ADD COLUMN revealed_at timestamptz;

-- 2. Create User Locations Table
CREATE TABLE public.user_locations (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  location geography(Point, 4326) NOT NULL,
  updated_at timestamptz DEFAULT now()
);

-- Index for fast spatial queries
CREATE INDEX user_locations_location_idx ON public.user_locations USING GIST (location);

-- RLS for user_locations
ALTER TABLE public.user_locations ENABLE ROW LEVEL SECURITY;

CREATE POLICY insert_own_location ON public.user_locations
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());

CREATE POLICY update_own_location ON public.user_locations
  FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE POLICY select_own_location ON public.user_locations
  FOR SELECT TO authenticated USING (user_id = auth.uid());

-- 3. Replace the mutual crush trigger
DROP TRIGGER IF EXISTS trigger_check_mutual_crush ON public.crushes;
DROP FUNCTION IF EXISTS public.check_mutual_crush();

CREATE OR REPLACE FUNCTION public.check_mutual_crush()
RETURNS trigger
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql AS $$
DECLARE
  reverse_crush_id uuid;
  random_days int;
BEGIN
  -- Query to see if the target (crushee) has already crushed the initiator (crusher)
  SELECT id INTO reverse_crush_id FROM public.crushes
  WHERE crusher_id = NEW.crushee_id
    AND crushee_id = NEW.crusher_id;

  IF reverse_crush_id IS NOT NULL THEN
    -- A mutual crush exists! Mark both as mutual but NOT revealed yet.
    -- Reveal mode unlocks between 10 to 14 days from now.
    random_days := floor(random() * 5) + 10; -- 10, 11, 12, 13, 14
    
    NEW.is_mutual := true;
    NEW.mutual_since := now();
    NEW.reveal_mode_at := now() + (random_days || ' days')::interval;
    NEW.revealed := false;

    -- Update the pre-existing reverse crush row
    UPDATE public.crushes
    SET is_mutual = true,
        mutual_since = now(),
        reveal_mode_at = now() + (random_days || ' days')::interval,
        revealed = false
    WHERE id = reverse_crush_id;

    -- Emit notice for potential backend processing (no immediate UI reveal)
    RAISE NOTICE 'MUTUAL_CRUSH_SILENT: crusher_id=%, crushee_id=%', NEW.crusher_id, NEW.crushee_id;
  END IF;
  
  RETURN NEW;
END;
$$;

CREATE TRIGGER trigger_check_mutual_crush
BEFORE INSERT ON public.crushes
FOR EACH ROW
EXECUTE FUNCTION public.check_mutual_crush();

-- 4. Create secure function for proximity check
CREATE OR REPLACE FUNCTION public.check_crush_proximity(lat double precision, lng double precision)
RETURNS jsonb
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql AS $$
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

  -- Upsert user's location
  INSERT INTO public.user_locations (user_id, location, updated_at)
  VALUES (v_user_id, v_point, now())
  ON CONFLICT (user_id) 
  DO UPDATE SET location = EXCLUDED.location, updated_at = EXCLUDED.updated_at;

  -- Find mutual crushes that are not yet revealed
  FOR v_nearby_crush IN
    SELECT 
      c.id as crush_id,
      c.crushee_id as target_id,
      c.reveal_mode_at,
      ST_Distance(v_point, ul.location) as distance_meters
    FROM public.crushes c
    JOIN public.user_locations ul ON c.crushee_id = ul.user_id
    WHERE c.crusher_id = v_user_id
      AND c.is_mutual = true
      AND c.revealed = false
      AND ST_Distance(v_point, ul.location) <= 30
      AND ul.updated_at > now() - interval '5 minutes' -- only recent locations
  LOOP
    -- Add to results payload to return to client
    v_proximity_result := v_proximity_result || jsonb_build_object(
      'crush_id', v_nearby_crush.crush_id,
      'target_id', v_nearby_crush.target_id,
      'reveal_mode_active', v_nearby_crush.reveal_mode_at <= now(),
      'distance', v_nearby_crush.distance_meters
    );

    -- If reveal mode is active and distance < 1m, perform the cinematic reveal trigger
    IF v_nearby_crush.reveal_mode_at <= now() AND v_nearby_crush.distance_meters <= 1.0 THEN
       -- Update both crush records to revealed = true
       UPDATE public.crushes 
       SET revealed = true, revealed_at = now() 
       WHERE (crusher_id = v_user_id AND crushee_id = v_nearby_crush.target_id)
          OR (crusher_id = v_nearby_crush.target_id AND crushee_id = v_user_id);
    END IF;
  END LOOP;

  RETURN v_proximity_result;
END;
$$;
