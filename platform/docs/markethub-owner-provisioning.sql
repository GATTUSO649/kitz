-- OWNER-EXECUTED ONLY. This provisions local MarketHub identities in the
-- existing Supabase postgres database / marketplace schema. It does not create
-- application tables, change RLS, set passwords, alter public ACLs, modify the
-- Supabase migration ledger, or touch Kitz data.
--
-- Execute only after the actual Supabase project has been confirmed in the
-- Supabase Dashboard, owner authorization is recorded, a backup has been
-- restored successfully to a separate verification environment, and the
-- read-only preflight has passed. Use an owner-controlled SQL session.
-- Pre-execution expected results: database postgres; marketplace schema exists;
-- 39 application tables plus the separate Drizzle ledger; both shop-rental root
-- IDs are present in the Supabase ledger; existing application table owners are
-- current_user or markethub_schema_owner; no PUBLIC application-table/sequence
-- grants; no MarketHub login role owns or has DML access to public objects.
-- If any check fails, stop and investigate; do not broaden these predicates.
-- Passwords are placeholders managed later in approved secret storage.
-- This script deliberately transfers ownership of only the 39 Marketplace
-- application tables to a non-login DDL owner. Review that ownership change.

BEGIN;

DO $precheck$
DECLARE
  current_role record;
  app_table_count integer;
  unexpected_owners integer;
  public_table_grants integer;
  public_sequence_grants integer;
  role_name text;
