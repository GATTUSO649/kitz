CREATE TABLE IF NOT EXISTS marketplace.matrix_radius_nas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  router_id uuid NOT NULL REFERENCES marketplace.matrix_platform_routers(id) ON DELETE CASCADE,
  name varchar(160) NOT NULL,
  identifier varchar(255) NOT NULL,
  secret_encrypted text,
  coa_port integer NOT NULL DEFAULT 3799,
  status varchar(24) NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_radius_nas_business_id_uq UNIQUE (business_id, id),
  CONSTRAINT matrix_radius_nas_router_uq UNIQUE (business_id, router_id),
  CONSTRAINT matrix_radius_nas_identifier_uq UNIQUE (business_id, identifier),
  CONSTRAINT matrix_radius_nas_status_ck CHECK (status IN ('active', 'disabled')),
  CONSTRAINT matrix_radius_nas_coa_port_ck CHECK (coa_port BETWEEN 1 AND 65535)
);

CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_pppoe_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES marketplace.matrix_platform_customers(id) ON DELETE RESTRICT,
  router_id uuid NOT NULL REFERENCES marketplace.matrix_platform_routers(id) ON DELETE RESTRICT,
  package_id uuid NOT NULL REFERENCES marketplace.matrix_platform_hotspot_packages(id) ON DELETE RESTRICT,
  username varchar(160) NOT NULL,
  password_encrypted text NOT NULL,
  ip_assignment varchar(24) NOT NULL DEFAULT 'pool',
  static_ip inet,
  status varchar(24) NOT NULL DEFAULT 'active',
  expires_at timestamptz,
  suspended_at timestamptz,
  suspended_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_pppoe_business_id_uq UNIQUE (business_id, id),
  CONSTRAINT matrix_pppoe_username_uq UNIQUE (business_id, username),
  CONSTRAINT matrix_pppoe_ip_assignment_ck CHECK (ip_assignment IN ('pool', 'static')),
  CONSTRAINT matrix_pppoe_status_ck CHECK (status IN ('active', 'suspended', 'expired', 'disabled'))
);

CREATE UNIQUE INDEX IF NOT EXISTS matrix_platform_hotspot_sessions_business_id_uq
  ON marketplace.matrix_platform_hotspot_sessions (business_id, id);

CREATE TABLE IF NOT EXISTS marketplace.matrix_radius_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  nas_id uuid NOT NULL,
  pppoe_account_id uuid,
  hotspot_session_id uuid,
  acct_session_id varchar(128) NOT NULL,
  username varchar(160) NOT NULL,
  framed_ip inet,
  calling_station_id varchar(64),
  started_at timestamptz NOT NULL,
  ended_at timestamptz,
  status varchar(24) NOT NULL DEFAULT 'active',
  bytes_in bigint NOT NULL DEFAULT 0,
  bytes_out bigint NOT NULL DEFAULT 0,
  packets_in bigint NOT NULL DEFAULT 0,
  packets_out bigint NOT NULL DEFAULT 0,
  termination_cause varchar(80),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_radius_business_nas_fk FOREIGN KEY (business_id, nas_id)
    REFERENCES marketplace.matrix_radius_nas (business_id, id) ON DELETE RESTRICT,
  CONSTRAINT matrix_radius_business_pppoe_fk FOREIGN KEY (business_id, pppoe_account_id)
    REFERENCES marketplace.matrix_platform_pppoe_accounts (business_id, id) ON DELETE SET NULL,
  CONSTRAINT matrix_radius_business_hotspot_fk FOREIGN KEY (business_id, hotspot_session_id)
    REFERENCES marketplace.matrix_platform_hotspot_sessions (business_id, id) ON DELETE SET NULL,
  CONSTRAINT matrix_radius_session_uq UNIQUE (business_id, nas_id, acct_session_id),
  CONSTRAINT matrix_radius_status_ck CHECK (status IN ('active', 'stopped', 'expired', 'rejected')),
  CONSTRAINT matrix_radius_bytes_ck CHECK (bytes_in >= 0 AND bytes_out >= 0 AND packets_in >= 0 AND packets_out >= 0)
);

