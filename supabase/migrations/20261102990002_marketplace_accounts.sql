DO $add_table_0$
BEGIN
  IF to_regclass('marketplace.marketplace_admin_invitations') IS NULL THEN
    EXECUTE $migration_sql$
CREATE TABLE "marketplace"."marketplace_admin_invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"admin_user_id" uuid NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
$migration_sql$;
  END IF;
END
$add_table_0$;
--> statement-breakpoint
DO $add_table_1$
BEGIN
  IF to_regclass('marketplace.marketplace_seller_accounts') IS NULL THEN
    EXECUTE $migration_sql$
CREATE TABLE "marketplace"."marketplace_seller_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(254) NOT NULL,
	"password_hash" varchar(100) NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"email_verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketplace_seller_accounts_status_ck" CHECK ("marketplace"."marketplace_seller_accounts"."status" IN ('pending', 'active', 'suspended'))
);
$migration_sql$;
  END IF;
END
$add_table_1$;
--> statement-breakpoint
DO $add_table_2$
BEGIN
  IF to_regclass('marketplace.marketplace_seller_sessions') IS NULL THEN
    EXECUTE $migration_sql$
CREATE TABLE "marketplace"."marketplace_seller_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seller_account_id" uuid NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
$migration_sql$;
  END IF;
END
$add_table_2$;
--> statement-breakpoint
DO $add_table_3$
BEGIN
  IF to_regclass('marketplace.marketplace_seller_verification_tokens') IS NULL THEN
    EXECUTE $migration_sql$
CREATE TABLE "marketplace"."marketplace_seller_verification_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seller_account_id" uuid NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
$migration_sql$;
  END IF;
END
$add_table_3$;
--> statement-breakpoint
DO $add_column_0$
BEGIN
  IF to_regclass('marketplace.marketplace_admin_users') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'marketplace' AND table_name = 'marketplace_admin_users' AND column_name = 'full_name')
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_admin_users') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
ALTER TABLE "marketplace"."marketplace_admin_users" ADD COLUMN "full_name" varchar(120) DEFAULT '' NOT NULL;
$migration_sql$;
  END IF;
END
$add_column_0$;
--> statement-breakpoint
DO $add_column_1$
BEGIN
  IF to_regclass('marketplace.marketplace_admin_users') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'marketplace' AND table_name = 'marketplace_admin_users' AND column_name = 'email_verified_at')
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_admin_users') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
ALTER TABLE "marketplace"."marketplace_admin_users" ADD COLUMN "email_verified_at" timestamp with time zone;
$migration_sql$;
  END IF;
END
$add_column_1$;
--> statement-breakpoint
DO $admin_verification_backfill$
BEGIN
  IF to_regclass('marketplace.marketplace_admin_users') IS NOT NULL
    AND has_table_privilege(current_user, 'marketplace.marketplace_admin_users', 'UPDATE') THEN
    EXECUTE $migration_sql$
UPDATE "marketplace"."marketplace_admin_users" SET "email_verified_at" = now() WHERE "active" = true AND "email_verified_at" IS NULL;
$migration_sql$;
  END IF;
END
$admin_verification_backfill$;
--> statement-breakpoint
DO $add_column_2$
BEGIN
  IF to_regclass('marketplace.marketplace_sellers') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'marketplace' AND table_name = 'marketplace_sellers' AND column_name = 'account_id')
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_sellers') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
ALTER TABLE "marketplace"."marketplace_sellers" ADD COLUMN "account_id" uuid;
$migration_sql$;
  END IF;
END
$add_column_2$;
--> statement-breakpoint
DO $add_constraint_0$
BEGIN
  IF to_regclass('marketplace.marketplace_admin_invitations') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('marketplace.marketplace_admin_invitations') AND conname = 'marketplace_admin_invitations_admin_user_id_marketplace_admin_users_id_fk')
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_admin_invitations') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
ALTER TABLE "marketplace"."marketplace_admin_invitations" ADD CONSTRAINT "marketplace_admin_invitations_admin_user_id_marketplace_admin_users_id_fk" FOREIGN KEY ("admin_user_id") REFERENCES "marketplace"."marketplace_admin_users"("id") ON DELETE cascade ON UPDATE no action;
$migration_sql$;
  END IF;
END
$add_constraint_0$;
--> statement-breakpoint
DO $add_constraint_1$
BEGIN
  IF to_regclass('marketplace.marketplace_seller_sessions') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('marketplace.marketplace_seller_sessions') AND conname = 'marketplace_seller_sessions_seller_account_id_marketplace_seller_accounts_id_fk')
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_seller_sessions') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
ALTER TABLE "marketplace"."marketplace_seller_sessions" ADD CONSTRAINT "marketplace_seller_sessions_seller_account_id_marketplace_seller_accounts_id_fk" FOREIGN KEY ("seller_account_id") REFERENCES "marketplace"."marketplace_seller_accounts"("id") ON DELETE cascade ON UPDATE no action;
$migration_sql$;
  END IF;
