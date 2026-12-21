-- Add seller-controlled rental eligibility and conflict-safe customer rental requests.
-- Existing Marketplace products remain normal sales listings unless a rental seller opts them in.
-- Run only with the approved Marketplace migration owner and permission approval.

ALTER TABLE marketplace.marketplace_products
  ADD COLUMN IF NOT EXISTS rental_available boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS rental_daily_rate_kes bigint,
  ADD COLUMN IF NOT EXISTS rental_available_from timestamptz,
  ADD COLUMN IF NOT EXISTS rental_available_to timestamptz;

CREATE TABLE IF NOT EXISTS marketplace.marketplace_product_rental_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference varchar(24) NOT NULL,
  product_id uuid NOT NULL REFERENCES marketplace.marketplace_products(id) ON DELETE CASCADE,
  shop_id uuid NOT NULL REFERENCES marketplace.marketplace_shops(id) ON DELETE CASCADE,
  customer_name varchar(160) NOT NULL,
  customer_phone varchar(16) NOT NULL,
  customer_email varchar(254),
  county varchar(100),
  town varchar(100),
  area varchar(160),
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  quantity integer NOT NULL DEFAULT 1,
  daily_rate_kes bigint NOT NULL,
  estimated_total_kes bigint NOT NULL,
  notes text,
  status varchar(24) NOT NULL DEFAULT 'pending',
  seller_response text,
  accepted_at timestamptz,
  declined_at timestamptz,
  cancelled_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT marketplace_product_rental_requests_quantity_ck CHECK (quantity > 0 AND quantity <= 5),
  CONSTRAINT marketplace_product_rental_requests_status_ck CHECK (status IN ('pending', 'accepted', 'active', 'completed', 'declined', 'cancelled', 'expired')),
  CONSTRAINT marketplace_product_rental_requests_period_ck CHECK (end_at > start_at),
  CONSTRAINT marketplace_product_rental_requests_reference_uq UNIQUE (reference)
);

CREATE INDEX IF NOT EXISTS marketplace_product_rental_requests_product_status_idx
  ON marketplace.marketplace_product_rental_requests (product_id, status, start_at, end_at);
CREATE INDEX IF NOT EXISTS marketplace_product_rental_requests_shop_status_idx
  ON marketplace.marketplace_product_rental_requests (shop_id, status, created_at);

ALTER TABLE marketplace.marketplace_product_rental_requests ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_product_rental_requests TO markethub_runtime;
