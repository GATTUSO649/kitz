-- Add configurable rental-seller subscription billing without changing existing records.
ALTER TABLE marketplace.marketplace_rental_plans
  ADD COLUMN IF NOT EXISTS annual_price_kes bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS free_plan boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS recommended boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS grace_period_days integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0;

ALTER TABLE marketplace.marketplace_shop_subscriptions
  ADD COLUMN IF NOT EXISTS billing_cycle varchar(12) NOT NULL DEFAULT 'monthly',
  ADD COLUMN IF NOT EXISTS billing_amount_kes bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS grace_period_ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS next_renewal_at timestamptz,
  ADD COLUMN IF NOT EXISTS auto_renew boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS cancel_renewal_at timestamptz;

ALTER TABLE marketplace.marketplace_rental_plans
  DROP CONSTRAINT IF EXISTS marketplace_rental_plans_image_allowance_ck;

CREATE TABLE IF NOT EXISTS marketplace.marketplace_shop_subscription_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_reference varchar(40) NOT NULL,
  subscription_id uuid NOT NULL REFERENCES marketplace.marketplace_shop_subscriptions(id) ON DELETE CASCADE,
  shop_id uuid NOT NULL REFERENCES marketplace.marketplace_shops(id) ON DELETE CASCADE,
  seller_account_id uuid NOT NULL REFERENCES marketplace.marketplace_seller_accounts(id) ON DELETE RESTRICT,
  plan_id uuid NOT NULL REFERENCES marketplace.marketplace_rental_plans(id) ON DELETE RESTRICT,
  billing_cycle varchar(12) NOT NULL,
  amount_kes bigint NOT NULL,
  phone varchar(16),
  transaction_code varchar(64),
  merchant_request_id varchar(100),
  checkout_request_id varchar(100),
  status varchar(24) NOT NULL DEFAULT 'pending',
  provider_details jsonb NOT NULL DEFAULT '{}'::jsonb,
  callback_received_at timestamptz,
  verified_at timestamptz,
  failure_reason varchar(240),
  receipt_url varchar(2048),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT marketplace_shop_subscription_payments_cycle_ck CHECK (billing_cycle IN ('monthly', 'annual')),
  CONSTRAINT marketplace_shop_subscription_payments_status_ck CHECK (status IN ('pending', 'succeeded', 'failed', 'cancelled', 'expired', 'reversed', 'refunded'))
);

CREATE UNIQUE INDEX IF NOT EXISTS marketplace_shop_subscription_payments_reference_uq
  ON marketplace.marketplace_shop_subscription_payments(payment_reference);
CREATE UNIQUE INDEX IF NOT EXISTS marketplace_shop_subscription_payments_checkout_uq
  ON marketplace.marketplace_shop_subscription_payments(checkout_request_id);
CREATE INDEX IF NOT EXISTS marketplace_shop_subscription_payments_status_idx
  ON marketplace.marketplace_shop_subscription_payments(status, created_at);

GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_shop_subscription_payments TO markethub_runtime;
