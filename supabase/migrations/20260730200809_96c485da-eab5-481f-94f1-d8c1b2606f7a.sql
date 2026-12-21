GRANT SELECT ON TABLE public.sport_roster TO authenticated;
GRANT ALL ON TABLE public.sport_roster TO service_role;

CREATE INDEX IF NOT EXISTS sport_roster_sport_name_idx
  ON public.sport_roster (sport, name);
CREATE INDEX IF NOT EXISTS sport_roster_sport_next_event_idx
  ON public.sport_roster (sport, next_event_at NULLS LAST);