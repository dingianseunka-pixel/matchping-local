UPDATE private.cron_config
SET target_url = 'https://ndsnotify.com/api/public/cron/notify'
WHERE id = 1;