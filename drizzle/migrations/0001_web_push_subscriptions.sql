CREATE TABLE public.web_push_subscriptions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, endpoint text NOT NULL, subscription_enc text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(user_id, endpoint));
CREATE INDEX web_push_subscriptions_user_idx ON public.web_push_subscriptions(user_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.web_push_subscriptions TO authenticated;
GRANT ALL ON public.web_push_subscriptions TO service_role;
ALTER TABLE public.web_push_subscriptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own push devices" ON public.web_push_subscriptions FOR ALL TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));
CREATE TABLE public.web_push_deliveries (subscription_id uuid NOT NULL REFERENCES public.web_push_subscriptions(id) ON DELETE CASCADE, reminder_key text NOT NULL, sent_at timestamptz, claimed_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(subscription_id, reminder_key));
GRANT ALL ON public.web_push_deliveries TO service_role;
ALTER TABLE public.web_push_deliveries ENABLE ROW LEVEL SECURITY;