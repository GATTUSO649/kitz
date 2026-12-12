ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS marketing_consent_at timestamptz;

DO $role_check$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_runtime') THEN
    RAISE EXCEPTION 'admin_runtime role does not exist';
  END IF;
END
$role_check$;

GRANT USAGE ON SCHEMA public TO admin_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.operations_users,
  public.operations_sessions,
  public.operations_audit_events,
  public.operations_incidents,
  public.operations_incident_events
TO admin_runtime;
GRANT USAGE, SELECT ON SEQUENCE
  public.operations_users_id_seq,
  public.operations_sessions_id_seq,
  public.operations_audit_events_id_seq,
  public.operations_incidents_id_seq,
  public.operations_incident_events_id_seq
TO admin_runtime;

DROP POLICY IF EXISTS operations_users_admin_runtime ON public.operations_users;
CREATE POLICY operations_users_admin_runtime ON public.operations_users
  FOR ALL TO admin_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS operations_sessions_admin_runtime ON public.operations_sessions;
CREATE POLICY operations_sessions_admin_runtime ON public.operations_sessions
  FOR ALL TO admin_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS operations_audit_events_admin_runtime ON public.operations_audit_events;
CREATE POLICY operations_audit_events_admin_runtime ON public.operations_audit_events
  FOR ALL TO admin_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS operations_incidents_admin_runtime ON public.operations_incidents;
CREATE POLICY operations_incidents_admin_runtime ON public.operations_incidents
  FOR ALL TO admin_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS operations_incident_events_admin_runtime ON public.operations_incident_events;
CREATE POLICY operations_incident_events_admin_runtime ON public.operations_incident_events
  FOR ALL TO admin_runtime USING (true) WITH CHECK (true);
