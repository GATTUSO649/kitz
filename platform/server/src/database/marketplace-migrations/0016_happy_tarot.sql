CREATE TABLE "marketplace"."marketplace_shop_subscription_payments" (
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
	"callback_received_at" timestamp with time zone,
	"verified_at" timestamp with time zone,
	"failure_reason" varchar(240),
	"receipt_url" varchar(2048),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketplace_shop_subscription_payments_cycle_ck" CHECK ("marketplace"."marketplace_shop_subscription_payments"."billing_cycle" IN ('monthly', 'annual')),
	CONSTRAINT "marketplace_shop_subscription_payments_status_ck" CHECK ("marketplace"."marketplace_shop_subscription_payments"."status" IN ('pending', 'succeeded', 'failed', 'cancelled', 'expired', 'reversed', 'refunded'))
);
--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_products" ADD COLUMN "specifications" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_plans" ADD COLUMN "annual_price_kes" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_plans" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_plans" ADD COLUMN "free_plan" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_plans" ADD COLUMN "recommended" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_plans" ADD COLUMN "grace_period_days" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_plans" ADD COLUMN "sort_order" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_shop_subscriptions" ADD COLUMN "billing_cycle" varchar(12) DEFAULT 'monthly' NOT NULL;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_shop_subscriptions" ADD COLUMN "billing_amount_kes" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_shop_subscriptions" ADD COLUMN "grace_period_ends_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_shop_subscriptions" ADD COLUMN "next_renewal_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_shop_subscriptions" ADD COLUMN "auto_renew" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_shop_subscriptions" ADD COLUMN "cancel_renewal_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_shop_subscription_payments" ADD CONSTRAINT "marketplace_shop_subscription_payments_subscription_id_marketplace_shop_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "marketplace"."marketplace_shop_subscriptions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_shop_subscription_payments" ADD CONSTRAINT "marketplace_shop_subscription_payments_shop_id_marketplace_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "marketplace"."marketplace_shops"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_shop_subscription_payments" ADD CONSTRAINT "marketplace_shop_subscription_payments_seller_account_id_marketplace_seller_accounts_id_fk" FOREIGN KEY ("seller_account_id") REFERENCES "marketplace"."marketplace_seller_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_shop_subscription_payments" ADD CONSTRAINT "marketplace_shop_subscription_payments_plan_id_marketplace_rental_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "marketplace"."marketplace_rental_plans"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "marketplace_shop_subscription_payments_reference_uq" ON "marketplace"."marketplace_shop_subscription_payments" USING btree ("payment_reference");--> statement-breakpoint
CREATE UNIQUE INDEX "marketplace_shop_subscription_payments_checkout_uq" ON "marketplace"."marketplace_shop_subscription_payments" USING btree ("checkout_request_id");--> statement-breakpoint
CREATE INDEX "marketplace_shop_subscription_payments_status_idx" ON "marketplace"."marketplace_shop_subscription_payments" USING btree ("status","created_at");