CREATE OR REPLACE FUNCTION private.trigger_settle_cron()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  cfg_token text;
  cfg_url text;
BEGIN
  SELECT cron_token, regexp_replace(target_url, '/notify$', '/settle')
    INTO cfg_token, cfg_url
  FROM private.cron_config
  WHERE id = 1;

  PERFORM net.http_post(
    url := cfg_url,
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', cfg_token),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
END;
$$;

SELECT cron.schedule('settle-bets-every-3-min', '*/3 * * * *', 'SELECT private.trigger_settle_cron();');