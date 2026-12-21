ALTER TABLE public.sport_roster
  ADD COLUMN IF NOT EXISTS next_event_at timestamptz,
  ADD COLUMN IF NOT EXISTS next_event_name text;