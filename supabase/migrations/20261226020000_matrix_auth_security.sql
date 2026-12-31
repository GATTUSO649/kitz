CREATE TABLE IF NOT EXISTS marketplace.matrix_password_reset_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES marketplace.matrix_platform_accounts(id) ON DELETE CASCADE,
  token_hash varchar(64) NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_password_reset_token_hash_uq UNIQUE (token_hash)
);
CREATE INDEX IF NOT EXISTS matrix_password_reset_account_idx
  ON marketplace.matrix_password_reset_tokens (account_id, expires_at);

CREATE TABLE IF NOT EXISTS marketplace.matrix_login_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid REFERENCES marketplace.matrix_platform_accounts(id) ON DELETE SET NULL,
  email_normalized varchar(254) NOT NULL,
  ip_hash varchar(64) NOT NULL,
  succeeded boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS matrix_login_attempts_email_idx
  ON marketplace.matrix_login_attempts (email_normalized, created_at DESC);
CREATE INDEX IF NOT EXISTS matrix_login_attempts_ip_idx
  ON marketplace.matrix_login_attempts (ip_hash, created_at DESC);

CREATE TABLE IF NOT EXISTS marketplace.matrix_account_2fa (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES marketplace.matrix_platform_accounts(id) ON DELETE CASCADE,
  secret_encrypted text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  verified_at timestamptz,
  recovery_codes_encrypted text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_account_2fa_account_uq UNIQUE (account_id)
);

ALTER TABLE marketplace.matrix_password_reset_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_login_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_account_2fa ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA marketplace TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE marketplace.matrix_password_reset_tokens TO markethub_runtime;
GRANT SELECT, INSERT ON TABLE marketplace.matrix_login_attempts TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE marketplace.matrix_account_2fa TO markethub_runtime;
CREATE POLICY matrix_runtime_all ON marketplace.matrix_password_reset_tokens FOR ALL TO markethub_runtime USING (true) WITH CHECK (true);
CREATE POLICY matrix_runtime_all ON marketplace.matrix_login_attempts FOR ALL TO markethub_runtime USING (true) WITH CHECK (true);
CREATE POLICY matrix_runtime_all ON marketplace.matrix_account_2fa FOR ALL TO markethub_runtime USING (true) WITH CHECK (true);
