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

GRANT UPDATE (status, suspended_at, suspended_reason)
  ON TABLE public.admin_users TO admin_runtime;
GRANT DELETE ON TABLE public.admin_sessions TO admin_runtime;
GRANT SELECT (id, email, admin_user_id, disabled_at)
  ON TABLE public.operations_users TO admin_runtime;
GRANT INSERT (email, password_hash, admin_user_id, full_name, role)
  ON TABLE public.operations_users TO admin_runtime;
GRANT UPDATE (password_hash, admin_user_id, full_name, role)
  ON TABLE public.operations_users TO admin_runtime;
GRANT SELECT (operations_user_id, admin_session_id)
  ON TABLE public.operations_sessions TO admin_runtime;
GRANT INSERT (operations_user_id, admin_user_id, admin_session_id, token_hash, expires_at, created_at)
  ON TABLE public.operations_sessions TO admin_runtime;
GRANT DELETE ON TABLE public.operations_sessions TO admin_runtime;
GRANT INSERT (actor_admin_user_id, actor_type, action, target_type, target_id, details)
  ON TABLE public.operations_audit_events TO admin_runtime;
GRANT USAGE ON SEQUENCE
  public.operations_users_id_seq,
  public.operations_sessions_id_seq,
  public.operations_audit_events_id_seq
TO admin_runtime;

DROP POLICY IF EXISTS admin_runtime_session_delete ON public.admin_sessions;
CREATE POLICY admin_runtime_session_delete ON public.admin_sessions
  FOR DELETE TO admin_runtime USING (true);
CREATE POLICY admin_runtime_operations_users_read ON public.operations_users
  FOR SELECT TO admin_runtime USING (true);
CREATE POLICY admin_runtime_operations_users_insert ON public.operations_users
  FOR INSERT TO admin_runtime WITH CHECK (true);
CREATE POLICY admin_runtime_operations_users_update ON public.operations_users
  FOR UPDATE TO admin_runtime USING (true) WITH CHECK (true);
CREATE POLICY admin_runtime_operations_sessions_insert ON public.operations_sessions
  FOR INSERT TO admin_runtime WITH CHECK (true);
CREATE POLICY admin_runtime_operations_sessions_delete ON public.operations_sessions
  FOR DELETE TO admin_runtime USING (true);
CREATE POLICY admin_runtime_operations_audit_insert ON public.operations_audit_events
  FOR INSERT TO admin_runtime WITH CHECK (true);