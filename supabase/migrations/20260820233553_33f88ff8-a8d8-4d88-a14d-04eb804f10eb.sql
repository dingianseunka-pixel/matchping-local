-- Nya konton får inget läsbart namn förifyllt från e-postadressen.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  INSERT INTO public.profiles (id)
  VALUES (NEW.id)
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END; $function$;

-- Rensa gamla läsbara rester.
UPDATE public.profiles SET display_name = NULL
 WHERE display_name IS NOT NULL AND display_name NOT LIKE 'enc%1:%';

DELETE FROM public.notification_log
 WHERE event_external_id NOT LIKE 'enc%1:%' AND event_external_id !~ '^[0-9a-f]{64}$';