END
$add_constraint_1$;
--> statement-breakpoint
DO $add_constraint_2$
BEGIN
  IF to_regclass('marketplace.marketplace_seller_verification_tokens') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('marketplace.marketplace_seller_verification_tokens') AND conname = 'marketplace_seller_verification_tokens_seller_account_id_marketplace_seller_accounts_id_fk')
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_seller_verification_tokens') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
ALTER TABLE "marketplace"."marketplace_seller_verification_tokens" ADD CONSTRAINT "marketplace_seller_verification_tokens_seller_account_id_marketplace_seller_accounts_id_fk" FOREIGN KEY ("seller_account_id") REFERENCES "marketplace"."marketplace_seller_accounts"("id") ON DELETE cascade ON UPDATE no action;
$migration_sql$;
  END IF;
END
$add_constraint_2$;
--> statement-breakpoint
DO $add_index_0$
BEGIN
  IF to_regclass('marketplace.marketplace_admin_invitations_token_uq') IS NULL
    AND to_regclass('marketplace.marketplace_admin_invitations') IS NOT NULL
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_admin_invitations') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
CREATE UNIQUE INDEX "marketplace_admin_invitations_token_uq" ON "marketplace"."marketplace_admin_invitations" USING btree ("token_hash");
$migration_sql$;
  END IF;
END
$add_index_0$;
--> statement-breakpoint
DO $add_index_1$
BEGIN
  IF to_regclass('marketplace.marketplace_admin_invitations_admin_idx') IS NULL
    AND to_regclass('marketplace.marketplace_admin_invitations') IS NOT NULL
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_admin_invitations') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
CREATE INDEX "marketplace_admin_invitations_admin_idx" ON "marketplace"."marketplace_admin_invitations" USING btree ("admin_user_id","expires_at");
$migration_sql$;
  END IF;
END
$add_index_1$;
--> statement-breakpoint
DO $add_index_2$
BEGIN
  IF to_regclass('marketplace.marketplace_seller_accounts_email_uq') IS NULL
    AND to_regclass('marketplace.marketplace_seller_accounts') IS NOT NULL
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_seller_accounts') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
CREATE UNIQUE INDEX "marketplace_seller_accounts_email_uq" ON "marketplace"."marketplace_seller_accounts" USING btree ("email");
$migration_sql$;
  END IF;
END
$add_index_2$;
--> statement-breakpoint
DO $add_index_3$
BEGIN
  IF to_regclass('marketplace.marketplace_seller_sessions_token_uq') IS NULL
    AND to_regclass('marketplace.marketplace_seller_sessions') IS NOT NULL
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_seller_sessions') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
CREATE UNIQUE INDEX "marketplace_seller_sessions_token_uq" ON "marketplace"."marketplace_seller_sessions" USING btree ("token_hash");
$migration_sql$;
  END IF;
END
$add_index_3$;
--> statement-breakpoint
DO $add_index_4$
BEGIN
  IF to_regclass('marketplace.marketplace_seller_sessions_account_idx') IS NULL
    AND to_regclass('marketplace.marketplace_seller_sessions') IS NOT NULL
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_seller_sessions') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
CREATE INDEX "marketplace_seller_sessions_account_idx" ON "marketplace"."marketplace_seller_sessions" USING btree ("seller_account_id","expires_at");
$migration_sql$;
  END IF;
END
$add_index_4$;
--> statement-breakpoint
DO $add_index_5$
BEGIN
  IF to_regclass('marketplace.marketplace_seller_verification_token_uq') IS NULL
    AND to_regclass('marketplace.marketplace_seller_verification_tokens') IS NOT NULL
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_seller_verification_tokens') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
CREATE UNIQUE INDEX "marketplace_seller_verification_token_uq" ON "marketplace"."marketplace_seller_verification_tokens" USING btree ("token_hash");
$migration_sql$;
  END IF;
END
$add_index_5$;
--> statement-breakpoint
DO $add_index_6$
BEGIN
  IF to_regclass('marketplace.marketplace_seller_verification_account_idx') IS NULL
    AND to_regclass('marketplace.marketplace_seller_verification_tokens') IS NOT NULL
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_seller_verification_tokens') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
CREATE INDEX "marketplace_seller_verification_account_idx" ON "marketplace"."marketplace_seller_verification_tokens" USING btree ("seller_account_id","expires_at");
$migration_sql$;
  END IF;
END
$add_index_6$;
--> statement-breakpoint
DO $add_constraint_3$
BEGIN
  IF to_regclass('marketplace.marketplace_sellers') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('marketplace.marketplace_sellers') AND conname = 'marketplace_sellers_account_id_marketplace_seller_accounts_id_fk')
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_sellers') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
ALTER TABLE "marketplace"."marketplace_sellers" ADD CONSTRAINT "marketplace_sellers_account_id_marketplace_seller_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "marketplace"."marketplace_seller_accounts"("id") ON DELETE set null ON UPDATE no action;
$migration_sql$;
  END IF;
END
$add_constraint_3$;
--> statement-breakpoint
DO $add_index_7$
BEGIN
  IF to_regclass('marketplace.marketplace_sellers_account_idx') IS NULL
    AND to_regclass('marketplace.marketplace_sellers') IS NOT NULL
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_sellers') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
CREATE INDEX "marketplace_sellers_account_idx" ON "marketplace"."marketplace_sellers" USING btree ("account_id");
$migration_sql$;
  END IF;
END
$add_index_7$;
