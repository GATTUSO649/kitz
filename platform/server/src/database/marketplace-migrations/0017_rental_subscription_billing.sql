ALTER TABLE "marketplace"."marketplace_rental_plans" ADD COLUMN IF NOT EXISTS "annual_price_kes" bigint DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_plans" ADD COLUMN IF NOT EXISTS "description" text;
--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_plans" ADD COLUMN IF NOT EXISTS "free_plan" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_plans" ADD COLUMN IF NOT EXISTS "recommended" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_plans" ADD COLUMN IF NOT EXISTS "grace_period_days" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_plans" ADD COLUMN IF NOT EXISTS "sort_order" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_shop_subscriptions" ADD COLUMN IF NOT EXISTS "billing_cycle" varchar(12) DEFAULT 'monthly' NOT NULL;
--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_shop_subscriptions" ADD COLUMN IF NOT EXISTS "billing_amount_kes" bigint DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_shop_subscriptions" ADD COLUMN IF NOT EXISTS "grace_period_ends_at" timestamptz;
--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_shop_subscriptions" ADD COLUMN IF NOT EXISTS "next_renewal_at" timestamptz;
--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_shop_subscriptions" ADD COLUMN IF NOT EXISTS "auto_renew" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_shop_subscriptions" ADD COLUMN IF NOT EXISTS "cancel_renewal_at" timestamptz;
--> statement-breakpoint
