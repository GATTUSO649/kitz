ALTER TABLE marketplace.matrix_platform_hotspot_packages
  ADD COLUMN IF NOT EXISTS sync_status varchar(32) NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS sync_error text,
  ADD COLUMN IF NOT EXISTS synced_at timestamptz,
  ADD COLUMN IF NOT EXISTS router_profile_name varchar(80);
