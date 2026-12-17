-- Backward-compatible Marketplace completeness migration
-- Adds verified product reviews and explicit pending rental-product approval.

CREATE TABLE IF NOT EXISTS marketplace.marketplace_product_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES marketplace.marketplace_products(id) ON DELETE CASCADE,
  payment_id uuid REFERENCES marketplace.marketplace_payments(id) ON DELETE SET NULL,
  customer_name varchar(120) NOT NULL,
  rating integer NOT NULL,
  body varchar(2000) NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'published',
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT marketplace_product_reviews_rating_ck CHECK (rating >= 1 AND rating <= 5),
  CONSTRAINT marketplace_product_reviews_status_ck CHECK (status IN ('published', 'hidden', 'removed'))
);

CREATE INDEX IF NOT EXISTS marketplace_product_reviews_product_idx
  ON marketplace.marketplace_product_reviews (product_id, status, created_at);
CREATE INDEX IF NOT EXISTS marketplace_product_reviews_payment_idx
  ON marketplace.marketplace_product_reviews (payment_id);
CREATE UNIQUE INDEX IF NOT EXISTS marketplace_product_reviews_payment_uq
  ON marketplace.marketplace_product_reviews (product_id, payment_id);

ALTER TABLE marketplace.marketplace_products
  DROP CONSTRAINT IF EXISTS marketplace_products_status_ck;

ALTER TABLE marketplace.marketplace_products
  ADD CONSTRAINT marketplace_products_status_ck
  CHECK (status IN ('pending_payment', 'pending_approval', 'published', 'sold', 'expired', 'suspended', 'removed'));
