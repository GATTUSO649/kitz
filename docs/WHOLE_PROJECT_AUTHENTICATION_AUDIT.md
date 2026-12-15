# Whole-Project Authentication Audit

**Inspection date:** 2026-12-15  
**Mode:** Read-only source review. No account was created, authenticated, locked, reset, or modified; no credentials or production sessions were inspected.

## Summary

There is no single auth provider shared across the applications. Kitz customers use application-managed accounts in `public.users`; Kitz administrators use a separate admin DB/session; Operations has its own identity/session plus a controlled bridge; MarketHub sellers use Marketplace-specific accounts and sessions; MarketHub admins validate their identity against Kitz and then use Marketplace-bound sessions. Static code search found no `supabase.auth`, Supabase Auth client, `auth.users`, Firebase, or Auth0 implementation. Supabase provides PostgreSQL here, not the application sign-in flow.

## Customer Authentication

- UI: `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/verify-email` in `src/pages/AuthPages.tsx`; customer route gate in `src/App.tsx`.
- API: `/api/v1/auth/register`, `/login`, `/request-verification`, `/verify-email`, `/forgot-password`, `/reset-password`, `/me`, `/session/activity`, `/logout` in `server/src/modules/auth/routes.ts`.
- Registration normalizes email, validates password/profile inputs, bcrypt-hashes the password, inserts `users`, and returns a generic `202` acknowledgement. Verification email is sent only if transactional email is configured. Email verification enforcement at login is controlled by `EMAIL_VERIFICATION_REQUIRED` (default false in source configuration).
- Login requires email/password and checks `EMAIL_VERIFICATION_REQUIRED`; invalid credentials and required-but-unverified users both receive `401 INVALID_CREDENTIALS`.
- Session token is random opaque material; only SHA-256 digest is stored in `user_sessions`. Cookie is `kc_session`, HttpOnly, SameSite Strict, Secure in production, scoped to `/api/v1`. Idle and absolute expiries are enforced and refreshed on activity. Password reset consumes a hashed, expiring token and revokes all current sessions.
- `/api/v1/auth/me` validates the cookie through `authenticate`; account routes apply `authenticate` and user-ID predicates. Unknown/expired session clears cookie and returns 401.
- `roles`/`user_roles` are loaded into request auth; customer access is session-based and the inspected customer app does not expose a customer-role registration workflow.

## Administrator and Super Administrator

- UI: `/admin/login` compatibility routes, `/sales-admin/*`, `/super-admin/*`, and dedicated role pages handled by `AdminPages`, `SuperAdminPages`, `SuperAdminConsole`, `RolePortalPages`.
- Identity/session DB: separate `ADMIN_DATABASE_URL` via `adminDb`; `admin_users`, `admin_sessions`, invitation/verification, permission, login-attempt, audit and WebAuthn tables.
- API: `/api/v1/admin/login`, `/super-admin/login`, `/it-admin/login`, `/operations-login`, role-specific login endpoints, `/me`, `/session/activity`, `/logout`, plus `/api/v1/super-admin/biometrics/*`.
- Cookie `kc_admin_session` is opaque/hash-backed, HttpOnly, SameSite Strict, Secure in production; status and email verification are checked. Disabled/suspended/rejected, pending/unverified, absent-role, wrong-portal role or missing required permission can reject an otherwise known account.
- Super Admin endpoints require `super_admin`; role-number/invitation activation and verified-email status affect activation. Browser portal label/URL does not grant role.
- The admin router has a route/method permission map and default-deny for unmapped routes. Confirm effective permissions from the live separate database before attributing a 403.

## Operations / IT

- UI: `/operations` and compatibility `/it-admin/*`; backend `/api/v1/operations/*`.
- Ops cookie/session: `kc_ops_session`, records in `operations_users`, `operations_sessions`. Some eligible IT/Super Admins can use a tightly checked bridge tied to Kitz `admin_sessions` and `operations_operators`.
- Authorization checks operations role and route permission; registration endpoint is intentionally unavailable (`404`); a CLI provisioning path is used instead of public signup.
- Operations account may fail even when Kitz admin login works if operator bridge grant/role, admin session, operations-session record, or operations DB availability is absent/expired.

