DO $add_table_0$
BEGIN
  IF to_regclass('marketplace.marketplace_seller_password_reset_tokens') IS NULL THEN
    EXECUTE $migration_sql$
CREATE TABLE "marketplace"."marketplace_seller_password_reset_tokens" (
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
$add_table_0$;
--> statement-breakpoint
DO $add_column_0$
BEGIN
  IF to_regclass('marketplace.marketplace_admin_users') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'marketplace' AND table_name = 'marketplace_admin_users' AND column_name = 'kitz_admin_id')
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_admin_users') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
ALTER TABLE "marketplace"."marketplace_admin_users" ADD COLUMN "kitz_admin_id" integer;
$migration_sql$;
  END IF;
END
$add_column_0$;
--> statement-breakpoint
DO $add_column_1$
BEGIN
  IF to_regclass('marketplace.marketplace_payments') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'marketplace' AND table_name = 'marketplace_payments' AND column_name = 'application_id')
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_payments') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
ALTER TABLE "marketplace"."marketplace_payments" ADD COLUMN "application_id" varchar(16) DEFAULT 'MARKETHUB' NOT NULL;
$migration_sql$;
  END IF;
END
$add_column_1$;
--> statement-breakpoint
DO $add_constraint_0$
BEGIN
  IF to_regclass('marketplace.marketplace_seller_password_reset_tokens') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('marketplace.marketplace_seller_password_reset_tokens') AND conname = 'marketplace_seller_password_reset_tokens_seller_account_id_marketplace_seller_accounts_id_fk')
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_seller_password_reset_tokens') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
ALTER TABLE "marketplace"."marketplace_seller_password_reset_tokens" ADD CONSTRAINT "marketplace_seller_password_reset_tokens_seller_account_id_marketplace_seller_accounts_id_fk" FOREIGN KEY ("seller_account_id") REFERENCES "marketplace"."marketplace_seller_accounts"("id") ON DELETE cascade ON UPDATE no action;
$migration_sql$;
  END IF;
END
$add_constraint_0$;
--> statement-breakpoint
DO $add_index_0$
BEGIN
  IF to_regclass('marketplace.marketplace_seller_password_reset_token_uq') IS NULL
    AND to_regclass('marketplace.marketplace_seller_password_reset_tokens') IS NOT NULL
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_seller_password_reset_tokens') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
CREATE UNIQUE INDEX "marketplace_seller_password_reset_token_uq" ON "marketplace"."marketplace_seller_password_reset_tokens" USING btree ("token_hash");
$migration_sql$;
  END IF;
END
$add_index_0$;
--> statement-breakpoint
DO $add_index_1$
BEGIN
  IF to_regclass('marketplace.marketplace_seller_password_reset_account_idx') IS NULL
    AND to_regclass('marketplace.marketplace_seller_password_reset_tokens') IS NOT NULL
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_seller_password_reset_tokens') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
CREATE INDEX "marketplace_seller_password_reset_account_idx" ON "marketplace"."marketplace_seller_password_reset_tokens" USING btree ("seller_account_id","expires_at");
$migration_sql$;
  END IF;
END
$add_index_1$;
--> statement-breakpoint
DO $add_index_2$
BEGIN
  IF to_regclass('marketplace.marketplace_admin_users_kitz_id_uq') IS NULL
    AND to_regclass('marketplace.marketplace_admin_users') IS NOT NULL
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_admin_users') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
CREATE UNIQUE INDEX "marketplace_admin_users_kitz_id_uq" ON "marketplace"."marketplace_admin_users" USING btree ("kitz_admin_id");
$migration_sql$;
  END IF;
END
$add_index_2$;
--> statement-breakpoint
DO $add_constraint_1$
BEGIN
  IF to_regclass('marketplace.marketplace_payments') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('marketplace.marketplace_payments') AND conname = 'marketplace_payments_application_id_ck')
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_payments') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
ALTER TABLE "marketplace"."marketplace_payments" ADD CONSTRAINT "marketplace_payments_application_id_ck" CHECK ("marketplace"."marketplace_payments"."application_id" = 'MARKETHUB');
$migration_sql$;
  END IF;
END
$add_constraint_1$;
