# MarketHub Platform

The MarketHub frontend and API source live under `platform/` and remain separately built from Kitz. The root Vercel Services configuration mounts the MATRIX X platform as the main site and routes the Kitz API and MarketHub API by their existing endpoint prefixes.

## Routes

- `/` is the shared platform entry.
- `/kits` is part of the shared MATRIX X frontend and reads kit data from the Kitz API on the same origin by default.
- `/marketplace` is the new independent second-hand marketplace.
- `/marketplace/sell` is the multi-step anonymous listing workflow.
- `/marketplace/seller/signup`, `/marketplace/seller/login` and `/marketplace/seller` provide verified seller accounts and an account-scoped product dashboard.
- `/marketplace/products/:slug` is a public listing detail page. Seller contact is returned only by the protected entitlement endpoint after verified contact payment.
- `/admin/marketplace/login` and `/admin/marketplace/dashboard` use a MarketHub session bound to a verified Kitz administrator identity; Kitz remains authoritative for credentials, status, roles, approvals, and permissions.

Static platform images, favicon, legal copy, and footer notice are managed in Kitz Content Admin under Site Pages. The platform reads public image/content maps from the same-origin Kitz API unless `VITE_KITZ_ORIGIN` is explicitly set for split-origin development. Kitz sets `MARKETHUB_PUBLIC_URL` to the public MATRIX X origin. On Vercel, the platform API calls Kitz over the `KITZ_API_URL` service binding. Uploads and edits are authenticated by Kitz and use its Cloudinary/application-settings configuration; the platform service does not receive Cloudinary secrets. Email campaigns are consent-gated and limited to 250 recipients per send; open/click and revenue attribution are not implemented.

## Local Development

Use Node.js 22 or newer and install from this directory so the Kitz package/dependency tree is not changed:

```powershell
cd platform
npm install
Copy-Item .env.example .env
npm run dev:all
```

The platform frontend uses Vite on port 5173 and proxies `/api` and `/health` to the separate API on port 4001. Without `MARKETPLACE_DATABASE_URL`, data routes and readiness return `503`; no sample marketplace listings are substituted. The shared entry and route shell still load. PostgreSQL credentials are server-only and must never use a `VITE_` variable.
Daraja is disabled unless `MARKETPLACE_DARAJA_ENVIRONMENT=sandbox` or `production` and the required `MARKETPLACE_DARAJA_*` secrets are configured. Reuse the existing Daraja account values in MarketHub API's Vercel environment; never put credentials in `VITE_` variables. Each MarketHub STK request supplies its own tokenized callback URL, routing to the MarketHub callback route; Kitz retains its existing `/api/v1/orders/mpesa/callback/...` URL. Confirm per-request callbacks are enabled for the existing shortcode before production activation. STK acceptance is only `pending`; a listing publishes or an unlock entitlement is created only after callback metadata matches the stored amount/phone/provider request and a Daraja STK query confirms success. For production `CustomerBuyGoodsOnline`, set `MARKETPLACE_DARAJA_TILL_NUMBER` to the approved receiving Till; the business shortcode remains `MARKETPLACE_DARAJA_SHORTCODE`. For `CustomerPayBillOnline`, `PartyB` remains the business shortcode. Keep production mode disabled until merchant approval, credentials, callback registration, and a controlled verification payment have been confirmed.
MarketHub uses the existing Supabase PostgreSQL database with `MARKETPLACE_DATABASE_NAME=postgres` and `MARKETPLACE_DATABASE_SCHEMA=marketplace`. Set `MARKETPLACE_DATABASE_URL` to a server-side connection string for a dedicated least-privilege MarketHub runtime role, and set `MARKETPLACE_DATABASE_USER` and `MARKETPLACE_DATABASE_HOST` to the exact user and hostname in that URL. Grant that role `USAGE` on `marketplace`, required DML on its tables, and sequence usage only; do not grant it access to `public` or use Supabase's `postgres` owner role for runtime. `MARKETPLACE_DATABASE_SCHEMA` must be exactly `marketplace`. Production requires `MARKETPLACE_DATABASE_CA` and verified TLS; certificate verification cannot be disabled. The one-off `MARKETPLACE_MIGRATION_DATABASE_URL` is reserved for an operator-controlled migration role and is not required in the Vercel API runtime environment. Do not configure a second Supabase project or use Kitz API/service credentials as the database role.

## Marketplace Database

