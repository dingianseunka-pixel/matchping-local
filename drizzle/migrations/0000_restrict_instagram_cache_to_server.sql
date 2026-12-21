DROP POLICY IF EXISTS "Authenticated can read instagram handles" ON public.instagram_handle_cache;
REVOKE ALL PRIVILEGES ON TABLE public.instagram_handle_cache FROM PUBLIC, anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.instagram_handle_cache TO service_role;
ALTER TABLE public.instagram_handle_cache ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.instagram_handle_cache IS 'Server-only Instagram resolver cache; accessed through authenticated server functions, never directly by browser clients.';