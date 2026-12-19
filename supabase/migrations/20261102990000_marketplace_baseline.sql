DO $baseline_schema$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'marketplace') THEN
    EXECUTE 'CREATE SCHEMA marketplace';
  END IF;
END
$baseline_schema$;
--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kitz_runtime') THEN
		EXECUTE 'CREATE ROLE kitz_runtime NOLOGIN';
	END IF;
	IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_runtime') THEN
		EXECUTE 'CREATE ROLE admin_runtime NOLOGIN';
	END IF;
	IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'markethub_runtime') THEN
		EXECUTE 'CREATE ROLE markethub_runtime NOLOGIN';
	END IF;
	IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'markethub_schema_owner') THEN
		EXECUTE 'CREATE ROLE markethub_schema_owner NOLOGIN';
	END IF;
END
$$;
--> statement-breakpoint
DO $baseline_table_0$
BEGIN
  IF to_regclass('marketplace.marketplace_admin_sessions') IS NULL THEN
    EXECUTE $baseline_sql$
CREATE TABLE "marketplace"."marketplace_admin_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"admin_user_id" uuid NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
$baseline_sql$;
  END IF;
END
$baseline_table_0$;
--> statement-breakpoint
DO $baseline_table_1$
BEGIN
  IF to_regclass('marketplace.marketplace_admin_users') IS NULL THEN
    EXECUTE $baseline_sql$
CREATE TABLE "marketplace"."marketplace_admin_users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(254) NOT NULL,
	"password_hash" varchar(100) NOT NULL,
	"role" varchar(32) NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
$baseline_sql$;
  END IF;
END
$baseline_table_1$;
--> statement-breakpoint
DO $baseline_table_2$
BEGIN
  IF to_regclass('marketplace.marketplace_audit_logs') IS NULL THEN
    EXECUTE $baseline_sql$
CREATE TABLE "marketplace"."marketplace_audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"admin_user_id" uuid,
	"action" varchar(100) NOT NULL,
	"resource_type" varchar(80) NOT NULL,
	"resource_id" varchar(100),
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
$baseline_sql$;
  END IF;
END
$baseline_table_2$;
--> statement-breakpoint
DO $baseline_table_3$
BEGIN
  IF to_regclass('marketplace.marketplace_categories') IS NULL THEN
    EXECUTE $baseline_sql$
CREATE TABLE "marketplace"."marketplace_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(100) NOT NULL,
	"slug" varchar(120) NOT NULL,
	"parent_id" uuid,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
$baseline_sql$;
  END IF;
END
$baseline_table_3$;
--> statement-breakpoint
DO $baseline_table_4$
BEGIN
  IF to_regclass('marketplace.marketplace_contact_unlocks') IS NULL THEN
    EXECUTE $baseline_sql$
CREATE TABLE "marketplace"."marketplace_contact_unlocks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"payment_id" uuid NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
$baseline_sql$;
  END IF;
END
$baseline_table_4$;
--> statement-breakpoint
DO $baseline_table_5$
BEGIN
  IF to_regclass('marketplace.marketplace_counties') IS NULL THEN
    EXECUTE $baseline_sql$
CREATE TABLE "marketplace"."marketplace_counties" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(3) NOT NULL,
	"name" varchar(100) NOT NULL,
	"active" boolean DEFAULT true NOT NULL
);
$baseline_sql$;
  END IF;
END
$baseline_table_5$;
--> statement-breakpoint
DO $baseline_table_6$
BEGIN
  IF to_regclass('marketplace.marketplace_featured_products') IS NULL THEN
    EXECUTE $baseline_sql$
CREATE TABLE "marketplace"."marketplace_featured_products" (
	"product_id" uuid PRIMARY KEY NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
$baseline_sql$;
  END IF;
END
$baseline_table_6$;
--> statement-breakpoint
DO $baseline_table_7$
BEGIN
  IF to_regclass('marketplace.marketplace_notifications') IS NULL THEN
    EXECUTE $baseline_sql$
CREATE TABLE "marketplace"."marketplace_notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seller_id" uuid,
	"kind" varchar(50) NOT NULL,
	"status" varchar(24) DEFAULT 'pending' NOT NULL,
	"provider_reference" varchar(100),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone
);
$baseline_sql$;
  END IF;
END
$baseline_table_7$;
--> statement-breakpoint
DO $baseline_table_8$
BEGIN
  IF to_regclass('marketplace.marketplace_payment_callbacks') IS NULL THEN
    EXECUTE $baseline_sql$