Every MarketHub table and foreign key is declared in the PostgreSQL `marketplace` schema. Drizzle migration history and generated migration files are isolated under `server/src/database/marketplace-migrations`; the legacy `server/src/database/migrations` files are retained for history and must not be replayed against the shared Supabase database. The marketplace schema contains categories, subcategories, counties, products, private seller records, product images, payments, callbacks, unlock entitlements, administrator sessions, reports, analytics, settings and audit records. Search remains available without installing extensions or modifying the existing `public` schema.

Review generated SQL before proposing it for execution and confirm every object is explicitly qualified with `marketplace`. Direct Drizzle migration execution is blocked by `npm run db:migrate`. MarketHub release uses the SHA-256-checked allowlist in `migrations/marketplace-manifest.json` and a dedicated transactional executor; it never runs unrestricted Supabase `db push` or modifies the shared Supabase migration ledger. Use `npm run db:marketplace:audit` and the protected preflight/release workflow before any migration. Migrations never run at API startup. Do not use reset, repair, or drop commands against the shared database. Existing tables in legacy `public` are not moved automatically; inspect the live catalog and plan a separately reviewed, data-preserving move only if those objects are confirmed to be MarketHub-owned. The initial MarketHub allowlist is empty until a database owner reconciles the live schema and individually approves entries. No production migration is applied by local build or CI.

## Storage and Payments

Product images use a separate persistent Cloudinary configuration: `MARKETPLACE_CLOUDINARY_CLOUD_NAME`, `MARKETPLACE_CLOUDINARY_API_KEY` and `MARKETPLACE_CLOUDINARY_API_SECRET`. Upload requests are byte-limited, signature/dimension checked, tied to the anonymous listing token, and capped at five images. Cloudinary performs the decode/derived transformation; verify the account's upload and deletion behavior in staging.

MarketHub uses application-specific email templates and an outbox in `marketplace.marketplace_email_events`. Production requires Brevo SMTP and a verified sender; MarketHub-specific `MARKETPLACE_*` settings override the shared Kitz `EMAIL_PROVIDER`, `SMTP_*`, `EMAIL_FROM`, and `EMAIL_REPLY_TO` settings. Configure shared values on both Vercel API services, or set the MarketHub-specific overrides on its API service. Production rejects Resend and disabled email. Never put mail credentials in Vite variables. Development/test may use the configured Resend adapter. The outbox deduplicates events, bounds retries with jitter for explicit temporary provider rejections, preserves failed rows for audited requeue, and does not automatically resend uncertain outcomes where duplicate delivery is possible. `sent` means the provider accepted the message, not that the recipient mailbox confirmed delivery.

Both background workers use the same validated `MARKETPLACE_DATABASE_URL` and least-privilege runtime role as the API. Apply the reviewed migrations under `server/src/database/marketplace-migrations` before deploying code that requires their tables; never replay the legacy `server/src/database/migrations` tree. `/health/workers` returns a minimal liveness response. Vercel does not use a Render-style service health-check setting; `/health/control-plane-ready` remains available inside the MarketHub API service. `/health/ready` remains the strict full-runtime check for the complete Marketplace relation and runtime privilege contract plus application dependencies; it can report `not_ready` while the control plane remains available. Use `/health/ready` to assess full customer-facing readiness.

The only MarketHub migration target is the shared database's `marketplace` schema. Drizzle output under `server/src/database/marketplace-migrations` is a source artifact and must be reconciled into the root `supabase/migrations` ledger before deployment. Confirm `MARKETPLACE_MIGRATION_DATABASE_URL`, `MARKETPLACE_DATABASE_NAME`, `MARKETPLACE_DATABASE_HOST` and `MARKETPLACE_DATABASE_SCHEMA=marketplace` identify the intended target; runtime and migration credentials must be distinct. Do not use the runtime connection, legacy `server/src/database/migrations`, reset commands, `drizzle-kit migrate`, or app startup to apply migrations. Use `npm run db:supabase:dry-run` for review, then ask Copilot in VS Code to apply the reviewed migration with `npm run db:supabase:push`. Copilot approval replaces admin migration pages and signing/approval variables.

