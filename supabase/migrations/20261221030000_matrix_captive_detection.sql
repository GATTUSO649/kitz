BEGIN;

CREATE TABLE IF NOT EXISTS marketplace.matrix_captive_portals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  logo_url text,
  background_url text,
  primary_color varchar(20) NOT NULL DEFAULT '#1769aa',
  welcome_message text,
  support_phone varchar(24),
  support_email varchar(254),
  external_login_url text,
  login_method varchar(40) NOT NULL DEFAULT 'hotspot_user',
  readiness_status varchar(40) NOT NULL DEFAULT 'not_configured',
  last_readiness_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_captive_portals_business_uq UNIQUE (business_id)
);

CREATE TABLE IF NOT EXISTS marketplace.matrix_customer_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES marketplace.matrix_platform_customers(id) ON DELETE CASCADE,
  mac_address varchar(32),
  ip_address varchar(64),
  device_name varchar(160),
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS matrix_customer_devices_business_idx ON marketplace.matrix_customer_devices(business_id, active, last_seen_at);

CREATE TABLE IF NOT EXISTS marketplace.matrix_access_activations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  router_id uuid NOT NULL REFERENCES marketplace.matrix_platform_routers(id) ON DELETE CASCADE,
  package_id uuid REFERENCES marketplace.matrix_platform_hotspot_packages(id) ON DELETE SET NULL,
  customer_id uuid REFERENCES marketplace.matrix_platform_customers(id) ON DELETE SET NULL,
  payment_id uuid REFERENCES marketplace.matrix_platform_payments(id) ON DELETE SET NULL,
  voucher_id uuid REFERENCES marketplace.matrix_platform_vouchers(id) ON DELETE SET NULL,
  device_id uuid REFERENCES marketplace.matrix_customer_devices(id) ON DELETE SET NULL,
  username varchar(160) NOT NULL,
  password_encrypted text,
  status varchar(32) NOT NULL DEFAULT 'pending',
  activation_type varchar(24) NOT NULL,
  activated_at timestamptz,
  expires_at timestamptz,
  provision_attempts integer NOT NULL DEFAULT 0,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_access_activations_status_ck CHECK (status IN ('pending','queued','provisioning','active','expired','failed','cancelled','revoked')),
  CONSTRAINT matrix_access_activations_type_ck CHECK (activation_type IN ('payment','voucher'))
);
CREATE UNIQUE INDEX IF NOT EXISTS matrix_access_activation_payment_uq ON marketplace.matrix_access_activations(payment_id) WHERE payment_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS matrix_access_activation_voucher_uq ON marketplace.matrix_access_activations(voucher_id) WHERE voucher_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS matrix_access_activation_business_status_idx ON marketplace.matrix_access_activations(business_id, status, expires_at);

CREATE TABLE IF NOT EXISTS marketplace.matrix_detection_scans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  router_id uuid NOT NULL REFERENCES marketplace.matrix_platform_routers(id) ON DELETE CASCADE,
  scan_type varchar(32) NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'queued',
  overall_status varchar(40),
  compatibility_status varchar(40),
  internet_status varchar(40),
  hotspot_status varchar(40),
  network_status varchar(40),
  started_at timestamptz,
  completed_at timestamptz,
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  findings jsonb NOT NULL DEFAULT '[]'::jsonb,
  recommendations jsonb NOT NULL DEFAULT '[]'::jsonb,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_detection_scans_type_ck CHECK (scan_type IN ('router','hotspot','internet','network','compatibility','full')),
  CONSTRAINT matrix_detection_scans_status_ck CHECK (status IN ('queued','running','completed','failed','cancelled'))
);
CREATE INDEX IF NOT EXISTS matrix_detection_scans_router_idx ON marketplace.matrix_detection_scans(router_id, created_at);
CREATE INDEX IF NOT EXISTS matrix_detection_scans_business_idx ON marketplace.matrix_detection_scans(business_id, created_at);

CREATE TABLE IF NOT EXISTS marketplace.matrix_detection_findings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scan_id uuid NOT NULL REFERENCES marketplace.matrix_detection_scans(id) ON DELETE CASCADE,
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  router_id uuid NOT NULL REFERENCES marketplace.matrix_platform_routers(id) ON DELETE CASCADE,
  detector varchar(32) NOT NULL,
  finding_code varchar(80) NOT NULL,
  severity varchar(16) NOT NULL DEFAULT 'warning',
  title varchar(160) NOT NULL,
  description text NOT NULL,
  affected_component varchar(160),
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  recommended_action text,
  manual_intervention boolean NOT NULL DEFAULT false,
  acknowledged_at timestamptz,
  acknowledged_by uuid REFERENCES marketplace.matrix_platform_accounts(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS matrix_detection_findings_router_idx ON marketplace.matrix_detection_findings(router_id, severity, created_at);

CREATE TABLE IF NOT EXISTS marketplace.matrix_router_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  router_id uuid NOT NULL REFERENCES marketplace.matrix_platform_routers(id) ON DELETE CASCADE,
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  snapshot_type varchar(32) NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  collected_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS matrix_router_snapshots_router_idx ON marketplace.matrix_router_snapshots(router_id, snapshot_type, collected_at);

ALTER TABLE marketplace.matrix_platform_hotspot_sessions ADD COLUMN IF NOT EXISTS activation_id uuid REFERENCES marketplace.matrix_access_activations(id) ON DELETE SET NULL;
ALTER TABLE marketplace.matrix_platform_hotspot_sessions ADD COLUMN IF NOT EXISTS mac_address varchar(32);
ALTER TABLE marketplace.matrix_platform_payments ADD COLUMN IF NOT EXISTS provisioning_status varchar(32) NOT NULL DEFAULT 'not_required';
ALTER TABLE marketplace.matrix_platform_payments ADD COLUMN IF NOT EXISTS provisioning_error text;
ALTER TABLE marketplace.matrix_platform_vouchers ADD COLUMN IF NOT EXISTS redeemed_by_device_id uuid REFERENCES marketplace.matrix_customer_devices(id) ON DELETE SET NULL;

ALTER TABLE marketplace.matrix_captive_portals ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_customer_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_access_activations ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_detection_scans ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_detection_findings ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_router_snapshots ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE runtime_role text;
DECLARE matrix_relation text;
BEGIN
  runtime_role := NULLIF(current_setting('application.markethub.runtime_role', true), '');
  IF runtime_role IS NULL AND to_regrole('markethub_runtime') IS NOT NULL THEN runtime_role := 'markethub_runtime'; END IF;
  IF runtime_role IS NOT NULL THEN
    EXECUTE format('GRANT USAGE ON SCHEMA marketplace TO %I', runtime_role);
    FOR matrix_relation IN
      SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='marketplace' AND c.relkind IN ('r','p') AND c.relname LIKE 'matrix_%'
    LOOP
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE marketplace.%I TO %I', matrix_relation, runtime_role);
      EXECUTE format('DROP POLICY IF EXISTS matrix_runtime_all ON marketplace.%I', matrix_relation);
      EXECUTE format('CREATE POLICY matrix_runtime_all ON marketplace.%I FOR ALL TO %I USING (true) WITH CHECK (true)', matrix_relation, runtime_role);
    END LOOP;
  END IF;
END $$;

COMMIT;
