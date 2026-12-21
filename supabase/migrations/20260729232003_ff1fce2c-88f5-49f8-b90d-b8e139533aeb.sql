CREATE TABLE IF NOT EXISTS public.instagram_handle_cache (
  cache_key text PRIMARY KEY,
  handle text,
  checked_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.instagram_handle_cache TO authenticated;
GRANT ALL ON public.instagram_handle_cache TO service_role;
ALTER TABLE public.instagram_handle_cache ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated can read instagram handles" ON public.instagram_handle_cache FOR SELECT TO authenticated USING (true);