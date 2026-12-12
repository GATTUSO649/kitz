# MarketHub Production Readiness Checklist

**Audit date:** 2026-12-12  
**Overall status:** NOT READY — ACTIONS REQUIRED

No live Supabase connection, GitHub Actions run, production migration, isolated restore, approval, or Render deployment was performed during this audit. Reports are fail-closed; local config and archive checks do not substitute for production evidence.

## Variables and Secrets

Local status below is based on name/format-only checks against `.env` and `platform/.env`. No values were printed. GitHub and Render settings could not be queried from this workspace: GitHub CLI is not installed, and the available GitHub integration does not expose environment protection or secret configuration. `unknown` means not inspected, not missing.

| Variable | Required location and type | Expected value / source | Local status | Consumer and action |
|---|---|---|---|---|
| `MARKETHUB_PREFLIGHT_DATABASE_URL` | GitHub `markethub-production-preflight` secret | PostgreSQL URL for `markethub_preflight`, database `postgres`, confirmed host and project; TLS verify-full | Missing locally; GitHub unknown | `supabase-migration-ledger.mjs`, `database-preflight.mjs`; database owner must provision a read-only role/URL |
| `MARKETPLACE_DATABASE_CA` | GitHub preflight secret; Render secret or secret file | Current X.509 CA PEM for the confirmed Supabase target | Valid current CA in `platform/.env`; root `.env` has no `MARKETPLACE_DATABASE_CA`; external unknown | TLS for preflight, runtime, backup, restore; owner must confirm the CA chain for this project |
| `MARKETPLACE_DATABASE_HOST` | GitHub preflight variable; Render variable | `aws-0-eu-west-1.pooler.supabase.com` | Present and format-checked locally; external unknown | Host pin for connection/preflight/backup scripts |
| `MARKETHUB_OWNER_CONFIRMED_PROJECT_REF` | GitHub preflight/release variable; Render variable | Owner-confirmed `qpfrobbaqblamgrbhjup`; independently confirmed in Supabase Dashboard | Missing locally; GitHub/Render unknown | All database identity, approval and backup gates |
| `MARKETHUB_MIGRATION_APPROVER_EMAILS` | GitHub variable and MarketHub Render variable | Comma-separated authorized central Super Admin email addresses | Missing locally; external unknown | `marketplace-migration-manifest.mjs`, `migration-control.ts`; owner must maintain the allowlist |
| `MARKETHUB_APPROVAL_SIGNING_PUBLIC_KEY` | GitHub variable and Render variable | PEM-encoded Ed25519 public key | Missing locally; external unknown | Manifest registry signature verification and approval validation |
| `MARKETHUB_APPROVAL_SIGNING_PRIVATE_KEY` | MarketHub Render secret only | Matching Ed25519 private key; never put in GitHub preflight or source control | Missing locally; Render unknown | Signs Super Admin approval records in `migration-control.ts`; key custodian must configure securely |
| `MARKETHUB_LIVE_RECONCILIATION_REPORT` | MarketHub Render variable | Absolute path to a mounted, checksummed `live-reconciliation.json` | Missing locally; Render unknown | Super Admin migration dashboard; mount the successful preflight artifact as a private Render Secret File |
| `MARKETHUB_PREFLIGHT_REPORT` | MarketHub Render variable | Absolute path to a fresh, checksummed internal `database-preflight-internal.json` | Missing locally; Render unknown | Migration dashboard and executor; mount only after the actual protected preflight passes |
| `MARKETHUB_BACKUP_IDENTITY` | Render variable and release input | Backup UUID from the verified backup report | Missing locally as an env value; report contains `7bf1458c-7649-4e76-b219-f8faf79e704c` | Backup evidence gate; configure only from the checksummed report |
| `MARKETHUB_BACKUP_COMPLETED_AT` | Render variable and release input | ISO-8601 UTC from the verified backup manifest | Missing locally as an env value; manifest says `2026-12-11T21:52:48.560Z` | Backup freshness gate |
| `MARKETHUB_BACKUP_STORAGE_REFERENCE` | Render variable and release input | Exact archive path/reference recorded in the verified report | Missing locally as an env value; archive exists in protected local storage | Must match the backup report archive reference; move/copy to approved durable protected storage before release |
| `BACKUP_RESTORE_VERIFIED` | Render variable and release input | Literal `true` only after a successful isolated restore report | Missing locally; treat as false | Executor, dashboard, deployment report; do not set before the isolated restore succeeds |
| `MARKETHUB_RESTORE_REHEARSAL_REFERENCE` | Render variable and release input | Exact `reportReference` from successful isolated restore verification | Missing locally | Dashboard and release evidence gate |
| `MARKETHUB_RESTORE_COMPLETED_AT` | Render variable and release input | ISO-8601 UTC from the successful restore report | Missing locally | Restore freshness gate |
| `MARKETHUB_RECOVERY_VERIFICATION_REFERENCE` | Render variable and release input | Same reviewed recovery report reference | Missing locally | Dashboard and release evidence gate |
| `MARKETPLACE_BACKUP_REPORT_PATH` | MarketHub Render variable; optional runner path | Absolute path to checksummed backup manifest JSON | Missing locally in service configuration | Dashboard reads actual backup evidence from this file; mount privately |
| `MARKETPLACE_RECOVERY_REPORT_PATH` | MarketHub Render variable; optional runner path | Absolute path to checksummed recovery JSON | Missing locally in service configuration | Dashboard reads actual restore evidence from this file; mount privately |
| `MARKETPLACE_DATABASE_URL` | Render runtime secret | Same confirmed `postgres` database, least-privilege runtime login | Present as a syntactically valid local URL; identity/credentials not tested | Application runtime; was not used for this read-only audit |
| `MARKETPLACE_MIGRATION_DATABASE_URL` | GitHub release secret | Separate migration login, no ledger writes, can SET ROLE only to safe schema owner | Present as a syntactically valid local URL; identity/permissions not tested | Release executor only; not used for this audit |
| `MARKETPLACE_BACKUP_DATABASE_URL` | Protected backup operator environment | Owner-approved backup role URL; never fall back to runtime URL | Missing locally | Backup tool; existing archive was verified without reconnecting |
| `MARKETPLACE_RESTORE_DATABASE_URL` | Protected restore operator environment | URL for a separately confirmed, empty, isolated Supabase project | Missing locally | Restore verifier; must not match source project/host |
| `MARKETHUB_EXPECTED_BACKUP_HOST` | Protected backup operator environment | Owner-confirmed source pooler host | Missing locally | Backup target guard |
| `MARKETPLACE_RESTORE_PROJECT_REF`, `MARKETHUB_OWNER_CONFIRMED_RESTORE_PROJECT_REF` | Protected restore operator environment | Same owner-confirmed isolated project ref, different from production | Missing locally | Restore target safety guard |
| `RENDER_API_KEY` | GitHub `markethub-production` secret | Restricted Render service-management token | Missing locally; GitHub unknown | `render-deploy.mjs`; never used in this audit |
| `RENDER_MARKETHUB_SERVICE_ID`, `MARKETHUB_BASE_URL` | GitHub `markethub-production` variables | MarketHub-only Render service ID and verified HTTPS base URL | Missing locally; GitHub unknown | Release deploy and health checks; do not point at the Kitz service |