CREATE TABLE "marketplace"."marketplace_payment_callbacks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payment_id" uuid NOT NULL,
	"payload_hash" varchar(64) NOT NULL,
	"payload" jsonb NOT NULL,
	"outcome" varchar(24) DEFAULT 'received' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone
);
$baseline_sql$;
  END IF;
END
$baseline_table_8$;
--> statement-breakpoint
DO $baseline_table_9$
BEGIN
  IF to_regclass('marketplace.marketplace_payments') IS NULL THEN
    EXECUTE $baseline_sql$
CREATE TABLE "marketplace"."marketplace_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payment_reference" varchar(40) NOT NULL,
	"merchant_request_id" varchar(100) NOT NULL,
	"checkout_request_id" varchar(100),
	"purpose" varchar(32) NOT NULL,
	"product_id" uuid,
	"amount_kes" bigint NOT NULL,
	"phone" varchar(16) NOT NULL,
	"status" varchar(24) DEFAULT 'initiated' NOT NULL,
	"access_token_hash" varchar(64),
	"provider_details" jsonb,
	"callback_processed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketplace_payments_purpose_ck" CHECK ("marketplace"."marketplace_payments"."purpose" IN ('PRODUCT_PUBLICATION', 'CONTACT_UNLOCK')),
	CONSTRAINT "marketplace_payments_status_ck" CHECK ("marketplace"."marketplace_payments"."status" IN ('initiated', 'pending', 'processing', 'succeeded', 'failed', 'cancelled', 'expired', 'ambiguous', 'reversed', 'refunded')),
	CONSTRAINT "marketplace_payments_amount_positive_ck" CHECK ("marketplace"."marketplace_payments"."amount_kes" > 0)
);
$baseline_sql$;
  END IF;
END
$baseline_table_9$;
--> statement-breakpoint
DO $baseline_table_10$
BEGIN
  IF to_regclass('marketplace.marketplace_product_access') IS NULL THEN
    EXECUTE $baseline_sql$
CREATE TABLE "marketplace"."marketplace_product_access" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
$baseline_sql$;
  END IF;
END
$baseline_table_10$;
--> statement-breakpoint
DO $baseline_table_11$
BEGIN
  IF to_regclass('marketplace.marketplace_product_images') IS NULL THEN
    EXECUTE $baseline_sql$
CREATE TABLE "marketplace"."marketplace_product_images" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"storage_key" varchar(512) NOT NULL,
	"image_url" varchar(2048) NOT NULL,
	"content_type" varchar(50) NOT NULL,
	"byte_size" integer NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
$baseline_sql$;
  END IF;
END
$baseline_table_11$;
--> statement-breakpoint
DO $baseline_table_12$
BEGIN
  IF to_regclass('marketplace.marketplace_product_reports') IS NULL THEN
    EXECUTE $baseline_sql$
CREATE TABLE "marketplace"."marketplace_product_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"reason" varchar(60) NOT NULL,
	"details" varchar(1000),
	"reporter_email" varchar(254),
	"status" varchar(24) DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone
);
$baseline_sql$;
  END IF;
END
$baseline_table_12$;
--> statement-breakpoint
DO $baseline_table_13$
BEGIN
  IF to_regclass('marketplace.marketplace_product_views') IS NULL THEN
    EXECUTE $baseline_sql$
CREATE TABLE "marketplace"."marketplace_product_views" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
$baseline_sql$;
  END IF;
END
$baseline_table_13$;
--> statement-breakpoint
DO $baseline_table_14$
BEGIN
  IF to_regclass('marketplace.marketplace_products') IS NULL THEN
    EXECUTE $baseline_sql$
CREATE TABLE "marketplace"."marketplace_products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" varchar(24) NOT NULL,
	"slug" varchar(180) NOT NULL,
	"title" varchar(160) NOT NULL,
	"description" text NOT NULL,
	"category_id" uuid NOT NULL,
	"subcategory_id" uuid,
	"seller_id" uuid NOT NULL,
	"condition" varchar(20) NOT NULL,
	"price_kes" bigint NOT NULL,
	"negotiable" boolean DEFAULT false NOT NULL,
	"status" varchar(24) DEFAULT 'pending_payment' NOT NULL,
	"featured" boolean DEFAULT false NOT NULL,
	"published_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketplace_products_price_positive_ck" CHECK ("marketplace"."marketplace_products"."price_kes" > 0),
	CONSTRAINT "marketplace_products_condition_ck" CHECK ("marketplace"."marketplace_products"."condition" IN ('new', 'like_new', 'good', 'fair', 'used')),
	CONSTRAINT "marketplace_products_status_ck" CHECK ("marketplace"."marketplace_products"."status" IN ('pending_payment', 'published', 'sold', 'expired', 'suspended', 'removed'))
);
$baseline_sql$;
  END IF;
