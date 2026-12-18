# Whole-Project Architecture Inspection

**Inspection date:** 2026-12-15  
**Method:** Static source/configuration review and read-only browser observations. No database URL, production row, or secret was queried.  
**Scope note:** This is the current workspace layout, not a claim that every configured production service is reachable or correctly provisioned.

## Executive Summary

The repository contains two application boundaries:

1. **Kitz / KitCulture**: root Vite + React customer storefront/account portal, with Sales, Super Admin, IT/Operations, Finance, Inventory, Marketing, Content, Laundry, and other administrative routes mounted in the same frontend build. Its Express API serves customer commerce, customer auth, admin, operations, catalogue, order/payment, laundry, and SEO services.
2. **MATRIX MarketHub (`platform/`)**: a separate Vite + React frontend and Express API for second-hand listings, seller accounts, rentals, shopfronts, rental-shop applications, and Marketplace administration. It has a separate UI/API/deployment boundary and Marketplace database schema. It validates central Kitz admin identity through an API integration; seller accounts are independent.

The supplied authenticated customer marketplace route is `/account/marketplace`. It shares the root React bundle and `CustomerPortalLayout` with account routes. Administrator and staff routes are dispatched separately and do not use that customer layout.

## Frontend Applications and Routes

### Root Kitz application

- Entrypoint: `src/main.tsx`; route dispatch: `src/App.tsx`; shared visual styles: `src/pages.css`, `src/theme.css`, `src/public-theme.css`, `src/portal-exact.css` and portal-specific theme files.
- Public customer routes: `/`, `/shop`, `/categories/:slug`, `/marketplace`, `/marketplace/teams/:league/:team`, `/products/:slug`, `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/verify-email`, `/cart`, `/checkout`.
- Authenticated customer routes: `/account/dashboard`, `/account/marketplace`, `/account/marketplace/teams/:league/:team`, `/account/marketplace/products/:slug`, `/account/cart`, `/account/checkout`, `/account/orders`, `/account/orders/:orderNumber`, `/account/track-order/:orderNumber`, `/account/profile`, `/account/security`, `/account/addresses`, `/account/wishlist`, `/account/notifications`, `/account/chat`, `/account/support`, and `/account/settings`.
- Customer components: `src/layouts/CustomerPortalLayout.tsx`, `src/layouts/AuthLayout.tsx`, `src/pages/ShopPages.tsx`, `src/pages/CustomerPortalPages.tsx`, `src/pages/AuthPages.tsx`, and `src/components/KitProductCard.tsx`.
- Admin and staff surfaces: `/admin/*`, `/sales-admin/*`, `/super-admin/*`, `/operations`, `/it-admin/*`, `/finance-admin/*`, `/inventory-admin/*`, `/marketing-admin/*`, `/content-admin/*`, `/laundry-admin/*`. Dedicated modules include `AdminPages`, `SuperAdminPages`/`SuperAdminConsole`, `OperationsPages`, `RolePortalPages`, and `AdminAccessPage`.
- Root app route dispatch is path-based in `src/App.tsx`, not a single declarative React Router route table. Unknown paths are handled by the app's not-found route logic.

### Independent MarketHub application

- Frontend entry and route declarations: `platform/src/main.tsx`, `platform/src/App.tsx`; API client and session handling: `platform/src/api.ts`.
- Public pages/routes include `/`, `/marketplace`, `/marketplace/products/:slug`, `/marketplace/sell`, `/shops`, `/shops/:slug`, `/shops/:slug/products/:productSlug`, `/rental-shop`, `/rental-shop/apply`, `/laundry/*`, `/kits/*` redirect.
- Seller routes include `/marketplace/seller/signup`, `/marketplace/seller/login`, `/marketplace/seller/forgot-password`, `/marketplace/seller/reset-password`, `/marketplace/seller/verify`, `/marketplace/seller`, `/rental-shop/signin`, `/rental-seller` (legacy `/rental-shop/seller` redirects here), `/rental-shop/products/new`, `/shops/activate`.
- Administration routes include `/admin/marketplace/login`, `/admin/marketplace/*`, and `/admin/laundry`.
- The MarketHub Marketplace is not the KitCulture football-kit catalogue. It stores second-hand and rental listings in the `marketplace` PostgreSQL schema.

## Backend Services and API Ownership

### Kitz Express API (`server/src/app.ts`)

