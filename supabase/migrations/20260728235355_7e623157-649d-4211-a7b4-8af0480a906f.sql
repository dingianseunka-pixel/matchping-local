
CREATE OR REPLACE FUNCTION public.verify_cron_token(token text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = private, public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM private.cron_config WHERE id = 1 AND cron_token = token
  );
$$;

REVOKE ALL ON FUNCTION public.verify_cron_token(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_cron_token(text) TO service_role;
