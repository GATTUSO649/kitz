-- Add configurable rental-seller subscription billing without changing existing records.
-- Existing objects may be owned by markethub_schema_owner. Check the catalogs
-- before issuing DDL because IF NOT EXISTS does not bypass PostgreSQL ownership checks.
DO $rental_billing$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'marketplace' AND table_name = 'marketplace_rental_plans' AND column_name = 'annual_price_kes'
  ) THEN
    ALTER TABLE marketplace.marketplace_rental_plans ADD COLUMN annual_price_kes bigint NOT NULL DEFAULT 0;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'marketplace' AND table_name = 'marketplace_rental_plans' AND column_name = 'description'
  ) THEN
    ALTER TABLE marketplace.marketplace_rental_plans ADD COLUMN description text;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'marketplace' AND table_name = 'marketplace_rental_plans' AND column_name = 'free_plan'
  ) THEN
    ALTER TABLE marketplace.marketplace_rental_plans ADD COLUMN free_plan boolean NOT NULL DEFAULT false;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'marketplace' AND table_name = 'marketplace_rental_plans' AND column_name = 'recommended'
  ) THEN
    ALTER TABLE marketplace.marketplace_rental_plans ADD COLUMN recommended boolean NOT NULL DEFAULT false;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'marketplace' AND table_name = 'marketplace_rental_plans' AND column_name = 'grace_period_days'
  ) THEN
    ALTER TABLE marketplace.marketplace_rental_plans ADD COLUMN grace_period_days integer NOT NULL DEFAULT 0;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'marketplace' AND table_name = 'marketplace_rental_plans' AND column_name = 'sort_order'
  ) THEN
    ALTER TABLE marketplace.marketplace_rental_plans ADD COLUMN sort_order integer NOT NULL DEFAULT 0;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'marketplace' AND table_name = 'marketplace_shop_subscriptions' AND column_name = 'billing_cycle'
  ) THEN
    ALTER TABLE marketplace.marketplace_shop_subscriptions ADD COLUMN billing_cycle varchar(12) NOT NULL DEFAULT 'monthly';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'marketplace' AND table_name = 'marketplace_shop_subscriptions' AND column_name = 'billing_amount_kes'
  ) THEN
    ALTER TABLE marketplace.marketplace_shop_subscriptions ADD COLUMN billing_amount_kes bigint NOT NULL DEFAULT 0;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'marketplace' AND table_name = 'marketplace_shop_subscriptions' AND column_name = 'grace_period_ends_at'
  ) THEN
    ALTER TABLE marketplace.marketplace_shop_subscriptions ADD COLUMN grace_period_ends_at timestamptz;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'marketplace' AND table_name = 'marketplace_shop_subscriptions' AND column_name = 'next_renewal_at'
  ) THEN
    ALTER TABLE marketplace.marketplace_shop_subscriptions ADD COLUMN next_renewal_at timestamptz;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'marketplace' AND table_name = 'marketplace_shop_subscriptions' AND column_name = 'auto_renew'
  ) THEN
    ALTER TABLE marketplace.marketplace_shop_subscriptions ADD COLUMN auto_renew boolean NOT NULL DEFAULT false;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'marketplace' AND table_name = 'marketplace_shop_subscriptions' AND column_name = 'cancel_renewal_at'
  ) THEN
    ALTER TABLE marketplace.marketplace_shop_subscriptions ADD COLUMN cancel_renewal_at timestamptz;
  END IF;

  IF to_regclass('marketplace.marketplace_shop_subscription_payments') IS NULL THEN
    CREATE TABLE marketplace.marketplace_shop_subscription_payments (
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
  END IF;

  IF to_regclass('marketplace.marketplace_shop_subscription_payments_reference_uq') IS NULL THEN
    EXECUTE 'CREATE UNIQUE INDEX marketplace_shop_subscription_payments_reference_uq ON marketplace.marketplace_shop_subscription_payments(payment_reference)';
  END IF;
  IF to_regclass('marketplace.marketplace_shop_subscription_payments_checkout_uq') IS NULL THEN
    EXECUTE 'CREATE UNIQUE INDEX marketplace_shop_subscription_payments_checkout_uq ON marketplace.marketplace_shop_subscription_payments(checkout_request_id)';
  END IF;
  IF to_regclass('marketplace.marketplace_shop_subscription_payments_status_idx') IS NULL THEN
    EXECUTE 'CREATE INDEX marketplace_shop_subscription_payments_status_idx ON marketplace.marketplace_shop_subscription_payments(status, created_at)';
  END IF;

  IF NOT (
    has_table_privilege('markethub_runtime', 'marketplace.marketplace_shop_subscription_payments', 'SELECT')
    AND has_table_privilege('markethub_runtime', 'marketplace.marketplace_shop_subscription_payments', 'INSERT')
    AND has_table_privilege('markethub_runtime', 'marketplace.marketplace_shop_subscription_payments', 'UPDATE')
  ) THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_shop_subscription_payments TO markethub_runtime';
  END IF;
END
$rental_billing$;
