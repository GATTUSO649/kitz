DO $restore_operations_identity_bridge$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_runtime') THEN
    RAISE EXCEPTION 'admin_runtime role does not exist';
  END IF;
END
$restore_operations_identity_bridge$;

ALTER TABLE public.operations_users ALTER COLUMN id DROP IDENTITY IF EXISTS;
ALTER TABLE public.operations_sessions ALTER COLUMN id DROP IDENTITY IF EXISTS;
ALTER TABLE public.operations_audit_events ALTER COLUMN id DROP IDENTITY IF EXISTS;

CREATE SEQUENCE IF NOT EXISTS public.operations_users_id_seq AS integer START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;
CREATE SEQUENCE IF NOT EXISTS public.operations_sessions_id_seq AS integer START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;
CREATE SEQUENCE IF NOT EXISTS public.operations_audit_events_id_seq AS integer START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

ALTER TABLE public.operations_users ALTER COLUMN id SET DEFAULT nextval('public.operations_users_id_seq'::regclass);
ALTER TABLE public.operations_sessions ALTER COLUMN id SET DEFAULT nextval('public.operations_sessions_id_seq'::regclass);
ALTER TABLE public.operations_audit_events ALTER COLUMN id SET DEFAULT nextval('public.operations_audit_events_id_seq'::regclass);

ALTER SEQUENCE public.operations_users_id_seq OWNED BY public.operations_users.id;
ALTER SEQUENCE public.operations_sessions_id_seq OWNED BY public.operations_sessions.id;
ALTER SEQUENCE public.operations_audit_events_id_seq OWNED BY public.operations_audit_events.id;

SELECT setval('public.operations_users_id_seq', COALESCE((SELECT MAX(id) FROM public.operations_users), 1), EXISTS (SELECT 1 FROM public.operations_users));
SELECT setval('public.operations_sessions_id_seq', COALESCE((SELECT MAX(id) FROM public.operations_sessions), 1), EXISTS (SELECT 1 FROM public.operations_sessions));
SELECT setval('public.operations_audit_events_id_seq', COALESCE((SELECT MAX(id) FROM public.operations_audit_events), 1), EXISTS (SELECT 1 FROM public.operations_audit_events));

ALTER TABLE public.operations_users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE public.operations_users ADD COLUMN IF NOT EXISTS admin_user_id integer;
ALTER TABLE public.operations_sessions ADD COLUMN IF NOT EXISTS admin_user_id integer;
ALTER TABLE public.operations_sessions ADD COLUMN IF NOT EXISTS admin_session_id integer;

DO $operations_users_admin_user_fk$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'operations_users_admin_user_id_fkey' AND conrelid = 'public.operations_users'::regclass) THEN
    ALTER TABLE public.operations_users ADD CONSTRAINT operations_users_admin_user_id_fkey FOREIGN KEY (admin_user_id) REFERENCES public.admin_users(id) ON DELETE CASCADE;
  END IF;
END
$operations_users_admin_user_fk$;

DO $operations_sessions_admin_user_fk$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'operations_sessions_admin_user_id_fkey' AND conrelid = 'public.operations_sessions'::regclass) THEN
    ALTER TABLE public.operations_sessions ADD CONSTRAINT operations_sessions_admin_user_id_fkey FOREIGN KEY (admin_user_id) REFERENCES public.admin_users(id) ON DELETE CASCADE;
  END IF;
END
$operations_sessions_admin_user_fk$;

DO $operations_sessions_admin_session_fk$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'operations_sessions_admin_session_id_fkey' AND conrelid = 'public.operations_sessions'::regclass) THEN
    ALTER TABLE public.operations_sessions ADD CONSTRAINT operations_sessions_admin_session_id_fkey FOREIGN KEY (admin_session_id) REFERENCES public.admin_sessions(id) ON DELETE CASCADE;
  END IF;
END
$operations_sessions_admin_session_fk$;

CREATE UNIQUE INDEX IF NOT EXISTS operations_users_admin_user_id_key ON public.operations_users (admin_user_id);
CREATE INDEX IF NOT EXISTS operations_sessions_admin_expiry_idx ON public.operations_sessions (admin_user_id, expires_at);

ALTER TABLE public.operations_users DROP CONSTRAINT IF EXISTS operations_users_role_check;
ALTER TABLE public.operations_users ADD CONSTRAINT operations_users_role_check CHECK (role IN ('super_admin', 'chief_security_operator', 'security_analyst', 'it_support', 'database_admin', 'infrastructure_admin', 'viewer'));

ALTER TABLE public.operations_sessions DROP CONSTRAINT IF EXISTS operations_sessions_identity_check;
ALTER TABLE public.operations_sessions ADD CONSTRAINT operations_sessions_identity_check CHECK (
  operations_user_id IS NOT NULL
  AND ((admin_user_id IS NULL AND admin_session_id IS NULL) OR (admin_user_id IS NOT NULL AND admin_session_id IS NOT NULL))
);

GRANT USAGE, SELECT ON SEQUENCE
  public.operations_users_id_seq,
  public.operations_sessions_id_seq,
  public.operations_audit_events_id_seq
TO admin_runtime;
