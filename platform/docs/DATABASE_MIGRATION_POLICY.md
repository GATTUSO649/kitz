# MarketHub Database Migration Policy

## Ownership and target

MarketHub runs in the existing Supabase PostgreSQL database `postgres`, schema `marketplace`. Kitz owns the existing `public` schema. The Supabase Data API configuration exposes only `public` and `graphql_public`; `marketplace` must remain excluded. Do not edit Kitz migrations, Kitz deployment configuration, `public` objects, API schema exposure, or data as part of a MarketHub release.

The root `supabase/migrations/` directory is shared by Kitz and MarketHub and is not a safe unit for automatic deployment. `platform/server/src/database/marketplace-migrations/` is Drizzle's schema/generation source only. `npm run db:migrate` and `npm run db:migrate:all` inside `platform/` are intentionally blocked. MarketHub workflows may read the Supabase ledger but must not run unrestricted `db push`, `drizzle-kit migrate`, `drizzle-kit push`, `db reset`, or `migration repair`.

## Credentials and permissions

- Runtime: MarketHub prefers the existing customer `DATABASE_URL`; `MARKETPLACE_DATABASE_URL` is a same-target compatibility alias only. `MARKETPLACE_DATABASE_USER` and `MARKETPLACE_DATABASE_ROLE` validate the URL login and mapped role. Production must not map to `postgres`; the owner-approved customer role must retain only the necessary Kitz `public` and MarketHub `marketplace` privileges. Kitz and MarketHub services each maintain their own process-local pool to this same customer database.
- Preflight: `MARKETHUB_PREFLIGHT_DATABASE_URL` is a read-only role. It may inspect catalog metadata and read the Supabase migration ledger, but must not change rows or schema.
- Migration: `MARKETPLACE_MIGRATION_DATABASE_URL` is a separate Marketplace DDL role. It may create/alter approved objects in `marketplace`, but must not write the Supabase ledger, create or alter objects in `public`, read/write Kitz rows, own Kitz objects, bypass RLS, or have cluster-wide superuser/role/database privileges. `MARKETPLACE_MIGRATION_DATABASE_USER` must match this role.
- TLS: production URLs must use the configured Supabase host and `MARKETPLACE_DATABASE_CA` with certificate verification enabled. Never log URLs or credentials.

The preflight reports `anon`, `authenticated`, and `service_role` access to Marketplace objects. `anon` and `authenticated` must not have Marketplace schema/table access. The service-role result is reported for review; the Express application uses its own runtime role and does not expose Marketplace through the Supabase Data API. Seller posting, public browsing, and admin permissions are additionally exercised through MarketHub API tests; client-side visibility is not an authorization boundary.

## VS Code read-only database client

Register the existing owner-approved read-only preflight connection in the VS Code database client's connection manager. `dbclient-get-databases` and related tools use a registered active connection; `Connection not found` means the client has no usable registered connection in this workspace/session. It does not by itself establish that Supabase is unavailable or that credentials are invalid.

Use the PostgreSQL driver and these settings, sourced from protected configuration rather than copied into workspace files:

