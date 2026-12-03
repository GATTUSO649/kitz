# Security Environment Variables

This inventory covers security-sensitive configuration referenced by the implementations inspected in this remediation pass. Values are never recorded here.

## Existing variables

| Variable | Application | Purpose / requirement |
|---|---|---|
| `DATABASE_URL` | Kitz + MarketHub | Canonical customer PostgreSQL URL for the existing shared Supabase project (`public` for Kitz, `marketplace` for MarketHub). Production must use an owner-approved least-privilege role; mapped `postgres` identities are rejected at startup. |
| `ADMIN_DATABASE_URL` | Kitz | Required in production. Dedicated least-privilege runtime connection to the separate Admin Supabase project; never falls back to `DATABASE_URL`. |
| `ADMIN_MIGRATION_DATABASE_URL` | Kitz migration workflow | Separate Admin-project DDL credential; not used by the runtime. Applying migrations requires verified target identity, explicit approval, verified backup, and successful staging verification. |
| `ADMIN_MIGRATION_TARGET_IDENTITY` | Kitz migration workflow | Independently verified identity such as `supabase:<project-ref>`; must match the migration URL's parsed target. |
| `ADMIN_MIGRATION_APPROVED`, `ADMIN_BACKUP_VERIFIED`, `ADMIN_STAGING_VERIFIED` | Kitz migration workflow | One-shot explicit gates required before Admin DDL commands. Do not store as permanent production runtime settings. |
| `REDIS_URL` | Kitz + MarketHub | Shared Redis-compatible store for all named rate-limit policies. Required by production server processes. Uses `redis://` or `rediss://`; credentials must be stored in the deployment secret manager. Uses `redis@6.3.1` and `rate-limit-redis@6.0.2`. Startup fails before listening if the connection cannot be established within eight seconds. |
| `REDIS_TEST_URL` | Tests only | Optional isolated Redis database for two-instance rate-limit integration tests. Tests are skipped when unset. Never point it at production. |
| `SUPABASE_CA_CERT_FILE` / `SUPABASE_CA_CERT` | Kitz | Production PostgreSQL CA configuration used by Kitz TLS validation. |
| `ADMIN_SUPABASE_CA_CERT_FILE` / `ADMIN_SUPABASE_CA_CERT` | Kitz | Independent production TLS CA configuration for the separate Admin Supabase project. |
| `ADMIN_MIGRATION_SUPABASE_CA_CERT_FILE` / `ADMIN_MIGRATION_SUPABASE_CA_CERT` | Kitz migration workflow | Admin DDL certificate. It can reuse the Admin runtime CA only when the migration and runtime URLs resolve to the same Supabase project; otherwise configure the migration CA independently. |
| `WAF_MODE` | Kitz | `disabled`, `detect` (default), or `block`; block mode only rejects selected high-confidence API findings and must be staging-tested. |
| `MARKETHUB_SECURITY_FEED_URL` | Kitz | Optional exact same-origin HTTPS server endpoint `/api/v1/admin/marketplace/security-payments`; validated against `MARKETHUB_PUBLIC_URL`. |
| `MARKETHUB_SERVICE_TOKEN` | Kitz | Existing server-only token shared with MarketHub for service auth; never expose to Vite or logs. |
| `MARKETPLACE_DATABASE_URL` | MarketHub compatibility alias | Transition fallback only when `DATABASE_URL` is unset. If both are present they must identify the same customer database; do not configure a second customer project here. |
| `MARKETPLACE_DATABASE_USER` | MarketHub | Expected runtime role name used by preflight validation. |
| `MARKETPLACE_DATABASE_ROLE` | MarketHub | Expected PostgreSQL runtime role; must match the role mapped from the customer URL and must not be `postgres` in production. |
| `MARKETPLACE_DATABASE_NAME` | MarketHub | Must match the configured shared Supabase database (`postgres`). |
| `MARKETPLACE_DATABASE_HOST` | MarketHub | Must exactly match the runtime URL host. |
| `MARKETPLACE_DATABASE_SCHEMA` | MarketHub | Must be `marketplace`; this schema remains excluded from the Supabase Data API exposed schema list. |
| `MARKETPLACE_DATABASE_CA` | MarketHub | Optional customer-DB CA override; otherwise reuses Kitz `SUPABASE_CA_CERT` for the same customer target. Production requires certificate-verified TLS. |
| `MARKETPLACE_DATABASE_CA_FILE` | MarketHub | Optional mounted-file override; otherwise reuses Kitz `SUPABASE_CA_CERT_FILE`. Never falls back to Admin CA settings. |
| `KITCULTURE_MARKETPLACE_SERVICE_TOKEN` | MarketHub | Existing server-only shared token used for Kitz service authentication and the read-only Operations payment feed. |
| `MARKETHUB_PREFLIGHT_DATABASE_URL` | MarketHub release preflight | Separate read-only credential for preflight-only database inspection. |
| `MARKETPLACE_MIGRATION_DATABASE_URL` | MarketHub release execution | Separate migration credential; production use remains behind the approved migration manifest and protected deployment workflow. |
| `MARKETPLACE_MIGRATION_DATABASE_USER` | MarketHub release execution | Expected migration role identity. This is a DDL-only release identity, not a customer runtime connection. |

## Database readiness

Kitz customer readiness is exposed at `/health/ready` and probes only `DATABASE_URL`. Admin readiness is exposed separately at `/health/admin/ready` and probes only `ADMIN_DATABASE_URL`; failure of one does not mark the other unavailable. MarketHub's independent process probes its own connection at its `/health/ready` endpoint.

## Not configured in this workspace

- `REDIS_URL`: The application code now consumes it, but no production value or Redis service was available. All production rate-limit policies use Redis when configured; development/test processes without `REDIS_URL` intentionally use in-memory storage. Store failures fail closed with HTTP 503. Configure Redis before production deploy or horizontal scaling.
- MFA encryption key: No variable name or format has been selected because central Kitz MFA enrollment/storage is not implemented. Choose a managed secret/key-management approach before designing the migration; do not use a source-code key.
- `MARKETHUB_SECURITY_FEED_URL` and `MARKETHUB_SERVICE_TOKEN` are present only as example/configuration interfaces; actual deployment values and connectivity were not inspected or verified in this workspace.

No database migration was introduced in this remediation pass. Production role grants, migration-role separation for Kitz, deployed TLS, and Redis availability/recovery behavior remain to be verified with approved production-equivalent infrastructure.
