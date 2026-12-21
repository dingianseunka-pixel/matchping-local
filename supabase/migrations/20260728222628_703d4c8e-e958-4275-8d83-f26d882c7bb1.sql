CREATE TABLE public.site_gate (
  id integer PRIMARY KEY DEFAULT 1,
  password_hash text NOT NULL,
  salt text NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT site_gate_singleton CHECK (id = 1)
);
GRANT ALL ON public.site_gate TO service_role;
ALTER TABLE public.site_gate ENABLE ROW LEVEL SECURITY;