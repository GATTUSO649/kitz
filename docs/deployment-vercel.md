# Vercel deployment layout

`vercel.json` configures four Services in one Vercel project. The existing `platform/` Vite app is the public MATRIX X site at `/`; the standalone root Kitz Vite app is available below `/kitz`. The two Express APIs keep their existing URL paths.

The repository has two npm installs: the root npm workspace contains the Kitz app and its `server` workspace, with `package-lock.json` at the repository root; `platform/` is an independent npm app with its own `platform/package-lock.json`. Each API service uses the root of its matching npm install as its service root and points its entrypoint at `server/src/app.ts`, so `npm ci` always runs beside the matching lockfile. Do not set a project-wide install override such as `npm --prefix .. ci`; it runs from the wrong directory for at least one service.

## Services and public routes

| Service | Source root | Public path | Purpose |
| --- | --- | --- | --- |
| `platform` | `platform/` | `/(.*)` | Main MATRIX X frontend, including kits, marketplace and rental routes |
| `app` | repository root | `/kitz` and `/kitz/(.*)` | Standalone Kitz frontend, mounted with a `/kitz` asset base and router basename |
| `kitz_api` | repository root (`vercel-kitz-api.ts` imports `server/src/app.ts`) | `/api/(.*)` and `/health/*` | Kitz storefront, authentication, orders and admin API |
| `marketplace_api` | `platform/` (`server/src/vercel-entrypoint.ts` imports `server/src/app.ts`) | `/api/v1/marketplace/*` and `/api/v1/admin/marketplace/*` except the two Kitz auth routes below | MarketHub listings, seller, rental and admin API |

The two Kitz central-auth endpoints `/api/v1/admin/marketplace/authenticate` and `/api/v1/admin/marketplace/authorize` are routed to `kitz_api` before the broad Marketplace rewrites. The Marketplace API uses its service token on these routes. Production calls use `PLATFORM_ORIGIN`; previews use the deployment URL.

The special Marketplace-to-Kitz authentication rewrites come before the broad Marketplace rewrites. The MarketHub API rewrites precede the broad Kitz `/api/*` rewrite. Vercel keeps each API's original path, which matches the route prefixes already mounted in Express. Kitz page URLs under `/kitz` select the service's built `/index.html`; `/kitz/assets/*` selects the matching emitted Vite asset so the browser can keep the `/kitz` URL and the app's `/kitz` base path.

## Private API bindings

The binding declarations are on the calling API service:

- `kitz_api` calls `marketplace_api` through Vercel's injected `MARKETHUB_API_URL` for health and payment monitoring.
- `marketplace_api` calls `kitz_api` through the public `/api/v1/admin/marketplace/authenticate` and `/api/v1/admin/marketplace/authorize` rewrites, protected by the shared service token. Vercel rejects cyclic service bindings, so this direction uses the already-routed Kitz service endpoints.

Do not set either URL yourself. Keep the existing shared service token in both API environments (`MARKETHUB_SERVICE_TOKEN` and `KITCULTURE_MARKETPLACE_SERVICE_TOKEN` must match). The browser uses public same-origin rewrites for Kitz API calls; service bindings are server-side only.

## Vercel project setup

1. Import the repository into Vercel and set the project root to the repository root.
2. Set the project framework to **Services**. Services are currently in Beta; Vercel only builds this layout when the project framework and the `services` key are both configured for Services.
3. Clear any project-wide Install Command override. Each service has its own install command in `vercel.json`, matched to its lockfile.
4. Add the Production, Preview and Development environment variables described below. Keep all credentials on the API services/server side; do not use `VITE_` names for secrets.
5. Add `matrixx.co.ke` and, if desired, `www.matrixx.co.ke` in Vercel's Domains settings. The config redirects `www` to the apex. Point DNS at Vercel after reviewing existing records. The code does not change DNS.
6. Use `vercel dev` from the repository root for local multi-service development. Vercel injects bindings when it starts the services.

