# MarketHub Production Activation Checklist

**Current result: BLOCKED.** The app must not be started with the current runtime URL: PostgreSQL reports `current_user=postgres` with elevated privileges and public-schema DML. The migration login fails with `28P01`. No owner-confirmed backup/restore or read-only preflight artifact exists.

## Gate 0 — Preserve and identify

- [ ] Confirm intended Supabase project in Dashboard with database owner; set both `MARKETHUB_SUPABASE_PROJECT_REF` and `MARKETHUB_OWNER_CONFIRMED_PROJECT_REF` to the verified value in protected configuration.
- [ ] Confirm database `postgres`, schema `marketplace`, and pooler/direct host in the protected secret environment.
- [ ] Confirm Kitz remains on its existing runtime credentials and schema; do not change root/Kitz `.env`, root migrations, public ACLs, or Kitz deployment config.
- [ ] Record explicit database-owner approval reference for role/ownership changes and for any manifest updates.
- [ ] Use the verified internal checkpoint at `.git/copilot-checkpoints/markethub-2026-12-01/` for the pre-existing working changes.

## Gate 1 — Backup and restore

- [ ] Follow `markethub-backup-restore-procedure.md` to produce a full shared-database recovery point.
- [ ] Restore it into a separate verification project/environment and compare Kitz and Marketplace schema/data evidence.
- [ ] Record backup reference, timestamp, archive hash, restore target, restore timestamp, verification output, and reviewer in the protected change record.
- [ ] Do not set `BACKUP_RESTORE_VERIFIED=true` until the restore test succeeds.

## Gate 2 — Owner provisioning

- [ ] Review `markethub-owner-provisioning.sql` and `markethub-permissions-matrix.md`.
- [ ] Confirm the role membership and ownership model: runtime login has no memberships; migrator login has SET-only membership to the non-login schema owner, which owns the 32 Marketplace application tables; preflight has no app-table privileges.
- [ ] Resolve the shared database's inherited `PUBLIC` USAGE on `public`. Do not revoke it without separate Kitz impact analysis and owner approval; current design relies on no public table DML/CREATE grants.
- [ ] Execute the SQL only after approval and verified backup/restore. Do not supply passwords in the SQL file or chat.
- [ ] Set each URL login/password and CA through the approved secret store. Configure URL-login variables separately from actual PostgreSQL-role variables.

## Gate 3 — Independent identity verification

- [ ] Configure `MARKETPLACE_DATABASE_USER` (URL login) and `MARKETPLACE_DATABASE_ROLE=markethub_runtime`.
- [ ] Configure `MARKETPLACE_MIGRATION_DATABASE_USER` (URL login), `MARKETPLACE_MIGRATION_DATABASE_ROLE=markethub_migrator`, and `MARKETPLACE_SCHEMA_OWNER_ROLE=markethub_schema_owner`.
- [ ] Configure `MARKETHUB_PREFLIGHT_DATABASE_LOGIN` (URL login) and `MARKETHUB_PREFLIGHT_DATABASE_USER=markethub_preflight`.
- [ ] Run `node scripts/markethub-connection-verification.mjs` from `platform/`.
- [ ] Require all three identity statuses to pass, TLS verification true, database/project identity confirmed, runtime exact DML contract matched, migration SET ROLE path verified, preflight table access empty, and all 35 FK relationships present.
- [ ] Keep API stopped if any role reports `postgres`, superuser, `BYPASSRLS`, public table privileges, unexpected ownership/membership, wrong project, or TLS failure.

## Gate 4 — Preflight and migration history

- [ ] Use protected secret storage to set the separate preflight URL login/role and write internal/public report artifacts outside the repository. The protected executor requires the internal artifact containing `runtime`, `migration`, and `preflight` identity sections.
- [ ] Run `npm run db:marketplace:audit` and the documented read-only preflight. The preflight must pass with the exact owner-confirmed project and role identities.
- [ ] Complete `markethub-migration-reconciliation.md`; obtain execution evidence for 20261121/22 and checksum provenance for 20261121.
- [ ] Do not run Drizzle `0007–0010`, unrestricted `drizzle-kit`, `db push`, or modify either ledger to silence drift.
- [ ] If no migration is needed, record that decision and evidence; if one is needed, get a separately reviewed manifest/approval and use only the protected executor.
- [ ] Do not alter RLS until the application-context policy plan below is approved and tested.

## Gate 5 — RLS and access-policy design

- [ ] Map anonymous public listing fields, seller-owned data, buyer contact-unlock entitlements, payment records, rental applications, activation tokens, and admin operations to explicit policy tests.
- [ ] Decide how request identity is conveyed to PostgreSQL for RLS (for example, verified transaction-local claims) without trusting browser-supplied roles.
- [ ] Add policies only after every relevant query/transaction sets verified context. Do not enable RLS with empty policies or add a blanket runtime bypass.
- [ ] Test cross-seller isolation, pre-payment contact privacy, buyer payment privacy, callback authorization, and admin permission enforcement using the runtime role.

## Gate 6 — Local startup and safe functionality testing

- [ ] Confirm `platform/.env` has `NODE_ENV=development` and `PLATFORM_ORIGIN=http://127.0.0.1:5178`; keep secrets server-only and the file ignored.
- [ ] After runtime role verification passes, run `npm run dev:all` from `platform/`. Both Vite and the API should bind to loopback; API defaults to port `4001`.
- [ ] Verify `http://127.0.0.1:4001/health/live` and `/health/ready` separately. A live response does not imply database readiness.
- [ ] Run seller, listings, contact unlock, payment-state, rental application, shop management, image, email, admin authorization, and callback tests against staging/sandbox services only.
- [ ] No real payments, external customer email, or production deployment during this checklist.

## Gate 7 — Production release

- [ ] Complete the protected preflight, backup/restore evidence, manifest approval, security review, service-secret review, staging workflow tests, and Kitz regression suite.
- [ ] Verify Render runtime uses the dedicated runtime URL/user/CA only; migration/preflight URLs are not in Vite variables or the API runtime secret set.
- [ ] Obtain protected release approval and deploy only after all gates pass. This checklist does not authorize an automatic deployment.
