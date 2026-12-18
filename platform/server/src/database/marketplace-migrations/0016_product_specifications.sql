ALTER TABLE "marketplace"."marketplace_products" ADD COLUMN IF NOT EXISTS "specifications" jsonb DEFAULT '{}'::jsonb NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "marketplace_products_specifications_gin_idx" ON "marketplace"."marketplace_products" USING gin ("specifications");