## Environment variables

Configure existing runtime secrets in Vercel's protected environment settings. Set the Production public origins to `https://matrixx.co.ke`; Preview uses Vercel's deployment URL automatically when the origin variables are unset. The service binding values are injected automatically.

**Kitz API (`kitz_api`):** `DATABASE_URL`, `ADMIN_DATABASE_URL`, `REDIS_URL`, `SUPABASE_CA_CERT`, `ADMIN_SUPABASE_CA_CERT`, `CLIENT_ORIGIN=https://matrixx.co.ke`, `CLIENT_ALLOWED_ORIGINS=https://matrixx.co.ke,https://www.matrixx.co.ke`, `APP_URL=https://matrixx.co.ke`, `APP_BASE_URL=https://matrixx.co.ke/kitz`, `DARAJA_CALLBACK_BASE_URL=https://matrixx.co.ke`, `MARKETHUB_PUBLIC_URL=https://matrixx.co.ke`, `MARKETHUB_SERVICE_TOKEN`, email provider settings, Cloudinary settings, and the approved Daraja production settings. `MARKETHUB_API_URL` is injected by the binding.

**MarketHub API (`marketplace_api`):** its existing approved runtime database settings (`DATABASE_URL` or `MARKETPLACE_DATABASE_URL`, `MARKETPLACE_DATABASE_NAME`, `MARKETPLACE_DATABASE_HOST`, `MARKETPLACE_DATABASE_USER`, `MARKETPLACE_DATABASE_SCHEMA=marketplace`, `MARKETPLACE_DATABASE_ROLE`, and `MARKETPLACE_DATABASE_CA`), `REDIS_URL`, `PLATFORM_ORIGIN=https://matrixx.co.ke`, `PLATFORM_ALLOWED_ORIGINS=https://matrixx.co.ke,https://www.matrixx.co.ke`, matching `KITCULTURE_MARKETPLACE_SERVICE_TOKEN`, `KITCULTURE_ORIGIN_AUTH_TOKEN` when Kitz origin authentication is enabled, MarketHub email/Cloudinary settings, and approved MarketHub Daraja settings. If both database URL variables are set, they must identify the same existing customer database and runtime login. `KITZ_API_URL` is injected by the binding.

Keep database URLs and CA PEMs out of frontend build variables. Set callback URLs to the shared domain: Kitz uses `/api/v1/orders/mpesa/callback/<token>` and MarketHub uses `/api/v1/marketplace/payments/callback/<token>`. Kitz email links use `/kitz` through `APP_BASE_URL`; Daraja callbacks stay at the domain root through `DARAJA_CALLBACK_BASE_URL`. Keep the existing secrets and payment behavior; this configuration does not provision credentials or alter DNS.

The platform frontend defaults `VITE_KITZ_ORIGIN` to the current browser origin, so leave it unset for the joined deployment. Only set it to a separate HTTPS origin for split-origin development or rollback.

## Render retirement blocker

The Express entrypoints now export their apps for Vercel Functions, but the API `server.ts` launchers also start persistent workers. Vercel's Express framework runs the app as a Function and does not run those launchers as durable processes. The Kitz monitoring, dependency-scan and runtime-sampling workers, plus the MarketHub email-outbox, listing-expiry and rental-billing workers, therefore need a scheduled-function or Vercel Daemon design before Render can be retired. Do not treat this setup alone as production cutover approval.

MarketHub accepts image files up to 8 MB in the application, which is larger than Vercel Functions' default 4.5 MB request-body cap. The 20 MiB request-body option is a Vercel public beta with Pro/Enterprise, Fluid compute and Performance memory requirements. Either enable that option for the project/environment or move image uploads to a direct-to-Cloudinary flow before allowing files above the default cap.

The existing Render deploy workflow is unchanged and still targets Render. Review or disable it as part of the Vercel cutover to avoid deploying to both hosts unintentionally.
