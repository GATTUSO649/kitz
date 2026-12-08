# Kitz and MarketHub Database Recovery Report

## Final status

BLOCKED

No production SQL or migration was executed. No database was changed. No live migration or application issue is marked resolved.

## Confirmed root causes

### Kitz

- Runtime error: `42501 permission denied for table teams` during `catalogue.getProducts`.
- `teams` is directly left-joined to `products` and joined to `leagues` in `server/src/modules/catalogue/routes.ts`.
- The product query also reads `products`, `categories`, `leagues`, and `jersey_categories`.
- The deployed Kitz application has authenticated with `kitz_runtime`, but the live table ACLs, role attributes, sequence grants, and RLS policies remain unverified.
- The local verifier currently fails authentication with PostgreSQL `28P01`, because the workspace password is invalid or stale. It could not verify live grants.

### MarketHub

- The seller login code directly requires `marketplace_rental_assignments` and `marketplace_rental_tenancies` through `getRentalContext`.
- The completion SQL defines both tables in `marketplace`, with foreign keys to rental units, seller accounts, applications, and administrator users.
- The table DDL and indexes match the Drizzle schemas.
- The 20261203120000 migration is present and has a matching manifest checksum.
- The manifest still marks it `reviewStatus=reviewed`, `approvalStatus=pending`, `executionStatus=pending`, with no approval or execution evidence.
- The 20261121000001 and 20261122000001 rental history entries have separate reconciliation issues and must not be replayed or manually marked applied.
- Live existence, ledger state, permissions, RLS, and foreign keys cannot be certified without approved read-only or migration-owner database access.

## Migration and checksum inventory

- Kitz permission migration: `supabase/migrations/20261208000000_kitz_runtime_permissions.sql`
- Kitz migration SHA-256: `389007EBAE43FC563FA44CD3E590B9768460378C8377DD09F548EF4E41E9A1F2`
- MarketHub completion migration: `supabase/migrations/20261203120000_rental_schema_completion.sql`
- MarketHub migration SHA-256: `1F01D9571448490E0E93C46AE4D294FAC16108119B400419A1043BB012697760`

The manifest stores the exact 20261203120000 checksum as `1F01D9571448490E0E93C46AE4D294FAC16108119B400419A1043BB012697760`.

## Required rental relationships

The completion migration defines:

- `marketplace_rental_units`
- `marketplace_rental_assignments`
- `marketplace_rental_tenancies`
- `marketplace_rental_invoices`
- `marketplace_rental_payments`
- `marketplace_rental_maintenance`
- `marketplace_rental_notifications`

The assignments and tenancies reference:

- Rental units
- Rental seller accounts
- Rental applications
- Administrator users for assignment attribution
- Each tenancy for invoices and payments

## Migration status and why prior repair is incomplete

The repository currently provides a pending, approved-control-aware migration but not a verified execution:

- `20261203120000` is not marked approved or applied.
- The protected MarketHub migration executor requires exact checksum, target project/schema, backup/restore evidence, approval, execution authorization, an acquired lock, and reviewed preflight gates.
- Supabase root migrations and Drizzle migration ledgers are separate histories.
- Existing 20261121/20261122 objects must be reconciled before replay; live application state must prove which completion statements are truly missing.
- The 202612 completion SQL contains additive `CREATE TABLE IF NOT EXISTS`, constraints, and indexes. It must not be run unless live catalog comparison proves it is the exact missing repair and owner approval is recorded.

## Kitz exact grant scope

The staged migration:

- Refuses direct or inherited elevated role attributes.
- Grants `USAGE` on `public`.
- Grants `SELECT` on the existing Kitz runtime table set.
- Grants `INSERT, UPDATE` on application write tables.
- Grants targeted `DELETE` only on table workflows that delete records.
- Grants `USAGE, SELECT` only on sequences owned/dependent on those tables.
- Grants future default `SELECT` privileges on public tables and future `USAGE, SELECT` on sequences.
- Does not add RLS policies, disable RLS, change ownership, grant `SUPERUSER`, `BYPASSRLS`, or target `marketplace`.

## Verification results

- Kitz typecheck: passed.
- Kitz test suite: 186 passed, 1 skipped, 0 failed.
- MarketHub typecheck/build: passed earlier in this recovery session.
- MarketHub test suite: 120 passed, 1 skipped, 0 failed.
- MarketHub migration manifest and migration-control tests: passed.
- MarketHub static migration audit: completed; live ledger remains unknown.
- Kitz live permission verifier: blocked by PostgreSQL `28P01` password authentication.
- Production SQL execution: blocked and not attempted.
- MarketHub live catalog verification: blocked by missing approved live credentials/preflight evidence.
- Seller login, assignment, tenancy, invoice, payment, dashboard, and authorization tests: not live-run; static route/test controls passed.

## Remaining blockers

1. Obtain a current owner-approved `kitz_runtime` password and verified Supabase CA, then rerun the Kitz permission verifier.
2. Obtain protected read-only/owner migration access for the exact MarketHub Supabase project and database `postgres`.
3. Reconcile the live migration ledger and `marketplace` catalog.
4. Confirm whether `marketplace_rental_assignments` and `marketplace_rental_tenancies` exist in any schema and whether partial objects/FKs/indexes are present.
5. Obtain backup/PITR evidence and restore rehearsal evidence.
6. Complete owner approval and execution authorization for only the reconciled migration set.
7. Run Kitz and MarketHub staging or read-only verification before any production action.

## Required safe Kitz application action

After live role verification and owner approval:

1. Back up or confirm PITR recovery.
2. Review `pg_policies`, `pg_roles`, table ACLs, sequence ACLs, and default privileges under the database owner.
3. Apply `20261208000000_kitz_runtime_permissions.sql` only to the Kitz customer database `public` schema.
4. Run `npm run db:kitz-permissions:verify` with the rotated runtime credentials and CA.
5. Verify `/health/ready`, product catalogue endpoints, and joined-team queries.
6. Do not add grants to `marketplace`, use `postgres`, or disable RLS.

## Required MarketHub rental action

1. Run protected read-only preflight: `cd platform && npm run db:marketplace:preflight`.
2. Capture migration ledger, table catalog, FK/index/constraint state, role privileges, and RLS policy evidence.
3. Review 20261121000001 and 20261122000001 reconciliation evidence before any new SQL.
4. If the two completion tables are missing, prepare or approve the exact 20261203120000 migration through the existing owner-only dashboard.
5. Revalidate checksum and project/schema binding.
6. Apply only in an approved transaction through the existing migration executor.
7. Retest rental seller login and dashboard flows with a non-production account or staging fixture.

## Conclusion

BLOCKED

The repository-level repair is prepared and tests pass, but live schema and privilege verification has not occurred. The production failure is not declared resolved.
