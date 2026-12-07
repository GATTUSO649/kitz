# MarketHub Database Reconciliation Discrepancy Report

**Date:** 2026-12-05
**Inspection mode:** read-only static repository reconciliation only
**Live database evidence:** unavailable

## Executive result

MarketHub migration approval is blocked because the live Supabase project, live migration ledger, live Marketplace catalog, live role privileges, live RLS/policy state, and live Kitz `public` schema fingerprint were not available for comparison.

No live database was contacted. No migration was executed. No database, schema, row, migration ledger, or Kitz object was changed.

## Static certainties

### Supabase project and database identity

The following evidence is absent:

- Owner-confirmed Supabase project reference
- `postgres` database identity
- Resolved host and PostgreSQL role identities
- Verified Supabase CA/TLS evidence
- Runtime, migration, preflight, and schema-owner role existence/attributes

Because no protected credential variables are configured in the terminal, live identity cannot be verified from this workspace.

### Migration ledger

No captured output of `supabase migration list --db-url ...` was supplied. Therefore the following cannot be established:

- Applied local migration versions
- Pending local migration versions
- Remote-only migration versions
- Whether `20261121000001`, `20261122000001`, `20261203120000`, or any other local Migration matches live ledger state
- Whether a pending migration targets `public`
- Whether a migration ledger entry has the exact source/statement hash expected by reconciliation

### Exact static table discrepancy

The Drizzle schema declares 39 Marketplace tables. Repository Supabase migration history represents 14 Marketplace table creations.

The 25 exact tables absent from Supabase Marketplace table-creation history are:

1. `marketplace_subcategories`
2. `marketplace_seller_sessions`
3. `marketplace_seller_verification_tokens`
4. `marketplace_seller_password_reset_tokens`
5. `marketplace_product_images`
6. `marketplace_payments`
7. `marketplace_payment_callbacks`
8. `marketplace_contact_unlocks`
9. `marketplace_product_access`
10. `marketplace_admin_invitations`
11. `marketplace_admin_verification_tokens`
12. `marketplace_admin_sessions`
13. `marketplace_audit_logs`
14. `marketplace_settings`
15. `marketplace_product_reports`
16. `marketplace_product_views`
17. `marketplace_featured_products`
18. `marketplace_notifications`
19. `marketplace_email_events`
20. `marketplace_rental_units`
21. `marketplace_rental_assignments`
22. `marketplace_rental_tenancies`
23. `marketplace_rental_invoices`
24. `marketplace_rental_payments`
25. `marketplace_rental_maintenance`

The list does not include `marketplace_rental_notifications` because `20261203120000_rental_schema_completion.sql` represents that table in Supabase history, although the live ledger presence remains unknown.

### Missing from Drizzle migration history

The static audit explicitly reports these seven rental tables missing from Drizzle Marketplace migration SQL:

- `marketplace_rental_units`
- `marketplace_rental_assignments`
- `marketplace_rental_tenancies`
- `marketplace_rental_invoices`
- `marketplace_rental_payments`
- `marketplace_rental_maintenance`
- `marketplace_rental_notifications`

This is a repository-history gap, not evidence that these objects exist or do not exist live.

### Existing proposed migration objects

`20261121000001_marketplace_shop_rental.sql` proposes:

- `marketplace_rental_plans`
- `marketplace_shop_activation_tokens`
- `marketplace_shop_rental_application_history`
- `marketplace_shop_rental_application`
- `marketplace_shop_subscriptions`
- `marketplace_shop_categories`
- `marketplace_shops`
- Add `shop_id` to `marketplace_products`
- Foreign keys to existing Marketplace sellers, shops, applications, products, and administrator tables
- Primary-key, unique, status-check, and foreign-key constraints plus the indexes listed in the migration SQL

`20261203120000_rental_schema_completion.sql` proposes:

- `marketplace_rental_units`
- `marketplace_rental_assignments`
- `marketplace_rental_tenancies`
- `marketplace_rental_invoices`
- `marketplace_rental_payments`
- `marketplace_rental_maintenance`
- `marketplace_rental_notifications`
- Foreign keys to counties, shop categories, seller accounts, rental units, assignments, tenancies, invoices, applications, and administrator users
- Status/check constraints and the indexes listed in the migration SQL

Exact live drift for all columns, constraints, indexes, sequences, and foreign keys cannot be reported because no read-only catalog result was supplied.

## Live reconciliation evidence still required

The database owner must provide these read-only outputs for both staging and production:

