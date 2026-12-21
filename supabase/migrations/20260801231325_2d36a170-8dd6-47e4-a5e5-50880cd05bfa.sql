CREATE OR REPLACE FUNCTION public.verify_audit_log()
RETURNS TABLE (total bigint, broken_at bigint, ok boolean)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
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