END
$baseline_table_14$;
--> statement-breakpoint
DO $baseline_table_15$
BEGIN
  IF to_regclass('marketplace.marketplace_sellers') IS NULL THEN
    EXECUTE $baseline_sql$
CREATE TABLE "marketplace"."marketplace_sellers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(120) NOT NULL,
	"phone" varchar(16) NOT NULL,
	"whatsapp" varchar(16),
	"email" varchar(254),
	"county_id" uuid NOT NULL,
	"subcounty" varchar(100) NOT NULL,
	"town" varchar(100) NOT NULL,
	"area" varchar(120),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
$baseline_sql$;
  END IF;
END
$baseline_table_15$;
--> statement-breakpoint
DO $baseline_table_16$
BEGIN
  IF to_regclass('marketplace.marketplace_settings') IS NULL THEN
    EXECUTE $baseline_sql$
CREATE TABLE "marketplace"."marketplace_settings" (
	"key" varchar(100) PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
$baseline_sql$;
  END IF;
END
$baseline_table_16$;
--> statement-breakpoint
DO $baseline_table_17$
BEGIN
  IF to_regclass('marketplace.marketplace_subcategories') IS NULL THEN
    EXECUTE $baseline_sql$
CREATE TABLE "marketplace"."marketplace_subcategories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category_id" uuid NOT NULL,
	"name" varchar(100) NOT NULL,
	"slug" varchar(120) NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
$baseline_sql$;
  END IF;
END
$baseline_table_17$;
--> statement-breakpoint
DO $baseline_constraint_0$
BEGIN
  IF to_regclass('marketplace.marketplace_admin_sessions') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = to_regclass('marketplace.marketplace_admin_sessions') AND conname = 'marketplace_admin_sessions_admin_user_id_marketplace_admin_users_id_fk'
  ) AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_admin_sessions') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
ALTER TABLE "marketplace"."marketplace_admin_sessions" ADD CONSTRAINT "marketplace_admin_sessions_admin_user_id_marketplace_admin_users_id_fk" FOREIGN KEY ("admin_user_id") REFERENCES "marketplace"."marketplace_admin_users"("id") ON DELETE cascade ON UPDATE no action;
$baseline_sql$;
  END IF;
END
$baseline_constraint_0$;
--> statement-breakpoint
DO $baseline_constraint_1$
BEGIN
  IF to_regclass('marketplace.marketplace_audit_logs') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = to_regclass('marketplace.marketplace_audit_logs') AND conname = 'marketplace_audit_logs_admin_user_id_marketplace_admin_users_id_fk'
  ) AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_audit_logs') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
ALTER TABLE "marketplace"."marketplace_audit_logs" ADD CONSTRAINT "marketplace_audit_logs_admin_user_id_marketplace_admin_users_id_fk" FOREIGN KEY ("admin_user_id") REFERENCES "marketplace"."marketplace_admin_users"("id") ON DELETE set null ON UPDATE no action;
$baseline_sql$;
  END IF;
END
$baseline_constraint_1$;
--> statement-breakpoint
DO $baseline_constraint_2$
BEGIN
  IF to_regclass('marketplace.marketplace_categories') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = to_regclass('marketplace.marketplace_categories') AND conname = 'marketplace_categories_parent_id_marketplace_categories_id_fk'
  ) AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_categories') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
ALTER TABLE "marketplace"."marketplace_categories" ADD CONSTRAINT "marketplace_categories_parent_id_marketplace_categories_id_fk" FOREIGN KEY ("parent_id") REFERENCES "marketplace"."marketplace_categories"("id") ON DELETE set null ON UPDATE no action;
$baseline_sql$;
  END IF;
END
$baseline_constraint_2$;
--> statement-breakpoint
DO $baseline_constraint_3$
BEGIN
  IF to_regclass('marketplace.marketplace_contact_unlocks') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = to_regclass('marketplace.marketplace_contact_unlocks') AND conname = 'marketplace_contact_unlocks_product_id_marketplace_products_id_fk'
  ) AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_contact_unlocks') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
