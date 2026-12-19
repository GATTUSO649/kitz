-- Extensible category-specific product attributes. Existing rows remain valid
-- with an empty specifications object. Guard existing objects before DDL:
-- PostgreSQL checks table ownership before IF NOT EXISTS can skip the change.
DO $product_specifications$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'marketplace'
      AND table_name = 'marketplace_products'
      AND column_name = 'specifications'
  ) THEN
    ALTER TABLE marketplace.marketplace_products
      ADD COLUMN specifications jsonb NOT NULL DEFAULT '{}'::jsonb;
  END IF;

  IF to_regclass('marketplace.marketplace_products_specifications_gin_idx') IS NULL THEN
    EXECUTE 'CREATE INDEX marketplace_products_specifications_gin_idx ON marketplace.marketplace_products USING gin (specifications)';
  END IF;
END
$product_specifications$;
