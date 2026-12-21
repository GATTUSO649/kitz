BEGIN;

CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_admin_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  marketplace_admin_user_id uuid NOT NULL REFERENCES marketplace.marketplace_admin_users(id) ON DELETE CASCADE,
  assigned_by_admin_user_id uuid REFERENCES marketplace.marketplace_admin_users(id) ON DELETE SET NULL,
  status varchar(24) NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_platform_admin_assignments_status_ck CHECK (status IN ('active','suspended','revoked'))
);
CREATE UNIQUE INDEX IF NOT EXISTS matrix_platform_admin_assignments_user_uq ON marketplace.matrix_platform_admin_assignments(marketplace_admin_user_id);

ALTER TABLE marketplace.matrix_platform_admin_assignments ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE runtime_role text;
BEGIN
  runtime_role := NULLIF(current_setting('application.markethub.runtime_role', true), '');
  IF runtime_role IS NULL AND to_regrole('markethub_runtime') IS NOT NULL THEN runtime_role := 'markethub_runtime'; END IF;
  IF runtime_role IS NOT NULL THEN
    EXECUTE format('GRANT USAGE ON SCHEMA marketplace TO %I', runtime_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE marketplace.matrix_platform_admin_assignments TO %I', runtime_role);
    EXECUTE format('DROP POLICY IF EXISTS matrix_runtime_all ON marketplace.matrix_platform_admin_assignments');
    EXECUTE format('CREATE POLICY matrix_runtime_all ON marketplace.matrix_platform_admin_assignments FOR ALL TO %I USING (true) WITH CHECK (true)', runtime_role);
  END IF;
END $$;

COMMIT;