BEGIN
  IF current_database() <> 'postgres' THEN
    RAISE EXCEPTION 'Wrong database. Expected postgres; no changes applied.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'marketplace') THEN
    RAISE EXCEPTION 'Marketplace schema is missing; stop and reconcile before provisioning.';
  END IF;

  SELECT count(*)::integer INTO app_table_count
  FROM pg_class AS relation
  JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
  WHERE namespace.nspname = 'marketplace'
    AND relation.relkind IN ('r', 'p')
    AND relation.relname <> '__drizzle_migrations';

  IF app_table_count <> 39 THEN
    RAISE EXCEPTION 'Expected 39 existing Marketplace application tables; found %. Stop without rebuilding.', app_table_count;
  END IF;

  IF to_regclass('supabase_migrations.schema_migrations') IS NULL THEN
    RAISE EXCEPTION 'Supabase migration ledger is unavailable; stop and confirm project identity.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version::text = '20261121000001')
     OR NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version::text = '20261122000001') THEN
    RAISE EXCEPTION 'Shop-rental root migrations are not both recorded; reconcile history before role provisioning.';
  END IF;

  SELECT rolsuper, rolcreaterole INTO current_role FROM pg_roles WHERE rolname = current_user;
  IF NOT COALESCE(current_role.rolsuper OR current_role.rolcreaterole, false) THEN
    RAISE EXCEPTION 'Current owner role cannot safely administer roles.';
  END IF;

  SELECT count(*)::integer INTO unexpected_owners
  FROM pg_class AS relation
  JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
  WHERE namespace.nspname = 'marketplace'
    AND relation.relkind IN ('r', 'p')
    AND relation.relname <> '__drizzle_migrations'
    AND pg_get_userbyid(relation.relowner) NOT IN (current_user, 'markethub_schema_owner');
  IF unexpected_owners > 0 THEN
    RAISE EXCEPTION 'Some Marketplace application tables have an unexpected owner. No ownership changes applied.';
  END IF;

  SELECT count(DISTINCT relation.oid)::integer INTO public_table_grants
  FROM pg_class AS relation
  JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
  CROSS JOIN LATERAL aclexplode(COALESCE(relation.relacl, acldefault('r', relation.relowner))) AS acl
  WHERE namespace.nspname IN ('marketplace', 'public')
    AND relation.relkind IN ('r', 'p', 'v', 'm', 'f')
    AND acl.grantee = 0
    AND acl.privilege_type IN ('SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER');
  IF public_table_grants > 0 THEN
    RAISE EXCEPTION 'PUBLIC has table privileges in marketplace or public. Owner review is required; no shared ACL changes were attempted.';
  END IF;

  SELECT count(DISTINCT relation.oid)::integer INTO public_sequence_grants
  FROM pg_class AS relation
  JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
  CROSS JOIN LATERAL aclexplode(COALESCE(relation.relacl, acldefault('S', relation.relowner))) AS acl
  WHERE namespace.nspname IN ('marketplace', 'public')
    AND relation.relkind = 'S'
    AND acl.grantee = 0
    AND acl.privilege_type IN ('USAGE', 'SELECT', 'UPDATE');
  IF public_sequence_grants > 0 THEN
    RAISE EXCEPTION 'PUBLIC has sequence privileges in marketplace or public. Owner review is required; no shared ACL changes were attempted.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_auth_members AS membership
    JOIN pg_roles AS member_role ON member_role.oid = membership.member
    WHERE member_role.rolname IN ('markethub_runtime', 'markethub_preflight', 'markethub_schema_owner')
  ) THEN
    RAISE EXCEPTION 'Runtime, preflight, or schema-owner role has existing role memberships. Review before provisioning.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_auth_members AS membership
    JOIN pg_roles AS member_role ON member_role.oid = membership.member
    JOIN pg_roles AS parent_role ON parent_role.oid = membership.roleid
    WHERE member_role.rolname = 'markethub_migrator'
      AND parent_role.rolname <> 'markethub_schema_owner'
  ) THEN
    RAISE EXCEPTION 'Migration role has unrelated memberships. Review before provisioning.';
  END IF;

  FOREACH role_name IN ARRAY ARRAY['markethub_runtime', 'markethub_migrator', 'markethub_preflight', 'markethub_schema_owner'] LOOP
    IF EXISTS (
      SELECT 1 FROM pg_class AS relation
      JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
      JOIN pg_roles AS role ON role.oid = relation.relowner
      WHERE namespace.nspname = 'public'
        AND relation.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
        AND role.rolname = role_name
    ) THEN
      RAISE EXCEPTION 'Role % owns a public-schema object. No Kitz ownership changes are permitted.', role_name;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles AS grantee WHERE grantee.rolname = role_name AND has_schema_privilege(grantee.oid, 'public', 'CREATE')) THEN
      RAISE EXCEPTION 'Role % can CREATE in public. Owner review is required; no Kitz ACL changes will be attempted.', role_name;
    END IF;

    IF EXISTS (
      SELECT 1 FROM pg_class AS relation
      JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
      JOIN pg_roles AS grantee ON grantee.rolname = role_name
      WHERE namespace.nspname = 'public'
        AND relation.relkind IN ('r', 'p', 'v', 'm', 'f')
        AND (has_table_privilege(grantee.oid, relation.oid, 'SELECT')
          OR has_table_privilege(grantee.oid, relation.oid, 'INSERT')
          OR has_table_privilege(grantee.oid, relation.oid, 'UPDATE')
          OR has_table_privilege(grantee.oid, relation.oid, 'DELETE')
          OR has_table_privilege(grantee.oid, relation.oid, 'TRUNCATE'))
    ) THEN
      RAISE EXCEPTION 'Role % has effective DML access to public objects. Owner review is required; no Kitz ACL changes will be attempted.', role_name;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name AND (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)) THEN
      RAISE EXCEPTION 'Existing role % has elevated attributes. Review before provisioning.', role_name;
    END IF;
  END LOOP;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'markethub_schema_owner' AND rolcanlogin) THEN
    RAISE EXCEPTION 'Existing markethub_schema_owner can log in. Owner review required before changing it.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_class AS relation
    JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
    JOIN pg_roles AS role ON role.oid = relation.relowner
    WHERE role.rolname = 'markethub_schema_owner'
      AND namespace.nspname <> 'marketplace'
  ) THEN
    RAISE EXCEPTION 'Schema-owner role owns an object outside marketplace. Owner review required.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_class AS relation
    JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
    JOIN pg_roles AS role ON role.oid = relation.relowner
    WHERE role.rolname IN ('markethub_runtime', 'markethub_migrator', 'markethub_preflight')
      AND namespace.nspname = 'marketplace'
  ) THEN
    RAISE EXCEPTION 'A login role owns a Marketplace object. Review ownership before provisioning.';
  END IF;
END
$precheck$;

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'markethub_runtime') THEN
    CREATE ROLE markethub_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
  ELSE
    ALTER ROLE markethub_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'markethub_migrator') THEN
    CREATE ROLE markethub_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
  ELSE
    ALTER ROLE markethub_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'markethub_preflight') THEN
    CREATE ROLE markethub_preflight LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
  ELSE
    ALTER ROLE markethub_preflight LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'markethub_schema_owner') THEN
    CREATE ROLE markethub_schema_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
  ELSE
    ALTER ROLE markethub_schema_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
  END IF;
END
$roles$;

GRANT USAGE, CREATE ON SCHEMA marketplace TO markethub_schema_owner;

-- Transfer only the existing 39 Marketplace application tables. The Drizzle
-- and Supabase migration ledgers remain owned and managed separately.
DO $ownership$
DECLARE
  relation_name text;
