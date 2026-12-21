CREATE TABLE public.security_audit_log (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  seq bigserial NOT NULL UNIQUE,
  event_type text NOT NULL,
  success boolean NOT NULL DEFAULT true,
  user_id uuid,
  email text,
  ip_address text,
  user_agent text,
  path text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  prev_hash text,
  entry_hash text NOT NULL DEFAULT '',
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

GRANT SELECT ON public.security_audit_log TO authenticated;
GRANT SELECT, INSERT ON public.security_audit_log TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.security_audit_log_seq_seq TO service_role;

ALTER TABLE public.security_audit_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Signed-in users can read the audit log"
  ON public.security_audit_log FOR SELECT TO authenticated USING (true);

CREATE OR REPLACE FUNCTION public.audit_log_chain()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE prev text;
BEGIN
  SELECT entry_hash INTO prev FROM public.security_audit_log ORDER BY seq DESC LIMIT 1;
  NEW.prev_hash := prev;
  NEW.created_at := now();
  NEW.entry_hash := encode(sha256(convert_to(
    coalesce(prev,'genesis') || '|' || NEW.id::text || '|' || NEW.event_type || '|' ||
    NEW.success::text || '|' || coalesce(NEW.user_id::text,'') || '|' || coalesce(NEW.email,'') || '|' ||
    coalesce(NEW.ip_address,'') || '|' || coalesce(NEW.user_agent,'') || '|' || coalesce(NEW.path,'') || '|' ||
    NEW.details::text || '|' || NEW.created_at::text, 'UTF8')), 'hex');
  RETURN NEW;
END; $$;

CREATE TRIGGER security_audit_log_chain
  BEFORE INSERT ON public.security_audit_log
  FOR EACH ROW EXECUTE FUNCTION public.audit_log_chain();

CREATE OR REPLACE FUNCTION public.audit_log_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'security_audit_log is append-only: % is not permitted', TG_OP;
END; $$;

CREATE TRIGGER security_audit_log_no_update
  BEFORE UPDATE OR DELETE ON public.security_audit_log
  FOR EACH ROW EXECUTE FUNCTION public.audit_log_immutable();

CREATE OR REPLACE FUNCTION public.verify_audit_log()
RETURNS TABLE (total bigint, broken_at bigint, ok boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE r record; prev text; calc text; bad bigint; cnt bigint := 0;
BEGIN
  prev := NULL;
  FOR r IN SELECT * FROM public.security_audit_log ORDER BY seq ASC LOOP
    cnt := cnt + 1;
    calc := encode(sha256(convert_to(
      coalesce(prev,'genesis') || '|' || r.id::text || '|' || r.event_type || '|' ||
      r.success::text || '|' || coalesce(r.user_id::text,'') || '|' || coalesce(r.email,'') || '|' ||
      coalesce(r.ip_address,'') || '|' || coalesce(r.user_agent,'') || '|' || coalesce(r.path,'') || '|' ||
      r.details::text || '|' || r.created_at::text, 'UTF8')), 'hex');
    IF calc <> r.entry_hash AND bad IS NULL THEN bad := r.seq; END IF;
    prev := r.entry_hash;
  END LOOP;
  RETURN QUERY SELECT cnt, bad, bad IS NULL;
END; $$;

GRANT EXECUTE ON FUNCTION public.verify_audit_log() TO authenticated;