ALTER TABLE "marketplace"."marketplace_contact_unlocks" ADD CONSTRAINT "marketplace_contact_unlocks_product_id_marketplace_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "marketplace"."marketplace_products"("id") ON DELETE restrict ON UPDATE no action;
$baseline_sql$;
  END IF;
END
$baseline_constraint_3$;
--> statement-breakpoint
DO $baseline_constraint_4$
BEGIN
  IF to_regclass('marketplace.marketplace_contact_unlocks') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = to_regclass('marketplace.marketplace_contact_unlocks') AND conname = 'marketplace_contact_unlocks_payment_id_marketplace_payments_id_fk'
  ) AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_contact_unlocks') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
ALTER TABLE "marketplace"."marketplace_contact_unlocks" ADD CONSTRAINT "marketplace_contact_unlocks_payment_id_marketplace_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "marketplace"."marketplace_payments"("id") ON DELETE restrict ON UPDATE no action;
$baseline_sql$;
  END IF;
END
$baseline_constraint_4$;
--> statement-breakpoint
DO $baseline_constraint_5$
BEGIN
  IF to_regclass('marketplace.marketplace_featured_products') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = to_regclass('marketplace.marketplace_featured_products') AND conname = 'marketplace_featured_products_product_id_marketplace_products_id_fk'
  ) AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_featured_products') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
ALTER TABLE "marketplace"."marketplace_featured_products" ADD CONSTRAINT "marketplace_featured_products_product_id_marketplace_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "marketplace"."marketplace_products"("id") ON DELETE cascade ON UPDATE no action;
$baseline_sql$;
  END IF;
END
$baseline_constraint_5$;
--> statement-breakpoint
DO $baseline_constraint_6$
BEGIN
  IF to_regclass('marketplace.marketplace_notifications') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = to_regclass('marketplace.marketplace_notifications') AND conname = 'marketplace_notifications_seller_id_marketplace_sellers_id_fk'
  ) AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_notifications') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
ALTER TABLE "marketplace"."marketplace_notifications" ADD CONSTRAINT "marketplace_notifications_seller_id_marketplace_sellers_id_fk" FOREIGN KEY ("seller_id") REFERENCES "marketplace"."marketplace_sellers"("id") ON DELETE set null ON UPDATE no action;
$baseline_sql$;
  END IF;
END
$baseline_constraint_6$;
--> statement-breakpoint
DO $baseline_constraint_7$
BEGIN
  IF to_regclass('marketplace.marketplace_payment_callbacks') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = to_regclass('marketplace.marketplace_payment_callbacks') AND conname = 'marketplace_payment_callbacks_payment_id_marketplace_payments_id_fk'
  ) AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_payment_callbacks') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
ALTER TABLE "marketplace"."marketplace_payment_callbacks" ADD CONSTRAINT "marketplace_payment_callbacks_payment_id_marketplace_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "marketplace"."marketplace_payments"("id") ON DELETE restrict ON UPDATE no action;
$baseline_sql$;
  END IF;
END
$baseline_constraint_7$;
--> statement-breakpoint
DO $baseline_constraint_8$
BEGIN
  IF to_regclass('marketplace.marketplace_payments') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = to_regclass('marketplace.marketplace_payments') AND conname = 'marketplace_payments_product_id_marketplace_products_id_fk'
  ) AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_payments') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
ALTER TABLE "marketplace"."marketplace_payments" ADD CONSTRAINT "marketplace_payments_product_id_marketplace_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "marketplace"."marketplace_products"("id") ON DELETE restrict ON UPDATE no action;
$baseline_sql$;
  END IF;
END
$baseline_constraint_8$;
--> statement-breakpoint
DO $baseline_constraint_9$
BEGIN
  IF to_regclass('marketplace.marketplace_product_access') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = to_regclass('marketplace.marketplace_product_access') AND conname = 'marketplace_product_access_product_id_marketplace_products_id_fk'
  ) AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_product_access') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
ALTER TABLE "marketplace"."marketplace_product_access" ADD CONSTRAINT "marketplace_product_access_product_id_marketplace_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "marketplace"."marketplace_products"("id") ON DELETE cascade ON UPDATE no action;
$baseline_sql$;
  END IF;
END
$baseline_constraint_9$;
--> statement-breakpoint
DO $baseline_constraint_10$
BEGIN
  IF to_regclass('marketplace.marketplace_product_images') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = to_regclass('marketplace.marketplace_product_images') AND conname = 'marketplace_product_images_product_id_marketplace_products_id_fk'
  ) AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_product_images') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
