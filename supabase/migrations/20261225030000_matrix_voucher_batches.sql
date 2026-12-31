CREATE UNIQUE INDEX IF NOT EXISTS matrix_platform_packages_business_id_uq
  ON marketplace.matrix_platform_hotspot_packages (business_id, id);

CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_voucher_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE RESTRICT,
  package_id uuid NOT NULL,
  created_by uuid REFERENCES marketplace.matrix_platform_accounts(id) ON DELETE SET NULL,
  batch_reference varchar(48) NOT NULL,
  quantity integer NOT NULL,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_platform_voucher_batches_business_id_uq UNIQUE (business_id, id),
  CONSTRAINT matrix_platform_voucher_batches_reference_uq UNIQUE (business_id, batch_reference),
  CONSTRAINT matrix_platform_voucher_batches_package_fk FOREIGN KEY (business_id, package_id)
    REFERENCES marketplace.matrix_platform_hotspot_packages (business_id, id) ON DELETE RESTRICT,
  CONSTRAINT matrix_platform_voucher_batches_quantity_ck CHECK (quantity BETWEEN 1 AND 500)
);
CREATE INDEX IF NOT EXISTS matrix_platform_voucher_batches_business_idx
  ON marketplace.matrix_platform_voucher_batches (business_id, created_at DESC);

ALTER TABLE marketplace.matrix_platform_vouchers
  ADD COLUMN IF NOT EXISTS batch_id uuid;
ALTER TABLE marketplace.matrix_platform_vouchers
  ADD CONSTRAINT matrix_platform_vouchers_business_batch_fk
  FOREIGN KEY (business_id, batch_id)
  REFERENCES marketplace.matrix_platform_voucher_batches (business_id, id)
  ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS matrix_platform_vouchers_batch_idx
  ON marketplace.matrix_platform_vouchers (business_id, batch_id, created_at);

ALTER TABLE marketplace.matrix_platform_voucher_batches ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA marketplace TO markethub_runtime;
GRANT SELECT, INSERT ON TABLE marketplace.matrix_platform_voucher_batches TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.matrix_platform_vouchers TO markethub_runtime;
CREATE POLICY matrix_runtime_all ON marketplace.matrix_platform_voucher_batches
  FOR ALL TO markethub_runtime USING (true) WITH CHECK (true);