BEGIN
  FOR relation_name IN
    SELECT relation.relname
    FROM pg_class AS relation
    JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
    WHERE namespace.nspname = 'marketplace'
      AND relation.relkind IN ('r', 'p')
      AND relation.relname <> '__drizzle_migrations'
    ORDER BY relation.relname
  LOOP
    EXECUTE format('ALTER TABLE marketplace.%I OWNER TO markethub_schema_owner', relation_name);
  END LOOP;
END
$ownership$;

-- Remove direct grants from the three login roles; do not alter PUBLIC ACLs,
-- public schema ACLs, Kitz roles, or any object in public.
REVOKE ALL PRIVILEGES ON SCHEMA marketplace FROM markethub_runtime, markethub_migrator, markethub_preflight;
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA marketplace FROM markethub_runtime, markethub_migrator, markethub_preflight;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA marketplace FROM markethub_runtime, markethub_migrator, markethub_preflight;
REVOKE ALL PRIVILEGES ON SCHEMA supabase_migrations FROM markethub_runtime, markethub_migrator, markethub_preflight;
REVOKE ALL PRIVILEGES ON TABLE supabase_migrations.schema_migrations FROM markethub_runtime, markethub_migrator, markethub_preflight;

-- Runtime: USAGE and the exact table-level application contract only. No
-- application sequences exist; no migration-ledger or schema DDL access.
GRANT USAGE ON SCHEMA marketplace TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_admin_invitations TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_admin_users TO markethub_runtime;
GRANT SELECT, INSERT, DELETE ON TABLE marketplace.marketplace_admin_sessions TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_admin_verification_tokens TO markethub_runtime;
GRANT SELECT, INSERT ON TABLE marketplace.marketplace_audit_logs TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_categories TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_subcategories TO markethub_runtime;
GRANT SELECT ON TABLE marketplace.marketplace_counties TO markethub_runtime;
GRANT SELECT, INSERT ON TABLE marketplace.marketplace_contact_unlocks TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_email_events TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_notifications TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_payments TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_payment_callbacks TO markethub_runtime;
GRANT SELECT, INSERT, DELETE ON TABLE marketplace.marketplace_product_access TO markethub_runtime;
GRANT SELECT, INSERT, DELETE ON TABLE marketplace.marketplace_product_images TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_product_reports TO markethub_runtime;
GRANT INSERT ON TABLE marketplace.marketplace_product_views TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_products TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_seller_accounts TO markethub_runtime;
GRANT SELECT, INSERT, DELETE ON TABLE marketplace.marketplace_seller_sessions TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_seller_verification_tokens TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_seller_password_reset_tokens TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_sellers TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_rental_plans TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_shop_rental_application TO markethub_runtime;
GRANT SELECT, INSERT ON TABLE marketplace.marketplace_shop_rental_application_history TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_shops TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_shop_subscriptions TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_shop_activation_tokens TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_shop_categories TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_settings TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_rental_assignments TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_rental_invoices TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_rental_maintenance TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_rental_notifications TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_rental_payments TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_rental_tenancies TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE marketplace.marketplace_rental_units TO markethub_runtime;

-- Migration login: USAGE only. It receives no table/sequence DML. The
-- protected migration executor uses SET ROLE markethub_schema_owner locally
-- for approved DDL. It may read, but must never write, the Supabase ledger.
GRANT USAGE ON SCHEMA marketplace TO markethub_migrator;
GRANT USAGE ON SCHEMA supabase_migrations TO markethub_migrator;
GRANT SELECT ON TABLE supabase_migrations.schema_migrations TO markethub_migrator;
REVOKE markethub_schema_owner FROM markethub_migrator;
GRANT markethub_schema_owner TO markethub_migrator WITH INHERIT FALSE, SET TRUE;

-- Read-only preflight: catalog inspection, Marketplace schema USAGE, and
-- SELECT on only the migration ledger. No application table or sequence ACLs.
GRANT USAGE ON SCHEMA marketplace TO markethub_preflight;
GRANT USAGE ON SCHEMA supabase_migrations TO markethub_preflight;
GRANT SELECT ON TABLE supabase_migrations.schema_migrations TO markethub_preflight;

-- Verify configuration in approved secret storage after this transaction:
-- MARKETPLACE_DATABASE_ROLE=markethub_runtime
-- MARKETPLACE_MIGRATION_DATABASE_ROLE=markethub_migrator
-- MARKETPLACE_SCHEMA_OWNER_ROLE=markethub_schema_owner
-- MARKETPLACE_MIGRATION_DATABASE_USER=<migration URL login>
-- MARKETPLACE_DATABASE_USER=<runtime URL login>
-- MARKETHUB_PREFLIGHT_DATABASE_USER=markethub_preflight
-- Do not set or reset passwords in this file. Configure LOGIN secrets only in
-- approved secret storage, never chat, shell history, committed files, or VITE_*.

