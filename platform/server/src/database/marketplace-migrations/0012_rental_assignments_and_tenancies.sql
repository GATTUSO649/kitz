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
	CONSTRAINT "marketplace_rental_assignments_status_ck" CHECK ("status" IN ('active', 'terminated', 'reassigned', 'expired'))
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
	CONSTRAINT "marketplace_rental_tenancies_status_ck" CHECK ("status" IN ('draft', 'active', 'expiring', 'expired', 'terminated'))
);
--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_assignments" ADD CONSTRAINT "marketplace_rental_assignments_unit_id_marketplace_rental_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "marketplace"."marketplace_rental_units"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_assignments" ADD CONSTRAINT "marketplace_rental_assignments_seller_account_id_marketplace_seller_accounts_id_fk" FOREIGN KEY ("seller_account_id") REFERENCES "marketplace"."marketplace_seller_accounts"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_assignments" ADD CONSTRAINT "marketplace_rental_assignments_application_id_marketplace_shop_rental_application_id_fk" FOREIGN KEY ("application_id") REFERENCES "marketplace"."marketplace_shop_rental_application"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_assignments" ADD CONSTRAINT "marketplace_rental_assignments_assigned_by_admin_id_marketplace_admin_users_id_fk" FOREIGN KEY ("assigned_by_admin_id") REFERENCES "marketplace"."marketplace_admin_users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_tenancies" ADD CONSTRAINT "marketplace_rental_tenancies_assignment_id_marketplace_rental_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "marketplace"."marketplace_rental_assignments"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_tenancies" ADD CONSTRAINT "marketplace_rental_tenancies_unit_id_marketplace_rental_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "marketplace"."marketplace_rental_units"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_rental_tenancies" ADD CONSTRAINT "marketplace_rental_tenancies_seller_account_id_marketplace_seller_accounts_id_fk" FOREIGN KEY ("seller_account_id") REFERENCES "marketplace"."marketplace_seller_accounts"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "marketplace_rental_assignments_reference_uq" ON "marketplace"."marketplace_rental_assignments" USING btree ("assignment_reference");
--> statement-breakpoint
CREATE UNIQUE INDEX "marketplace_rental_assignments_active_unit_uq" ON "marketplace"."marketplace_rental_assignments" USING btree ("unit_id") WHERE "status" = 'active';
--> statement-breakpoint
CREATE INDEX "marketplace_rental_assignments_seller_idx" ON "marketplace"."marketplace_rental_assignments" USING btree ("seller_account_id","status");
--> statement-breakpoint
CREATE UNIQUE INDEX "marketplace_rental_tenancies_reference_uq" ON "marketplace"."marketplace_rental_tenancies" USING btree ("tenancy_reference");
--> statement-breakpoint
CREATE INDEX "marketplace_rental_tenancies_seller_status_idx" ON "marketplace"."marketplace_rental_tenancies" USING btree ("seller_account_id","status");
