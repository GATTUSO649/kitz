DO $restore_admin_login_attempts_identity$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_runtime') THEN
    RAISE EXCEPTION 'admin_runtime role does not exist';
  END IF;
END
$restore_admin_login_attempts_identity$;

ALTER TABLE public.admin_login_attempts ALTER COLUMN id DROP IDENTITY IF EXISTS;

CREATE SEQUENCE IF NOT EXISTS public.admin_login_attempts_id_seq AS integer START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

ALTER TABLE public.admin_login_attempts ALTER COLUMN id SET DEFAULT nextval('public.admin_login_attempts_id_seq'::regclass);
ALTER SEQUENCE public.admin_login_attempts_id_seq OWNED BY public.admin_login_attempts.id;

SELECT setval(
  'public.admin_login_attempts_id_seq',
  COALESCE((SELECT MAX(id) FROM public.admin_login_attempts), 1),
  EXISTS (SELECT 1 FROM public.admin_login_attempts)
);

GRANT USAGE, SELECT ON SEQUENCE public.admin_login_attempts_id_seq TO admin_runtime;