- Customer identity/account: `/api/v1/auth/*`, `/api/v1/account/*`.
- Catalogue and store settings: `/api/v1/products*`, `/api/v1/categories`, `/api/v1/marketplace` (football league/team directory), `/api/v1/store/*`.
- Commerce: `/api/v1/orders*`, `/api/v1/delivery/zones`, M-PESA STK/callback endpoints.
- Admin auth/biometrics/ecosystem: `/api/v1/admin/*`, `/api/v1/super-admin/biometrics/*`.
- IT and operations: `/api/v1/operations/*`.
- Laundry: `/api/v1/laundry/*` and admin laundry endpoints.
- Public SEO and support modules: `public-seo`, `site-content`, `site-images`.
- Middleware includes Helmet/CSP, CORS, Pino HTTP logging, request metrics, WAF/IP policy, origin authentication, shared rate limiting, public caching, JSON parsing, and a final error handler.

### MarketHub Express API (`platform/server/src/app.ts`)

- Public listing/shop endpoints: `/api/v1/marketplace/*`.
- Seller account, recovery, listing submission, rental seller and application endpoints: `/api/v1/marketplace/*`.
- Marketplace payment endpoints: `/api/v1/marketplace/payments/*`.
- Marketplace admin and rental admin APIs: `/api/v1/admin/marketplace/*`.
- Security-payment feed and migration-control services bridge only through configured authenticated service calls.
- Health endpoints: `/health/live`, `/health/workers`, `/health/control-plane-ready`, `/health/ready`.
- Middleware includes CSP/security headers, explicit CORS allowlist, origin checks, request IDs, rate limiting, route error classification and static SPA serving.

## Databases and Connections

- Kitz customer/public schema: PostgreSQL via `DATABASE_URL`, `pg.Pool` max 10, 8-second connect timeout, Drizzle schema `server/src/database/schema.ts`.
- Kitz admin/operations database: separate `ADMIN_DATABASE_URL`, separate pool (max 10), separate Drizzle schema `server/src/database/admin-schema.ts`; production validation requires the `admin_runtime` login and rejects the same target as customer DB.
- MarketHub: `MARKETPLACE_DATABASE_URL` (fallback to `DATABASE_URL` only in development/compatible consolidation); separate pool max 2, 5-second connect timeout, and Drizzle explicitly targets schema `marketplace`. If both URLs are supplied, code requires same database target and approved login.
- Supabase is the PostgreSQL host/configuration and migration system. The app code found here does **not** call Supabase Auth or use `auth.users`; authentication is implemented with application tables and cookies.
- Legacy MySQL-named Drizzle schemas/configs and MySQL environment fallbacks remain in the repository. The active root `database.ts` only accepts PostgreSQL URLs, so MySQL fallback variables are inconsistent with the active runtime and should be treated as legacy until verified.

## External Integrations

- Safaricom Daraja M-PESA for KitCulture orders and separate MarketHub payment purposes/callbacks.
- Email delivery through configured SMTP/Resend code paths, including verification, recovery, and Marketplace outbox/workers.
- Cloudinary image storage for KitCulture/admin uploads; MarketHub image storage is separately configured through its storage/image service.
- Redis for distributed rate limiting when configured.
- Google Maps UI/geolocation for delivery pinning/tracking.
- WhatsApp `wa.me` links and generated product/order messages in customer-facing product flows.
- Supabase PostgreSQL; Render deployment URLs/configuration; external football logo/crest image hosts.
- Scripts and operations modules reference Cloudflare R2 for backup evidence/storage. No live provider credentials were tested.

## Migration and Database Objects

- Current repository has Supabase migrations under `supabase/migrations/`, generated Kitz Drizzle migrations under `server/src/database/migrations/`, admin Drizzle migrations under `server/src/database/admin-migrations/`, and dedicated MarketHub migrations under `platform/server/src/database/marketplace-migrations/`.
- There is also a `platform/server/src/database/migrations/` history with unqualified legacy Marketplace objects; it is not the intended current schema path. The Marketplace migration audit/manifest exists to prevent cross-schema or unsafe SQL execution.
- Migration source files contain table/index/constraint/role/policy SQL. Static searches found no tracked `CREATE FUNCTION`, `CREATE TRIGGER`, or `CREATE VIEW` definitions in the reviewed migration directories. Live extensions or manually provisioned objects remain unknown.
- No live migration ledger or database catalog was read during this inspection. See [WHOLE_PROJECT_DATABASE_AUDIT.md](WHOLE_PROJECT_DATABASE_AUDIT.md).

## Boundaries and Non-Claims

- Root customer redesign styles are isolated to customer layout/auth classes; administrator, Operations, Seller, and MarketHub platform styles are not part of this visual change.
- Static source inventories cannot prove actual production grants, installed migrations, runtime role attributes, backup freshness, or the origin of a specific production 5xx without provider telemetry and a request ID.
- Existing dated readiness/reconciliation reports are evidence from their own dates, not current live database proof.