1. Owner-confirmed Supabase project reference.
2. `current_database()`, `current_user`, PostgreSQL version, resolved host, and TLS/CA verification result.
3. Complete Supabase migration ledger with local, remote, and version state.
4. Catalog inventory for every `marketplace` table:
   - columns, type, defaults, nullability, identity/sequence state
   - primary and foreign-key constraints
   - unique constraints and check constraints
   - indexes and partial-index predicates
   - table RLS and FORCE RLS state
   - policy names, commands, roles, and expressions
5. Catalog inventory for runtime, migration, preflight, and schema-owner roles:
   - login and cluster-privilege attributes
   - `USAGE`/`CREATE` on schemas
   - table DML, sequence privileges, ownership, RLS bypass, and ledger privileges
6. Direct anonymous/authenticated Marketplace schema/table grants.
7. `public` schema fingerprint for comparison.
8. Representative Kitz `public` row-count evidence if required by the recovery procedure.
9. No-data read-only row counts for the Marketplace tables that are in scope.

The read-only preflight must also produce:

- `migration` role: `USAGE` on `marketplace`, ledger `SELECT`, no DML/DDL/public access, no elevated attributes
- `preflight` role: catalog access and ledger `SELECT`, no application-table DML/DDL, no elevated attributes or RLS bypass
- `runtime` role: only required Marketplace privileges, no `postgres` mapping, no schema `CREATE`, no elevated attributes or RLS bypass
- `schema_owner` role: non-login, no elevated attributes, owner of only the reviewed Marketplace objects

## Kitz public-schema isolation

The repository currently provides static and automated isolation controls:

- Marketplace migrations must target only `marketplace`.
- Preflight captures an MD5 public-schema fingerprint.
- Release rechecks the fingerprint against its preflight baseline.
- Any changed public fingerprint fails the release.

Live Kitz isolation remains unverified because no live baseline or post-change fingerprint exists.

Minimum evidence:

- Public-schema fingerprint from the exact target database before reconciliation
- Public-schema fingerprint from read-only postflight inspection
- Confirmation that both fingerprints match
- Ledger evidence proving no public migration is applied or pending

## Unexpected pending public-schema migrations

No live ledger is available, so the exact set of unexpectedly pending public migrations cannot be identified.

Static public-migration candidates visible in repository history include:

- `20261103000000_initial_baseline.sql`
- `20261103000001_migration_0001.sql`
- `20261103000002_migration_0002.sql`
- `20261103000003_migration_0003.sql`
- `20261103000004_migration_0004.sql`
- `20261103000005_migration_0005.sql`
- `20261103000006_migration_0006.sql`
- `20261103000007_migration_0007.sql`
- `20261103000008_migration_0008.sql`
- `20261103000009_vulnerability_management.sql`
- `20261103000010_administrator_ecosystem.sql`
- `20261105000000_enable_public_rls.sql`
- `20261106000000_marketplace_administrator_roles.sql`
- `20261106000001_marketplace_admin_approval_state.sql`
- `20261106000002_payment_application_id.sql`
- `20261107000000_admin_account_deletion_audit.sql`
- `20261112000000_laundry_administrator_role.sql`
- `20261113000000_laundry_operations.sql`
- `20261113000001_laundry_permission_grants.sql`
- `20261113000002_laundry_delivery_fields.sql`
- `20261117000000_admin_database_boundary.sql`

A candidate is unexpected only if it is both locally pending and absent from the reviewed Marketplace allowlist. Live ledger reconciliation is mandatory to determine that set.

## Minimum corrective actions

1. Configure the protected read-only preflight credentials and independent owner-confirmed project reference.
2. Run the read-only preflight workflow for staging and capture the sanitized preflight artifact and internal database evidence.
3. Capture the live Supabase ledger and reconcile every local/remote version.
4. Determine which of the 25 missing Marketplace tables already exist live versus which require a reviewed additive migration.
5. Reconcile exact live columns, constraints, indexes, policies, grants, and sequence ownership against the Drizzle snapshot and reviewed Marketplace SQL.
6. Resolve the missing Drizzle migration-history coverage for the seven rental tables.
7. Confirm no unexpected pending public migration exists and establish a Kitz public baseline fingerprint.
8. Reconcile the owner-approved runtime, migration, preflight, and schema-owner roles.
9. Do not approve or mark applied until live staging evidence and exact SQL/ledger/schema comparisons pass.

## Final blocker

**BLOCKED - LIVE DATABASE RECONCILIATION NOT AVAILABLE**

No live evidence exists to prove:

- Correct Supabase project or database
- Marketplace schema parity
- Migration ledger state
- Role and privilege state
- RLS/policy/grant state
- Kitz public-schema isolation
- Absence of unexpected pending public migrations

This report makes no claim that these conditions pass.
