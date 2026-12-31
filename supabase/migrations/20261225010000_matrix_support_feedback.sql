CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  created_by_account_id uuid NOT NULL REFERENCES marketplace.matrix_platform_accounts(id) ON DELETE RESTRICT,
  category varchar(32) NOT NULL,
  subject varchar(180) NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'open',
  priority varchar(16) NOT NULL DEFAULT 'normal',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  CONSTRAINT matrix_platform_support_ticket_category_ck CHECK (category IN ('billing', 'network', 'account', 'feedback', 'other')),
  CONSTRAINT matrix_platform_support_ticket_status_ck CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
  CONSTRAINT matrix_platform_support_ticket_priority_ck CHECK (priority IN ('low', 'normal', 'high', 'urgent'))
);
CREATE UNIQUE INDEX IF NOT EXISTS matrix_platform_support_ticket_business_id_uq
  ON marketplace.matrix_platform_support_tickets (business_id, id);
CREATE INDEX IF NOT EXISTS matrix_platform_support_ticket_business_idx
  ON marketplace.matrix_platform_support_tickets (business_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS matrix_platform_support_ticket_creator_idx
  ON marketplace.matrix_platform_support_tickets (created_by_account_id, created_at DESC);

CREATE TABLE IF NOT EXISTS marketplace.matrix_platform_support_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES marketplace.matrix_platform_businesses(id) ON DELETE CASCADE,
  ticket_id uuid NOT NULL,
  author_account_id uuid NOT NULL REFERENCES marketplace.matrix_platform_accounts(id) ON DELETE RESTRICT,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matrix_platform_support_comment_body_ck CHECK (char_length(body) BETWEEN 1 AND 5000),
  CONSTRAINT matrix_platform_support_comment_ticket_fk FOREIGN KEY (business_id, ticket_id)
    REFERENCES marketplace.matrix_platform_support_tickets (business_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS matrix_platform_support_comment_ticket_idx
  ON marketplace.matrix_platform_support_comments (business_id, ticket_id, created_at);

ALTER TABLE marketplace.matrix_platform_support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.matrix_platform_support_comments ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA marketplace TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.matrix_platform_support_tickets TO markethub_runtime;
GRANT SELECT, INSERT ON TABLE marketplace.matrix_platform_support_comments TO markethub_runtime;
CREATE POLICY matrix_runtime_all ON marketplace.matrix_platform_support_tickets
  FOR ALL TO markethub_runtime USING (true) WITH CHECK (true);
CREATE POLICY matrix_runtime_all ON marketplace.matrix_platform_support_comments
  FOR ALL TO markethub_runtime USING (true) WITH CHECK (true);