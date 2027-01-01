ALTER TABLE marketplace.marketplace_shops
  ADD COLUMN IF NOT EXISTS delivery_locations text NOT NULL DEFAULT '[]';

COMMENT ON COLUMN marketplace.marketplace_shops.delivery_locations IS 'JSON array of owner-configured rental shop delivery and collection locations.';

DO $migration$
DECLARE runtime_role text := 'markethub_runtime';
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = runtime_role) THEN
    EXECUTE format('GRANT SELECT, UPDATE (delivery_locations) ON TABLE marketplace.marketplace_shops TO %I', runtime_role);
  END IF;
END
$migration$;
