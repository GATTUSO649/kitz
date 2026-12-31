CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_payment_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  version integer NOT NULL,
  environment varchar(16) NOT NULL,
  shortcode varchar(20) NOT NULL,
  till_number varchar(20),
  transaction_type varchar(40) NOT NULL,
  credentials_ciphertext text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES marketplace.matrix_platform_accounts(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_platform_payment_configs_version_ck CHECK (version > 0),
  CONSTRAINT matrix_platform_payment_configs_environment_ck CHECK (environment IN ('sandbox', 'production')),
  CONSTRAINT matrix_platform_payment_configs_transaction_ck CHECK (transaction_type IN ('CustomerPayBillOnline', 'CustomerBuyGoodsOnline'))
);
CREATE UNIQUE INDEX IF NOT EXISTS matrix_platform_payment_configs_business_version_uq
  ON marketplace.matrix_platform_payment_configs (business_id, version);
CREATE UNIQUE INDEX IF NOT EXISTS matrix_platform_payment_configs_business_id_uq
  ON marketplace.matrix_platform_payment_configs (business_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS matrix_platform_payment_configs_active_business_uq
  ON marketplace.matrix_platform_payment_configs (business_id) WHERE active;
CREATE INDEX IF NOT EXISTS matrix_platform_payment_configs_business_idx
  ON marketplace.matrix_platform_payment_configs (business_id, active, version DESC);

ALTER TABLE marketplace.matrix_platform_payments
  ADD COLUMN IF NOT EXISTS payment_config_id uuid;
CREATE INDEX IF NOT EXISTS matrix_platform_payments_config_idx
  ON marketplace.matrix_platform_payments (payment_config_id, created_at);

ALTER TABLE marketplace.matrix_platform_payments
  ADD CONSTRAINT matrix_platform_payments_business_config_fk
  FOREIGN KEY (business_id, payment_config_id)
  REFERENCES marketplace.matrix_platform_payment_configs (business_id, id)
  ON DELETE RESTRICT NOT VALID;
ALTER TABLE marketplace.matrix_platform_payments
  VALIDATE CONSTRAINT matrix_platform_payments_business_config_fk;

ALTER TABLE marketplace.matrix_platform_payment_configs ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA marketplace TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE marketplace.matrix_platform_payment_configs TO markethub_runtime;
CREATE POLICY matrix_runtime_all ON marketplace.matrix_platform_payment_configs
  FOR ALL TO markethub_runtime USING (true) WITH CHECK (true);