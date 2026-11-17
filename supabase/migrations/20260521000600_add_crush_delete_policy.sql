-- Migration: 20260521000600_add_crush_delete_policy.sql
-- Description: Add Row Level Security (RLS) delete policy for crushes, and add a trigger to clean up mutual status when a crush is deleted.

-- 1. Enable DELETE operation under Row Level Security (RLS) for crushes table
CREATE POLICY delete_own_crushes ON public.crushes
  FOR DELETE TO authenticated USING (
    crusher_id = auth.uid()
  );

-- 2. Trigger function to revert reciprocal crush's revealed status when a mutual crush is deleted
CREATE OR REPLACE FUNCTION public.handle_crush_deletion()
RETURNS trigger
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql AS $$
BEGIN
  -- If this was a mutual crush (revealed = true), set revealed = false on the reciprocal crush
  IF OLD.revealed = true THEN
    UPDATE public.crushes
    SET revealed = false
    WHERE crusher_id = OLD.crushee_id
      AND crushee_id = OLD.crusher_id;
  END IF;
  RETURN OLD;
END;
$$;

-- 3. Create the BEFORE DELETE trigger on public.crushes
CREATE OR REPLACE TRIGGER trigger_handle_crush_deletion
BEFORE DELETE ON public.crushes
FOR EACH ROW
EXECUTE FUNCTION public.handle_crush_deletion();
