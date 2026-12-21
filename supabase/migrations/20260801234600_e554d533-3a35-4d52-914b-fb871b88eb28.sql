ALTER TABLE public.bet_result ADD COLUMN IF NOT EXISTS enc text;
ALTER TABLE public.site_gate ADD COLUMN IF NOT EXISTS enc_salt text NOT NULL DEFAULT encode(gen_random_bytes(16), 'hex');