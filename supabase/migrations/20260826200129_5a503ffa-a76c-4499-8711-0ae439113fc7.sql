CREATE OR REPLACE FUNCTION private.trigger_settle_cron()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, extensions, public
AS $$
DECLARE
  cfg_token text;
  cfg_url text;
BEGIN
  SELECT cron_token, target_url INTO cfg_token, cfg_url FROM private.cron_config WHERE id = 1;
  PERFORM net.http_post(
    url := regexp_replace(cfg_url, '/api/public/cron/notify$', '/api/public/cron/settle') || '?sweep=1&limit=100',
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-cron-secret', cfg_token
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
END;
$$;
REVOKE ALL ON FUNCTION private.trigger_settle_cron() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE jid bigint;
BEGIN
  SELECT jobid INTO jid FROM cron.job WHERE jobname = 'settle_bets_daily';
  IF jid IS NOT NULL THEN PERFORM cron.unschedule(jid); END IF;
END $$;

SELECT cron.schedule(
  'settle_bets_daily',
  '30 3 * * *',
  $cron$ SELECT private.trigger_settle_cron(); $cron$
);