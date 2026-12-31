CREATE UNIQUE INDEX IF NOT EXISTS matrix_platform_payments_business_id_uq
  ON marketplace.matrix_platform_payments (business_id, id);

CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE RESTRICT,
  payment_id uuid NOT NULL,
  customer_id uuid REFERENCES marketplace.matrix_platform_customers(id) ON DELETE SET NULL,
  invoice_reference varchar(48) NOT NULL,
  customer_phone varchar(24) NOT NULL,
  currency varchar(3) NOT NULL DEFAULT 'KES',
  subtotal_kes bigint NOT NULL,
  tax_kes bigint NOT NULL DEFAULT 0,
  total_kes bigint NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'paid',
  snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  issued_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_platform_invoices_payment_uq UNIQUE (payment_id),
  CONSTRAINT matrix_platform_invoices_business_reference_uq UNIQUE (business_id, invoice_reference),
  CONSTRAINT matrix_platform_invoices_business_id_uq UNIQUE (business_id, id),
  CONSTRAINT matrix_platform_invoices_business_payment_fk FOREIGN KEY (business_id, payment_id)
    REFERENCES marketplace.matrix_platform_payments (business_id, id) ON DELETE RESTRICT,
  CONSTRAINT matrix_platform_invoices_currency_ck CHECK (currency = 'KES'),
  CONSTRAINT matrix_platform_invoices_amount_ck CHECK (subtotal_kes >= 0 AND tax_kes >= 0 AND total_kes = subtotal_kes + tax_kes),
  CONSTRAINT matrix_platform_invoices_status_ck CHECK (status IN ('paid', 'issued', 'void'))
);
CREATE INDEX IF NOT EXISTS matrix_platform_invoices_business_date_idx
  ON marketplace.matrix_platform_invoices (business_id, issued_at DESC);

CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_ledger_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE RESTRICT,
  invoice_id uuid NOT NULL,
  payment_id uuid NOT NULL,
  entry_type varchar(24) NOT NULL,
  amount_kes bigint NOT NULL,
  currency varchar(3) NOT NULL DEFAULT 'KES',
  idempotency_key varchar(160) NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_platform_ledger_entries_business_invoice_fk FOREIGN KEY (business_id, invoice_id)
    REFERENCES marketplace.matrix_platform_invoices (business_id, id) ON DELETE RESTRICT,
  CONSTRAINT matrix_platform_ledger_entries_business_payment_fk FOREIGN KEY (business_id, payment_id)
    REFERENCES marketplace.matrix_platform_payments (business_id, id) ON DELETE RESTRICT,
  CONSTRAINT matrix_platform_ledger_entries_business_idempotency_uq UNIQUE (business_id, idempotency_key),
  CONSTRAINT matrix_platform_ledger_entries_type_ck CHECK (entry_type IN ('internet_payment', 'refund', 'adjustment')),
  CONSTRAINT matrix_platform_ledger_entries_amount_ck CHECK (amount_kes <> 0 AND currency = 'KES')
);
CREATE INDEX IF NOT EXISTS matrix_platform_ledger_entries_business_date_idx
  ON marketplace.matrix_platform_ledger_entries (business_id, created_at DESC);

ALTER TABLE marketplace.matrix_platform_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_platform_ledger_entries ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA marketplace TO markethub_runtime;
GRANT SELECT, INSERT ON TABLE marketplace.matrix_platform_invoices TO markethub_runtime;
GRANT SELECT, INSERT ON TABLE marketplace.matrix_platform_ledger_entries TO markethub_runtime;
CREATE POLICY matrix_runtime_all ON marketplace.matrix_platform_invoices
  FOR ALL TO markethub_runtime USING (true) WITH CHECK (true);
CREATE POLICY matrix_runtime_all ON marketplace.matrix_platform_ledger_entries
  FOR ALL TO markethub_runtime USING (true) WITH CHECK (true);