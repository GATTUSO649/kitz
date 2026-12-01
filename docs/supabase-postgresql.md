# Supabase PostgreSQL Migration Status

**Historical status:** The Express runtime and Drizzle adapter use PostgreSQL. This public document intentionally omits production database identifiers, object counts, row counts, and role attributes. No statements here certify the current deployment. Use the approved read-only database preflight and restricted operator records to verify current production state.

**Data state:** Production data may exist. Do not inspect, classify, delete, or migrate records without owner approval, a verified backup, and record-level reconciliation. Keep customer and operational data inventories in restricted records.

**Migration ledgers:** Supabase CLI is the only migration executor. Reconcile the current remote ledger and live schema through the protected release workflow; do not rely on historical migration snapshots or infer production readiness from local files.

## Runtime Configuration

Set these only in the server environment or secret manager:

```env
DATABASE_URL=postgresql://<user>:<password>@<supabase-host>:5432/postgres
SUPABASE_CA_CERT_FILE=<path-to-verified-supabase-ca-pem>
# Or, on hosts without a deployed certificate file, set the official PEM as a server-only secret:
SUPABASE_CA_CERT=<official-supabase-ca-pem>
```

The runtime prefers the server-side `SUPABASE_CA_CERT` PEM and otherwise loads `SUPABASE_CA_CERT_FILE` with Node filesystem APIs. It always uses `rejectUnauthorized: true`. For Render, deploy the latest backend code and set `SUPABASE_CA_CERT` from the official CA certificate shown in the Supabase project's Connect/SSL settings; do not set `rejectUnauthorized=false`. Do not add database URLs, CA contents, Supabase keys, or credentials to Vite variables or frontend code. The app does not use Supabase Auth or Edge Functions; existing Express authentication, bcrypt hashes, cookie sessions, authorization, CSRF/origin checks, and payment callbacks remain application-managed.

Do not configure the legacy MySQL source as `DATABASE_URL` while running the PostgreSQL runtime. Keep any source URL in a separate server-only variable for export tooling. Do not expose a Supabase service-role key to the browser.

## Schema and Migration Commands

- `npm run db:supabase:check` performs a TLS-verified, read-only `SELECT 1`.
- `npm run db:supabase:create-schema` creates the PostgreSQL baseline only when `public` is empty; it aborts rather than overwriting existing tables.
- `npm run db:supabase:register-baseline` verifies table, foreign-key, index, and RLS counts, then registers the already-applied baseline in Drizzle's `drizzle` migration history without changing application tables.
- `npm run db:generate` generates future PostgreSQL migrations from both active schemas.
- `npm run db:migrate` is intentionally blocked. Supabase CLI is the only migration executor. Use `npm run db:supabase:dry-run -- --remote` for a non-mutating plan; never push without a verified backup, staging rehearsal, and database-owner approval.
- `npm run db:mysql:generate` and `npm run db:mysql:migrate` use preserved MySQL schemas/configuration for rollback/source work only. Review their target URL before running; never point them at Supabase.

The active PostgreSQL schema files are `server/src/database/schema.ts` and `server/src/database/admin-schema.ts`. Byte-for-byte MySQL schema snapshots are preserved in `schema.mysql.ts` and `admin-schema.mysql.ts`; the original MySQL migration folders and separate Drizzle configs are retained.

## Data Migration Gate

1. Restore MySQL source connectivity without pasting credentials into chat or logs. Test the hostname/DNS and TLS trust from the migration environment.
2. Take a consistent full MySQL backup and restore it into isolated staging. Preserve the production source unchanged.
3. Export/import records in foreign-key order, preserving primary keys, IDs, money precision, timestamps, JSON snapshots, unique values, and password hashes. Do not import provider secrets or change payment state.
4. Compare row counts for every table, unique constraints, foreign-key relationships, sample records, and post-import identity/sequence values.
5. Test customer/admin/operations authentication and session expiry, roles, product/catalogue, checkout, stock contention, orders, duplicate M-Pesa callbacks, financial reporting, notifications, and Cloudinary flows against PostgreSQL.
6. Only after a verified backup, successful staging restore, data reconciliation, and explicit production approval should traffic be switched.

Never mark an unverified migration as applied or run MySQL migrations on PostgreSQL. Keep the MySQL backup and configuration until the PostgreSQL cutover is approved and rollback has been tested. After PostgreSQL receives production writes, switching back to stale MySQL would lose those writes; reconcile them first.

## Verification and Limitations

Verified in the historical review: a TLS-verified connectivity check and a read-only migration inspection. Exact infrastructure identifiers, table and row counts, role attributes, and migration versions are omitted from this public document and must be checked in the restricted release evidence.

Not verified: whether the current rows came from MySQL, fixtures, or later manual/operator actions; full per-table count parity; constraints/index drift; `FORCE ROW LEVEL SECURITY`; exact grants to `anon`/`authenticated`/`service_role`; source backup/restore; production deployment settings; end-to-end PostgreSQL account/order/payment behavior; live email/Cloudinary/Daraja; and rollback after PostgreSQL writes. Do not cut over or automatically clean up data until these gates pass.

Current readiness findings and gates: [production-readiness report](production-readiness-report-2026-11-05.md).
