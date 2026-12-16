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

GRANT INSERT (email, password_hash, full_name, role, status)
  ON TABLE public.admin_users TO admin_runtime;
GRANT INSERT (invitation_id, admin_user_id, email, role, token_hash, expires_at, delivery_status)
  ON TABLE public.admin_invitations TO admin_runtime;
GRANT USAGE ON SEQUENCE
  public.admin_users_id_seq,
  public.admin_invitations_id_seq
TO admin_runtime;

DROP POLICY IF EXISTS admin_runtime_user_insert ON public.admin_users;
CREATE POLICY admin_runtime_user_insert ON public.admin_users
  FOR INSERT TO admin_runtime WITH CHECK (true);

DROP POLICY IF EXISTS admin_runtime_invitation_insert ON public.admin_invitations;
CREATE POLICY admin_runtime_invitation_insert ON public.admin_invitations
  FOR INSERT TO admin_runtime WITH CHECK (true);
