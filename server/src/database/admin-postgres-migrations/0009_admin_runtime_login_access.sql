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

GRANT SELECT ON TABLE public.admin_users TO admin_runtime;
GRANT UPDATE (last_login_at) ON TABLE public.admin_users TO admin_runtime;
GRANT SELECT ON TABLE public.admin_invitations TO admin_runtime;
GRANT UPDATE (token_hash, expires_at) ON TABLE public.admin_invitations TO admin_runtime;
GRANT SELECT ON TABLE public.admin_sessions TO admin_runtime;
GRANT INSERT (identity, admin_user_id, success, failure_code, request_id, ip_hash, created_at)
  ON TABLE public.admin_login_attempts TO admin_runtime;
GRANT INSERT (admin_user_id, token_hash, expires_at, created_at)
  ON TABLE public.admin_sessions TO admin_runtime;
GRANT UPDATE (webauthn_verified_at) ON TABLE public.admin_sessions TO admin_runtime;
GRANT INSERT (admin_user_id, action, target_type, target_id, created_at)
  ON TABLE public.admin_audit_logs TO admin_runtime;
GRANT SELECT ON TABLE public.admin_biometric_credentials TO admin_runtime;
GRANT INSERT (admin_user_id, credential_id, public_key, sign_count, transports, device_type, backed_up, label)
  ON TABLE public.admin_biometric_credentials TO admin_runtime;
GRANT UPDATE (sign_count, last_used_at, label, revoked_at)
  ON TABLE public.admin_biometric_credentials TO admin_runtime;
GRANT SELECT, DELETE ON TABLE public.admin_biometric_challenges TO admin_runtime;
GRANT INSERT (admin_user_id, admin_session_id, challenge, purpose, expires_at, created_at)
  ON TABLE public.admin_biometric_challenges TO admin_runtime;
GRANT UPDATE (consumed_at) ON TABLE public.admin_biometric_challenges TO admin_runtime;
GRANT SELECT ON TABLE public.admin_biometric_events TO admin_runtime;
GRANT INSERT (admin_user_id, admin_session_id, event_type, succeeded, failure_code, source_hash, created_at)
  ON TABLE public.admin_biometric_events TO admin_runtime;
GRANT USAGE ON SEQUENCE
  public.admin_login_attempts_id_seq,
  public.admin_sessions_id_seq,
  public.admin_audit_logs_id_seq,
  public.admin_biometric_credentials_id_seq,
  public.admin_biometric_challenges_id_seq,
  public.admin_biometric_events_id_seq
TO admin_runtime;

ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_login_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_biometric_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_biometric_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_biometric_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS admin_runtime_login_read ON public.admin_users;
DROP POLICY IF EXISTS admin_runtime_login_update ON public.admin_users;
DROP POLICY IF EXISTS admin_runtime_invitation_read ON public.admin_invitations;
DROP POLICY IF EXISTS admin_runtime_invitation_update ON public.admin_invitations;
DROP POLICY IF EXISTS admin_runtime_login_attempt_insert ON public.admin_login_attempts;
DROP POLICY IF EXISTS admin_runtime_session_insert ON public.admin_sessions;
DROP POLICY IF EXISTS admin_runtime_session_read ON public.admin_sessions;
DROP POLICY IF EXISTS admin_runtime_session_update ON public.admin_sessions;
DROP POLICY IF EXISTS admin_runtime_audit_insert ON public.admin_audit_logs;
DROP POLICY IF EXISTS admin_runtime_biometric_credentials_read ON public.admin_biometric_credentials;
DROP POLICY IF EXISTS admin_runtime_biometric_credentials_insert ON public.admin_biometric_credentials;
DROP POLICY IF EXISTS admin_runtime_biometric_credentials_update ON public.admin_biometric_credentials;
DROP POLICY IF EXISTS admin_runtime_biometric_challenges_read ON public.admin_biometric_challenges;
DROP POLICY IF EXISTS admin_runtime_biometric_challenges_insert ON public.admin_biometric_challenges;
DROP POLICY IF EXISTS admin_runtime_biometric_challenges_update ON public.admin_biometric_challenges;
DROP POLICY IF EXISTS admin_runtime_biometric_challenges_delete ON public.admin_biometric_challenges;
DROP POLICY IF EXISTS admin_runtime_biometric_events_read ON public.admin_biometric_events;
DROP POLICY IF EXISTS admin_runtime_biometric_events_insert ON public.admin_biometric_events;

CREATE POLICY admin_runtime_login_read ON public.admin_users
  FOR SELECT TO admin_runtime USING (true);
CREATE POLICY admin_runtime_login_update ON public.admin_users
  FOR UPDATE TO admin_runtime USING (true) WITH CHECK (true);
CREATE POLICY admin_runtime_invitation_read ON public.admin_invitations
  FOR SELECT TO admin_runtime USING (true);
CREATE POLICY admin_runtime_invitation_update ON public.admin_invitations
  FOR UPDATE TO admin_runtime USING (true) WITH CHECK (true);
CREATE POLICY admin_runtime_login_attempt_insert ON public.admin_login_attempts
  FOR INSERT TO admin_runtime WITH CHECK (true);
CREATE POLICY admin_runtime_session_insert ON public.admin_sessions
  FOR INSERT TO admin_runtime WITH CHECK (true);
CREATE POLICY admin_runtime_session_read ON public.admin_sessions
  FOR SELECT TO admin_runtime USING (true);
CREATE POLICY admin_runtime_session_update ON public.admin_sessions
  FOR UPDATE TO admin_runtime USING (true) WITH CHECK (true);
CREATE POLICY admin_runtime_audit_insert ON public.admin_audit_logs
  FOR INSERT TO admin_runtime WITH CHECK (true);
CREATE POLICY admin_runtime_biometric_credentials_read ON public.admin_biometric_credentials
  FOR SELECT TO admin_runtime USING (true);
CREATE POLICY admin_runtime_biometric_credentials_insert ON public.admin_biometric_credentials
  FOR INSERT TO admin_runtime WITH CHECK (true);
CREATE POLICY admin_runtime_biometric_credentials_update ON public.admin_biometric_credentials
  FOR UPDATE TO admin_runtime USING (true) WITH CHECK (true);
CREATE POLICY admin_runtime_biometric_challenges_read ON public.admin_biometric_challenges
  FOR SELECT TO admin_runtime USING (true);
CREATE POLICY admin_runtime_biometric_challenges_insert ON public.admin_biometric_challenges
  FOR INSERT TO admin_runtime WITH CHECK (true);
CREATE POLICY admin_runtime_biometric_challenges_update ON public.admin_biometric_challenges
  FOR UPDATE TO admin_runtime USING (true) WITH CHECK (true);
CREATE POLICY admin_runtime_biometric_challenges_delete ON public.admin_biometric_challenges
  FOR DELETE TO admin_runtime USING (true);
CREATE POLICY admin_runtime_biometric_events_read ON public.admin_biometric_events
  FOR SELECT TO admin_runtime USING (true);
CREATE POLICY admin_runtime_biometric_events_insert ON public.admin_biometric_events
  FOR INSERT TO admin_runtime WITH CHECK (true);