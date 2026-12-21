
CREATE TYPE public.bet_outcome AS ENUM ('win','loss','void','pending');

CREATE TABLE public.bet_result (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  watchlist_id uuid NOT NULL REFERENCES public.watchlist(id) ON DELETE CASCADE,
  event_external_id text NOT NULL,
  event_time timestamptz,
  home text,
  away text,
  league text,
  outcome public.bet_outcome NOT NULL DEFAULT 'pending',
  stake numeric(12,2),
  payout numeric(12,2),
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (watchlist_id, event_external_id)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.bet_result TO authenticated;
GRANT ALL ON public.bet_result TO service_role;

ALTER TABLE public.bet_result ENABLE ROW LEVEL SECURITY;

CREATE POLICY "bet_result self" ON public.bet_result
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TRIGGER bet_result_set_updated_at
  BEFORE UPDATE ON public.bet_result
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX bet_result_watchlist_idx ON public.bet_result(watchlist_id);
