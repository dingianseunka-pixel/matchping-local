CREATE OR REPLACE FUNCTION public.audit_log_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'security_audit_log is append-only: % is not permitted', TG_OP;
END; $$;

REVOKE ALL ON FUNCTION public.audit_log_chain() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.audit_log_immutable() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.verify_audit_log() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_audit_log() TO authenticated;