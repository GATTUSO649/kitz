CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_referral_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES marketplace.matrix_platform_accounts(id) ON DELETE CASCADE,
  code varchar(32) NOT NULL,
  reward_kes bigint NOT NULL DEFAULT 0,
  status varchar(24) NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_platform_referral_codes_business_id_uq UNIQUE (business_id, id),
  CONSTRAINT matrix_platform_referral_codes_code_uq UNIQUE (code),
  CONSTRAINT matrix_platform_referral_codes_reward_ck CHECK (reward_kes >= 0),
  CONSTRAINT matrix_platform_referral_codes_status_ck CHECK (status IN ('active', 'disabled'))
);

CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_referrals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  referral_code_id uuid NOT NULL,
  referred_account_id uuid NOT NULL REFERENCES marketplace.matrix_platform_accounts(id) ON DELETE CASCADE,
  status varchar(24) NOT NULL DEFAULT 'pending',
  qualifying_event varchar(80),
  rewarded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_platform_referrals_business_id_uq UNIQUE (business_id, id),
  CONSTRAINT matrix_platform_referrals_business_code_fk FOREIGN KEY (business_id, referral_code_id)
    REFERENCES marketplace.matrix_platform_referral_codes (business_id, id) ON DELETE RESTRICT,
  CONSTRAINT matrix_platform_referrals_account_uq UNIQUE (referred_account_id),
  CONSTRAINT matrix_platform_referrals_status_ck CHECK (status IN ('pending', 'qualified', 'rewarded', 'cancelled'))
);

CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_referral_rewards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  referral_id uuid NOT NULL,
  account_id uuid NOT NULL REFERENCES marketplace.matrix_platform_accounts(id) ON DELETE CASCADE,
  amount_kes bigint NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'pending',
  idempotency_key varchar(160) NOT NULL,
  approved_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_platform_referral_rewards_business_referral_fk FOREIGN KEY (business_id, referral_id)
    REFERENCES marketplace.matrix_platform_referrals (business_id, id) ON DELETE RESTRICT,
  CONSTRAINT matrix_platform_referral_rewards_idempotency_uq UNIQUE (business_id, idempotency_key),
  CONSTRAINT matrix_platform_referral_rewards_amount_ck CHECK (amount_kes > 0),
  CONSTRAINT matrix_platform_referral_rewards_status_ck CHECK (status IN ('pending', 'approved', 'paid', 'cancelled'))
);

CREATE INDEX IF NOT EXISTS matrix_platform_referral_codes_business_idx
  ON marketplace.matrix_platform_referral_codes (business_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS matrix_platform_referrals_business_status_idx
  ON marketplace.matrix_platform_referrals (business_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS matrix_platform_referral_rewards_business_status_idx
  ON marketplace.matrix_platform_referral_rewards (business_id, status, created_at DESC);

ALTER TABLE marketplace.matrix_platform_referral_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_platform_referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_platform_referral_rewards ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA marketplace TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.matrix_platform_referral_codes TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.matrix_platform_referrals TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.matrix_platform_referral_rewards TO markethub_runtime;
CREATE POLICY matrix_runtime_all ON marketplace.matrix_platform_referral_codes
  FOR ALL TO markethub_runtime USING (true) WITH CHECK (true);
CREATE POLICY matrix_runtime_all ON marketplace.matrix_platform_referrals
  FOR ALL TO markethub_runtime USING (true) WITH CHECK (true);
CREATE POLICY matrix_runtime_all ON marketplace.matrix_platform_referral_rewards
  FOR ALL TO markethub_runtime USING (true) WITH CHECK (true);