Daraja is disabled unless `MARKETPLACE_DARAJA_ENVIRONMENT=sandbox` or `production` and the required platform `MARKETPLACE_DARAJA_*` secrets are configured. These global values remain the MATRIX platform subscription merchant; Hotspot customer payments use the active merchant configuration saved by each business owner in MATRIX Settings. Business credentials are AES-256-GCM encrypted with `MATRIX_PAYMENT_CREDENTIALS_KEY`, a 32-byte base64url server-only secret; generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`, then store it in the API secret manager. Never commit it or expose it through a `VITE_` variable. Back up the key securely: losing it makes saved business merchant credentials unreadable. Do not replace it during routine credential rotation; that rotates the versioned business config, while changing the encryption key requires a separately planned re-encryption migration. Each payment retains the business config used at checkout so callbacks verify with the same merchant credentials after later rotations. Kitz and MarketHub keep separate callback routes, references, ledgers and callback tokens. Every business merchant must register the shared MarketHub callback URL exactly as `MARKETPLACE_DARAJA_CALLBACK_URL`, including its secret route token. Select Paybill or Buy Goods/Till according to the Safaricom-approved merchant config. The current business payment flow is STK Push; manual C2B Paybill/Till callbacks are not yet implemented. STK acceptance is only `pending`; callback metadata and a Daraja STK query must both verify before settlement. Keep production disabled until the encryption key, merchant credentials, callback registration, migration approval and a controlled payment are confirmed.

The additive MATRIX business payment-config migration `20261225000000` is registered as pending review and has not been applied. Business payment settings and Hotspot STK endpoints require that migration first. Review and apply it only through the owner-approved Marketplace migration workflow; do not run it against the configured database from local development.

Publication and contact-unlock fees default to 1,000 and 500 basis points in marketplace database settings. Values are integer rates; fees round up to whole KSh. The server—not the browser—calculates amounts. Published listings default to a seven-day visibility period, configurable from 1 to 365 days by a marketplace Super Admin. Changing the setting recalculates expiry for currently published listings from their original publication timestamp; expired listings are hidden immediately and marked `expired` by the worker, while their database records remain for audit/reporting.

Set `MARKETPLACE_DARAJA_CALLBACK_URL` to `https://<markethub-host>/api/v1/marketplace/payments/callback/<MARKETPLACE_DARAJA_CALLBACK_TOKEN>`. The callback token must be random and at least 32 characters; the configured URL path must match exactly. Do not unregister or replace Kitz's callback.

## Marketplace Administrator Bootstrap

Kitz Super Admin is the only administrator provisioning, verification, approval, role, permission, suspension, and reactivation authority. Invite Marketplace roles from the Kitz Super Admin dashboard. MarketHub verifies submitted credentials and each protected permission over the authenticated server-to-server Kitz API; it does not trust browser-supplied roles or maintain administrator passwords. The old local bootstrap command is intentionally disabled. Existing MarketHub administrator rows are retained and are linked to Kitz identities at first successful central sign-in; rows without a valid central Kitz identity cannot create a session.

Configure the same random `MARKETHUB_SERVICE_TOKEN` and `KITCULTURE_MARKETPLACE_SERVICE_TOKEN` in the two API services. Vercel injects `KITZ_API_URL` and `MARKETHUB_API_URL` through private service bindings. If Kitz origin-auth is enabled, configure `KITCULTURE_ORIGIN_AUTH_TOKEN` with the Kitz `ORIGIN_AUTH_TOKEN`. Set `MARKETHUB_PUBLIC_URL` to the public MATRIX X origin. Never place service tokens in `VITE_` variables.

## Build and Tests

```powershell
npm run typecheck
npm test
npm run lint
npm run build
npm run build:server
npm run build:deploy
```

`build:deploy` compiles the React app and API; the Express server serves `dist/` and client routes when present. Health endpoints are `/health/live`, control-plane `/health/control-plane-ready`, strict full-runtime `/health/ready`, and `/health/workers`.

## Deployment Boundary and Outstanding Gates

The root [Vercel deployment guide](../docs/deployment-vercel.md) describes the shared-domain Vercel Services routing. Set `PLATFORM_ORIGIN` and `CLIENT_ORIGIN` to the public MATRIX X origin, keep database and payment credentials in each API service's protected environment, and do not set `VITE_KITZ_ORIGIN` for the joined same-origin deployment. Service binding URLs (`KITZ_API_URL` and `MARKETHUB_API_URL`) are injected by Vercel and must not be entered manually.

The central administrator and seller recovery implementations are source-complete but not production-verified. Required operator actions remain: review/apply the additive Kitz migrations and MarketHub migration `0005_central_admin_payments_seller_recovery.sql` through their established controlled workflows; populate matching service, Brevo, and Daraja secrets in Vercel; link reviewed existing Kitz Marketplace admin identities; and run staging invitation, approval/rejection, suspension, seller reset, email, payment callback, reconciliation, and Kitz regression tests. No production database, Render secret, sender-domain, live payment, callback registration, or restore procedure was verified by this task. Other commercial readiness gaps include image storage verification, refunds/reconciliation operations, distributed rate limiting, backup/restore and rollback rehearsal, monitoring, and security review. Do not enable live payments or claim production readiness until these gates are closed.
