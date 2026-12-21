ALTER TABLE public.bet_result
  ADD COLUMN IF NOT EXISTS pick_side_3 text,
  ADD COLUMN IF NOT EXISTS favorite_side_3 text;