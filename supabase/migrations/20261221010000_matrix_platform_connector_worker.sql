BEGIN;

CREATE TABLE IF NOT EXISTS marketplace.matrix_router_agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  router_id uuid NOT NULL REFERENCES marketplace.matrix_platform_routers(id) ON DELETE CASCADE,
  agent_id varchar(128) NOT NULL,
  public_key text,
  token_hash varchar(64),
  status varchar(24) NOT NULL DEFAULT 'pending',
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_router_agents_status_ck CHECK (status IN ('pending','active','disabled','revoked'))
);
CREATE UNIQUE INDEX IF NOT EXISTS matrix_router_agents_agent_uq ON marketplace.matrix_router_agents(agent_id);
CREATE UNIQUE INDEX IF NOT EXISTS matrix_router_agents_router_uq ON marketplace.matrix_router_agents(router_id);

CREATE TABLE IF NOT EXISTS marketplace.matrix_router_commands (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  router_id uuid NOT NULL REFERENCES marketplace.matrix_platform_routers(id) ON DELETE CASCADE,
  agent_id uuid REFERENCES marketplace.matrix_router_agents(id) ON DELETE SET NULL,
  command_type varchar(80) NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status varchar(24) NOT NULL DEFAULT 'queued',
  result jsonb,
  error text,
  queued_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  completed_at timestamptz,
  expires_at timestamptz NOT NULL,
  created_by uuid REFERENCES marketplace.matrix_platform_accounts(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_router_commands_status_ck CHECK (status IN ('queued','sent','running','succeeded','failed','expired','cancelled'))
);
CREATE INDEX IF NOT EXISTS matrix_router_commands_router_status_idx ON marketplace.matrix_router_commands(router_id, status, queued_at);
CREATE INDEX IF NOT EXISTS matrix_router_commands_business_status_idx ON marketplace.matrix_router_commands(business_id, status, queued_at);

CREATE TABLE IF NOT EXISTS marketplace.matrix_router_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  router_id uuid NOT NULL REFERENCES marketplace.matrix_platform_routers(id) ON DELETE CASCADE,
  agent_id uuid REFERENCES marketplace.matrix_router_agents(id) ON DELETE SET NULL,
  event_type varchar(80) NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  severity varchar(24) NOT NULL DEFAULT 'info',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_router_events_severity_ck CHECK (severity IN ('debug','info','warning','error','critical'))
);
CREATE INDEX IF NOT EXISTS matrix_router_events_router_idx ON marketplace.matrix_router_events(router_id, created_at);

CREATE TABLE IF NOT EXISTS marketplace.matrix_worker_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_name varchar(80) NOT NULL,
  job_key varchar(160) NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'queued',
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  attempts integer NOT NULL DEFAULT 0,
  maximum_attempts integer NOT NULL DEFAULT 5,
  available_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  completed_at timestamptz,
  failed_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_worker_jobs_status_ck CHECK (status IN ('queued','running','succeeded','failed','cancelled'))
);
CREATE UNIQUE INDEX IF NOT EXISTS matrix_worker_jobs_name_key_uq ON marketplace.matrix_worker_jobs(job_name, job_key);
CREATE INDEX IF NOT EXISTS matrix_worker_jobs_ready_idx ON marketplace.matrix_worker_jobs(status, available_at);

CREATE TABLE IF NOT EXISTS marketplace.matrix_worker_locks (
  lock_name varchar(120) PRIMARY KEY,
  owner_id varchar(160) NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE marketplace.matrix_platform_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_platform_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_platform_businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_platform_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_platform_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_platform_routers ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_platform_hotspot_packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_platform_customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_platform_hotspot_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_platform_vouchers ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_platform_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_platform_subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_platform_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_platform_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_platform_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_router_agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_router_commands ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_router_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_worker_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_worker_locks ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE runtime_role text;
DECLARE matrix_relation text;
BEGIN
  runtime_role := NULLIF(current_setting('application.markethub.runtime_role', true), '');
  IF runtime_role IS NULL AND to_regrole('markethub_runtime') IS NOT NULL THEN runtime_role := 'markethub_runtime'; END IF;
  IF runtime_role IS NOT NULL THEN
    EXECUTE format('GRANT USAGE ON SCHEMA marketplace TO %I', runtime_role);
    FOR matrix_relation IN
      SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='marketplace' AND c.relkind IN ('r','p') AND c.relname LIKE 'matrix_%'
    LOOP
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE marketplace.%I TO %I', matrix_relation, runtime_role);
    END LOOP;
    FOR matrix_relation IN
      SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='marketplace' AND c.relkind IN ('r','p') AND c.relname LIKE 'matrix_%'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS matrix_runtime_all ON marketplace.%I', matrix_relation);
      EXECUTE format('CREATE POLICY matrix_runtime_all ON marketplace.%I FOR ALL TO %I USING (true) WITH CHECK (true)', matrix_relation, runtime_role);
    END LOOP;

  END IF;
END $$;

COMMIT;
