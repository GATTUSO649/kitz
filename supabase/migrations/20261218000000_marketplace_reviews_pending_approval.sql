-- Backward-compatible Marketplace completeness migration
-- Adds verified product reviews. Rental product submissions use an existing
-- status so product posting does not depend on a product-status migration.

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

-- Existing installations may already own these indexes and the table under
-- markethub_schema_owner. Avoid issuing duplicate DDL as the migration role:
-- PostgreSQL checks relation ownership before honoring IF NOT EXISTS.
DO $reviews_indexes$
BEGIN
  IF to_regclass('marketplace.marketplace_product_reviews_product_idx') IS NULL THEN
    EXECUTE 'CREATE INDEX marketplace_product_reviews_product_idx ON marketplace.marketplace_product_reviews (product_id, status, created_at)';
  END IF;
  IF to_regclass('marketplace.marketplace_product_reviews_payment_idx') IS NULL THEN
    EXECUTE 'CREATE INDEX marketplace_product_reviews_payment_idx ON marketplace.marketplace_product_reviews (payment_id)';
  END IF;
  IF to_regclass('marketplace.marketplace_product_reviews_payment_uq') IS NULL THEN
    EXECUTE 'CREATE UNIQUE INDEX marketplace_product_reviews_payment_uq ON marketplace.marketplace_product_reviews (product_id, payment_id)';
  END IF;
END
$reviews_indexes$;

DO $reviews_grants$
BEGIN
  IF NOT (
    has_table_privilege('markethub_runtime', 'marketplace.marketplace_product_reviews', 'SELECT')
    AND has_table_privilege('markethub_runtime', 'marketplace.marketplace_product_reviews', 'INSERT')
    AND has_table_privilege('markethub_runtime', 'marketplace.marketplace_product_reviews', 'UPDATE')
  ) THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_product_reviews TO markethub_runtime';
  END IF;
END
$reviews_grants$;