ALTER TABLE "marketplace"."marketplace_product_images" ADD CONSTRAINT "marketplace_product_images_product_id_marketplace_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "marketplace"."marketplace_products"("id") ON DELETE cascade ON UPDATE no action;
$baseline_sql$;
  END IF;
END
$baseline_constraint_10$;
--> statement-breakpoint
DO $baseline_constraint_11$
BEGIN
  IF to_regclass('marketplace.marketplace_product_reports') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = to_regclass('marketplace.marketplace_product_reports') AND conname = 'marketplace_product_reports_product_id_marketplace_products_id_fk'
  ) AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_product_reports') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
ALTER TABLE "marketplace"."marketplace_product_reports" ADD CONSTRAINT "marketplace_product_reports_product_id_marketplace_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "marketplace"."marketplace_products"("id") ON DELETE restrict ON UPDATE no action;
$baseline_sql$;
  END IF;
END
$baseline_constraint_11$;
--> statement-breakpoint
DO $baseline_constraint_12$
BEGIN
  IF to_regclass('marketplace.marketplace_product_views') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = to_regclass('marketplace.marketplace_product_views') AND conname = 'marketplace_product_views_product_id_marketplace_products_id_fk'
  ) AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_product_views') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
ALTER TABLE "marketplace"."marketplace_product_views" ADD CONSTRAINT "marketplace_product_views_product_id_marketplace_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "marketplace"."marketplace_products"("id") ON DELETE cascade ON UPDATE no action;
$baseline_sql$;
  END IF;
END
$baseline_constraint_12$;
--> statement-breakpoint
DO $baseline_constraint_13$
BEGIN
  IF to_regclass('marketplace.marketplace_products') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = to_regclass('marketplace.marketplace_products') AND conname = 'marketplace_products_category_id_marketplace_categories_id_fk'
  ) AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_products') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
ALTER TABLE "marketplace"."marketplace_products" ADD CONSTRAINT "marketplace_products_category_id_marketplace_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "marketplace"."marketplace_categories"("id") ON DELETE restrict ON UPDATE no action;
$baseline_sql$;
  END IF;
END
$baseline_constraint_13$;
--> statement-breakpoint
DO $baseline_constraint_14$
BEGIN
  IF to_regclass('marketplace.marketplace_products') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = to_regclass('marketplace.marketplace_products') AND conname = 'marketplace_products_subcategory_id_marketplace_subcategories_id_fk'
  ) AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_products') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
ALTER TABLE "marketplace"."marketplace_products" ADD CONSTRAINT "marketplace_products_subcategory_id_marketplace_subcategories_id_fk" FOREIGN KEY ("subcategory_id") REFERENCES "marketplace"."marketplace_subcategories"("id") ON DELETE set null ON UPDATE no action;
$baseline_sql$;
  END IF;
END
$baseline_constraint_14$;
--> statement-breakpoint
DO $baseline_constraint_15$
BEGIN
  IF to_regclass('marketplace.marketplace_products') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = to_regclass('marketplace.marketplace_products') AND conname = 'marketplace_products_seller_id_marketplace_sellers_id_fk'
  ) AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_products') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
ALTER TABLE "marketplace"."marketplace_products" ADD CONSTRAINT "marketplace_products_seller_id_marketplace_sellers_id_fk" FOREIGN KEY ("seller_id") REFERENCES "marketplace"."marketplace_sellers"("id") ON DELETE restrict ON UPDATE no action;
$baseline_sql$;
  END IF;
END
$baseline_constraint_15$;
--> statement-breakpoint
DO $baseline_constraint_16$
BEGIN
  IF to_regclass('marketplace.marketplace_sellers') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = to_regclass('marketplace.marketplace_sellers') AND conname = 'marketplace_sellers_county_id_marketplace_counties_id_fk'
  ) AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_sellers') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
ALTER TABLE "marketplace"."marketplace_sellers" ADD CONSTRAINT "marketplace_sellers_county_id_marketplace_counties_id_fk" FOREIGN KEY ("county_id") REFERENCES "marketplace"."marketplace_counties"("id") ON DELETE restrict ON UPDATE no action;
$baseline_sql$;
  END IF;
