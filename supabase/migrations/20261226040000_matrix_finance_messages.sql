CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  category varchar(64) NOT NULL,
  description varchar(240) NOT NULL,
  amount_kes bigint NOT NULL,
  incurred_at timestamptz NOT NULL DEFAULT now(),
  receipt_reference varchar(120),
  created_by_account_id uuid REFERENCES marketplace.matrix_platform_accounts(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_platform_expenses_amount_ck CHECK (amount_kes > 0)
);
CREATE INDEX IF NOT EXISTS matrix_platform_expenses_business_date_idx ON marketplace.matrix_platform_expenses (business_id, incurred_at DESC);

CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  channel varchar(24) NOT NULL,
  recipient varchar(254) NOT NULL,
  message text NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'queued',
  provider_reference varchar(180),
  error_code varchar(64),
  attempts integer NOT NULL DEFAULT 0,
  sent_at timestamptz,
  created_by_account_id uuid REFERENCES marketplace.matrix_platform_accounts(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_platform_messages_channel_ck CHECK (channel IN ('sms','email','whatsapp')),
  CONSTRAINT matrix_platform_messages_status_ck CHECK (status IN ('queued','sending','sent','failed','uncertain')),
  CONSTRAINT matrix_platform_messages_attempts_ck CHECK (attempts >= 0)
);
CREATE INDEX IF NOT EXISTS matrix_platform_messages_business_status_idx ON marketplace.matrix_platform_messages (business_id, status, created_at DESC);

ALTER TABLE marketplace.matrix_platform_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_platform_messages ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA marketplace TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE marketplace.matrix_platform_expenses TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.matrix_platform_messages TO markethub_runtime;
CREATE POLICY matrix_runtime_all ON marketplace.matrix_platform_expenses FOR ALL TO markethub_runtime USING (true) WITH CHECK (true);
CREATE POLICY matrix_runtime_all ON marketplace.matrix_platform_messages FOR ALL TO markethub_runtime USING (true) WITH CHECK (true);