## MarketHub Seller and Rental Seller

- Second-hand seller UI: `/marketplace/seller/signup`, `/login`, `/forgot-password`, `/reset-password`, `/verify`, `/marketplace/seller`.
- Seller DB/session: `marketplace_seller_accounts`, `marketplace_seller_sessions`, seller profile and token tables in `marketplace` schema; `mh_marketplace_seller` HttpOnly, SameSite Strict cookie scoped to `/api/v1/marketplace`.
- Registration includes terms acceptance and email verification; login checks account active + email verified. Rental shop accounts are directed to separate rental seller flow; second-hand seller middleware returns 403 when seller has a rental assignment and must use rental portal.
- Rental seller UI/API has separate activation/login and active rental assignment requirements. Being a valid second-hand seller does not satisfy rental seller requirements, and vice versa.

## MarketHub Marketplace Administrator

- UI: `/admin/marketplace/login` and admin route modules.
- Authentication first calls central Kitz admin identity service (`KITCULTURE_MARKETPLACE_AUTH_URL` / configured Kitz auth service); MarketHub establishes its own role-bound session in `marketplace_admin_sessions` after verifying Kitz role/approval. Kitz remains authoritative for admin identity and permissions, while MarketHub session stores scoped access.
- Seller-support, marketplace finance, moderation, rental, and second-hand roles have different allowed operations. A valid Kitz admin account can be rejected in a MarketHub admin portal due to role mismatch or central auth/API unavailability.

## Why Valid Accounts May Be Rejected

This list is supported by current code; it is not a diagnosis of a specific user's account:

1. **Wrong identity store:** a Supabase `auth.users` account is not a Kitz `public.users` account and is not used by these login endpoints.
2. **Customer verification flag:** if `EMAIL_VERIFICATION_REQUIRED=true`, an unverified customer gets a deliberately generic 401 even with a correct password.
3. **Portal/role mismatch:** Kitz admin and MarketHub admin login route validates expected role; a correct identity for another portal gets 403.
4. **Account state:** pending, rejected, suspended, disabled, or unverified admin/seller is not active for login.
5. **Session/cookie mismatch:** expired/revoked DB session, wrong app origin, missing `kc_session` / `kc_admin_session` / seller cookie, SameSite/Secure/path settings, or browser privacy/network behavior can make frontend appear unauthenticated.
6. **Database-specific outage:** the customer, admin, Operations, or MarketHub DB can be unavailable independently; relevant login may return 503 rather than proving credentials are wrong.
7. **Frontend route guard:** account route awaits `/api/v1/auth/me`; no `accountUser` redirects to sign-in. A 401 from that endpoint is a session failure, not proof the account record is absent.
8. **RBAC:** authenticated identity can be valid but route guard denies due to effective permission or missing route policy.

## Diagnostic Evidence Still Needed for Any Specific Rejection

- Exact URL/portal, timestamp/time zone, request ID, HTTP status and JSON error code.
- Which identity system is expected (customer, Kitz admin, Operations, MarketHub seller/admin, or external Supabase Auth).
- Whether login response sets its cookie; cookie attributes/origin (never send the token value).
- `/me` result and relevant role/status/verification state from the correct DB, queried read-only by an authorized operator.
- Server logs for the matching request ID and each database pool's readiness state.
- Do not paste passwords, reset tokens, cookies, JWTs, API keys, or database URLs into chat.

## Local Browser Check

The local dashboard's development-only `?preview=1` account is synthesized for `/account/dashboard` only. Navigating from that page to `/account/marketplace` recorded a local 401 browser event and redirected to `/login?returnTo=%2Faccount%2Fmarketplace`; this is consistent with the preview identity not being a persisted authenticated session. The browser snapshot did not capture the failed request URL/body, so this is not evidence that a valid production account was rejected.

## Authentication Conclusion

Frontend and API use multiple distinct providers/records by design. No auth logic was changed during this audit. Actual rejection cause cannot be assigned without the request ID and the correct database/session state; any repair must follow the separate repair approval process.