ALTER TABLE public.bet_result
  ADD COLUMN IF NOT EXISTS pick_side text CHECK (pick_side IN ('home','away')),
  ADD COLUMN IF NOT EXISTS favorite_side text CHECK (favorite_side IN ('home','away'));