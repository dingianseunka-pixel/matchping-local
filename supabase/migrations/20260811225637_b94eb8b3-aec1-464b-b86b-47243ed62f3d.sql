CREATE OR REPLACE FUNCTION private.trigger_notify_cron()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, extensions, public
AS $$
DECLARE
  cfg_token text;
  cfg_url text;
BEGIN
  SELECT cron_token, target_url INTO cfg_token, cfg_url
  FROM private.cron_config
  WHERE id = 1;

  PERFORM net.http_post(
    url := cfg_url,
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-cron-secret', cfg_token
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
END;
$$;

REVOKE ALL ON FUNCTION private.trigger_notify_cron() FROM PUBLIC, anon, authenticated;