The local validator accepted the Platform CA and host, but it reported project confirmation, preflight URL, reviewer allowlist, and public signing key as `not_verified`. The root `.env` audit also found no `MARKETPLACE_DATABASE_CA`. Runtime and migrator URLs were deliberately not connected or logged.

## Database Reconciliation

**Passed locally:** target constants and the local CA format were checked; the read-only report generator now requires fresh checksummed reports, exact target identity, TLS authorization, full schema inventory, RLS enabled/forced/policies, runtime/migrator/schema-owner/preflight role state, absence of Marketplace `PUBLIC` grants, and matching local/remote ledger sets.

**Not verified:** no `MARKETHUB_PREFLIGHT_DATABASE_URL` is available locally. Project identity, TLS handshake, current migration ledger, live tables/columns/sequences/functions, RLS/policies, role privileges, owner grants, and Kitz public fingerprint are therefore all **NOT VERIFIED**. No live reconciliation report has been generated.

The new workflow publishes `live-reconciliation.json` and `live-reconciliation.md` only from actual preflight outputs. The report checksum is unkeyed SHA-256 integrity evidence, not a digital signature. Its JSON includes the catalog and role evidence; keep artifacts restricted.

## Backup and Restore

The existing archive was independently rechecked locally without a database connection:

- Backup ID: `7bf1458c-7649-4e76-b219-f8faf79e704c`
- Project/database/host: `qpfrobbaqblamgrbhjup` / `postgres` / `aws-0-eu-west-1.pooler.supabase.com`
- Backup role and mode: `postgres` / `full-database`
- Completion: `2026-12-11T21:52:48.560Z`
- Archive size: `46,649,927` bytes
- SHA-256: `04e01260bb333c120ef644aceb9c6c63eeca12483de3fddb16a3744d8bedab14`
- Current PostgreSQL 19 `pg_restore --list`: passed, `1,277` TOC entries
- Checksummed verification copy: `backup-evidence-verification-2026-12-12T01-00-58-135Z.json` in the protected backup directory

