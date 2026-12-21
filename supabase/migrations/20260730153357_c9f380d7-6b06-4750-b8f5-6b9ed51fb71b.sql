CREATE TABLE public.sport_roster (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  sport text NOT NULL,
  external_id text NOT NULL UNIQUE,
  name text NOT NULL,
  league text,
  subtitle text,
  thumb_url text,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX sport_roster_sport_idx ON public.sport_roster (sport, name);

GRANT SELECT ON public.sport_roster TO authenticated;
GRANT ALL ON public.sport_roster TO service_role;

ALTER TABLE public.sport_roster ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Signed-in users can read the roster"
  ON public.sport_roster FOR SELECT TO authenticated USING (true);