DO $role_check$
DECLARE
  runtime_role record;
BEGIN
  SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls
  INTO runtime_role
  FROM pg_roles
  WHERE rolname = 'admin_runtime';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Required Admin runtime role admin_runtime does not exist.';
  END IF;

  IF NOT runtime_role.rolcanlogin
    OR runtime_role.rolsuper
    OR runtime_role.rolcreatedb
    OR runtime_role.rolcreaterole
    OR runtime_role.rolreplication
    OR runtime_role.rolbypassrls THEN
    RAISE EXCEPTION 'Admin runtime role must be a non-elevated login role without BYPASSRLS.';
  END IF;
END
$role_check$;

GRANT SELECT ON TABLE public.admin_role_permissions TO admin_runtime;
GRANT SELECT ON TABLE public.admin_user_permissions TO admin_runtime;

DROP POLICY IF EXISTS admin_runtime_role_permissions_read ON public.admin_role_permissions;
CREATE POLICY admin_runtime_role_permissions_read ON public.admin_role_permissions
  FOR SELECT TO admin_runtime USING (true);

DROP POLICY IF EXISTS admin_runtime_user_permissions_read ON public.admin_user_permissions;
CREATE POLICY admin_runtime_user_permissions_read ON public.admin_user_permissions
  FOR SELECT TO admin_runtime USING (true);