| Client field | Value/source |
|---|---|
| Host | `MARKETPLACE_DATABASE_HOST` from the owner-approved target |
| Port | Port in the existing `MARKETHUB_PREFLIGHT_DATABASE_URL` (normally 5432; use the URL's actual port) |
| Database | `postgres` |
| User | `MARKETHUB_PREFLIGHT_DATABASE_LOGIN` |
| Password | Existing owner-managed read-only credential from the protected secret store |
| SSL/TLS | Required; verify server certificate and hostname using the approved Supabase CA from `MARKETPLACE_DATABASE_CA` |
| Default schema | `marketplace`; include `pg_catalog` for metadata queries |
| PostgreSQL role | `MARKETHUB_PREFLIGHT_DATABASE_USER` (`markethub_preflight`) |

Store the connection in the extension's secure user-level connection store, not `.env`, `.vscode/settings.json`, `launch.json`, tasks, source control, or chat. After registering, connect/activate the profile and refresh the database list. The preflight identity should have catalog access, `USAGE` on `marketplace`, and `SELECT` on `supabase_migrations.schema_migrations`, with no application-table DML/DDL privileges. Validate only with read-only metadata queries; never use the flagged runtime URL for production inspection.

## Credential diagnosis and repair

Compare the parsed URL host, database, URL login, and pooler-mapped PostgreSQL role with their corresponding `MARKETPLACE_*` settings without printing the URL. A local structural match does not prove the password works. PostgreSQL SQLSTATE `28P01` is an authentication rejection; it does not distinguish an incorrect password from a rotated/expired credential or a server-side authentication policy change. An authorized database owner must verify the existing secret in the protected store and, if necessary, rotate that existing identity's secret through the approved Supabase/secret-management process, then update the protected secret. Do not substitute runtime credentials, create a new identity, or reset a password automatically.

The runtime URL must map to `MARKETPLACE_DATABASE_ROLE=markethub_runtime`, not `postgres`; repair the existing runtime secret through its protected service configuration only after the owner verifies the intended least-privilege role and deployment impact. For preflight, independently configure `MARKETHUB_PREFLIGHT_DATABASE_URL`, `MARKETHUB_PREFLIGHT_DATABASE_LOGIN`, and `MARKETHUB_OWNER_CONFIRMED_PROJECT_REF`. The owner-confirmed project reference must come from Supabase Dashboard confirmation and must not be copied from the URL or another environment variable.

## Migration authoring and audit

1. Update `platform/server/src/database/schema.ts` and generate Drizzle SQL with `npm run db:generate` from `platform/`.
2. Review generated SQL and the updated Drizzle snapshot. Preserve payment, callback, seller, and audit records; migrations must be additive/data-preserving unless a separate owner-approved recovery plan says otherwise.
3. Reconcile reviewed SQL into a root Supabase migration with a unique timestamp ID and `markethub_` filename. Never rewrite historical SQL or include `public` operations.
4. Add an explicit entry to `platform/migrations/marketplace-manifest.json` with the exact ID, repository-relative file path, SHA-256, target schema, review/approval status, dependencies, and execution status. The file is intentionally empty until individually reviewed migrations are approved. Do not copy approval metadata from an unverified historical migration.
5. Run `npm run db:marketplace:audit`, the manifest tests, and MarketHub CI. The manifest validator rejects pending IDs absent from the allowlist, checksum changes, duplicate IDs, unknown or forward dependencies, non-Marketplace targets, unsupported/dynamic SQL, and risky/data/permission changes without a separate approval reference.
6. Generate the remote ledger using the read-only preflight role. A pending root migration is eligible only if it is an approved manifest entry and targets only `marketplace`; any pending Kitz/public ID blocks the entire MarketHub release. The Supabase ledger remains read-only. No `db push` dry-run is used to infer an application set because its input directory is shared.
7. Require the exact successful preflight artifact, verified backup/restore reference, a change approval reference, and authorized GitHub environment reviewer approval. Reverify database identity, schema, role privileges, ledger read-only access, manifest checksums, and `public` fingerprint immediately before execution.
8. The direct executor applies only the validated manifest files in one transaction, with `search_path` restricted to `marketplace, pg_catalog`, timeouts set, and `ON_ERROR` causing transaction abort. It records result IDs in a sanitized GitHub artifact and never inserts, updates, or repairs the Supabase ledger. After success, a separate reviewed manifest change must set `executionStatus` to `applied` with evidence before another release can consider that file.
9. Recheck expected Marketplace tables/columns/indexes/FKs/checks, seller terms, role privileges, anonymous/authenticated grants, RLS/policies, and unchanged `public` fingerprint. Deploy Render only after verification. Do not automatically execute destructive rollback SQL.

The SQL validator uses a conservative supported-statement allowlist and is not a general PostgreSQL parser. Unsupported or dynamic SQL fails closed. A checksum and manifest entry do not themselves authorize production: GitHub protected-environment review, target/permission checks, backup evidence, and a successful preflight are still required. Destructive and data-changing SQL needs a separate explicit approval reference and remains subject to human environment approval.

## Historical shop-application lifecycle migration

`20261122000001_marketplace_shop_application_lifecycle.sql` removes only the existing `marketplace_shop_rental_application_status_ck` check constraint, updates `pending` rows to `submitted` and `declined` rows to `rejected`, then installs a check constraint for the expanded lifecycle. It does not drop a table, delete application rows, or alter foreign keys. `updated_at` changes for rows whose status is migrated.

The transformation preserves application records, but automatic rollback is not safe after the new lifecycle is in use: a later `submitted` or `rejected` value cannot reliably be distinguished from a row transformed by this migration, and restoring old statuses would misclassify legitimate new workflow states. Recovery requires a verified backup and an owner-reviewed, row-aware recovery plan; do not reverse-map statuses or drop the new constraint automatically. The manifest keeps this migration's separate `destructiveApproval` pending until a verifiable approval reference is provided. Since the recovered ledger snapshot records the migration as applied, it is not eligible for re-execution.

## Zero-pending release

When a fresh protected ledger and manifest validate with no approved pending migrations, the executor may return a no-op result only after the normal target identity, backup, approval, role, schema-owner, manifest checksum, and fresh-ledger checks pass. The no-op path must not begin a transaction or execute SQL. A ledger change after preflight remains a hard failure.

## RLS and access model

The preflight records RLS enabled/forced state and policy names for every Marketplace table. It compares enabled state and policy names with the latest Drizzle snapshot, which currently declares no Marketplace policies; forced state is included in the report for review. The migration audit blocks `ALTER POLICY` because policy edits require separate owner review. It also checks direct `anon`/`authenticated` schema and table grants, service-role access, the Data API schema list, and the runtime role's exact required privileges. It never issues `ALTER ... DISABLE ROW LEVEL SECURITY`, changes grants, or expands Data API schemas. Missing or unexpected security state blocks release for owner review.

The application's public listing and seller-posting routes are Express endpoints with API-level validation/rate limits. CI tests cover public browsing, origin checks, seller signup/consent, and admin authorization failure modes. Supabase service-role access is not a substitute for application authorization.

## Current migration blocker

Run `48643068320` reported 28 local and 28 remote Supabase migration versions, with zero pending, zero remote-only, and zero migration-plan problems. The Marketplace manifest now records the six Marketplace IDs represented by that snapshot as applied and links them to the run's evidence artifact. The artifact contents were not available in the local workspace, so per-row ledger metadata, SQL provenance, partial-execution state, and live production catalog state still require protected-owner verification before release.

The audit reports 14 expected Marketplace table creations in root Supabase history and maps the remaining 25 to unique historical Drizzle creation migrations and the latest schema snapshot. Drizzle migrations are disabled for execution and are retained only as historical schema provenance; the Marketplace manifest and protected Supabase executor remain the execution authority. This local mapping does not prove that production has the objects. The protected read-only preflight must verify every table, column definition, key, relationship, index, RLS policy, owner, and privilege. Production deployment remains blocked until that preflight passes.

Review and approval states are intentionally not inferred from ledger presence. In particular, the `20261122000001` lifecycle migration's separate destructive/data-change approval remains pending. Do not replay any of the six applied migrations, alter either ledger, or claim production schema verification from the aggregate migration snapshot alone.