CREATE TABLE "marketplace"."marketplace_product_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"payment_id" uuid,
	"customer_name" varchar(120) NOT NULL,
	"rating" integer NOT NULL,
	"body" varchar(2000) NOT NULL,
	"status" varchar(24) DEFAULT 'published' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketplace_product_reviews_rating_ck" CHECK ("marketplace"."marketplace_product_reviews"."rating" >= 1 AND "marketplace"."marketplace_product_reviews"."rating" <= 5),
	CONSTRAINT "marketplace_product_reviews_status_ck" CHECK ("marketplace"."marketplace_product_reviews"."status" IN ('published', 'hidden', 'removed'))
);
--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_product_reviews" ADD CONSTRAINT "marketplace_product_reviews_product_id_marketplace_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "marketplace"."marketplace_products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_product_reviews" ADD CONSTRAINT "marketplace_product_reviews_payment_id_marketplace_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "marketplace"."marketplace_payments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "marketplace_product_reviews_product_idx" ON "marketplace"."marketplace_product_reviews" USING btree ("product_id","status","created_at");--> statement-breakpoint
CREATE INDEX "marketplace_product_reviews_payment_idx" ON "marketplace"."marketplace_product_reviews" USING btree ("payment_id");