This verifies the backup artifact and its manifest, not recoverability. The archive is outside the repository. No isolated restore has been run. `BACKUP_RESTORE_VERIFIED` remains unset/false; restore references and timestamps must not be populated until a genuine restore passes.

The Windows backup wrapper now defaults to `full-database`, matching the documented shared-database recovery objective. The restore verifier now requires a matching backup manifest, checks archive checksum/size and distinct project identity, and records `BACKUP_RESTORE_VERIFIED: true` only when row counts, sequences, functions, managed-schema stability, and restore identity pass.

## GitHub Protection

Workflow code references `markethub-production-preflight` and `markethub-production`; code restricts dispatch to `main` and uses environment gates. Actual required reviewers, branch restrictions, bypass/self-review settings, secrets, and variables could not be inspected from this workspace. Configure and verify them in **Repository Settings → Environments**. Required reviewers must be set on `markethub-production`; production preflight must contain only read-only credentials.

The workflow cannot infer protection rules merely because a job uses an environment. Its final report therefore keeps GitHub protection `not_verified` until an administrator independently confirms the settings.

## Migration Approvals

The three requested records in `platform/migrations/approval-records.json` remain `pending` with null IDs, reviewers, timestamps, project references, evidence, and signatures. Their manifest entries remain pending approval; do not fabricate any fields.

- `20261122000001_marketplace_shop_application_lifecycle.sql`: changes existing `pending` applications to `submitted`, `declined` to `rejected`, and replaces the allowed lifecycle-state constraint. Retrospective approval type; already recorded as applied in the local manifest.
- `20261208120000_marketplace_rental_runtime_grants.sql`: grants runtime `USAGE` on `marketplace` and `SELECT/INSERT/UPDATE` on seven rental tables. Permission-change approval; locally recorded as applied.
- `20261210180000_marketplace_runtime_access_repair.sql`: grants `SELECT/INSERT/UPDATE` on Marketplace payments and `DELETE` on administrator sessions, product access, product images, and seller sessions. Permission-change approval; locally recorded as applied.

The Super Admin flow signs each genuine decision with Ed25519, binds it to project, migration ID/checksum, reviewer, scope, timestamp, and evidence, and persists the record in `marketplace_settings` plus audit logs. The authorized public key verifies records; the private key belongs only in the MarketHub Render secret manager. After a human decision, export and review the durable records, place them in `platform/migrations/approval-records.json`, then run `node platform/scripts/record-marketplace-approvals.mjs`. That command updates the manifest only after registry/signature validation. No approval was made.

