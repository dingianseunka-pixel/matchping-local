ALTER TABLE public.match_event_cache
DROP CONSTRAINT IF EXISTS match_event_cache_events_array_check;

ALTER TABLE public.match_event_cache
ADD CONSTRAINT match_event_cache_events_encrypted_check
CHECK (
  jsonb_typeof(events) = 'array'
  OR (
    jsonb_typeof(events) = 'object'
    AND jsonb_typeof(events -> 'enc') = 'string'
  )
);