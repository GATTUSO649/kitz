ALTER TABLE "marketplace"."marketplace_shop_rental_application" DROP CONSTRAINT IF EXISTS "marketplace_shop_rental_application_status_ck";
--> statement-breakpoint
ALTER TABLE "marketplace"."marketplace_shop_rental_application" ADD CONSTRAINT "marketplace_shop_rental_application_status_ck" CHECK ("marketplace"."marketplace_shop_rental_application"."status" IN ('draft', 'submitted', 'under_review', 'additional_info_required', 'approved', 'rejected', 'withdrawn'));
