CREATE TABLE "marketplace"."marketplace_rental_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assignment_reference" varchar(32) NOT NULL,
	"unit_id" uuid NOT NULL,
	"seller_account_id" uuid NOT NULL,
	"application_id" uuid,
	"tenancy_start_at" timestamp with time zone NOT NULL,
	"billing_start_at" timestamp with time zone NOT NULL,
	"rent_due_day" integer DEFAULT 1 NOT NULL,
	"agreement_duration_months" integer DEFAULT 12 NOT NULL,
	"monthly_rent_kes" bigint NOT NULL,
	"security_deposit_kes" bigint DEFAULT 0 NOT NULL,
	"special_conditions" text,
	"status" varchar(24) DEFAULT 'active' NOT NULL,
	"assigned_by_admin_id" uuid,
	"terminated_at" timestamp with time zone,
	"termination_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketplace_rental_assignments_status_ck" CHECK ("marketplace"."marketplace_rental_assignments"."status" IN ('active', 'terminated', 'reassigned', 'expired'))
);
--> statement-breakpoint
CREATE TABLE "marketplace"."marketplace_rental_invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"invoice_reference" varchar(32) NOT NULL,
	"tenancy_id" uuid NOT NULL,
	"unit_id" uuid NOT NULL,
	"seller_account_id" uuid NOT NULL,
	"billing_period" varchar(7) NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"amount_kes" bigint NOT NULL,
	"paid_kes" bigint DEFAULT 0 NOT NULL,
	"balance_kes" bigint NOT NULL,
	"status" varchar(24) DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketplace_rental_invoices_status_ck" CHECK ("marketplace"."marketplace_rental_invoices"."status" IN ('pending', 'paid', 'partially_paid', 'overdue', 'reversed', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "marketplace"."marketplace_rental_maintenance" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_reference" varchar(32) NOT NULL,
	"unit_id" uuid NOT NULL,
	"seller_account_id" uuid NOT NULL,
	"description" text NOT NULL,
	"photographs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"priority" varchar(24) DEFAULT 'normal' NOT NULL,
	"status" varchar(24) DEFAULT 'open' NOT NULL,
	"assigned_personnel" varchar(160),
	"repair_cost_kes" bigint DEFAULT 0 NOT NULL,
	"resolution_notes" text,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketplace_rental_maintenance_priority_ck" CHECK ("marketplace"."marketplace_rental_maintenance"."priority" IN ('low', 'normal', 'high', 'urgent')),
	CONSTRAINT "marketplace_rental_maintenance_status_ck" CHECK ("marketplace"."marketplace_rental_maintenance"."status" IN ('open', 'assigned', 'in_progress', 'completed', 'rejected'))
);
--> statement-breakpoint
CREATE TABLE "marketplace"."marketplace_rental_notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recipient_role" varchar(24) NOT NULL,
	"recipient_account_id" uuid,
	"type" varchar(48) NOT NULL,
	"title" varchar(160) NOT NULL,
	"body" text NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."marketplace_rental_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payment_reference" varchar(40) NOT NULL,
	"invoice_id" uuid NOT NULL,
	"tenancy_id" uuid NOT NULL,
	"seller_account_id" uuid NOT NULL,
	"amount_kes" bigint NOT NULL,
	"payment_method" varchar(24) DEFAULT 'mpesa' NOT NULL,
	"transaction_code" varchar(64),
	"merchant_request_id" varchar(100),
	"checkout_request_id" varchar(100),
	"phone" varchar(16),
	"status" varchar(24) DEFAULT 'pending' NOT NULL,
	"callback_received_at" timestamp with time zone,
	"verified_at" timestamp with time zone,
	"failure_reason" varchar(240),
	"receipt_url" varchar(2048),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketplace_rental_payments_status_ck" CHECK ("marketplace"."marketplace_rental_payments"."status" IN ('pending', 'succeeded', 'failed', 'reversed', 'refunded'))
);
--> statement-breakpoint
CREATE TABLE "marketplace"."marketplace_rental_tenancies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenancy_reference" varchar(32) NOT NULL,
	"assignment_id" uuid NOT NULL,
	"unit_id" uuid NOT NULL,
	"seller_account_id" uuid NOT NULL,
	"agreement_document_url" varchar(2048),
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"monthly_rent_kes" bigint NOT NULL,
	"security_deposit_kes" bigint DEFAULT 0 NOT NULL,
	"status" varchar(24) DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketplace_rental_tenancies_status_ck" CHECK ("marketplace"."marketplace_rental_tenancies"."status" IN ('draft', 'active', 'expiring', 'expired', 'terminated'))
);
--> statement-breakpoint
CREATE TABLE "marketplace"."marketplace_rental_units" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"unit_number" varchar(40) NOT NULL,
	"name" varchar(160) NOT NULL,
	"building" varchar(160) NOT NULL,
	"market" varchar(160) NOT NULL,
	"county_id" uuid,
	"town" varchar(120) NOT NULL,
	"exact_location" varchar(240) NOT NULL,
	"floor" varchar(40),
	"size_sqm" integer,
	"category_id" uuid,
	"monthly_rent_kes" bigint NOT NULL,
	"security_deposit_kes" bigint DEFAULT 0 NOT NULL,
	"description" text,
	"facilities" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"photographs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" varchar(24) DEFAULT 'available' NOT NULL,
	"administrative_notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketplace_rental_units_status_ck" CHECK ("marketplace"."marketplace_rental_units"."status" IN ('available', 'occupied', 'reserved', 'maintenance', 'suspended', 'vacated'))
);
--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_shop_rental_application" DROP CONSTRAINT "marketplace_shop_rental_application_status_ck";--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_assignments" ADD CONSTRAINT "marketplace_rental_assignments_unit_id_marketplace_rental_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "marketplace"."marketplace_rental_units"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_assignments" ADD CONSTRAINT "marketplace_rental_assignments_seller_account_id_marketplace_seller_accounts_id_fk" FOREIGN KEY ("seller_account_id") REFERENCES "marketplace"."marketplace_seller_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_assignments" ADD CONSTRAINT "marketplace_rental_assignments_application_id_marketplace_shop_rental_application_id_fk" FOREIGN KEY ("application_id") REFERENCES "marketplace"."marketplace_shop_rental_application"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_assignments" ADD CONSTRAINT "marketplace_rental_assignments_assigned_by_admin_id_marketplace_admin_users_id_fk" FOREIGN KEY ("assigned_by_admin_id") REFERENCES "marketplace"."marketplace_admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_invoices" ADD CONSTRAINT "marketplace_rental_invoices_tenancy_id_marketplace_rental_tenancies_id_fk" FOREIGN KEY ("tenancy_id") REFERENCES "marketplace"."marketplace_rental_tenancies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_invoices" ADD CONSTRAINT "marketplace_rental_invoices_unit_id_marketplace_rental_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "marketplace"."marketplace_rental_units"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_invoices" ADD CONSTRAINT "marketplace_rental_invoices_seller_account_id_marketplace_seller_accounts_id_fk" FOREIGN KEY ("seller_account_id") REFERENCES "marketplace"."marketplace_seller_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_maintenance" ADD CONSTRAINT "marketplace_rental_maintenance_unit_id_marketplace_rental_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "marketplace"."marketplace_rental_units"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_maintenance" ADD CONSTRAINT "marketplace_rental_maintenance_seller_account_id_marketplace_seller_accounts_id_fk" FOREIGN KEY ("seller_account_id") REFERENCES "marketplace"."marketplace_seller_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_payments" ADD CONSTRAINT "marketplace_rental_payments_invoice_id_marketplace_rental_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "marketplace"."marketplace_rental_invoices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_payments" ADD CONSTRAINT "marketplace_rental_payments_tenancy_id_marketplace_rental_tenancies_id_fk" FOREIGN KEY ("tenancy_id") REFERENCES "marketplace"."marketplace_rental_tenancies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_payments" ADD CONSTRAINT "marketplace_rental_payments_seller_account_id_marketplace_seller_accounts_id_fk" FOREIGN KEY ("seller_account_id") REFERENCES "marketplace"."marketplace_seller_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_tenancies" ADD CONSTRAINT "marketplace_rental_tenancies_assignment_id_marketplace_rental_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "marketplace"."marketplace_rental_assignments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_tenancies" ADD CONSTRAINT "marketplace_rental_tenancies_unit_id_marketplace_rental_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "marketplace"."marketplace_rental_units"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_tenancies" ADD CONSTRAINT "marketplace_rental_tenancies_seller_account_id_marketplace_seller_accounts_id_fk" FOREIGN KEY ("seller_account_id") REFERENCES "marketplace"."marketplace_seller_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_units" ADD CONSTRAINT "marketplace_rental_units_county_id_marketplace_counties_id_fk" FOREIGN KEY ("county_id") REFERENCES "marketplace"."marketplace_counties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_units" ADD CONSTRAINT "marketplace_rental_units_category_id_marketplace_shop_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "marketplace"."marketplace_shop_categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "marketplace_rental_assignments_reference_uq" ON "marketplace"."marketplace_rental_assignments" USING btree ("assignment_reference");--> statement-breakpoint
CREATE UNIQUE INDEX "marketplace_rental_assignments_active_unit_uq" ON "marketplace"."marketplace_rental_assignments" USING btree ("unit_id") WHERE "marketplace"."marketplace_rental_assignments"."status" = 'active';--> statement-breakpoint
CREATE INDEX "marketplace_rental_assignments_seller_idx" ON "marketplace"."marketplace_rental_assignments" USING btree ("seller_account_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "marketplace_rental_invoices_reference_uq" ON "marketplace"."marketplace_rental_invoices" USING btree ("invoice_reference");--> statement-breakpoint
CREATE UNIQUE INDEX "marketplace_rental_invoices_tenancy_period_uq" ON "marketplace"."marketplace_rental_invoices" USING btree ("tenancy_id","billing_period");--> statement-breakpoint
CREATE INDEX "marketplace_rental_invoices_status_due_idx" ON "marketplace"."marketplace_rental_invoices" USING btree ("status","due_at");--> statement-breakpoint
CREATE UNIQUE INDEX "marketplace_rental_maintenance_reference_uq" ON "marketplace"."marketplace_rental_maintenance" USING btree ("request_reference");--> statement-breakpoint
CREATE INDEX "marketplace_rental_maintenance_status_idx" ON "marketplace"."marketplace_rental_maintenance" USING btree ("status","priority");--> statement-breakpoint
CREATE INDEX "marketplace_rental_notifications_recipient_idx" ON "marketplace"."marketplace_rental_notifications" USING btree ("recipient_role","recipient_account_id","read_at");--> statement-breakpoint
CREATE UNIQUE INDEX "marketplace_rental_payments_reference_uq" ON "marketplace"."marketplace_rental_payments" USING btree ("payment_reference");--> statement-breakpoint
CREATE INDEX "marketplace_rental_payments_status_idx" ON "marketplace"."marketplace_rental_payments" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "marketplace_rental_tenancies_reference_uq" ON "marketplace"."marketplace_rental_tenancies" USING btree ("tenancy_reference");--> statement-breakpoint
CREATE INDEX "marketplace_rental_tenancies_seller_status_idx" ON "marketplace"."marketplace_rental_tenancies" USING btree ("seller_account_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "marketplace_rental_units_number_location_uq" ON "marketplace"."marketplace_rental_units" USING btree ("building","market","unit_number");--> statement-breakpoint
CREATE INDEX "marketplace_rental_units_status_idx" ON "marketplace"."marketplace_rental_units" USING btree ("status");