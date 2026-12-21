CREATE TABLE public.calendar_feed (
  user_id uuid PRIMARY KEY REFERENCES auth.users ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_accessed_at timestamptz
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.calendar_feed TO authenticated;
GRANT ALL ON public.calendar_feed TO service_role;
ALTER TABLE public.calendar_feed ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage own calendar feed" ON public.calendar_feed FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);