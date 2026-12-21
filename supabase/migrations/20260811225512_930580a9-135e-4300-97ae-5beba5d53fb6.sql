UPDATE private.cron_config
SET target_url = 'https://port-scribe-notify.lovable.app/api/public/cron/notify'
WHERE id = 1;

DO $$
DECLARE
  jid bigint;
BEGIN
  SELECT jobid INTO jid FROM cron.job WHERE jobname = 'match_notify_every_15min';
  IF jid IS NOT NULL THEN
    PERFORM cron.unschedule(jid);
  END IF;

  SELECT jobid INTO jid FROM cron.job WHERE jobname = 'match_notify_every_5min';
  IF jid IS NOT NULL THEN
    PERFORM cron.unschedule(jid);
  END IF;
END $$;

SELECT cron.schedule(
  'match_notify_every_5min',
  '*/5 * * * *',
  $cron$ SELECT private.trigger_notify_cron(); $cron$
);