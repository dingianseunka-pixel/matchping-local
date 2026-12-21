CREATE TABLE public.match_event_cache (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  data_kind text NOT NULL,
  events jsonb NOT NULL DEFAULT '[]'::jsonb,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT match_event_cache_entity_type_check CHECK (entity_type IN ('team', 'player', 'league', 'fighter')),
  CONSTRAINT match_event_cache_data_kind_check CHECK (data_kind IN ('upcoming', 'recent')),
  CONSTRAINT match_event_cache_events_array_check CHECK (jsonb_typeof(events) = 'array'),
  CONSTRAINT match_event_cache_unique UNIQUE (provider, entity_type, entity_id, data_kind)
);

GRANT SELECT ON public.match_event_cache TO authenticated;
GRANT ALL ON public.match_event_cache TO service_role;

ALTER TABLE public.match_event_cache ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can read public sports cache"
ON public.match_event_cache
FOR SELECT
TO authenticated
USING (true);

CREATE INDEX idx_match_event_cache_lookup
ON public.match_event_cache(provider, entity_type, entity_id, data_kind);

CREATE INDEX idx_match_event_cache_expires
ON public.match_event_cache(expires_at);

CREATE TRIGGER match_event_cache_updated
BEFORE UPDATE ON public.match_event_cache
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();