END
$baseline_constraint_16$;
--> statement-breakpoint
DO $baseline_constraint_17$
BEGIN
  IF to_regclass('marketplace.marketplace_subcategories') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = to_regclass('marketplace.marketplace_subcategories') AND conname = 'marketplace_subcategories_category_id_marketplace_categories_id_fk'
  ) AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_subcategories') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
ALTER TABLE "marketplace"."marketplace_subcategories" ADD CONSTRAINT "marketplace_subcategories_category_id_marketplace_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "marketplace"."marketplace_categories"("id") ON DELETE cascade ON UPDATE no action;
$baseline_sql$;
  END IF;
END
$baseline_constraint_17$;
--> statement-breakpoint
DO $baseline_index_0$
BEGIN
  IF to_regclass('marketplace.marketplace_admin_sessions_token_uq') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_admin_sessions') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE UNIQUE INDEX "marketplace_admin_sessions_token_uq" ON "marketplace"."marketplace_admin_sessions" USING btree ("token_hash");
$baseline_sql$;
  END IF;
END
$baseline_index_0$;
--> statement-breakpoint
DO $baseline_index_1$
BEGIN
  IF to_regclass('marketplace.marketplace_admin_sessions_user_idx') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_admin_sessions') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE INDEX "marketplace_admin_sessions_user_idx" ON "marketplace"."marketplace_admin_sessions" USING btree ("admin_user_id","expires_at");
$baseline_sql$;
  END IF;
END
$baseline_index_1$;
--> statement-breakpoint
DO $baseline_index_2$
BEGIN
  IF to_regclass('marketplace.marketplace_admin_users_email_uq') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_admin_users') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE UNIQUE INDEX "marketplace_admin_users_email_uq" ON "marketplace"."marketplace_admin_users" USING btree ("email");
$baseline_sql$;
  END IF;
END
$baseline_index_2$;
--> statement-breakpoint
DO $baseline_index_3$
BEGIN
  IF to_regclass('marketplace.marketplace_audit_logs_created_idx') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_audit_logs') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE INDEX "marketplace_audit_logs_created_idx" ON "marketplace"."marketplace_audit_logs" USING btree ("created_at");
$baseline_sql$;
  END IF;
END
$baseline_index_3$;
--> statement-breakpoint
DO $baseline_index_4$
BEGIN
  IF to_regclass('marketplace.marketplace_audit_logs_resource_idx') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_audit_logs') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE INDEX "marketplace_audit_logs_resource_idx" ON "marketplace"."marketplace_audit_logs" USING btree ("resource_type","resource_id");
$baseline_sql$;
  END IF;
END
$baseline_index_4$;
--> statement-breakpoint
DO $baseline_index_5$
BEGIN
  IF to_regclass('marketplace.marketplace_categories_slug_uq') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_categories') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE UNIQUE INDEX "marketplace_categories_slug_uq" ON "marketplace"."marketplace_categories" USING btree ("slug");
$baseline_sql$;
  END IF;
END
$baseline_index_5$;
--> statement-breakpoint
DO $baseline_index_6$
BEGIN
  IF to_regclass('marketplace.marketplace_categories_parent_idx') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_categories') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE INDEX "marketplace_categories_parent_idx" ON "marketplace"."marketplace_categories" USING btree ("parent_id","sort_order");
$baseline_sql$;
  END IF;
END
$baseline_index_6$;
--> statement-breakpoint
DO $baseline_index_7$
BEGIN
  IF to_regclass('marketplace.marketplace_contact_unlock_payment_uq') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_contact_unlocks') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE UNIQUE INDEX "marketplace_contact_unlock_payment_uq" ON "marketplace"."marketplace_contact_unlocks" USING btree ("payment_id");
$baseline_sql$;
  END IF;
END
$baseline_index_7$;
--> statement-breakpoint
DO $baseline_index_8$
BEGIN
  IF to_regclass('marketplace.marketplace_contact_unlock_token_uq') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_contact_unlocks') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE UNIQUE INDEX "marketplace_contact_unlock_token_uq" ON "marketplace"."marketplace_contact_unlocks" USING btree ("token_hash");
$baseline_sql$;
  END IF;
END
$baseline_index_8$;
--> statement-breakpoint
DO $baseline_index_9$
BEGIN
  IF to_regclass('marketplace.marketplace_contact_unlock_product_idx') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_contact_unlocks') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE INDEX "marketplace_contact_unlock_product_idx" ON "marketplace"."marketplace_contact_unlocks" USING btree ("product_id","expires_at");
$baseline_sql$;
  END IF;
