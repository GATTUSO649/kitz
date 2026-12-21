ALTER TABLE "marketplace"."marketplace_products" ADD COLUMN "rental_available" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_products" ADD COLUMN "rental_daily_rate_kes" bigint;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_products" ADD COLUMN "rental_available_from" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_products" ADD COLUMN "rental_available_to" timestamp with time zone;