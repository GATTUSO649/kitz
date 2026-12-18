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
CREATE TABLE IF NOT EXISTS "marketplace"."marketplace_shop_subscription_payments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "payment_reference" varchar(40) NOT NULL,
  "subscription_id" uuid NOT NULL,
  "shop_id" uuid NOT NULL,
  "seller_account_id" uuid NOT NULL,
  "plan_id" uuid NOT NULL,
  "billing_cycle" varchar(12) NOT NULL,
  "amount_kes" bigint NOT NULL,
  "phone" varchar(16),
  "transaction_code" varchar(64),
  "merchant_request_id" varchar(100),
  "checkout_request_id" varchar(100),
  "status" varchar(24) DEFAULT 'pending' NOT NULL,
  "provider_details" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "callback_received_at" timestamptz,
  "verified_at" timestamptz,
  "failure_reason" varchar(240),
  "receipt_url" varchar(2048),
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