END
$baseline_index_9$;
--> statement-breakpoint
DO $baseline_index_10$
BEGIN
  IF to_regclass('marketplace.marketplace_counties_code_uq') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_counties') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE UNIQUE INDEX "marketplace_counties_code_uq" ON "marketplace"."marketplace_counties" USING btree ("code");
$baseline_sql$;
  END IF;
END
$baseline_index_10$;
--> statement-breakpoint
DO $baseline_index_11$
BEGIN
  IF to_regclass('marketplace.marketplace_counties_name_uq') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_counties') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE UNIQUE INDEX "marketplace_counties_name_uq" ON "marketplace"."marketplace_counties" USING btree ("name");
$baseline_sql$;
  END IF;
END
$baseline_index_11$;
--> statement-breakpoint
DO $baseline_index_12$
BEGIN
  IF to_regclass('marketplace.marketplace_notifications_status_idx') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_notifications') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE INDEX "marketplace_notifications_status_idx" ON "marketplace"."marketplace_notifications" USING btree ("status","created_at");
$baseline_sql$;
  END IF;
END
$baseline_index_12$;
--> statement-breakpoint
DO $baseline_index_13$
BEGIN
  IF to_regclass('marketplace.marketplace_payment_callbacks_hash_uq') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_payment_callbacks') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE UNIQUE INDEX "marketplace_payment_callbacks_hash_uq" ON "marketplace"."marketplace_payment_callbacks" USING btree ("payload_hash");
$baseline_sql$;
  END IF;
END
$baseline_index_13$;
--> statement-breakpoint
DO $baseline_index_14$
BEGIN
  IF to_regclass('marketplace.marketplace_payment_callbacks_payment_idx') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_payment_callbacks') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE INDEX "marketplace_payment_callbacks_payment_idx" ON "marketplace"."marketplace_payment_callbacks" USING btree ("payment_id");
$baseline_sql$;
  END IF;
END
$baseline_index_14$;
--> statement-breakpoint
DO $baseline_index_15$
BEGIN
  IF to_regclass('marketplace.marketplace_payments_reference_uq') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_payments') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE UNIQUE INDEX "marketplace_payments_reference_uq" ON "marketplace"."marketplace_payments" USING btree ("payment_reference");
$baseline_sql$;
  END IF;
END
$baseline_index_15$;
--> statement-breakpoint
DO $baseline_index_16$
BEGIN
  IF to_regclass('marketplace.marketplace_payments_merchant_uq') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_payments') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE UNIQUE INDEX "marketplace_payments_merchant_uq" ON "marketplace"."marketplace_payments" USING btree ("merchant_request_id");
$baseline_sql$;
  END IF;
END
$baseline_index_16$;
--> statement-breakpoint
DO $baseline_index_17$
BEGIN
  IF to_regclass('marketplace.marketplace_payments_checkout_uq') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_payments') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE UNIQUE INDEX "marketplace_payments_checkout_uq" ON "marketplace"."marketplace_payments" USING btree ("checkout_request_id");
$baseline_sql$;
  END IF;
END
$baseline_index_17$;
--> statement-breakpoint
DO $baseline_index_18$
BEGIN
  IF to_regclass('marketplace.marketplace_payments_status_created_idx') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_payments') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE INDEX "marketplace_payments_status_created_idx" ON "marketplace"."marketplace_payments" USING btree ("status","created_at");
$baseline_sql$;
  END IF;
END
$baseline_index_18$;
--> statement-breakpoint
DO $baseline_index_19$
BEGIN
  IF to_regclass('marketplace.marketplace_product_access_token_uq') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_product_access') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE UNIQUE INDEX "marketplace_product_access_token_uq" ON "marketplace"."marketplace_product_access" USING btree ("token_hash");
$baseline_sql$;
  END IF;
END
$baseline_index_19$;
--> statement-breakpoint
DO $baseline_index_20$
BEGIN
  IF to_regclass('marketplace.marketplace_product_access_product_idx') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_product_access') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE INDEX "marketplace_product_access_product_idx" ON "marketplace"."marketplace_product_access" USING btree ("product_id","expires_at");
$baseline_sql$;
  END IF;
END
$baseline_index_20$;
--> statement-breakpoint
DO $baseline_index_21$
BEGIN
  IF to_regclass('marketplace.marketplace_product_images_order_idx') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_product_images') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE INDEX "marketplace_product_images_order_idx" ON "marketplace"."marketplace_product_images" USING btree ("product_id","is_primary","sort_order");
