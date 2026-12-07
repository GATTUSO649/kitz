# MarketHub Migration Readiness Report

**Report date:** 2026-12-05
**Final status:** BLOCKED - MISSING REQUIREMENTS

This report does not approve or execute a migration. No production database record or migration ledger was changed.

## 1. Requirements already satisfied

- MarketHub migration execution is isolated from Kitz application startup and Drizzle execution.
- The migration allowlist and manifest validator reject changed checksums, public-schema SQL, unsupported SQL, unknown dependencies, duplicate IDs, and unapproved entries.
- Read-only preflight validates database identity, role separation, Marketplace schema integrity, RLS/policies, grants, Supabase ledger access, and the Kitz `public` schema fingerprint.
- The release workflow requires a successful preflight run, exact commit/target matching, migration-plan fingerprint matching, protected-environment approval, and fresh pre-apply/post-apply database checks.
- Migration and runtime roles are modeled separately from the read-only preflight role and schema-owner role.
- The direct executor is transaction-scoped and fail-closed; it does not repair or modify the Supabase migration ledger.
- Concurrent or duplicate migration execution is limited by workflow concurrency and an application execution lock.
- The existing Super Admin Migration Management dashboard consumes migration gates and is the existing migration-control surface.
- The manifest first entry's fake approval metadata was removed and both proposed migrations are now unapproved.
- The first migration checksum was corrected to the exact file SHA-256.
- GitHub workflow inputs now include structured backup identity, completion, storage, restore rehearsal, restore completion, recovery verification, and change approval evidence.

## 2. Missing requirements

### Live database and migration reconciliation

- No live Supabase migration ledger has been supplied for staging or production.
- The live Marketplace schema, row counts, role memberships, RLS/policy state, and public-schema baseline have not been verified.
- The static audit reports 25 expected Marketplace tables missing from the current Supabase migration history.
- The static audit reports seven rental tables not represented in Drizzle migration history: `marketplace_rental_assignments`, `marketplace_rental_invoices`, `marketplace_rental_maintenance`, `marketplace_rental_notifications`, `marketplace_rental_payments`, `marketplace_rental_tenancies`, and `marketplace_rental_units`.
- No live project reference has been independently confirmed by the database owner.

### Manifest approval

- Both proposed manifest entries remain `pending`.
- No reviewed `approvalReference` or owner-approved execution evidence exists.
- The second migration depends on the first migration, but neither may be approved until live reconciliation is complete.

### Backup and recovery

- No backup identity or completion timestamp exists in the workspace evidence.
- No protected backup storage reference exists.
- No isolated restore rehearsal record exists.
- No restore completion timestamp or recovery verification reference exists.
- No verified recovery rehearsal has been recorded for the shared Kitz/MarketHub database.

### GitHub protection

- The four protected GitHub environments cannot be inspected or modified in this workspace session because GitHub CLI authentication is unavailable.
- Protected-environment reviewer lists, branch restrictions, self-review prevention, secrets, and variables still require manual confirmation.

### Production configuration

- Live Supabase and Render secrets are not present or validated in this workspace.
- Runtime, migration, preflight, and schema-owner roles have not been proven live.
- The verified Supabase CA and exact project reference have not been proven.

## 3. Files modified

- `platform/migrations/marketplace-manifest.json`
- `.github/workflows/markethub-preflight.yml`
- `.github/workflows/markethub-release.yml`
- `platform/scripts/marketplace-migration-manifest.mjs`
- `platform/scripts/marketplace-migration-manifest.test.mjs`
- `platform/scripts/apply-approved-marketplace-migrations.mjs`
- `platform/server/src/modules/admin/migration-control.ts`
- `docs/MARKETHUB_MIGRATION_READINESS_REPORT.md`

No Kitz source/schema file or existing production database was modified.

## 4. Tests executed and results

- `npm test`: 120 passed, 0 failed, 1 skipped.
- `npm run typecheck`: passed.
- `npm run build`: passed with existing asset/chunk warnings.
- `npm audit --audit-level=high`: 0 vulnerabilities.
- `npm run db:marketplace:audit`: blocked by reconciliation gaps; no ledger was supplied and Drizzle/Supabase baseline discrepancies remain.
- VS Code diagnostics: no errors in the edited migration-control and workflow files.

## 5. GitHub configuration still requiring manual action

Create or verify these environments:

- `markethub-development`
- `markethub-staging-preflight`
- `markethub-production-preflight`
- `markethub-staging`
- `markethub-production`

For both protected preflight environments:

- Configure `MARKETHUB_PREFLIGHT_DATABASE_URL` as a read-only secret.
- Configure `MARKETHUB_PREFLIGHT_DATABASE_LOGIN` and `MARKETHUB_PREFLIGHT_DATABASE_USER=markethub_preflight`.
- Configure exact target variables, the owner-confirmed project reference, and verified CA.

For both release environments:

- Configure runtime, migration, preflight, and schema-owner credentials and variables separately.
- Restrict deployments to `main`.
- Require authorized reviewers for `markethub-production`.
- Prevent self-review/bypass where repository policy allows.
- Configure `MARKETPLACE_MIGRATION_DATABASE_URL` without cluster-elevated privileges.
- Configure the existing least-privilege runtime role and Render service variables.

## 6. Database evidence still requiring verification

The database owner must verify and record:

- Supabase project reference from the Dashboard.
- `current_database()`, `current_user`, PostgreSQL version, host, and TLS/CA evidence.
- Marketplace table/column/index/constraint/foreign-key inventory.
- Runtime, migrator, preflight, and schema-owner role attributes.
- Read/write/ownership/CREATE/RLS/BYPASSRLS privileges.
- Supabase migration ledger versions and reconciliation against repository files.
- No unexpected pending public-schema migration.
- Kitz `public` schema fingerprint before and after staging or production changes.
- No anonymous/authenticated Marketplace schema/table grants and reviewed RLS/policy state.
- Full backup identity, UTC completion time, protected storage reference, SHA-256, and operator/tool evidence.
- Isolated restore target, UTC completion time, restored row/schema comparisons, and recovery verification reference.

## 7. Exact authorized approval steps

1. Reconcile the live database and Supabase ledger; do not copy or repair historical migrations without live evidence.
2. Close the missing Drizzle/Supabase baseline and confirm which SQL has live schema equivalence.
3. Review exact migration SQL, dependencies, and checksums.
4. For only reviewed migrations, replace `pending` with `reviewed` and `approved`, add an explicit `approvalReference`, and retain `pending` execution status until live execution is verified.
5. Complete and record the full backup plus isolated restore/recovery rehearsal.
6. Configure and verify all GitHub environments and protected secrets/variables.
7. Run **MarketHub migration preflight** for staging or production from `main`.
8. Download and review the sanitized preflight artifact and database evidence.
9. Confirm staging or production target, exact commit, manifest checksum, public fingerprint, role privileges, and migration ledger are unchanged.
10. Dispatch **MarketHub approved release** only with complete backup/restore fields and an explicit change approval reference.
11. Obtain the authorized protected-environment reviewer approval.
12. Allow the workflow to execute only explicitly approved Marketplace SQL, verify postflight state, and deploy Render only after health checks pass.
13. In a separate reviewed manifest change, set `executionStatus=applied` and `executionEvidence` only after live reconciliation verifies effects. Never infer applied status from workflow success or the Supabase ledger alone.

## Final determination

**BLOCKED - MISSING REQUIREMENTS**

Staging approval is not eligible until live staging database reconciliation, migration manifest review, backup/recovery evidence, and protected GitHub configuration are complete. Production approval is additionally blocked until staging evidence and the production database owner confirm the target and recovery readiness.
