-- Extensible category-specific product attributes.
-- Existing rows remain valid with an empty specifications object.
ALTER TABLE marketplace.marketplace_products
  ADD COLUMN IF NOT EXISTS specifications jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS marketplace_products_specifications_gin_idx
  ON marketplace.marketplace_products USING gin (specifications);
