ALTER TABLE marketplace.matrix_platform_routers
  ADD COLUMN IF NOT EXISTS gateway_ip varchar(45);
