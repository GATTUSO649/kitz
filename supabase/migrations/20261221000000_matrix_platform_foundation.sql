BEGIN;

CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email varchar(254) NOT NULL,
  password_hash varchar(100) NOT NULL,
  name varchar(160) NOT NULL,
  phone varchar(24) NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'pending',
  email_verified_at timestamptz,
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_platform_accounts_status_ck CHECK (status IN ('pending','active','suspended'))
);
CREATE UNIQUE INDEX IF NOT EXISTS matrix_platform_accounts_email_uq ON marketplace.matrix_platform_accounts (email);

CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES marketplace.matrix_platform_accounts(id) ON DELETE CASCADE,
  token_hash varchar(64) NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS matrix_platform_sessions_token_uq ON marketplace.matrix_platform_sessions (token_hash);
CREATE INDEX IF NOT EXISTS matrix_platform_sessions_account_idx ON marketplace.matrix_platform_sessions (account_id, expires_at);

CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_businesses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  public_id varchar(32) NOT NULL,
  name varchar(160) NOT NULL,
  slug varchar(180) NOT NULL,
  business_type varchar(120) NOT NULL,
  owner_account_id uuid NOT NULL REFERENCES marketplace.matrix_platform_accounts(id) ON DELETE RESTRICT,
  phone varchar(24) NOT NULL,
  email varchar(254) NOT NULL,
  country varchar(100) NOT NULL DEFAULT 'Kenya',
  county varchar(100) NOT NULL,
  town varchar(120) NOT NULL,
  address varchar(240) NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'pending',
  captive_portal_branding jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_platform_businesses_status_ck CHECK (status IN ('pending','active','suspended','rejected'))
);
CREATE UNIQUE INDEX IF NOT EXISTS matrix_platform_businesses_public_id_uq ON marketplace.matrix_platform_businesses (public_id);
CREATE UNIQUE INDEX IF NOT EXISTS matrix_platform_businesses_slug_uq ON marketplace.matrix_platform_businesses (slug);
CREATE UNIQUE INDEX IF NOT EXISTS matrix_platform_businesses_owner_uq ON marketplace.matrix_platform_businesses (owner_account_id);
CREATE INDEX IF NOT EXISTS matrix_platform_businesses_status_idx ON marketplace.matrix_platform_businesses (status, created_at);

CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES marketplace.matrix_platform_accounts(id) ON DELETE CASCADE,
  role varchar(32) NOT NULL DEFAULT 'staff',
  permissions jsonb NOT NULL DEFAULT '[]'::jsonb,
  status varchar(24) NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_platform_memberships_role_ck CHECK (role IN ('owner','manager','cashier','technical_staff','customer_support','staff'))
);
CREATE UNIQUE INDEX IF NOT EXISTS matrix_platform_memberships_business_account_uq ON marketplace.matrix_platform_memberships (business_id, account_id);
CREATE INDEX IF NOT EXISTS matrix_platform_memberships_account_idx ON marketplace.matrix_platform_memberships (account_id, status);

CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_locations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE, name varchar(160) NOT NULL, county varchar(100) NOT NULL, town varchar(120) NOT NULL, address varchar(240), status varchar(24) NOT NULL DEFAULT 'active', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS matrix_platform_locations_business_idx ON marketplace.matrix_platform_locations (business_id, status);

CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_routers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE, location_id uuid REFERENCES marketplace.matrix_platform_locations(id) ON DELETE SET NULL, name varchar(160) NOT NULL, model varchar(120), routeros_version varchar(80), management_address varchar(240), connection_method varchar(32) NOT NULL DEFAULT 'agent', credentials_encrypted text, status varchar(24) NOT NULL DEFAULT 'offline', last_seen_at timestamptz, last_error text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS matrix_platform_routers_business_idx ON marketplace.matrix_platform_routers (business_id, status);

CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_hotspot_packages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE, location_id uuid REFERENCES marketplace.matrix_platform_locations(id) ON DELETE SET NULL, router_id uuid REFERENCES marketplace.matrix_platform_routers(id) ON DELETE SET NULL, name varchar(160) NOT NULL, description text, price_kes bigint NOT NULL DEFAULT 0, duration_seconds integer NOT NULL, data_limit_mb bigint, download_speed_kbps integer, upload_speed_kbps integer, device_limit integer NOT NULL DEFAULT 1, status varchar(24) NOT NULL DEFAULT 'active', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS matrix_platform_packages_business_idx ON marketplace.matrix_platform_hotspot_packages (business_id, status);

CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_customers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE, name varchar(160), phone varchar(24) NOT NULL, status varchar(24) NOT NULL DEFAULT 'active', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS matrix_platform_customers_business_phone_uq ON marketplace.matrix_platform_customers (business_id, phone);
CREATE INDEX IF NOT EXISTS matrix_platform_customers_business_idx ON marketplace.matrix_platform_customers (business_id, status);

CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_hotspot_sessions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE, router_id uuid NOT NULL REFERENCES marketplace.matrix_platform_routers(id) ON DELETE CASCADE, customer_id uuid REFERENCES marketplace.matrix_platform_customers(id) ON DELETE SET NULL, package_id uuid REFERENCES marketplace.matrix_platform_hotspot_packages(id) ON DELETE SET NULL, username varchar(160) NOT NULL, ip_address varchar(64), mac_address varchar(32), started_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz, ended_at timestamptz, status varchar(24) NOT NULL DEFAULT 'active', bytes_in bigint NOT NULL DEFAULT 0, bytes_out bigint NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS matrix_platform_sessions_business_status_idx ON marketplace.matrix_platform_hotspot_sessions (business_id, status, started_at);

CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_vouchers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE, package_id uuid NOT NULL REFERENCES marketplace.matrix_platform_hotspot_packages(id) ON DELETE RESTRICT, code_hash varchar(64) NOT NULL, code_hint varchar(12) NOT NULL, status varchar(24) NOT NULL DEFAULT 'unused', expires_at timestamptz, redeemed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS matrix_platform_vouchers_code_uq ON marketplace.matrix_platform_vouchers (code_hash);
CREATE INDEX IF NOT EXISTS matrix_platform_vouchers_business_status_idx ON marketplace.matrix_platform_vouchers (business_id, status);

CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_payments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE, purpose varchar(24) NOT NULL, package_id uuid REFERENCES marketplace.matrix_platform_hotspot_packages(id) ON DELETE SET NULL, customer_id uuid REFERENCES marketplace.matrix_platform_customers(id) ON DELETE SET NULL, phone varchar(24) NOT NULL, amount_kes bigint NOT NULL, checkout_request_id varchar(160), merchant_request_id varchar(160), receipt_number varchar(80), status varchar(24) NOT NULL DEFAULT 'pending', callback_payload jsonb, verified_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), CONSTRAINT matrix_platform_payments_purpose_ck CHECK (purpose IN ('hotspot','subscription')));
CREATE INDEX IF NOT EXISTS matrix_platform_payments_business_idx ON marketplace.matrix_platform_payments (business_id, purpose, status, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS matrix_platform_payments_receipt_uq ON marketplace.matrix_platform_payments (receipt_number);

CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_subscription_plans (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code varchar(80) NOT NULL, name varchar(120) NOT NULL, monthly_price_kes bigint NOT NULL, router_limit integer NOT NULL, features jsonb NOT NULL DEFAULT '[]'::jsonb, active boolean NOT NULL DEFAULT true, sort_order integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS matrix_platform_subscription_plans_code_uq ON marketplace.matrix_platform_subscription_plans (code);
INSERT INTO marketplace.matrix_platform_subscription_plans (code, name, monthly_price_kes, router_limit, features, sort_order)
VALUES
('starter','Starter',500,1,'["Basic hotspot management","Customer management","Basic reporting"]'::jsonb,10),
('growth','Growth',1500,5,'["Voucher generation","Staff accounts","Advanced reports"]'::jsonb,20),
('professional','Professional',3000,15,'["Multiple locations","Advanced monitoring","Advanced analytics"]'::jsonb,30)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_subscriptions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE, plan_id uuid NOT NULL REFERENCES marketplace.matrix_platform_subscription_plans(id) ON DELETE RESTRICT, status varchar(24) NOT NULL DEFAULT 'trial', starts_at timestamptz, expires_at timestamptz, grace_period_ends_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS matrix_platform_subscriptions_business_status_idx ON marketplace.matrix_platform_subscriptions (business_id, status, expires_at);

CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE, recipient_account_id uuid REFERENCES marketplace.matrix_platform_accounts(id) ON DELETE CASCADE, type varchar(80) NOT NULL, title varchar(160) NOT NULL, body text NOT NULL, read_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS matrix_platform_notifications_recipient_idx ON marketplace.matrix_platform_notifications (recipient_account_id, read_at, created_at);

CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_audit_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE, actor_account_id uuid REFERENCES marketplace.matrix_platform_accounts(id) ON DELETE SET NULL, action varchar(120) NOT NULL, resource_type varchar(120) NOT NULL, resource_id uuid, metadata jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS matrix_platform_audit_business_idx ON marketplace.matrix_platform_audit_logs (business_id, created_at);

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
      WHERE n.nspname='marketplace' AND c.relkind IN ('r','p') AND c.relname LIKE 'matrix_platform_%'
    LOOP
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE marketplace.%I TO %I', matrix_relation, runtime_role);
    END LOOP;
  END IF;
END $$;

COMMIT;