$baseline_sql$;
  END IF;
END
$baseline_index_21$;
--> statement-breakpoint
DO $baseline_index_22$
BEGIN
  IF to_regclass('marketplace.marketplace_product_reports_status_idx') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_product_reports') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE INDEX "marketplace_product_reports_status_idx" ON "marketplace"."marketplace_product_reports" USING btree ("status","created_at");
$baseline_sql$;
  END IF;
END
$baseline_index_22$;
--> statement-breakpoint
DO $baseline_index_23$
BEGIN
  IF to_regclass('marketplace.marketplace_product_reports_product_idx') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_product_reports') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE INDEX "marketplace_product_reports_product_idx" ON "marketplace"."marketplace_product_reports" USING btree ("product_id");
$baseline_sql$;
  END IF;
END
$baseline_index_23$;
--> statement-breakpoint
DO $baseline_index_24$
BEGIN
  IF to_regclass('marketplace.marketplace_product_views_product_time_idx') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_product_views') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE INDEX "marketplace_product_views_product_time_idx" ON "marketplace"."marketplace_product_views" USING btree ("product_id","created_at");
$baseline_sql$;
  END IF;
END
$baseline_index_24$;
--> statement-breakpoint
DO $baseline_index_25$
BEGIN
  IF to_regclass('marketplace.marketplace_products_reference_uq') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_products') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE UNIQUE INDEX "marketplace_products_reference_uq" ON "marketplace"."marketplace_products" USING btree ("reference");
$baseline_sql$;
  END IF;
END
$baseline_index_25$;
--> statement-breakpoint
DO $baseline_index_26$
BEGIN
  IF to_regclass('marketplace.marketplace_products_slug_uq') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_products') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE UNIQUE INDEX "marketplace_products_slug_uq" ON "marketplace"."marketplace_products" USING btree ("slug");
$baseline_sql$;
  END IF;
END
$baseline_index_26$;
--> statement-breakpoint
DO $baseline_index_27$
BEGIN
  IF to_regclass('marketplace.marketplace_products_publication_idx') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_products') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE INDEX "marketplace_products_publication_idx" ON "marketplace"."marketplace_products" USING btree ("status","published_at");
$baseline_sql$;
  END IF;
END
$baseline_index_27$;
--> statement-breakpoint
DO $baseline_index_28$
BEGIN
  IF to_regclass('marketplace.marketplace_products_category_price_idx') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_products') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE INDEX "marketplace_products_category_price_idx" ON "marketplace"."marketplace_products" USING btree ("category_id","price_kes");
$baseline_sql$;
  END IF;
END
$baseline_index_28$;
--> statement-breakpoint
DO $baseline_index_29$
BEGIN
  IF to_regclass('marketplace.marketplace_products_featured_idx') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_products') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE INDEX "marketplace_products_featured_idx" ON "marketplace"."marketplace_products" USING btree ("featured","published_at");
$baseline_sql$;
  END IF;
END
$baseline_index_29$;
--> statement-breakpoint
DO $baseline_index_30$
BEGIN
  IF to_regclass('marketplace.marketplace_products_created_idx') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_products') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE INDEX "marketplace_products_created_idx" ON "marketplace"."marketplace_products" USING btree ("created_at");
$baseline_sql$;
  END IF;
END
$baseline_index_30$;
--> statement-breakpoint
DO $baseline_index_31$
BEGIN
  IF to_regclass('marketplace.marketplace_sellers_county_idx') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_sellers') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE INDEX "marketplace_sellers_county_idx" ON "marketplace"."marketplace_sellers" USING btree ("county_id");
$baseline_sql$;
  END IF;
END
$baseline_index_31$;
--> statement-breakpoint
DO $baseline_index_32$
BEGIN
  IF to_regclass('marketplace.marketplace_subcategories_slug_uq') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_subcategories') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE UNIQUE INDEX "marketplace_subcategories_slug_uq" ON "marketplace"."marketplace_subcategories" USING btree ("slug");
$baseline_sql$;
  END IF;
END
$baseline_index_32$;
--> statement-breakpoint
DO $baseline_index_33$
BEGIN
  IF to_regclass('marketplace.marketplace_subcategories_category_idx') IS NULL AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_subcategories') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $baseline_sql$
CREATE INDEX "marketplace_subcategories_category_idx" ON "marketplace"."marketplace_subcategories" USING btree ("category_id","sort_order");
$baseline_sql$;
  END IF;
END
$baseline_index_33$;
