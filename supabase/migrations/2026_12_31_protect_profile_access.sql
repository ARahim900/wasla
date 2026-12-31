-- Applied to the live database on 2026-12-31. Safe to run again.
-- Any signed-in user can edit their own profile row, which includes "approved"
-- and "role". This stops everyone except an owner/admin from changing those two.
CREATE OR REPLACE FUNCTION public.protect_profile_access()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') AND NOT public.is_owner() THEN
    IF TG_OP = 'INSERT' THEN
      NEW.approved := false;
      NEW.role := 'user';
    ELSE
      NEW.approved := OLD.approved;
      NEW.role := OLD.role;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS protect_profile_access_trigger ON public.profiles;
CREATE TRIGGER protect_profile_access_trigger
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_access();
