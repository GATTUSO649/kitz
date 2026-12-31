CREATE TABLE "marketplace"."matrix_access_activations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"router_id" uuid NOT NULL,
	"package_id" uuid,
	"customer_id" uuid,
	"payment_id" uuid,
	"voucher_id" uuid,
	"device_id" uuid,
	"username" varchar(160) NOT NULL,
	"password_encrypted" text,
	"status" varchar(32) DEFAULT 'pending' NOT NULL,
	"activation_type" varchar(24) NOT NULL,
	"activated_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"provision_attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_account_2fa" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"secret_encrypted" text NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"verified_at" timestamp with time zone,
	"recovery_codes_encrypted" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_captive_portals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"logo_url" text,
	"background_url" text,
	"primary_color" varchar(20) DEFAULT '#1769aa' NOT NULL,
	"welcome_message" text,
	"support_phone" varchar(24),
	"support_email" varchar(254),
	"external_login_url" text,
	"login_method" varchar(40) DEFAULT 'hotspot_user' NOT NULL,
	"template" varchar(40) DEFAULT 'aurora' NOT NULL,
	"readiness_status" varchar(40) DEFAULT 'not_configured' NOT NULL,
	"last_readiness_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_customer_devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"mac_address" varchar(32),
	"ip_address" varchar(64),
	"device_name" varchar(160),
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"active" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_detection_findings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scan_id" uuid NOT NULL,
	"business_id" uuid NOT NULL,
	"router_id" uuid NOT NULL,
	"detector" varchar(32) NOT NULL,
	"finding_code" varchar(80) NOT NULL,
	"severity" varchar(16) DEFAULT 'warning' NOT NULL,
	"title" varchar(160) NOT NULL,
	"description" text NOT NULL,
	"affected_component" varchar(160),
	"evidence" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"recommended_action" text,
	"manual_intervention" boolean DEFAULT false NOT NULL,
	"acknowledged_at" timestamp with time zone,
	"acknowledged_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_detection_scans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"router_id" uuid NOT NULL,
	"scan_type" varchar(32) NOT NULL,
	"status" varchar(24) DEFAULT 'queued' NOT NULL,
	"overall_status" varchar(40),
	"compatibility_status" varchar(40),
	"internet_status" varchar(40),
	"hotspot_status" varchar(40),
	"network_status" varchar(40),
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"evidence" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"findings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"recommendations" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_login_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid,
	"email_normalized" varchar(254) NOT NULL,
	"ip_hash" varchar(64) NOT NULL,
	"succeeded" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_password_reset_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(254) NOT NULL,
	"password_hash" varchar(100) NOT NULL,
	"name" varchar(160) NOT NULL,
	"phone" varchar(24) NOT NULL,
	"status" varchar(24) DEFAULT 'pending' NOT NULL,
	"email_verified_at" timestamp with time zone,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "matrix_platform_accounts_status_ck" CHECK ("marketplace"."matrix_platform_accounts"."status" IN ('pending', 'active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_admin_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"marketplace_admin_user_id" uuid NOT NULL,
	"assigned_by_admin_user_id" uuid,
	"status" varchar(24) DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "matrix_platform_admin_assignments_status_ck" CHECK ("marketplace"."matrix_platform_admin_assignments"."status" IN ('active', 'suspended', 'revoked'))
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid,
	"actor_account_id" uuid,
	"action" varchar(120) NOT NULL,
	"resource_type" varchar(120) NOT NULL,
	"resource_id" uuid,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_businesses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"public_id" varchar(32) NOT NULL,
	"name" varchar(160) NOT NULL,
	"slug" varchar(180) NOT NULL,
	"business_type" varchar(120) NOT NULL,
	"owner_account_id" uuid NOT NULL,
	"phone" varchar(24) NOT NULL,
	"email" varchar(254) NOT NULL,
	"country" varchar(100) DEFAULT 'Kenya' NOT NULL,
	"county" varchar(100) NOT NULL,
	"town" varchar(120) NOT NULL,
	"address" varchar(240) NOT NULL,
	"status" varchar(24) DEFAULT 'pending' NOT NULL,
	"captive_portal_branding" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "matrix_platform_businesses_status_ck" CHECK ("marketplace"."matrix_platform_businesses"."status" IN ('pending', 'active', 'suspended', 'rejected'))
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_customers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"name" varchar(160),
	"phone" varchar(24) NOT NULL,
	"status" varchar(24) DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_expenses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"category" varchar(64) NOT NULL,
	"description" varchar(240) NOT NULL,
	"amount_kes" bigint NOT NULL,
	"incurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"receipt_reference" varchar(120),
	"created_by_account_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "matrix_platform_expenses_amount_ck" CHECK ("marketplace"."matrix_platform_expenses"."amount_kes" > 0)
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_hotspot_packages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"location_id" uuid,
	"router_id" uuid,
	"name" varchar(160) NOT NULL,
	"description" text,
	"price_kes" bigint DEFAULT 0 NOT NULL,
	"duration_seconds" integer NOT NULL,
	"data_limit_mb" bigint,
	"download_speed_kbps" integer,
	"upload_speed_kbps" integer,
	"device_limit" integer DEFAULT 1 NOT NULL,
	"status" varchar(24) DEFAULT 'active' NOT NULL,
	"sync_status" varchar(32) DEFAULT 'pending' NOT NULL,
	"sync_error" text,
	"synced_at" timestamp with time zone,
	"router_profile_name" varchar(80),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_hotspot_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"router_id" uuid NOT NULL,
	"customer_id" uuid,
	"package_id" uuid,
	"activation_id" uuid,
	"username" varchar(160) NOT NULL,
	"ip_address" varchar(64),
	"mac_address" varchar(32),
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"status" varchar(24) DEFAULT 'active' NOT NULL,
	"bytes_in" bigint DEFAULT 0 NOT NULL,
	"bytes_out" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"payment_id" uuid NOT NULL,
	"customer_id" uuid,
	"invoice_reference" varchar(48) NOT NULL,
	"customer_phone" varchar(24) NOT NULL,
	"currency" varchar(3) DEFAULT 'KES' NOT NULL,
	"subtotal_kes" bigint NOT NULL,
	"tax_kes" bigint DEFAULT 0 NOT NULL,
	"total_kes" bigint NOT NULL,
	"status" varchar(16) DEFAULT 'paid' NOT NULL,
	"snapshot" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"paid_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "matrix_platform_invoices_currency_ck" CHECK ("marketplace"."matrix_platform_invoices"."currency" = 'KES'),
	CONSTRAINT "matrix_platform_invoices_amount_ck" CHECK ("marketplace"."matrix_platform_invoices"."subtotal_kes" >= 0 AND "marketplace"."matrix_platform_invoices"."tax_kes" >= 0 AND "marketplace"."matrix_platform_invoices"."total_kes" = "marketplace"."matrix_platform_invoices"."subtotal_kes" + "marketplace"."matrix_platform_invoices"."tax_kes"),
	CONSTRAINT "matrix_platform_invoices_status_ck" CHECK ("marketplace"."matrix_platform_invoices"."status" IN ('paid', 'issued', 'void'))
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_leads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"name" varchar(160) NOT NULL,
	"phone" varchar(24) NOT NULL,
	"email" varchar(254),
	"location" varchar(240),
	"source" varchar(40) DEFAULT 'manual' NOT NULL,
	"stage" varchar(24) DEFAULT 'new' NOT NULL,
	"estimated_value_kes" bigint DEFAULT 0 NOT NULL,
	"notes" text,
	"assigned_account_id" uuid,
	"created_by_account_id" uuid,
	"converted_customer_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "matrix_platform_leads_stage_ck" CHECK ("marketplace"."matrix_platform_leads"."stage" IN ('new','contacted','qualified','survey','converted','lost')),
	CONSTRAINT "matrix_platform_leads_source_ck" CHECK ("marketplace"."matrix_platform_leads"."source" IN ('manual','website','referral','campaign','walk_in','import'))
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_ledger_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"payment_id" uuid NOT NULL,
	"entry_type" varchar(24) NOT NULL,
	"amount_kes" bigint NOT NULL,
	"currency" varchar(3) DEFAULT 'KES' NOT NULL,
	"idempotency_key" varchar(160) NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "matrix_platform_ledger_entries_type_ck" CHECK ("marketplace"."matrix_platform_ledger_entries"."entry_type" IN ('internet_payment', 'refund', 'adjustment')),
	CONSTRAINT "matrix_platform_ledger_entries_amount_ck" CHECK ("marketplace"."matrix_platform_ledger_entries"."amount_kes" <> 0 AND "marketplace"."matrix_platform_ledger_entries"."currency" = 'KES')
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_locations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"name" varchar(160) NOT NULL,
	"county" varchar(100) NOT NULL,
	"town" varchar(120) NOT NULL,
	"address" varchar(240),
	"status" varchar(24) DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"role" varchar(32) DEFAULT 'staff' NOT NULL,
	"permissions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" varchar(24) DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "matrix_platform_memberships_role_ck" CHECK ("marketplace"."matrix_platform_memberships"."role" IN ('owner', 'manager', 'cashier', 'technical_staff', 'customer_support', 'staff'))
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"channel" varchar(24) NOT NULL,
	"recipient" varchar(254) NOT NULL,
	"message" text NOT NULL,
	"status" varchar(24) DEFAULT 'queued' NOT NULL,
	"provider_reference" varchar(180),
	"error_code" varchar(64),
	"attempts" integer DEFAULT 0 NOT NULL,
	"sent_at" timestamp with time zone,
	"created_by_account_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "matrix_platform_messages_channel_ck" CHECK ("marketplace"."matrix_platform_messages"."channel" IN ('sms','email','whatsapp')),
	CONSTRAINT "matrix_platform_messages_status_ck" CHECK ("marketplace"."matrix_platform_messages"."status" IN ('queued','sending','sent','failed','uncertain'))
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid,
	"recipient_account_id" uuid,
	"type" varchar(80) NOT NULL,
	"title" varchar(160) NOT NULL,
	"body" text NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_payment_configs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"environment" varchar(16) NOT NULL,
	"shortcode" varchar(20) NOT NULL,
	"till_number" varchar(20),
	"transaction_type" varchar(40) NOT NULL,
	"credentials_ciphertext" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "matrix_platform_payment_configs_version_ck" CHECK ("marketplace"."matrix_platform_payment_configs"."version" > 0),
	CONSTRAINT "matrix_platform_payment_configs_environment_ck" CHECK ("marketplace"."matrix_platform_payment_configs"."environment" IN ('sandbox', 'production')),
	CONSTRAINT "matrix_platform_payment_configs_transaction_ck" CHECK ("marketplace"."matrix_platform_payment_configs"."transaction_type" IN ('CustomerPayBillOnline', 'CustomerBuyGoodsOnline'))
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"purpose" varchar(24) NOT NULL,
	"package_id" uuid,
	"customer_id" uuid,
	"phone" varchar(24) NOT NULL,
	"amount_kes" bigint NOT NULL,
	"payment_config_id" uuid,
	"checkout_request_id" varchar(160),
	"merchant_request_id" varchar(160),
	"receipt_number" varchar(80),
	"status" varchar(24) DEFAULT 'pending' NOT NULL,
	"callback_payload" jsonb,
	"provisioning_status" varchar(32) DEFAULT 'not_required' NOT NULL,
	"provisioning_error" text,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "matrix_platform_payments_purpose_ck" CHECK ("marketplace"."matrix_platform_payments"."purpose" IN ('hotspot', 'subscription'))
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_pppoe_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"router_id" uuid NOT NULL,
	"package_id" uuid NOT NULL,
	"username" varchar(160) NOT NULL,
	"password_encrypted" text NOT NULL,
	"ip_assignment" varchar(24) DEFAULT 'pool' NOT NULL,
	"static_ip" varchar(45),
	"status" varchar(24) DEFAULT 'active' NOT NULL,
	"expires_at" timestamp with time zone,
	"suspended_at" timestamp with time zone,
	"suspended_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "matrix_pppoe_ip_assignment_ck" CHECK ("marketplace"."matrix_platform_pppoe_accounts"."ip_assignment" IN ('pool', 'static')),
	CONSTRAINT "matrix_pppoe_status_ck" CHECK ("marketplace"."matrix_platform_pppoe_accounts"."status" IN ('active', 'suspended', 'expired', 'disabled'))
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_referral_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"code" varchar(32) NOT NULL,
	"reward_kes" bigint DEFAULT 0 NOT NULL,
	"status" varchar(24) DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "matrix_platform_referral_codes_reward_ck" CHECK ("marketplace"."matrix_platform_referral_codes"."reward_kes" >= 0),
	CONSTRAINT "matrix_platform_referral_codes_status_ck" CHECK ("marketplace"."matrix_platform_referral_codes"."status" IN ('active', 'disabled'))
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_referral_rewards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"referral_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"amount_kes" bigint NOT NULL,
	"status" varchar(24) DEFAULT 'pending' NOT NULL,
	"idempotency_key" varchar(160) NOT NULL,
	"approved_at" timestamp with time zone,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "matrix_platform_referral_rewards_amount_ck" CHECK ("marketplace"."matrix_platform_referral_rewards"."amount_kes" > 0),
	CONSTRAINT "matrix_platform_referral_rewards_status_ck" CHECK ("marketplace"."matrix_platform_referral_rewards"."status" IN ('pending', 'approved', 'paid', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_referrals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"referral_code_id" uuid NOT NULL,
	"referred_account_id" uuid NOT NULL,
	"status" varchar(24) DEFAULT 'pending' NOT NULL,
	"qualifying_event" varchar(80),
	"rewarded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "matrix_platform_referrals_status_ck" CHECK ("marketplace"."matrix_platform_referrals"."status" IN ('pending', 'qualified', 'rewarded', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_routers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"location_id" uuid,
	"name" varchar(160) NOT NULL,
	"identity" varchar(160),
	"description" text,
	"provisioning_status" varchar(24) DEFAULT 'not_started' NOT NULL,
	"model" varchar(120),
	"routeros_version" varchar(80),
	"gateway_ip" varchar(45),
	"management_address" varchar(240),
	"connection_method" varchar(32) DEFAULT 'agent' NOT NULL,
	"credentials_encrypted" text,
	"status" varchar(24) DEFAULT 'offline' NOT NULL,
	"last_seen_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_subscription_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(80) NOT NULL,
	"name" varchar(120) NOT NULL,
	"monthly_price_kes" bigint NOT NULL,
	"router_limit" integer NOT NULL,
	"features" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"status" varchar(24) DEFAULT 'trial' NOT NULL,
	"starts_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"grace_period_ends_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_support_comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"ticket_id" uuid NOT NULL,
	"author_account_id" uuid NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "matrix_platform_support_comment_body_ck" CHECK (char_length("marketplace"."matrix_platform_support_comments"."body") BETWEEN 1 AND 5000)
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_support_tickets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"created_by_account_id" uuid NOT NULL,
	"category" varchar(32) NOT NULL,
	"subject" varchar(180) NOT NULL,
	"status" varchar(24) DEFAULT 'open' NOT NULL,
	"priority" varchar(16) DEFAULT 'normal' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	CONSTRAINT "matrix_platform_support_ticket_category_ck" CHECK ("marketplace"."matrix_platform_support_tickets"."category" IN ('billing', 'network', 'account', 'feedback', 'other')),
	CONSTRAINT "matrix_platform_support_ticket_status_ck" CHECK ("marketplace"."matrix_platform_support_tickets"."status" IN ('open', 'in_progress', 'resolved', 'closed')),
	CONSTRAINT "matrix_platform_support_ticket_priority_ck" CHECK ("marketplace"."matrix_platform_support_tickets"."priority" IN ('low', 'normal', 'high', 'urgent'))
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_voucher_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"package_id" uuid NOT NULL,
	"created_by" uuid,
	"batch_reference" varchar(48) NOT NULL,
	"quantity" integer NOT NULL,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "matrix_platform_voucher_batches_quantity_ck" CHECK ("marketplace"."matrix_platform_voucher_batches"."quantity" BETWEEN 1 AND 500)
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_platform_vouchers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"package_id" uuid NOT NULL,
	"batch_id" uuid,
	"code_hash" varchar(64) NOT NULL,
	"code_hint" varchar(12) NOT NULL,
	"status" varchar(24) DEFAULT 'unused' NOT NULL,
	"expires_at" timestamp with time zone,
	"redeemed_at" timestamp with time zone,
	"redeemed_by_device_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_pppoe_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"actor_account_id" uuid,
	"event_type" varchar(40) NOT NULL,
	"previous_status" varchar(24),
	"next_status" varchar(24),
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."radcheck" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "marketplace"."radcheck_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"business_id" uuid NOT NULL,
	"username" varchar(64) NOT NULL,
	"attribute" varchar(64) NOT NULL,
	"op" varchar(2) DEFAULT ':=' NOT NULL,
	"value" varchar(253) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_radius_nas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"router_id" uuid NOT NULL,
	"name" varchar(160) NOT NULL,
	"identifier" varchar(255) NOT NULL,
	"secret_encrypted" text,
	"coa_port" integer DEFAULT 3799 NOT NULL,
	"status" varchar(24) DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "matrix_radius_nas_status_ck" CHECK ("marketplace"."matrix_radius_nas"."status" IN ('active', 'disabled')),
	CONSTRAINT "matrix_radius_nas_coa_port_ck" CHECK ("marketplace"."matrix_radius_nas"."coa_port" BETWEEN 1 AND 65535)
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_radius_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"nas_id" uuid NOT NULL,
	"pppoe_account_id" uuid,
	"hotspot_session_id" uuid,
	"acct_session_id" varchar(128) NOT NULL,
	"username" varchar(160) NOT NULL,
	"framed_ip" varchar(45),
	"calling_station_id" varchar(64),
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"status" varchar(24) DEFAULT 'active' NOT NULL,
	"bytes_in" bigint DEFAULT 0 NOT NULL,
	"bytes_out" bigint DEFAULT 0 NOT NULL,
	"packets_in" bigint DEFAULT 0 NOT NULL,
	"packets_out" bigint DEFAULT 0 NOT NULL,
	"termination_cause" varchar(80),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "matrix_radius_status_ck" CHECK ("marketplace"."matrix_radius_sessions"."status" IN ('active', 'stopped', 'expired', 'rejected'))
);
--> statement-breakpoint
CREATE TABLE "marketplace"."radreply" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "marketplace"."radreply_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"business_id" uuid NOT NULL,
	"username" varchar(64) NOT NULL,
	"attribute" varchar(64) NOT NULL,
	"op" varchar(2) DEFAULT ':=' NOT NULL,
	"value" varchar(253) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."radusergroup" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "marketplace"."radusergroup_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"business_id" uuid NOT NULL,
	"username" varchar(64) NOT NULL,
	"groupname" varchar(64) NOT NULL,
	"priority" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_router_agents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"router_id" uuid NOT NULL,
	"agent_id" varchar(128) NOT NULL,
	"public_key" text,
	"token_hash" varchar(64),
	"status" varchar(24) DEFAULT 'pending' NOT NULL,
	"last_seen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_router_commands" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"router_id" uuid NOT NULL,
	"agent_id" uuid,
	"command_type" varchar(80) NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" varchar(24) DEFAULT 'queued' NOT NULL,
	"result" jsonb,
	"error" text,
	"queued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_router_connection_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"router_id" uuid NOT NULL,
	"token_id" uuid NOT NULL,
	"session_secret_hash" varchar(64) NOT NULL,
	"status" varchar(24) DEFAULT 'pending' NOT NULL,
	"ip_address" varchar(45),
	"connected_at" timestamp with time zone,
	"last_seen_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_router_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"router_id" uuid NOT NULL,
	"agent_id" uuid,
	"event_type" varchar(80) NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"severity" varchar(24) DEFAULT 'info' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_router_heartbeats" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"router_id" uuid NOT NULL,
	"session_id" uuid,
	"identity" varchar(160),
	"model" varchar(120),
	"routeros_version" varchar(80),
	"ip_address" varchar(45),
	"uptime_seconds" integer,
	"cpu_usage" integer,
	"memory_usage_percent" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_router_provisioning_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"router_id" uuid NOT NULL,
	"token_id" uuid NOT NULL,
	"stage" varchar(32) NOT NULL,
	"status" varchar(24) NOT NULL,
	"ip_address" varchar(45),
	"user_agent" varchar(255),
	"details" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_router_provisioning_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"router_id" uuid NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"status" varchar(24) DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_router_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"router_id" uuid NOT NULL,
	"business_id" uuid NOT NULL,
	"snapshot_type" varchar(32) NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"collected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_router_sync_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"router_id" uuid NOT NULL,
	"sync_type" varchar(40) NOT NULL,
	"status" varchar(24) NOT NULL,
	"details" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_worker_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_name" varchar(80) NOT NULL,
	"job_key" varchar(160) NOT NULL,
	"status" varchar(24) DEFAULT 'queued' NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"maximum_attempts" integer DEFAULT 5 NOT NULL,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace"."matrix_worker_locks" (
	"lock_name" varchar(120) PRIMARY KEY NOT NULL,
	"owner_id" varchar(160) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_access_activations" ADD CONSTRAINT "matrix_access_activations_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_access_activations" ADD CONSTRAINT "matrix_access_activations_router_id_matrix_platform_routers_id_fk" FOREIGN KEY ("router_id") REFERENCES "marketplace"."matrix_platform_routers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_access_activations" ADD CONSTRAINT "matrix_access_activations_package_id_matrix_platform_hotspot_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "marketplace"."matrix_platform_hotspot_packages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_access_activations" ADD CONSTRAINT "matrix_access_activations_customer_id_matrix_platform_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "marketplace"."matrix_platform_customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_access_activations" ADD CONSTRAINT "matrix_access_activations_payment_id_matrix_platform_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "marketplace"."matrix_platform_payments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_access_activations" ADD CONSTRAINT "matrix_access_activations_voucher_id_matrix_platform_vouchers_id_fk" FOREIGN KEY ("voucher_id") REFERENCES "marketplace"."matrix_platform_vouchers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_access_activations" ADD CONSTRAINT "matrix_access_activations_device_id_matrix_customer_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "marketplace"."matrix_customer_devices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_account_2fa" ADD CONSTRAINT "matrix_account_2fa_account_id_matrix_platform_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "marketplace"."matrix_platform_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_captive_portals" ADD CONSTRAINT "matrix_captive_portals_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_customer_devices" ADD CONSTRAINT "matrix_customer_devices_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_customer_devices" ADD CONSTRAINT "matrix_customer_devices_customer_id_matrix_platform_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "marketplace"."matrix_platform_customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_detection_findings" ADD CONSTRAINT "matrix_detection_findings_scan_id_matrix_detection_scans_id_fk" FOREIGN KEY ("scan_id") REFERENCES "marketplace"."matrix_detection_scans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_detection_findings" ADD CONSTRAINT "matrix_detection_findings_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_detection_findings" ADD CONSTRAINT "matrix_detection_findings_router_id_matrix_platform_routers_id_fk" FOREIGN KEY ("router_id") REFERENCES "marketplace"."matrix_platform_routers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_detection_findings" ADD CONSTRAINT "matrix_detection_findings_acknowledged_by_matrix_platform_accounts_id_fk" FOREIGN KEY ("acknowledged_by") REFERENCES "marketplace"."matrix_platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_detection_scans" ADD CONSTRAINT "matrix_detection_scans_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_detection_scans" ADD CONSTRAINT "matrix_detection_scans_router_id_matrix_platform_routers_id_fk" FOREIGN KEY ("router_id") REFERENCES "marketplace"."matrix_platform_routers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_login_attempts" ADD CONSTRAINT "matrix_login_attempts_account_id_matrix_platform_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "marketplace"."matrix_platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_password_reset_tokens" ADD CONSTRAINT "matrix_password_reset_tokens_account_id_matrix_platform_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "marketplace"."matrix_platform_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_admin_assignments" ADD CONSTRAINT "matrix_platform_admin_assignments_marketplace_admin_user_id_marketplace_admin_users_id_fk" FOREIGN KEY ("marketplace_admin_user_id") REFERENCES "marketplace"."marketplace_admin_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_admin_assignments" ADD CONSTRAINT "matrix_platform_admin_assignments_assigned_by_admin_user_id_marketplace_admin_users_id_fk" FOREIGN KEY ("assigned_by_admin_user_id") REFERENCES "marketplace"."marketplace_admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_audit_logs" ADD CONSTRAINT "matrix_platform_audit_logs_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_audit_logs" ADD CONSTRAINT "matrix_platform_audit_logs_actor_account_id_matrix_platform_accounts_id_fk" FOREIGN KEY ("actor_account_id") REFERENCES "marketplace"."matrix_platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_businesses" ADD CONSTRAINT "matrix_platform_businesses_owner_account_id_matrix_platform_accounts_id_fk" FOREIGN KEY ("owner_account_id") REFERENCES "marketplace"."matrix_platform_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_customers" ADD CONSTRAINT "matrix_platform_customers_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_expenses" ADD CONSTRAINT "matrix_platform_expenses_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_expenses" ADD CONSTRAINT "matrix_platform_expenses_created_by_account_id_matrix_platform_accounts_id_fk" FOREIGN KEY ("created_by_account_id") REFERENCES "marketplace"."matrix_platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_hotspot_packages" ADD CONSTRAINT "matrix_platform_hotspot_packages_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_hotspot_packages" ADD CONSTRAINT "matrix_platform_hotspot_packages_location_id_matrix_platform_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "marketplace"."matrix_platform_locations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_hotspot_packages" ADD CONSTRAINT "matrix_platform_hotspot_packages_router_id_matrix_platform_routers_id_fk" FOREIGN KEY ("router_id") REFERENCES "marketplace"."matrix_platform_routers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_hotspot_sessions" ADD CONSTRAINT "matrix_platform_hotspot_sessions_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_hotspot_sessions" ADD CONSTRAINT "matrix_platform_hotspot_sessions_router_id_matrix_platform_routers_id_fk" FOREIGN KEY ("router_id") REFERENCES "marketplace"."matrix_platform_routers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_hotspot_sessions" ADD CONSTRAINT "matrix_platform_hotspot_sessions_customer_id_matrix_platform_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "marketplace"."matrix_platform_customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_hotspot_sessions" ADD CONSTRAINT "matrix_platform_hotspot_sessions_package_id_matrix_platform_hotspot_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "marketplace"."matrix_platform_hotspot_packages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_hotspot_sessions" ADD CONSTRAINT "matrix_platform_hotspot_sessions_activation_id_matrix_access_activations_id_fk" FOREIGN KEY ("activation_id") REFERENCES "marketplace"."matrix_access_activations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_invoices" ADD CONSTRAINT "matrix_platform_invoices_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_invoices" ADD CONSTRAINT "matrix_platform_invoices_customer_id_matrix_platform_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "marketplace"."matrix_platform_customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_invoices" ADD CONSTRAINT "matrix_platform_invoices_business_payment_fk" FOREIGN KEY ("business_id","payment_id") REFERENCES "marketplace"."matrix_platform_payments"("business_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_leads" ADD CONSTRAINT "matrix_platform_leads_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_leads" ADD CONSTRAINT "matrix_platform_leads_assigned_account_id_matrix_platform_accounts_id_fk" FOREIGN KEY ("assigned_account_id") REFERENCES "marketplace"."matrix_platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_leads" ADD CONSTRAINT "matrix_platform_leads_created_by_account_id_matrix_platform_accounts_id_fk" FOREIGN KEY ("created_by_account_id") REFERENCES "marketplace"."matrix_platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_leads" ADD CONSTRAINT "matrix_platform_leads_converted_customer_id_matrix_platform_customers_id_fk" FOREIGN KEY ("converted_customer_id") REFERENCES "marketplace"."matrix_platform_customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_ledger_entries" ADD CONSTRAINT "matrix_platform_ledger_entries_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_ledger_entries" ADD CONSTRAINT "matrix_platform_ledger_entries_business_invoice_fk" FOREIGN KEY ("business_id","invoice_id") REFERENCES "marketplace"."matrix_platform_invoices"("business_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_ledger_entries" ADD CONSTRAINT "matrix_platform_ledger_entries_business_payment_fk" FOREIGN KEY ("business_id","payment_id") REFERENCES "marketplace"."matrix_platform_payments"("business_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_locations" ADD CONSTRAINT "matrix_platform_locations_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_memberships" ADD CONSTRAINT "matrix_platform_memberships_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_memberships" ADD CONSTRAINT "matrix_platform_memberships_account_id_matrix_platform_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "marketplace"."matrix_platform_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_messages" ADD CONSTRAINT "matrix_platform_messages_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_messages" ADD CONSTRAINT "matrix_platform_messages_created_by_account_id_matrix_platform_accounts_id_fk" FOREIGN KEY ("created_by_account_id") REFERENCES "marketplace"."matrix_platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_notifications" ADD CONSTRAINT "matrix_platform_notifications_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_notifications" ADD CONSTRAINT "matrix_platform_notifications_recipient_account_id_matrix_platform_accounts_id_fk" FOREIGN KEY ("recipient_account_id") REFERENCES "marketplace"."matrix_platform_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_payment_configs" ADD CONSTRAINT "matrix_platform_payment_configs_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_payment_configs" ADD CONSTRAINT "matrix_platform_payment_configs_created_by_matrix_platform_accounts_id_fk" FOREIGN KEY ("created_by") REFERENCES "marketplace"."matrix_platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_payments" ADD CONSTRAINT "matrix_platform_payments_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_payments" ADD CONSTRAINT "matrix_platform_payments_package_id_matrix_platform_hotspot_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "marketplace"."matrix_platform_hotspot_packages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_payments" ADD CONSTRAINT "matrix_platform_payments_customer_id_matrix_platform_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "marketplace"."matrix_platform_customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_payments" ADD CONSTRAINT "matrix_platform_payments_business_config_fk" FOREIGN KEY ("business_id","payment_config_id") REFERENCES "marketplace"."matrix_platform_payment_configs"("business_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_pppoe_accounts" ADD CONSTRAINT "matrix_platform_pppoe_accounts_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_pppoe_accounts" ADD CONSTRAINT "matrix_platform_pppoe_accounts_customer_id_matrix_platform_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "marketplace"."matrix_platform_customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_pppoe_accounts" ADD CONSTRAINT "matrix_platform_pppoe_accounts_router_id_matrix_platform_routers_id_fk" FOREIGN KEY ("router_id") REFERENCES "marketplace"."matrix_platform_routers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_pppoe_accounts" ADD CONSTRAINT "matrix_platform_pppoe_accounts_package_id_matrix_platform_hotspot_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "marketplace"."matrix_platform_hotspot_packages"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_referral_codes" ADD CONSTRAINT "matrix_platform_referral_codes_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_referral_codes" ADD CONSTRAINT "matrix_platform_referral_codes_account_id_matrix_platform_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "marketplace"."matrix_platform_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_referral_rewards" ADD CONSTRAINT "matrix_platform_referral_rewards_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_referral_rewards" ADD CONSTRAINT "matrix_platform_referral_rewards_account_id_matrix_platform_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "marketplace"."matrix_platform_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_referral_rewards" ADD CONSTRAINT "matrix_platform_referral_rewards_business_referral_fk" FOREIGN KEY ("business_id","referral_id") REFERENCES "marketplace"."matrix_platform_referrals"("business_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_referrals" ADD CONSTRAINT "matrix_platform_referrals_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_referrals" ADD CONSTRAINT "matrix_platform_referrals_referred_account_id_matrix_platform_accounts_id_fk" FOREIGN KEY ("referred_account_id") REFERENCES "marketplace"."matrix_platform_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_referrals" ADD CONSTRAINT "matrix_platform_referrals_business_code_fk" FOREIGN KEY ("business_id","referral_code_id") REFERENCES "marketplace"."matrix_platform_referral_codes"("business_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_routers" ADD CONSTRAINT "matrix_platform_routers_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_routers" ADD CONSTRAINT "matrix_platform_routers_location_id_matrix_platform_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "marketplace"."matrix_platform_locations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_sessions" ADD CONSTRAINT "matrix_platform_sessions_account_id_matrix_platform_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "marketplace"."matrix_platform_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_subscriptions" ADD CONSTRAINT "matrix_platform_subscriptions_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_subscriptions" ADD CONSTRAINT "matrix_platform_subscriptions_plan_id_matrix_platform_subscription_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "marketplace"."matrix_platform_subscription_plans"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_support_comments" ADD CONSTRAINT "matrix_platform_support_comments_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_support_comments" ADD CONSTRAINT "matrix_platform_support_comments_author_account_id_matrix_platform_accounts_id_fk" FOREIGN KEY ("author_account_id") REFERENCES "marketplace"."matrix_platform_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_support_comments" ADD CONSTRAINT "matrix_platform_support_comment_ticket_fk" FOREIGN KEY ("business_id","ticket_id") REFERENCES "marketplace"."matrix_platform_support_tickets"("business_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_support_tickets" ADD CONSTRAINT "matrix_platform_support_tickets_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_support_tickets" ADD CONSTRAINT "matrix_platform_support_tickets_created_by_account_id_matrix_platform_accounts_id_fk" FOREIGN KEY ("created_by_account_id") REFERENCES "marketplace"."matrix_platform_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_voucher_batches" ADD CONSTRAINT "matrix_platform_voucher_batches_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_voucher_batches" ADD CONSTRAINT "matrix_platform_voucher_batches_created_by_matrix_platform_accounts_id_fk" FOREIGN KEY ("created_by") REFERENCES "marketplace"."matrix_platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_voucher_batches" ADD CONSTRAINT "matrix_platform_voucher_batches_package_fk" FOREIGN KEY ("business_id","package_id") REFERENCES "marketplace"."matrix_platform_hotspot_packages"("business_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_vouchers" ADD CONSTRAINT "matrix_platform_vouchers_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_vouchers" ADD CONSTRAINT "matrix_platform_vouchers_package_id_matrix_platform_hotspot_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "marketplace"."matrix_platform_hotspot_packages"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_vouchers" ADD CONSTRAINT "matrix_platform_vouchers_redeemed_by_device_id_matrix_customer_devices_id_fk" FOREIGN KEY ("redeemed_by_device_id") REFERENCES "marketplace"."matrix_customer_devices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_platform_vouchers" ADD CONSTRAINT "matrix_platform_vouchers_business_batch_fk" FOREIGN KEY ("business_id","batch_id") REFERENCES "marketplace"."matrix_platform_voucher_batches"("business_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_pppoe_events" ADD CONSTRAINT "matrix_pppoe_events_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_pppoe_events" ADD CONSTRAINT "matrix_pppoe_events_actor_account_id_matrix_platform_accounts_id_fk" FOREIGN KEY ("actor_account_id") REFERENCES "marketplace"."matrix_platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_pppoe_events" ADD CONSTRAINT "matrix_pppoe_event_account_fk" FOREIGN KEY ("business_id","account_id") REFERENCES "marketplace"."matrix_platform_pppoe_accounts"("business_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."radcheck" ADD CONSTRAINT "radcheck_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_radius_nas" ADD CONSTRAINT "matrix_radius_nas_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_radius_nas" ADD CONSTRAINT "matrix_radius_nas_router_id_matrix_platform_routers_id_fk" FOREIGN KEY ("router_id") REFERENCES "marketplace"."matrix_platform_routers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_radius_sessions" ADD CONSTRAINT "matrix_radius_sessions_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_radius_sessions" ADD CONSTRAINT "matrix_radius_business_nas_fk" FOREIGN KEY ("business_id","nas_id") REFERENCES "marketplace"."matrix_radius_nas"("business_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_radius_sessions" ADD CONSTRAINT "matrix_radius_business_pppoe_fk" FOREIGN KEY ("business_id","pppoe_account_id") REFERENCES "marketplace"."matrix_platform_pppoe_accounts"("business_id","id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_radius_sessions" ADD CONSTRAINT "matrix_radius_business_hotspot_fk" FOREIGN KEY ("business_id","hotspot_session_id") REFERENCES "marketplace"."matrix_platform_hotspot_sessions"("business_id","id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."radreply" ADD CONSTRAINT "radreply_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."radusergroup" ADD CONSTRAINT "radusergroup_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_router_agents" ADD CONSTRAINT "matrix_router_agents_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_router_agents" ADD CONSTRAINT "matrix_router_agents_router_id_matrix_platform_routers_id_fk" FOREIGN KEY ("router_id") REFERENCES "marketplace"."matrix_platform_routers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_router_commands" ADD CONSTRAINT "matrix_router_commands_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_router_commands" ADD CONSTRAINT "matrix_router_commands_router_id_matrix_platform_routers_id_fk" FOREIGN KEY ("router_id") REFERENCES "marketplace"."matrix_platform_routers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_router_commands" ADD CONSTRAINT "matrix_router_commands_agent_id_matrix_router_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "marketplace"."matrix_router_agents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_router_commands" ADD CONSTRAINT "matrix_router_commands_created_by_matrix_platform_accounts_id_fk" FOREIGN KEY ("created_by") REFERENCES "marketplace"."matrix_platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_router_connection_sessions" ADD CONSTRAINT "matrix_router_connection_sessions_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_router_connection_sessions" ADD CONSTRAINT "matrix_router_connection_sessions_router_id_matrix_platform_routers_id_fk" FOREIGN KEY ("router_id") REFERENCES "marketplace"."matrix_platform_routers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_router_connection_sessions" ADD CONSTRAINT "matrix_router_connection_sessions_token_id_matrix_router_provisioning_tokens_id_fk" FOREIGN KEY ("token_id") REFERENCES "marketplace"."matrix_router_provisioning_tokens"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_router_events" ADD CONSTRAINT "matrix_router_events_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_router_events" ADD CONSTRAINT "matrix_router_events_router_id_matrix_platform_routers_id_fk" FOREIGN KEY ("router_id") REFERENCES "marketplace"."matrix_platform_routers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_router_events" ADD CONSTRAINT "matrix_router_events_agent_id_matrix_router_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "marketplace"."matrix_router_agents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_router_heartbeats" ADD CONSTRAINT "matrix_router_heartbeats_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_router_heartbeats" ADD CONSTRAINT "matrix_router_heartbeats_router_id_matrix_platform_routers_id_fk" FOREIGN KEY ("router_id") REFERENCES "marketplace"."matrix_platform_routers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_router_heartbeats" ADD CONSTRAINT "matrix_router_heartbeats_session_id_matrix_router_connection_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "marketplace"."matrix_router_connection_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_router_provisioning_attempts" ADD CONSTRAINT "matrix_router_provisioning_attempts_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_router_provisioning_attempts" ADD CONSTRAINT "matrix_router_provisioning_attempts_router_id_matrix_platform_routers_id_fk" FOREIGN KEY ("router_id") REFERENCES "marketplace"."matrix_platform_routers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_router_provisioning_attempts" ADD CONSTRAINT "matrix_router_provisioning_attempts_token_id_matrix_router_provisioning_tokens_id_fk" FOREIGN KEY ("token_id") REFERENCES "marketplace"."matrix_router_provisioning_tokens"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_router_provisioning_tokens" ADD CONSTRAINT "matrix_router_provisioning_tokens_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_router_provisioning_tokens" ADD CONSTRAINT "matrix_router_provisioning_tokens_router_id_matrix_platform_routers_id_fk" FOREIGN KEY ("router_id") REFERENCES "marketplace"."matrix_platform_routers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_router_snapshots" ADD CONSTRAINT "matrix_router_snapshots_router_id_matrix_platform_routers_id_fk" FOREIGN KEY ("router_id") REFERENCES "marketplace"."matrix_platform_routers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_router_snapshots" ADD CONSTRAINT "matrix_router_snapshots_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_router_sync_history" ADD CONSTRAINT "matrix_router_sync_history_business_id_matrix_platform_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "marketplace"."matrix_platform_businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."matrix_router_sync_history" ADD CONSTRAINT "matrix_router_sync_history_router_id_matrix_platform_routers_id_fk" FOREIGN KEY ("router_id") REFERENCES "marketplace"."matrix_platform_routers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_access_activation_payment_uq" ON "marketplace"."matrix_access_activations" USING btree ("payment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_access_activation_voucher_uq" ON "marketplace"."matrix_access_activations" USING btree ("voucher_id");--> statement-breakpoint
CREATE INDEX "matrix_access_activation_business_status_idx" ON "marketplace"."matrix_access_activations" USING btree ("business_id","status","expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_account_2fa_account_uq" ON "marketplace"."matrix_account_2fa" USING btree ("account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_captive_portals_business_uq" ON "marketplace"."matrix_captive_portals" USING btree ("business_id");--> statement-breakpoint
CREATE INDEX "matrix_customer_devices_business_idx" ON "marketplace"."matrix_customer_devices" USING btree ("business_id","active","last_seen_at");--> statement-breakpoint
CREATE INDEX "matrix_detection_findings_router_idx" ON "marketplace"."matrix_detection_findings" USING btree ("router_id","severity","created_at");--> statement-breakpoint
CREATE INDEX "matrix_detection_scans_router_idx" ON "marketplace"."matrix_detection_scans" USING btree ("router_id","created_at");--> statement-breakpoint
CREATE INDEX "matrix_detection_scans_business_idx" ON "marketplace"."matrix_detection_scans" USING btree ("business_id","created_at");--> statement-breakpoint
CREATE INDEX "matrix_login_attempts_email_idx" ON "marketplace"."matrix_login_attempts" USING btree ("email_normalized","created_at");--> statement-breakpoint
CREATE INDEX "matrix_login_attempts_ip_idx" ON "marketplace"."matrix_login_attempts" USING btree ("ip_hash","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_password_reset_token_hash_uq" ON "marketplace"."matrix_password_reset_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "matrix_password_reset_account_idx" ON "marketplace"."matrix_password_reset_tokens" USING btree ("account_id","expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_platform_accounts_email_uq" ON "marketplace"."matrix_platform_accounts" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_platform_admin_assignments_user_uq" ON "marketplace"."matrix_platform_admin_assignments" USING btree ("marketplace_admin_user_id");--> statement-breakpoint
CREATE INDEX "matrix_platform_audit_business_idx" ON "marketplace"."matrix_platform_audit_logs" USING btree ("business_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_platform_businesses_public_id_uq" ON "marketplace"."matrix_platform_businesses" USING btree ("public_id");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_platform_businesses_slug_uq" ON "marketplace"."matrix_platform_businesses" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_platform_businesses_owner_uq" ON "marketplace"."matrix_platform_businesses" USING btree ("owner_account_id");--> statement-breakpoint
CREATE INDEX "matrix_platform_businesses_status_idx" ON "marketplace"."matrix_platform_businesses" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_platform_customers_business_phone_uq" ON "marketplace"."matrix_platform_customers" USING btree ("business_id","phone");--> statement-breakpoint
CREATE INDEX "matrix_platform_customers_business_idx" ON "marketplace"."matrix_platform_customers" USING btree ("business_id","status");--> statement-breakpoint
CREATE INDEX "matrix_platform_expenses_business_date_idx" ON "marketplace"."matrix_platform_expenses" USING btree ("business_id","incurred_at");--> statement-breakpoint
CREATE INDEX "matrix_platform_packages_business_idx" ON "marketplace"."matrix_platform_hotspot_packages" USING btree ("business_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_platform_packages_business_id_uq" ON "marketplace"."matrix_platform_hotspot_packages" USING btree ("business_id","id");--> statement-breakpoint
CREATE INDEX "matrix_platform_sessions_business_status_idx" ON "marketplace"."matrix_platform_hotspot_sessions" USING btree ("business_id","status","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_platform_invoices_payment_uq" ON "marketplace"."matrix_platform_invoices" USING btree ("payment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_platform_invoices_business_reference_uq" ON "marketplace"."matrix_platform_invoices" USING btree ("business_id","invoice_reference");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_platform_invoices_business_id_uq" ON "marketplace"."matrix_platform_invoices" USING btree ("business_id","id");--> statement-breakpoint
CREATE INDEX "matrix_platform_invoices_business_date_idx" ON "marketplace"."matrix_platform_invoices" USING btree ("business_id","issued_at");--> statement-breakpoint
CREATE INDEX "matrix_platform_leads_business_stage_idx" ON "marketplace"."matrix_platform_leads" USING btree ("business_id","stage","updated_at");--> statement-breakpoint
CREATE INDEX "matrix_platform_leads_business_phone_idx" ON "marketplace"."matrix_platform_leads" USING btree ("business_id","phone");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_platform_ledger_entries_business_idempotency_uq" ON "marketplace"."matrix_platform_ledger_entries" USING btree ("business_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "matrix_platform_ledger_entries_business_date_idx" ON "marketplace"."matrix_platform_ledger_entries" USING btree ("business_id","created_at");--> statement-breakpoint
CREATE INDEX "matrix_platform_locations_business_idx" ON "marketplace"."matrix_platform_locations" USING btree ("business_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_platform_memberships_business_account_uq" ON "marketplace"."matrix_platform_memberships" USING btree ("business_id","account_id");--> statement-breakpoint
CREATE INDEX "matrix_platform_memberships_account_idx" ON "marketplace"."matrix_platform_memberships" USING btree ("account_id","status");--> statement-breakpoint
CREATE INDEX "matrix_platform_messages_business_status_idx" ON "marketplace"."matrix_platform_messages" USING btree ("business_id","status","created_at");--> statement-breakpoint
CREATE INDEX "matrix_platform_notifications_recipient_idx" ON "marketplace"."matrix_platform_notifications" USING btree ("recipient_account_id","read_at","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_platform_payment_configs_business_version_uq" ON "marketplace"."matrix_platform_payment_configs" USING btree ("business_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_platform_payment_configs_business_id_uq" ON "marketplace"."matrix_platform_payment_configs" USING btree ("business_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_platform_payment_configs_active_business_uq" ON "marketplace"."matrix_platform_payment_configs" USING btree ("business_id") WHERE "marketplace"."matrix_platform_payment_configs"."active";--> statement-breakpoint
CREATE INDEX "matrix_platform_payment_configs_business_idx" ON "marketplace"."matrix_platform_payment_configs" USING btree ("business_id","active","version");--> statement-breakpoint
CREATE INDEX "matrix_platform_payments_business_idx" ON "marketplace"."matrix_platform_payments" USING btree ("business_id","purpose","status","created_at");--> statement-breakpoint
CREATE INDEX "matrix_platform_payments_config_idx" ON "marketplace"."matrix_platform_payments" USING btree ("payment_config_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_platform_payments_receipt_uq" ON "marketplace"."matrix_platform_payments" USING btree ("receipt_number");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_pppoe_business_id_uq" ON "marketplace"."matrix_platform_pppoe_accounts" USING btree ("business_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_pppoe_username_uq" ON "marketplace"."matrix_platform_pppoe_accounts" USING btree ("business_id","username");--> statement-breakpoint
CREATE INDEX "matrix_pppoe_business_status_idx" ON "marketplace"."matrix_platform_pppoe_accounts" USING btree ("business_id","status","expires_at");--> statement-breakpoint
CREATE INDEX "matrix_pppoe_customer_idx" ON "marketplace"."matrix_platform_pppoe_accounts" USING btree ("business_id","customer_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_platform_referral_codes_business_id_uq" ON "marketplace"."matrix_platform_referral_codes" USING btree ("business_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_platform_referral_codes_code_uq" ON "marketplace"."matrix_platform_referral_codes" USING btree ("code");--> statement-breakpoint
CREATE INDEX "matrix_platform_referral_codes_business_idx" ON "marketplace"."matrix_platform_referral_codes" USING btree ("business_id","status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_platform_referral_rewards_idempotency_uq" ON "marketplace"."matrix_platform_referral_rewards" USING btree ("business_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "matrix_platform_referral_rewards_business_status_idx" ON "marketplace"."matrix_platform_referral_rewards" USING btree ("business_id","status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_platform_referrals_account_uq" ON "marketplace"."matrix_platform_referrals" USING btree ("referred_account_id");--> statement-breakpoint
CREATE INDEX "matrix_platform_referrals_business_status_idx" ON "marketplace"."matrix_platform_referrals" USING btree ("business_id","status","created_at");--> statement-breakpoint
CREATE INDEX "matrix_platform_routers_business_idx" ON "marketplace"."matrix_platform_routers" USING btree ("business_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_platform_sessions_token_uq" ON "marketplace"."matrix_platform_sessions" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "matrix_platform_sessions_account_idx" ON "marketplace"."matrix_platform_sessions" USING btree ("account_id","expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_platform_subscription_plans_code_uq" ON "marketplace"."matrix_platform_subscription_plans" USING btree ("code");--> statement-breakpoint
CREATE INDEX "matrix_platform_subscriptions_business_status_idx" ON "marketplace"."matrix_platform_subscriptions" USING btree ("business_id","status","expires_at");--> statement-breakpoint
CREATE INDEX "matrix_platform_support_comment_ticket_idx" ON "marketplace"."matrix_platform_support_comments" USING btree ("business_id","ticket_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_platform_support_ticket_business_id_uq" ON "marketplace"."matrix_platform_support_tickets" USING btree ("business_id","id");--> statement-breakpoint
CREATE INDEX "matrix_platform_support_ticket_business_idx" ON "marketplace"."matrix_platform_support_tickets" USING btree ("business_id","status","updated_at");--> statement-breakpoint
CREATE INDEX "matrix_platform_support_ticket_creator_idx" ON "marketplace"."matrix_platform_support_tickets" USING btree ("created_by_account_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_platform_voucher_batches_business_id_uq" ON "marketplace"."matrix_platform_voucher_batches" USING btree ("business_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_platform_voucher_batches_reference_uq" ON "marketplace"."matrix_platform_voucher_batches" USING btree ("business_id","batch_reference");--> statement-breakpoint
CREATE INDEX "matrix_platform_voucher_batches_business_idx" ON "marketplace"."matrix_platform_voucher_batches" USING btree ("business_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_platform_vouchers_code_uq" ON "marketplace"."matrix_platform_vouchers" USING btree ("code_hash");--> statement-breakpoint
CREATE INDEX "matrix_platform_vouchers_business_status_idx" ON "marketplace"."matrix_platform_vouchers" USING btree ("business_id","status");--> statement-breakpoint
CREATE INDEX "matrix_platform_vouchers_batch_idx" ON "marketplace"."matrix_platform_vouchers" USING btree ("business_id","batch_id","created_at");--> statement-breakpoint
CREATE INDEX "matrix_pppoe_events_account_idx" ON "marketplace"."matrix_pppoe_events" USING btree ("business_id","account_id","created_at");--> statement-breakpoint
CREATE INDEX "radcheck_business_username_idx" ON "marketplace"."radcheck" USING btree ("business_id","username");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_radius_nas_business_id_uq" ON "marketplace"."matrix_radius_nas" USING btree ("business_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_radius_nas_router_uq" ON "marketplace"."matrix_radius_nas" USING btree ("business_id","router_id");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_radius_nas_identifier_uq" ON "marketplace"."matrix_radius_nas" USING btree ("business_id","identifier");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_radius_session_uq" ON "marketplace"."matrix_radius_sessions" USING btree ("business_id","nas_id","acct_session_id");--> statement-breakpoint
CREATE INDEX "matrix_radius_sessions_active_idx" ON "marketplace"."matrix_radius_sessions" USING btree ("business_id","status","started_at");--> statement-breakpoint
CREATE INDEX "radreply_business_username_idx" ON "marketplace"."radreply" USING btree ("business_id","username");--> statement-breakpoint
CREATE INDEX "radusergroup_business_username_idx" ON "marketplace"."radusergroup" USING btree ("business_id","username","priority");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_router_agents_agent_uq" ON "marketplace"."matrix_router_agents" USING btree ("agent_id");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_router_agents_router_uq" ON "marketplace"."matrix_router_agents" USING btree ("router_id");--> statement-breakpoint
CREATE INDEX "matrix_router_commands_router_status_idx" ON "marketplace"."matrix_router_commands" USING btree ("router_id","status","queued_at");--> statement-breakpoint
CREATE INDEX "matrix_router_commands_business_status_idx" ON "marketplace"."matrix_router_commands" USING btree ("business_id","status","queued_at");--> statement-breakpoint
CREATE INDEX "matrix_router_connection_router_idx" ON "marketplace"."matrix_router_connection_sessions" USING btree ("router_id","status","last_seen_at");--> statement-breakpoint
CREATE INDEX "matrix_router_events_router_idx" ON "marketplace"."matrix_router_events" USING btree ("router_id","created_at");--> statement-breakpoint
CREATE INDEX "matrix_router_heartbeat_router_idx" ON "marketplace"."matrix_router_heartbeats" USING btree ("router_id","created_at");--> statement-breakpoint
CREATE INDEX "matrix_router_provision_attempt_router_idx" ON "marketplace"."matrix_router_provisioning_attempts" USING btree ("router_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_router_provisioning_token_hash_uq" ON "marketplace"."matrix_router_provisioning_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "matrix_router_provisioning_router_idx" ON "marketplace"."matrix_router_provisioning_tokens" USING btree ("router_id","status","expires_at");--> statement-breakpoint
CREATE INDEX "matrix_router_provisioning_business_idx" ON "marketplace"."matrix_router_provisioning_tokens" USING btree ("business_id","status");--> statement-breakpoint
CREATE INDEX "matrix_router_snapshots_router_idx" ON "marketplace"."matrix_router_snapshots" USING btree ("router_id","snapshot_type","collected_at");--> statement-breakpoint
CREATE INDEX "matrix_router_sync_router_idx" ON "marketplace"."matrix_router_sync_history" USING btree ("router_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "matrix_worker_jobs_name_key_uq" ON "marketplace"."matrix_worker_jobs" USING btree ("job_name","job_key");--> statement-breakpoint
CREATE INDEX "matrix_worker_jobs_ready_idx" ON "marketplace"."matrix_worker_jobs" USING btree ("status","available_at");