DO $add_table_0$
BEGIN
  IF to_regclass('marketplace.marketplace_admin_verification_tokens') IS NULL THEN
    EXECUTE $migration_sql$
CREATE TABLE "marketplace"."marketplace_admin_verification_tokens" (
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
DO $add_constraint_0$
BEGIN
  IF to_regclass('marketplace.marketplace_admin_verification_tokens') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('marketplace.marketplace_admin_verification_tokens') AND conname = 'marketplace_admin_verification_tokens_admin_user_id_marketplace_admin_users_id_fk')
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_admin_verification_tokens') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
ALTER TABLE "marketplace"."marketplace_admin_verification_tokens" ADD CONSTRAINT "marketplace_admin_verification_tokens_admin_user_id_marketplace_admin_users_id_fk" FOREIGN KEY ("admin_user_id") REFERENCES "marketplace"."marketplace_admin_users"("id") ON DELETE cascade ON UPDATE no action;
$migration_sql$;
  END IF;
END
$add_constraint_0$;
--> statement-breakpoint
DO $add_index_0$
BEGIN
  IF to_regclass('marketplace.marketplace_admin_verification_token_uq') IS NULL
    AND to_regclass('marketplace.marketplace_admin_verification_tokens') IS NOT NULL
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_admin_verification_tokens') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
CREATE UNIQUE INDEX "marketplace_admin_verification_token_uq" ON "marketplace"."marketplace_admin_verification_tokens" USING btree ("token_hash");
$migration_sql$;
  END IF;
END
$add_index_0$;
--> statement-breakpoint
DO $add_index_1$
BEGIN
  IF to_regclass('marketplace.marketplace_admin_verification_user_idx') IS NULL
    AND to_regclass('marketplace.marketplace_admin_verification_tokens') IS NOT NULL
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_admin_verification_tokens') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
CREATE INDEX "marketplace_admin_verification_user_idx" ON "marketplace"."marketplace_admin_verification_tokens" USING btree ("admin_user_id","expires_at");
$migration_sql$;
  END IF;
END
$add_index_1$;
