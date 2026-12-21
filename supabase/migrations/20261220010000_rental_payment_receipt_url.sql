-- Repair the rental payment receipt column used by the seller and admin payment APIs.
ALTER TABLE marketplace.marketplace_rental_payments
  ADD COLUMN IF NOT EXISTS receipt_url varchar(2048);
