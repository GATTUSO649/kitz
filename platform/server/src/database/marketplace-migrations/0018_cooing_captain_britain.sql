CREATE TABLE "marketplace"."marketplace_product_rental_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" varchar(24) NOT NULL,
	"product_id" uuid NOT NULL,
	"shop_id" uuid NOT NULL,
	"customer_name" varchar(160) NOT NULL,
	"customer_phone" varchar(16) NOT NULL,
	"customer_email" varchar(254),
	"county" varchar(100),
	"town" varchar(100),
	"area" varchar(160),
	"start_at" timestamp with time zone NOT NULL,
	"end_at" timestamp with time zone NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"daily_rate_kes" bigint NOT NULL,
	"estimated_total_kes" bigint NOT NULL,
	"notes" text,
	"status" varchar(24) DEFAULT 'pending' NOT NULL,
	"seller_response" text,
	"accepted_at" timestamp with time zone,
	"declined_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketplace_product_rental_requests_quantity_ck" CHECK ("marketplace"."marketplace_product_rental_requests"."quantity" > 0 AND "marketplace"."marketplace_product_rental_requests"."quantity" <= 5),
	CONSTRAINT "marketplace_product_rental_requests_status_ck" CHECK ("marketplace"."marketplace_product_rental_requests"."status" IN ('pending', 'accepted', 'active', 'completed', 'declined', 'cancelled', 'expired'))
);
--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_product_rental_requests" ADD CONSTRAINT "marketplace_product_rental_requests_product_id_marketplace_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "marketplace"."marketplace_products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_product_rental_requests" ADD CONSTRAINT "marketplace_product_rental_requests_shop_id_marketplace_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "marketplace"."marketplace_shops"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "marketplace_product_rental_requests_reference_uq" ON "marketplace"."marketplace_product_rental_requests" USING btree ("reference");--> statement-breakpoint
CREATE INDEX "marketplace_product_rental_requests_product_status_idx" ON "marketplace"."marketplace_product_rental_requests" USING btree ("product_id","status","start_at","end_at");--> statement-breakpoint
CREATE INDEX "marketplace_product_rental_requests_shop_status_idx" ON "marketplace"."marketplace_product_rental_requests" USING btree ("shop_id","status","created_at");