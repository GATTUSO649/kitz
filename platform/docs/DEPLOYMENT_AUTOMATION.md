# MarketHub Deployment Automation

## Scope and isolation

The workflows in `.github/workflows/markethub-*.yml` operate only on `platform/` and explicitly named MarketHub migration files. They never invoke a Kitz Render service, install from the repository root, edit Kitz configuration, or deploy a service selected from Kitz settings. Supabase changes are limited to migrations proven to target `marketplace`; a pending `public` migration blocks the release.

The pipeline has three stages:

1. `markethub-ci.yml` runs for Platform changes and MarketHub migration files. It runs TypeScript checks, MarketHub tests, lint, production build, `npm audit`, migration inventory/scope checks, and `git diff --check`.
2. `markethub-preflight.yml` is manually dispatched from `main` for staging or production. It uses a read-only database credential, verifies identity, grants, schema contract, RLS state, Kitz's public-schema fingerprint, and the remote Supabase ledger in the protected runner. It validates pending migration IDs against the allowlist and never applies SQL or changes the Supabase ledger. The uploaded artifact contains only run metadata, pass/fail flags, and opaque fingerprints; database hosts/roles, inventories, and ledger details are not uploaded.
3. `markethub-release.yml` requires the successful preflight run ID, a verified backup/restore reference, and the protected GitHub environment review. It rechecks the exact commit, target, pending migration plan, manifest checksums, permissions, and public-schema fingerprint. The executor applies only explicitly approved Marketplace files in a single transaction using the dedicated migration role. It never invokes Supabase `db push` and never writes the Supabase migration ledger. Only after post-migration checks pass does the workflow request the configured MarketHub Render service deployment pinned to that exact commit SHA, wait for completion, and check health.

CI and release commands fail closed. A database identity mismatch, Supabase CLI/database authentication failure, public-schema change, out-of-scope pending migration, unsafe changed SQL, missing Marketplace schema object, missing backup confirmation, failed Render deployment, or unhealthy API stops the release. There is no automatic database rollback.

## GitHub environments

Create/configure these repository environments:

| Environment | Use | Protection |
|---|---|---|
| `markethub-development` | CI and release validation only | No deployment credentials |
| `markethub-staging-preflight` | Read-only staging migration inspection | Read-only DB secret only |
| `markethub-production-preflight` | Read-only production migration inspection | Read-only DB secret only; no migration/deploy secret |
| `markethub-staging` | Approved staging migration and Render deployment | Restrict deployment branches to `main` |
| `markethub-production` | Production migration and Render deployment | Require authorized reviewers; restrict deployment branch to `main`; prevent self-review/bypass where repository policy allows |

GitHub environment protection and required reviewers must be configured in repository settings; a workflow file cannot create the reviewer policy itself. Require authorized reviewers on `markethub-production`, restrict deployment branches to `main`, and prevent self-review/bypass where repository policy allows. Release dispatch is restricted to `main` and requires an approval/change reference plus explicit backup/restore evidence. These inputs supplement, and do not replace, the environment reviewer gate.

## GitHub secrets and variables

Set these in the corresponding environments, never in source control:

**Preflight environments**

- Secret `MARKETHUB_PREFLIGHT_DATABASE_URL`: dedicated read-only PostgreSQL URL for the shared Supabase project. It needs catalog/read access and `SELECT` on `supabase_migrations.schema_migrations`, but no DDL or DML grants.
- Variables `MARKETPLACE_DATABASE_NAME=postgres`, `MARKETPLACE_DATABASE_HOST`, `MARKETPLACE_DATABASE_USER`, and `MARKETPLACE_DATABASE_SCHEMA=marketplace`.
- Variable `MARKETHUB_SUPABASE_PROJECT_REF`: exact project reference used to validate the protected database target. Store it in the staging and production GitHub environments; it is not required by the application runtime.
- Secret `MARKETPLACE_DATABASE_CA` (or the existing customer `SUPABASE_CA_CERT`): verified Supabase CA PEM for the same customer project.

**Staging and production release environments**

- Secret `DATABASE_URL`: existing customer Supabase URL used by Kitz; configure the same target and owner-approved least-privilege customer role for the MarketHub service. MarketHub prefers `DATABASE_URL` and accepts `MARKETPLACE_DATABASE_URL` only as a transition fallback; if both exist, they must target the same database.
- Secret `MARKETPLACE_MIGRATION_DATABASE_URL`: distinct Marketplace migration role URL. It must not be the runtime role or Supabase `postgres` owner role. Grant required Marketplace DDL and read-only access to the Supabase migration ledger; do not grant writes to `supabase_migrations.schema_migrations` or ownership/access to Kitz `public` objects.
- Secret `MARKETPLACE_DATABASE_CA`: verified Supabase CA PEM.
- Variables `MARKETPLACE_DATABASE_NAME=postgres`, `MARKETPLACE_DATABASE_HOST`, `MARKETPLACE_DATABASE_USER`, `MARKETPLACE_DATABASE_ROLE`, `MARKETPLACE_MIGRATION_DATABASE_USER`, and `MARKETPLACE_DATABASE_SCHEMA=marketplace`.
- Variable `MARKETHUB_SUPABASE_PROJECT_REF`: same protected target reference used by the matching preflight environment.
- Secret `RENDER_API_KEY` and variable `RENDER_MARKETHUB_SERVICE_ID` for the MarketHub service only.
- Variable `MARKETHUB_BASE_URL` for the matching staging/production MarketHub origin.
- The automatically provided `GITHUB_TOKEN` is read-only except for artifact operations explicitly granted by the workflow.

Do not configure the Kitz Render service ID or Kitz database credentials in these environments. The MarketHub Supabase URL host is checked against `MARKETPLACE_DATABASE_HOST`; the Supabase database must be `postgres`, and the application schema must be `marketplace`.

## Render runtime variables

The Render MarketHub service must use the existing customer database target, not a second customer database. It may read `DATABASE_URL` (canonical) or the legacy `MARKETPLACE_DATABASE_URL` alias; if both are set, startup verifies the targets agree. Production requires a restricted non-`postgres` role and the expected `MARKETPLACE_DATABASE_ROLE`. The Admin Supabase URL remains confined to Kitz's Admin process. `PORT` is supplied by Render. Never put secrets in `VITE_` variables.

The Render API key used by GitHub Actions must be limited to the required service-management scope. The workflow waits for deployment completion and verifies liveness, readiness, and public catalogue health without publishing service or deployment identifiers.

## Reports and failures

The downloadable release artifact is limited to a deployment summary with commit, target, stage outcomes, and health status. Detailed database and migration reports remain in the protected runner and are not uploaded. Execution does not modify the Supabase migration ledger.

The preflight report is a required review input. The release workflow repeats target and plan checks after approval. If any remote authentication step fails or times out, the workflow stops; do not retry using a different database URL or broaden credentials.

## Current release blockers

Release remains blocked until a database owner reconciles the live schema and ledger and approves the Marketplace migration manifest. Any pending migration outside the reviewed manifest blocks release. Do not copy or mark historical migrations applied without a verified schema/ledger comparison and owner approval. After an approved execution, a reviewer must reconcile the manifest's execution status in a separate reviewed change; automation never marks migrations as applied.

Remote Supabase authentication, Render service configuration, protected-environment reviewers, secrets, and backup/restore readiness were not available to validate in this workspace. The first preflight and release cannot succeed until those repository settings are configured and the migration-history blocker is resolved.