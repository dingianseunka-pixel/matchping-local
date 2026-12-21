-- Each assertion raises division-by-zero if the access boundary regresses.
SELECT
  1 / CASE WHEN NOT has_table_privilege('anon', 'public.instagram_handle_cache', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    AND NOT has_any_column_privilege('anon', 'public.instagram_handle_cache', 'SELECT,INSERT,UPDATE,REFERENCES')
    THEN 1 ELSE 0 END AS anonymous_access_denied,
  1 / CASE WHEN NOT has_table_privilege('authenticated', 'public.instagram_handle_cache', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    AND NOT has_any_column_privilege('authenticated', 'public.instagram_handle_cache', 'SELECT,INSERT,UPDATE,REFERENCES')
    THEN 1 ELSE 0 END AS signed_in_direct_access_denied,
  1 / CASE WHEN has_table_privilege('service_role', 'public.instagram_handle_cache', 'SELECT')
    AND has_table_privilege('service_role', 'public.instagram_handle_cache', 'INSERT')
    AND has_table_privilege('service_role', 'public.instagram_handle_cache', 'UPDATE')
    THEN 1 ELSE 0 END AS resolver_access_preserved,
  1 / CASE WHEN (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.instagram_handle_cache'::regclass)
    AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'instagram_handle_cache')
    THEN 1 ELSE 0 END AS row_protection_default_deny;