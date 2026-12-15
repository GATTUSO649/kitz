DO $restore_admin_identity_sequences$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_runtime') THEN
    RAISE EXCEPTION 'admin_runtime role does not exist';
  END IF;
END
$restore_admin_identity_sequences$;

ALTER TABLE public.admin_users ALTER COLUMN id DROP IDENTITY IF EXISTS;
ALTER TABLE public.admin_invitations ALTER COLUMN id DROP IDENTITY IF EXISTS;
ALTER TABLE public.admin_audit_logs ALTER COLUMN id DROP IDENTITY IF EXISTS;
ALTER TABLE public.admin_sessions ALTER COLUMN id DROP IDENTITY IF EXISTS;

CREATE SEQUENCE IF NOT EXISTS public.admin_users_id_seq AS integer START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;
CREATE SEQUENCE IF NOT EXISTS public.admin_invitations_id_seq AS integer START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;
CREATE SEQUENCE IF NOT EXISTS public.admin_audit_logs_id_seq AS integer START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;
CREATE SEQUENCE IF NOT EXISTS public.admin_sessions_id_seq AS integer START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

ALTER TABLE public.admin_users ALTER COLUMN id SET DEFAULT nextval('public.admin_users_id_seq'::regclass);
ALTER TABLE public.admin_invitations ALTER COLUMN id SET DEFAULT nextval('public.admin_invitations_id_seq'::regclass);
ALTER TABLE public.admin_audit_logs ALTER COLUMN id SET DEFAULT nextval('public.admin_audit_logs_id_seq'::regclass);
ALTER TABLE public.admin_sessions ALTER COLUMN id SET DEFAULT nextval('public.admin_sessions_id_seq'::regclass);

ALTER SEQUENCE public.admin_users_id_seq OWNED BY public.admin_users.id;
ALTER SEQUENCE public.admin_invitations_id_seq OWNED BY public.admin_invitations.id;
ALTER SEQUENCE public.admin_audit_logs_id_seq OWNED BY public.admin_audit_logs.id;
ALTER SEQUENCE public.admin_sessions_id_seq OWNED BY public.admin_sessions.id;

SELECT setval('public.admin_users_id_seq', COALESCE((SELECT MAX(id) FROM public.admin_users), 1), EXISTS (SELECT 1 FROM public.admin_users));
SELECT setval('public.admin_invitations_id_seq', COALESCE((SELECT MAX(id) FROM public.admin_invitations), 1), EXISTS (SELECT 1 FROM public.admin_invitations));
SELECT setval('public.admin_audit_logs_id_seq', COALESCE((SELECT MAX(id) FROM public.admin_audit_logs), 1), EXISTS (SELECT 1 FROM public.admin_audit_logs));
SELECT setval('public.admin_sessions_id_seq', COALESCE((SELECT MAX(id) FROM public.admin_sessions), 1), EXISTS (SELECT 1 FROM public.admin_sessions));

GRANT USAGE, SELECT ON SEQUENCE
  public.admin_users_id_seq,
  public.admin_invitations_id_seq,
  public.admin_audit_logs_id_seq,
  public.admin_sessions_id_seq
TO admin_runtime;
