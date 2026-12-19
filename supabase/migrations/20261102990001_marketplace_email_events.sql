DO $add_table_0$
BEGIN
  IF to_regclass('marketplace.marketplace_email_events') IS NULL THEN
    EXECUTE $migration_sql$
CREATE TABLE "marketplace"."marketplace_email_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_key" varchar(180) NOT NULL,
	"kind" varchar(48) NOT NULL,
	"recipient_email" varchar(254) NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" varchar(16) DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"locked_at" timestamp with time zone,
	"provider_message_id" varchar(180),
	"last_error_code" varchar(48),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "marketplace_email_events_status_ck" CHECK ("marketplace"."marketplace_email_events"."status" IN ('pending', 'sending', 'sent', 'failed', 'uncertain')),
	CONSTRAINT "marketplace_email_events_attempts_ck" CHECK ("marketplace"."marketplace_email_events"."attempts" >= 0)
);
$migration_sql$;
  END IF;
END
$add_table_0$;
--> statement-breakpoint
DO $add_column_0$
BEGIN
  IF to_regclass('marketplace.marketplace_payments') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'marketplace' AND table_name = 'marketplace_payments' AND column_name = 'customer_email')
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_payments') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
ALTER TABLE "marketplace"."marketplace_payments" ADD COLUMN "customer_email" varchar(254);
$migration_sql$;
  END IF;
END
$add_column_0$;
--> statement-breakpoint
DO $add_column_1$
BEGIN
  IF to_regclass('marketplace.marketplace_payments') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'marketplace' AND table_name = 'marketplace_payments' AND column_name = 'provider_receipt')
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_payments') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
ALTER TABLE "marketplace"."marketplace_payments" ADD COLUMN "provider_receipt" varchar(32);
$migration_sql$;
  END IF;
END
$add_column_1$;
--> statement-breakpoint
DO $add_column_2$
BEGIN
  IF to_regclass('marketplace.marketplace_payments') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'marketplace' AND table_name = 'marketplace_payments' AND column_name = 'transaction_at')
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_payments') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
ALTER TABLE "marketplace"."marketplace_payments" ADD COLUMN "transaction_at" timestamp with time zone;
$migration_sql$;
  END IF;
END
$add_column_2$;
--> statement-breakpoint
DO $add_column_3$
BEGIN
  IF to_regclass('marketplace.marketplace_payments') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'marketplace' AND table_name = 'marketplace_payments' AND column_name = 'verified_at')
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_payments') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
ALTER TABLE "marketplace"."marketplace_payments" ADD COLUMN "verified_at" timestamp with time zone;
$migration_sql$;
  END IF;
END
$add_column_3$;
--> statement-breakpoint
DO $add_column_4$
BEGIN
  IF to_regclass('marketplace.marketplace_payments') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'marketplace' AND table_name = 'marketplace_payments' AND column_name = 'last_reconciliation_at')
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_payments') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
ALTER TABLE "marketplace"."marketplace_payments" ADD COLUMN "last_reconciliation_at" timestamp with time zone;
$migration_sql$;
  END IF;
END
$add_column_4$;
--> statement-breakpoint
DO $add_column_5$
BEGIN
  IF to_regclass('marketplace.marketplace_payments') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'marketplace' AND table_name = 'marketplace_payments' AND column_name = 'reconciliation_attempts')
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_payments') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
ALTER TABLE "marketplace"."marketplace_payments" ADD COLUMN "reconciliation_attempts" integer DEFAULT 0 NOT NULL;
$migration_sql$;
  END IF;
END
$add_column_5$;
--> statement-breakpoint
DO $add_index_0$
BEGIN
  IF to_regclass('marketplace.marketplace_email_events_key_uq') IS NULL
    AND to_regclass('marketplace.marketplace_email_events') IS NOT NULL
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_email_events') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
CREATE UNIQUE INDEX "marketplace_email_events_key_uq" ON "marketplace"."marketplace_email_events" USING btree ("event_key");
$migration_sql$;
  END IF;
END
$add_index_0$;
--> statement-breakpoint
DO $add_index_1$
BEGIN
  IF to_regclass('marketplace.marketplace_email_events_delivery_idx') IS NULL
    AND to_regclass('marketplace.marketplace_email_events') IS NOT NULL
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_email_events') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
CREATE INDEX "marketplace_email_events_delivery_idx" ON "marketplace"."marketplace_email_events" USING btree ("status","next_attempt_at","created_at");
$migration_sql$;
  END IF;
END
$add_index_1$;
--> statement-breakpoint
DO $add_constraint_0$
BEGIN
  IF to_regclass('marketplace.marketplace_payments') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('marketplace.marketplace_payments') AND conname = 'marketplace_payments_status_ck')
    AND EXISTS (SELECT 1 FROM pg_class relation WHERE relation.oid = to_regclass('marketplace.marketplace_payments') AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    EXECUTE $migration_sql$
ALTER TABLE "marketplace"."marketplace_payments" ADD CONSTRAINT "marketplace_payments_status_ck" CHECK ("marketplace"."marketplace_payments"."status" IN ('initiated', 'pending', 'processing', 'succeeded', 'failed', 'cancelled', 'expired', 'ambiguous', 'reversed', 'refunded'));
$migration_sql$;
  END IF;
END
$add_constraint_0$;