DO $postcheck$
DECLARE
  role_name text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('markethub_runtime','markethub_migrator','markethub_preflight','markethub_schema_owner') AND (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)) THEN
    RAISE EXCEPTION 'A MarketHub role has elevated PostgreSQL attributes.';
  END IF;
  IF (SELECT count(*) FROM pg_class relation JOIN pg_namespace namespace ON namespace.oid=relation.relnamespace WHERE namespace.nspname='marketplace' AND relation.relkind IN ('r','p') AND relation.relname <> '__drizzle_migrations' AND relation.relowner='markethub_schema_owner'::regrole) <> 39 THEN
    RAISE EXCEPTION 'Schema-owner role does not own exactly 39 Marketplace application tables.';
  END IF;
  IF has_schema_privilege('markethub_runtime','marketplace','CREATE') OR has_schema_privilege('markethub_migrator','marketplace','CREATE') OR has_schema_privilege('markethub_preflight','marketplace','CREATE') THEN
    RAISE EXCEPTION 'A login role has direct Marketplace schema CREATE.';
  END IF;
  IF has_table_privilege('markethub_runtime','marketplace.marketplace_products','DELETE') THEN
    RAISE EXCEPTION 'Runtime unexpectedly has DELETE on marketplace_products.';
  END IF;
  IF has_table_privilege('markethub_migrator','marketplace.marketplace_products','SELECT') OR has_table_privilege('markethub_migrator','marketplace.marketplace_products','INSERT') OR has_table_privilege('markethub_migrator','marketplace.marketplace_products','UPDATE') OR has_table_privilege('markethub_migrator','marketplace.marketplace_products','DELETE') THEN
    RAISE EXCEPTION 'Migration login unexpectedly has application table DML.';
  END IF;
  IF has_table_privilege('markethub_preflight','marketplace.marketplace_products','SELECT') OR has_table_privilege('markethub_preflight','marketplace.marketplace_products','INSERT') OR has_table_privilege('markethub_preflight','marketplace.marketplace_products','UPDATE') OR has_table_privilege('markethub_preflight','marketplace.marketplace_products','DELETE') THEN
    RAISE EXCEPTION 'Preflight login unexpectedly has application table access.';
  END IF;
  IF NOT pg_has_role('markethub_migrator','markethub_schema_owner','SET') THEN
    RAISE EXCEPTION 'Migrator cannot SET ROLE to the non-login schema owner.';
  END IF;
  IF (SELECT rolcanlogin FROM pg_roles WHERE rolname='markethub_schema_owner') THEN
    RAISE EXCEPTION 'Schema-owner role must not be able to log in.';
  END IF;
  FOREACH role_name IN ARRAY ARRAY['markethub_runtime','markethub_migrator','markethub_preflight'] LOOP
    IF has_schema_privilege(role_name,'public','CREATE') THEN
      RAISE EXCEPTION 'MarketHub role % can CREATE in public.', role_name;
    END IF;
    IF EXISTS (
      SELECT 1 FROM pg_class relation
      JOIN pg_namespace namespace ON namespace.oid=relation.relnamespace
      WHERE namespace.nspname='public' AND relation.relkind IN ('r','p','v','m','f')
        AND (has_table_privilege(role_name,relation.oid,'SELECT') OR has_table_privilege(role_name,relation.oid,'INSERT')
          OR has_table_privilege(role_name,relation.oid,'UPDATE') OR has_table_privilege(role_name,relation.oid,'DELETE')
          OR has_table_privilege(role_name,relation.oid,'TRUNCATE'))
    ) THEN
      RAISE EXCEPTION 'MarketHub role % has effective DML access to public.', role_name;
    END IF;
  END LOOP;
END
$postcheck$;

-- ROLLBACK / recovery: before COMMIT, any error aborts the transaction and
-- PostgreSQL rolls back all role grants and ownership changes. After COMMIT,
-- stop the API and use a separately owner-approved recovery transaction. First
-- capture the 39 table owners and role ACLs from the pre-execution backup/audit;
-- restore each table to its recorded owner (the last verified live owner was
-- postgres), REVOKE the three login roles' Marketplace and ledger grants, and
-- REVOKE markethub_schema_owner FROM markethub_migrator. Keep the role records
-- NOLOGIN until the owner decides whether to remove them. Do not drop roles,
-- alter public/Kitz ACLs, repair migration ledgers, or replay migrations as a
-- rollback. Restore the database only through the verified isolated procedure
-- if the owner-approved recovery plan requires it.

COMMIT;
