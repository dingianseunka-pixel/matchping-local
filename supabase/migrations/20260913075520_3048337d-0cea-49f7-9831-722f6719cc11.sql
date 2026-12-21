ALTER TABLE public.bet_result
  ADD COLUMN IF NOT EXISTS outcome_enc text,
  ADD COLUMN IF NOT EXISTS settled boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS bet_result_settled_event_time_idx
  ON public.bet_result (settled, event_time);