CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  name varchar(160) NOT NULL,
  phone varchar(24) NOT NULL,
  email varchar(254),
  location varchar(240),
  source varchar(40) NOT NULL DEFAULT 'manual',
  stage varchar(24) NOT NULL DEFAULT 'new',
  estimated_value_kes bigint NOT NULL DEFAULT 0,
  notes text,
  assigned_account_id uuid REFERENCES marketplace.matrix_platform_accounts(id) ON DELETE SET NULL,
  created_by_account_id uuid REFERENCES marketplace.matrix_platform_accounts(id) ON DELETE SET NULL,
  converted_customer_id uuid REFERENCES marketplace.matrix_platform_customers(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_platform_leads_stage_ck CHECK (stage IN ('new','contacted','qualified','survey','converted','lost')),
  CONSTRAINT matrix_platform_leads_source_ck CHECK (source IN ('manual','website','referral','campaign','walk_in','import')),
  CONSTRAINT matrix_platform_leads_value_ck CHECK (estimated_value_kes >= 0)
);
CREATE INDEX IF NOT EXISTS matrix_platform_leads_business_stage_idx ON marketplace.matrix_platform_leads (business_id, stage, updated_at DESC);
CREATE INDEX IF NOT EXISTS matrix_platform_leads_business_phone_idx ON marketplace.matrix_platform_leads (business_id, phone);

ALTER TABLE marketplace.matrix_platform_leads ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA marketplace TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE marketplace.matrix_platform_leads TO markethub_runtime;
CREATE POLICY matrix_runtime_all ON marketplace.matrix_platform_leads FOR ALL TO markethub_runtime USING (true) WITH CHECK (true);