CREATE TABLE IF NOT EXISTS marketplace.radcheck (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  username varchar(64) NOT NULL,
  attribute varchar(64) NOT NULL,
  op varchar(2) NOT NULL DEFAULT ':=',
  value varchar(253) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS radcheck_business_username_idx ON marketplace.radcheck (business_id, username);

CREATE TABLE IF NOT EXISTS marketplace.radreply (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  username varchar(64) NOT NULL,
  attribute varchar(64) NOT NULL,
  op varchar(2) NOT NULL DEFAULT ':=',
  value varchar(253) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS radreply_business_username_idx ON marketplace.radreply (business_id, username);

CREATE TABLE IF NOT EXISTS marketplace.radacct (
  radacctid bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  nasipaddress inet,
  nasportid varchar(15),
  nasporttype varchar(32),
  username varchar(64),
  acctsessionid varchar(64) NOT NULL,
  acctuniqueid varchar(32) NOT NULL,
  acctstarttime timestamptz,
  acctstoptime timestamptz,
  acctsessiontime bigint,
  acctinputoctets bigint,
  acctoutputoctets bigint,
  framedipaddress inet,
  callingstationid varchar(50),
  calledstationid varchar(50),
  terminatecause varchar(32),
  servicetype varchar(32),
  framedprotocol varchar(32),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT radacct_business_unique_uq UNIQUE (business_id, acctuniqueid)
);
CREATE INDEX IF NOT EXISTS radacct_business_username_idx ON marketplace.radacct (business_id, username, acctstarttime DESC);

CREATE TABLE IF NOT EXISTS marketplace.radpostauth (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  username varchar(64) NOT NULL,
  pass varchar(64),
  reply varchar(32),
  authdate timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS marketplace.radgroupcheck (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  groupname varchar(64) NOT NULL,
  attribute varchar(64) NOT NULL,
  op varchar(2) NOT NULL DEFAULT ':=',
  value varchar(253) NOT NULL
);

CREATE TABLE IF NOT EXISTS marketplace.radgroupreply (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  groupname varchar(64) NOT NULL,
  attribute varchar(64) NOT NULL,
  op varchar(2) NOT NULL DEFAULT ':=',
  value varchar(253) NOT NULL
);

CREATE TABLE IF NOT EXISTS marketplace.radusergroup (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  username varchar(64) NOT NULL,
  groupname varchar(64) NOT NULL,
  priority integer NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS radusergroup_business_username_idx ON marketplace.radusergroup (business_id, username, priority);

CREATE TABLE IF NOT EXISTS marketplace.matrix_pppoe_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  account_id uuid NOT NULL,
  actor_account_id uuid REFERENCES marketplace.matrix_platform_accounts(id) ON DELETE SET NULL,
  event_type varchar(40) NOT NULL,
  previous_status varchar(24),
  next_status varchar(24),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_pppoe_event_account_fk FOREIGN KEY (business_id, account_id)
    REFERENCES marketplace.matrix_platform_pppoe_accounts (business_id, id) ON DELETE CASCADE,
  CONSTRAINT matrix_pppoe_event_type_ck CHECK (event_type IN ('created', 'updated', 'suspended', 'reactivated', 'expired', 'credentials_reset', 'deleted', 'disconnect_requested', 'disconnect_confirmed'))
);

CREATE INDEX IF NOT EXISTS matrix_pppoe_business_status_idx
  ON marketplace.matrix_platform_pppoe_accounts (business_id, status, expires_at);
CREATE INDEX IF NOT EXISTS matrix_pppoe_customer_idx
  ON marketplace.matrix_platform_pppoe_accounts (business_id, customer_id, status);
CREATE INDEX IF NOT EXISTS matrix_radius_sessions_active_idx
  ON marketplace.matrix_radius_sessions (business_id, status, started_at DESC);
CREATE INDEX IF NOT EXISTS matrix_pppoe_events_account_idx
  ON marketplace.matrix_pppoe_events (business_id, account_id, created_at DESC);

ALTER TABLE marketplace.matrix_radius_nas ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_platform_pppoe_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_radius_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.radcheck ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.radreply ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.radacct ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.radpostauth ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.radgroupcheck ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.radgroupreply ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.radusergroup ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_pppoe_events ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA marketplace TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.matrix_radius_nas TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE marketplace.matrix_platform_pppoe_accounts TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.matrix_radius_sessions TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE marketplace.radcheck TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE marketplace.radreply TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.radacct TO markethub_runtime;
GRANT SELECT, INSERT ON TABLE marketplace.radpostauth TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE marketplace.radgroupcheck TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE marketplace.radgroupreply TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE marketplace.radusergroup TO markethub_runtime;
GRANT SELECT, INSERT ON TABLE marketplace.matrix_pppoe_events TO markethub_runtime;
CREATE POLICY matrix_runtime_all ON marketplace.matrix_radius_nas FOR ALL TO markethub_runtime USING (true) WITH CHECK (true);
CREATE POLICY matrix_runtime_all ON marketplace.matrix_platform_pppoe_accounts FOR ALL TO markethub_runtime USING (true) WITH CHECK (true);
CREATE POLICY matrix_runtime_all ON marketplace.matrix_radius_sessions FOR ALL TO markethub_runtime USING (true) WITH CHECK (true);
CREATE POLICY matrix_runtime_all ON marketplace.radcheck FOR ALL TO markethub_runtime USING (true) WITH CHECK (true);
CREATE POLICY matrix_runtime_all ON marketplace.radreply FOR ALL TO markethub_runtime USING (true) WITH CHECK (true);
CREATE POLICY matrix_runtime_all ON marketplace.radacct FOR ALL TO markethub_runtime USING (true) WITH CHECK (true);
CREATE POLICY matrix_runtime_all ON marketplace.radpostauth FOR ALL TO markethub_runtime USING (true) WITH CHECK (true);
CREATE POLICY matrix_runtime_all ON marketplace.radgroupcheck FOR ALL TO markethub_runtime USING (true) WITH CHECK (true);
CREATE POLICY matrix_runtime_all ON marketplace.radgroupreply FOR ALL TO markethub_runtime USING (true) WITH CHECK (true);
CREATE POLICY matrix_runtime_all ON marketplace.radusergroup FOR ALL TO markethub_runtime USING (true) WITH CHECK (true);
CREATE POLICY matrix_runtime_all ON marketplace.matrix_pppoe_events FOR ALL TO markethub_runtime USING (true) WITH CHECK (true);
