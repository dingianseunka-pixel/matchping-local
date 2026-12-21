
-- Extensions for scheduling + outbound HTTP
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

-- Private schema (locked away from Data API)
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM anon, authenticated;

-- Config table holding the shared cron auth token
CREATE TABLE IF NOT EXISTS private.cron_config (
  id int PRIMARY KEY DEFAULT 1,
  cron_token text NOT NULL DEFAULT encode(gen_random_bytes(32), 'hex'),
  target_url text NOT NULL DEFAULT 'https://sport-scribe-notify.lovable.app/api/public/cron/notify',
  CONSTRAINT cron_config_singleton CHECK (id = 1)
);

INSERT INTO private.cron_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- Read helper for the token (SECURITY DEFINER, only service_role can execute)
CREATE OR REPLACE FUNCTION private.get_cron_token()
RETURNS text
LANGUAGE sql
SECURITY DEFINER
SET search_path = private
AS $$
  SELECT cron_token FROM private.cron_config WHERE id = 1;
$$;
REVOKE ALL ON FUNCTION private.get_cron_token() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.get_cron_token() TO service_role;

-- Function invoked by pg_cron: reads token + URL, posts to notify endpoint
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
  SELECT cron_token, target_url INTO cfg_token, cfg_url FROM private.cron_config WHERE id = 1;
  PERFORM net.http_post(
    url := cfg_url,
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-cron-secret', cfg_token
    ),
    body := '{}'::jsonb
  );
END;
$$;
REVOKE ALL ON FUNCTION private.trigger_notify_cron() FROM PUBLIC, anon, authenticated;

-- Un-schedule any previous version, then schedule fresh
DO $$
DECLARE
  jid bigint;
BEGIN
  SELECT jobid INTO jid FROM cron.job WHERE jobname = 'match_notify_every_15min';
  IF jid IS NOT NULL THEN
    PERFORM cron.unschedule(jid);
  END IF;
END $$;

SELECT cron.schedule(
  'match_notify_every_15min',
  '*/15 * * * *',
  $cron$ SELECT private.trigger_notify_cron(); $cron$
);