## Deployment Readiness

No `render.yaml` is present. `platform/docs/DEPLOYMENT_AUTOMATION.md` documents the Render service, and `platform/scripts/render-deploy.mjs` deploys a specific service/commit and checks health, but no Render token/service ID/base URL is available locally and no Render deployment was queried or performed. `matrixx.co.ke` is represented in canonical URL/redirect code; DNS, HTTPS certificate, Render custom-domain attachment, production environment variables, and live service health remain **NOT VERIFIED**. No claim of deployment readiness or deployment success is made.

The existing release workflow is materially different from preflight: if manually dispatched and approved, it can execute approved migrations and deploy Render. Do not run it during evidence preparation.

## Remaining Actions

1. A database owner must configure the read-only production URL, CA, owner-confirmed project, host, reviewer allowlist, and public signing key in `markethub-production-preflight`; confirm the role has no write, DDL, ownership, or BYPASSRLS capability.
2. A GitHub administrator must configure and independently verify required reviewers and branch restrictions on `markethub-production` and confirm no migration/deploy secrets exist in preflight environments.
3. A recovery operator must provision a different isolated Supabase project, set the source and restore credentials through the hidden PowerShell prompts, and run the Windows restore rehearsal. The restore project must remain empty before the procedure.
4. Transfer or retain the archive/report in approved protected storage and make the checksummed backup and recovery reports available to both the preflight runner and MarketHub Render service. Configure the report paths and metadata variables only from those reports.
5. In Super Admin, review each migration’s exact SQL/checksum/scope and approve or reject it with real evidence. The permission changes need separate explicit approval. Export durable records and reconcile the local approval registry/manifest.
6. Configure MarketHub Render runtime/database/TLS/auth variables and private report files; verify `matrixx.co.ke` DNS, HTTPS, health, API/database readiness, and Render service identity from the Render account. Do not deploy until the preflight and independent approvals pass.
7. Commit and push the reviewed implementation, then run only the read-only preflight. Do not dispatch the approved release workflow until separately authorized.

## Commands

Re-verify the existing archive without contacting Supabase:

```powershell
node scripts/verify-markethub-backup-evidence.mjs `
  --manifest "C:\Users\USER\Documents\MarketHub-Backups\marketplace-backup-D206YE\backup-manifest.json" `
  --archive "C:\Users\USER\Documents\MarketHub-Backups\marketplace-backup-D206YE\markethub-shared-postgres-2026-12-11T21-47-09-171Z-3117b27a-e584-4fa9-839d-d4ce41cc219f.dump" `
  --project-ref qpfrobbaqblamgrbhjup `
  --host aws-0-eu-west-1.pooler.supabase.com `
  --expected-sha256 04e01260bb333c120ef644aceb9c6c63eeca12483de3fddb16a3744d8bedab14
```

After separately provisioning and confirming an isolated restore project, run the secure Windows restore rehearsal. The wrapper prompts for URLs without placing them in command history:

```powershell
npm run db:postgres:recovery:windows -- -Archive "C:\Users\USER\Documents\MarketHub-Backups\marketplace-backup-D206YE\markethub-shared-postgres-2026-12-11T21-47-09-171Z-3117b27a-e584-4fa9-839d-d4ce41cc219f.dump"
```

After configuring GitHub protections and protected environment secrets/variables, install/authenticate GitHub CLI and dispatch the read-only workflow from `main`:

```powershell
gh workflow run markethub-preflight.yml --ref main -f target=production
```

The current preflight workflow deliberately fails closed until backup/recovery evidence and external protection/deployment checks are accessible and verified. Do not use the release workflow as a substitute.

## Verification Status

Implementation tests/build/typecheck/workflow/security outcomes are recorded in the final task report. Live database reconciliation, isolated restore, actual GitHub protection, genuine migration approvals, Render configuration, and deployment remain external gates. **Final status: NOT READY — ACTIONS REQUIRED.**