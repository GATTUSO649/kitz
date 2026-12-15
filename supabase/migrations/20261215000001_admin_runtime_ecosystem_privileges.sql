DO $role_check$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_runtime') THEN
    RAISE EXCEPTION 'admin_runtime role does not exist';
  END IF;
END
$role_check$;

GRANT USAGE ON SCHEMA public TO admin_runtime;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.admin_users,
  public.admin_invitations,
  public.admin_audit_logs,
  public.admin_sessions,
  public.admin_user_permissions,
  public.admin_role_permissions
TO admin_runtime;

GRANT SELECT ON TABLE public.admin_permissions TO admin_runtime;

GRANT USAGE, SELECT ON SEQUENCE
  public.admin_users_id_seq,
  public.admin_invitations_id_seq,
  public.admin_audit_logs_id_seq,
  public.admin_sessions_id_seq
TO admin_runtime;

DROP POLICY IF EXISTS admin_runtime_all ON public.admin_users;
CREATE POLICY admin_runtime_all ON public.admin_users
  FOR ALL TO admin_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS admin_runtime_all ON public.admin_invitations;
CREATE POLICY admin_runtime_all ON public.admin_invitations
  FOR ALL TO admin_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS admin_runtime_all ON public.admin_audit_logs;
CREATE POLICY admin_runtime_all ON public.admin_audit_logs
  FOR ALL TO admin_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS admin_runtime_all ON public.admin_sessions;
CREATE POLICY admin_runtime_all ON public.admin_sessions
  FOR ALL TO admin_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS admin_runtime_all ON public.admin_user_permissions;
CREATE POLICY admin_runtime_all ON public.admin_user_permissions
  FOR ALL TO admin_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS admin_runtime_all ON public.admin_role_permissions;
CREATE POLICY admin_runtime_all ON public.admin_role_permissions
  FOR ALL TO admin_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS admin_runtime_read ON public.admin_permissions;
CREATE POLICY admin_runtime_read ON public.admin_permissions
  FOR SELECT TO admin_runtime USING (true);
