# MarketHub Backup and Restore Procedure

**State:** No backup or restore verification has been performed. Do not mark the backup gate complete based on a dump file existing.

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
