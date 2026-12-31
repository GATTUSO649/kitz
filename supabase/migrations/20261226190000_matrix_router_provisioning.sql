ALTER TABLE marketplace.matrix_platform_routers
  ADD COLUMN IF NOT EXISTS identity varchar(160),
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS provisioning_status varchar(24) NOT NULL DEFAULT 'not_started';

CREATE TABLE IF NOT EXISTS marketplace.matrix_router_provisioning_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  router_id uuid NOT NULL REFERENCES marketplace.matrix_platform_routers(id) ON DELETE CASCADE,
  token_hash varchar(64) NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  revoked_at timestamptz,
  status varchar(24) NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_router_provisioning_token_hash_uq UNIQUE (token_hash)
);
CREATE INDEX IF NOT EXISTS matrix_router_provisioning_router_idx ON marketplace.matrix_router_provisioning_tokens (router_id, status, expires_at);
CREATE INDEX IF NOT EXISTS matrix_router_provisioning_business_idx ON marketplace.matrix_router_provisioning_tokens (business_id, status);

CREATE TABLE IF NOT EXISTS marketplace.matrix_router_provisioning_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  router_id uuid NOT NULL REFERENCES marketplace.matrix_platform_routers(id) ON DELETE CASCADE,
  token_id uuid NOT NULL REFERENCES marketplace.matrix_router_provisioning_tokens(id) ON DELETE CASCADE,
  stage varchar(32) NOT NULL,
  status varchar(24) NOT NULL,
  ip_address varchar(45),
  user_agent varchar(255),
  details text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS matrix_router_provision_attempt_router_idx ON marketplace.matrix_router_provisioning_attempts (router_id, created_at);

CREATE TABLE IF NOT EXISTS marketplace.matrix_router_connection_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  router_id uuid NOT NULL REFERENCES marketplace.matrix_platform_routers(id) ON DELETE CASCADE,
  token_id uuid NOT NULL REFERENCES marketplace.matrix_router_provisioning_tokens(id) ON DELETE CASCADE,
  session_secret_hash varchar(64) NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'pending',
  ip_address varchar(45),
  connected_at timestamptz,
  last_seen_at timestamptz,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS matrix_router_connection_router_idx ON marketplace.matrix_router_connection_sessions (router_id, status, last_seen_at);

CREATE TABLE IF NOT EXISTS marketplace.matrix_router_heartbeats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  router_id uuid NOT NULL REFERENCES marketplace.matrix_platform_routers(id) ON DELETE CASCADE,
  session_id uuid REFERENCES marketplace.matrix_router_connection_sessions(id) ON DELETE CASCADE,
  identity varchar(160),
  model varchar(120),
  routeros_version varchar(80),
  ip_address varchar(45),
  uptime_seconds integer,
  cpu_usage integer,
  memory_usage_percent integer,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS matrix_router_heartbeat_router_idx ON marketplace.matrix_router_heartbeats (router_id, created_at);

CREATE TABLE IF NOT EXISTS marketplace.matrix_router_sync_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  router_id uuid NOT NULL REFERENCES marketplace.matrix_platform_routers(id) ON DELETE CASCADE,
  sync_type varchar(40) NOT NULL,
  status varchar(24) NOT NULL,
  details text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS matrix_router_sync_router_idx ON marketplace.matrix_router_sync_history (router_id, created_at);

GRANT USAGE ON SCHEMA marketplace TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.matrix_router_provisioning_tokens TO markethub_runtime;
GRANT SELECT, INSERT ON TABLE marketplace.matrix_router_provisioning_attempts TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.matrix_router_connection_sessions TO markethub_runtime;
GRANT SELECT, INSERT ON TABLE marketplace.matrix_router_heartbeats TO markethub_runtime;
GRANT SELECT, INSERT ON TABLE marketplace.matrix_router_sync_history TO markethub_runtime;
