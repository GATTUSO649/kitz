# MarketHub Backup and Restore Procedure

**State (2026-12-12):** The existing full-database archive and manifest were independently checked: target identity matches project `qpfrobbaqblamgrbhjup`, database `postgres`, and host `aws-0-eu-west-1.pooler.supabase.com`; current SHA-256 matches `04e01260bb333c120ef644aceb9c6c63eeca12483de3fddb16a3744d8bedab14`; PostgreSQL 19 `pg_restore --list` succeeds with 1,277 TOC entries. Backup ID `7bf1458c-7649-4e76-b219-f8faf79e704c` remains **BACKUP VERIFIED — RESTORE PENDING**. No isolated restore has been performed. Do not set `BACKUP_RESTORE_VERIFIED=true` until the restore rehearsal succeeds.

## Repository backup tools

From the repository root on Windows, use the secure prompts. The URL is never placed in command arguments or terminal history:

```powershell
npm run db:postgres:backup:windows
npm run db:postgres:recovery:windows -- -Archive "C:\Protected\MarketHub-Backups\markethub-shared-postgres.dump"
```

The Windows backup wrapper now creates a full-database archive by default. To re-verify an existing archive and produce a checksummed evidence copy without contacting Supabase:

```powershell
node scripts/verify-markethub-backup-evidence.mjs `
	--manifest "C:\Protected\MarketHub-Backups\backup-manifest.json" `
	--archive "C:\Protected\MarketHub-Backups\markethub-shared-postgres.dump" `
	--project-ref <owner-confirmed-project-ref> `
	--host <owner-confirmed-supabase-host> `
	--expected-sha256 <expected-64-character-sha256>
