-- MarketHub shop application lifecycle expansion.
-- Prepared only; apply only through the reviewed Supabase migration workflow.

ALTER TABLE marketplace.marketplace_shop_rental_application
  DROP CONSTRAINT IF EXISTS marketplace_shop_rental_application_status_ck;

UPDATE marketplace.marketplace_shop_rental_application
SET status = 'submitted', updated_at = now()
WHERE status = 'pending';

UPDATE marketplace.marketplace_shop_rental_application
SET status = 'rejected', updated_at = now()
WHERE status = 'declined';

ALTER TABLE marketplace.marketplace_shop_rental_application
  ADD CONSTRAINT marketplace_shop_rental_application_status_ck
  CHECK (status IN (
    'draft',
    'submitted',
    'under_review',
    'additional_info_required',
    'approved',
    'rejected',
    'withdrawn'
  ));
