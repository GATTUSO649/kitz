GRANT SELECT, UPDATE (mpesa_till_number)
ON TABLE marketplace.marketplace_shops
TO markethub_runtime;

COMMENT ON COLUMN marketplace.marketplace_shops.mpesa_till_number
  IS 'Business M-Pesa Till number used for customer rental payments. Kits remain on the shared Kitz payment route.';