```

For read-only diagnostics without the secure prompt, set only the protected environment variable and run:

```powershell
npm run db:postgres:diagnose -- --output-dir "$HOME\Documents\MarketHub-Backups"
```

The scripts require `MARKETPLACE_BACKUP_DATABASE_URL`, the owner-confirmed project variables, the expected pooler host, and PostgreSQL 17/19 compatibility. Runtime `DATABASE_URL` values are never used for backup or recovery.

The scripts use PostgreSQL 19 from `PG_BIN_DIR` or `C:\Program Files\PostgreSQL\19\bin`. Set `MARKETPLACE_BACKUP_DATABASE_URL` through a protected local environment or Windows service configuration, never in a repository file or command line. `pg_dump` never skips a table: it creates a custom-format full-database archive. The archive is removed if the dump or `pg_restore --list` fails.
For SSL, configure `MARKETPLACE_DATABASE_CA` or `MARKETPLACE_DATABASE_CA_FILE` (fallback `SUPABASE_CA_CERT` or `SUPABASE_CA_CERT_FILE`) for explicit CA verification. PostgreSQL 19 libpq supports `sslrootcert=system` when no CA file or PEM is configured. The scripts use `sslmode=verify-full` in both cases and never fall back to `require`, `prefer`, or disabled SSL. An invalid or unreadable CA file is rejected before any connection is attempted.
For operations visibility, configure the private Cloudflare R2 variables `MARKETHUB_R2_ACCOUNT_ID`, `MARKETHUB_R2_BUCKET=markethub-backups`, `MARKETHUB_R2_REGION=auto`, and `MARKETHUB_R2_ENDPOINT`, plus the protected secrets `MARKETHUB_R2_ACCESS_KEY_ID` and `MARKETHUB_R2_SECRET_ACCESS_KEY`. The backup identity and project determine deterministic object keys:

- `backups/<project-ref>/<backup-id>/archive.dump`
- `backups/<project-ref>/<backup-id>/backup-manifest.json`
- `recovery/<project-ref>/<backup-id>/<recovery-id>/recovery-verification.json`

Uploads use streaming S3-compatible API calls, reject existing objects, verify the archive SHA-256 against the manifest, and keep the bucket private. Recovery downloads verify the archive size and SHA-256 before `pg_restore`. `MARKETPLACE_BACKUP_REPORT_PATH` and `MARKETPLACE_RECOVERY_REPORT_PATH` may point to locally staged report files, but the report only passes when the actual archive and recovery data are independently verified. They never serve as proof of R2 existence.

## 1. Confirm the target

1. In the Supabase Dashboard, open the intended project and record its project reference from **Project Settings → General**.
2. Compare that reference with `MARKETHUB_SUPABASE_PROJECT_REF` and the project-qualified username in each configured connection URL. The URL suffix is a consistency check, not independent proof of project ownership.
3. Connect with the read-only preflight identity and record `current_database()`, `current_user`, `current_schema()`, `server_version`, TLS state, resolved host, and project reference. Expected database/schema: `postgres` / `marketplace`.
4. Stop if the Dashboard project reference, resolved host, database name, or owner-provided target do not agree.

## 2. Create a recoverable full-database backup

Marketplace shares the Supabase PostgreSQL database with Kitz. Back up the full database using the database owner's approved Supabase backup/PITR facility or an owner-controlled full `pg_dump` archive; do not back up or restore over production using the runtime role.

For an owner-managed `pg_dump`, use a protected libpq service file and password file held outside the repository. The command should reference a service name, never a URL/password literal:

```powershell
$env:PGSERVICEFILE = '<protected path>\pg_service.conf'
$env:PGPASSFILE = '<protected path>\pgpass.conf'
pg_dump --format=custom --no-owner --no-acl --file='<protected backup path>\markethub-shared-postgres.dump' --dbname='service=markethub-backup'
pg_restore --list '<protected backup path>\markethub-shared-postgres.dump' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Backup archive validation failed.' }
Get-FileHash '<protected backup path>\markethub-shared-postgres.dump' -Algorithm SHA256
```

Configure the service file with the exact owner-approved target host, `postgres` database, a backup-capable read-only database identity, `sslmode=verify-full`, and the verified Supabase CA file. Keep the password in the protected `PGPASSFILE` with restrictive ACLs. Do not place either file in the repo or print it. A full dump does not capture cluster roles; role provisioning is separately scripted and reviewed.

Record the project reference, backup system/reference, UTC completion time, archive size, SHA-256, operator, tool/version, and exit status in the protected change record. Store the artifact outside the repository and restrict access because it includes Kitz and Marketplace data.

## 3. Verify restore in isolation

1. Provision an isolated, non-production verification project/database. Confirm its hostname and database are not production and are not Kitz's active target.
2. Restore the backup there using the approved owner workflow. For a `pg_dump` archive, use a blank scratch database and a restricted restore identity:

```powershell
$env:PGSERVICEFILE = '<protected path>\pg_service.conf'
$env:PGPASSFILE = '<protected path>\pgpass.conf'
pg_restore --exit-on-error --single-transaction --no-owner --no-acl --dbname='service=markethub-restore-test' '<protected backup path>\markethub-shared-postgres.dump'
```

3. Record the restore target project reference, database, UTC time, operator, command/tool, and exit status.
4. Compare the restored database against the same snapshot time: schema inventory, table/index/constraint/FK counts, all 39 Marketplace application tables from the current source schema, the two shop-rental root ledger versions, and row counts for Marketplace products, sellers, payments, shop applications, rental/subscription records, and audit records. Compare Kitz `public` schema fingerprint and representative row counts as well.
5. Run the read-only schema/ledger audit and health/readiness probes against the restored target. Confirm no data is missing and no errors were ignored. Record evidence and clean up the isolated restore only under the organization's retention policy.

A successful `pg_dump`, `pg_restore --list`, or file hash alone does **not** prove recoverability. The backup gate passes only after the isolated restore completes and the evidence above is reviewed by the database owner. Do not modify the remote Supabase migration ledger during this procedure.
