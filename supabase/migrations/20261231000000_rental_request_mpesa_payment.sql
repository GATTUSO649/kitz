ALTER TABLE marketplace.marketplace_payments
  DROP CONSTRAINT IF EXISTS marketplace_payments_purpose_ck;

ALTER TABLE marketplace.marketplace_payments
  ADD CONSTRAINT marketplace_payments_purpose_ck
  CHECK (purpose IN ('PRODUCT_PUBLICATION', 'CONTACT_UNLOCK', 'RENTAL_REQUEST'));

COMMENT ON CONSTRAINT marketplace_payments_purpose_ck ON marketplace.marketplace_payments
  IS 'Permits Marketplace publication, contact unlock, and rental booking Daraja payments.';
