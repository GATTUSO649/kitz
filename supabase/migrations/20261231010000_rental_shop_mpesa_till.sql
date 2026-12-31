ALTER TABLE marketplace.marketplace_shops
  ADD COLUMN IF NOT EXISTS mpesa_till_number varchar(20);

ALTER TABLE marketplace.marketplace_shops
  DROP CONSTRAINT IF EXISTS marketplace_shops_mpesa_till_ck;

ALTER TABLE marketplace.marketplace_shops
  ADD CONSTRAINT marketplace_shops_mpesa_till_ck
  CHECK (mpesa_till_number IS NULL OR mpesa_till_number ~ '^[0-9]{5,20}$');

COMMENT ON COLUMN marketplace.marketplace_shops.mpesa_till_number
  IS 'Business M-Pesa Till number used for customer rental payments. Kits remain on the shared Kitz payment route.';
