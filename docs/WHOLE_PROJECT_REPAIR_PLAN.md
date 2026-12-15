# Whole-Project Repair Plan

**Prepared:** 2026-12-15  
**Status:** Diagnostic recommendations only. No database, auth, role, payment, provider, migration, or deployment repair is approved by this document. The customer visual redesign is separately authorized and implemented in customer-only files.

## Guardrails

- Do not change production tables, roles, RLS, grants, secrets, or auth logic without a reviewed plan, owner approval, backup/recovery evidence, staging validation, and explicit release approval.
- Do not reset a database, rewrite migration history, disable RLS, or substitute one identity store for another.
- Preserve the separate Kitz customer/admin pools and MarketHub `marketplace` schema boundary.
- Use request IDs and redacted diagnostics; never share credentials/session tokens.

## Priority 0: Establish Live Evidence (Read-Only)

1. Obtain the database owner's authorized read-only connection context for customer, admin, and MarketHub targets; confirm project/database identity and CA/TLS.
2. Capture `/health/ready`, `/health/admin/ready`, and MarketHub `/health/ready` plus pool counts, Redis status, worker status and provider readiness.
3. Export (read-only) `pg_catalog` table/column/constraint/index/sequence inventory, role attributes/memberships, table/schema/sequence grants, RLS/FORCE RLS and policies.
4. Capture each migration ledger and reconcile repository vs live versions, schema fingerprints, MarketHub manifest checksums and Drizzle baseline. Do not alter ledger records during reconciliation.
5. Reconcile live Kitz `public`, admin DB `public`, and MarketHub `marketplace` targets and verify the configured principals have least privileges.
6. Request one sanitized example each for any real 401/403/404/500/502/503: timestamp, URL, status/body code, request ID, deployment and provider response evidence.

## Priority 1: Resolve Verified Findings (Approval Required)

1. **Runtime/RLS posture:** Verify current `kitz_runtime`, `admin_runtime`, `markethub_runtime`, migration and preflight role flags/memberships. Confirm actual policies and grants. Only propose role/policy changes after staging read/write and rollback tests; do not remove grants speculatively.
2. **Migration/schema parity:** Reconcile current live schema against source for all three scopes; identify exact missing/extra objects and provenance. Produce an owner-reviewed additive migration only if required; do not replay legacy unqualified platform SQL.
3. **Database configuration ambiguity:** Confirm active production variables use PostgreSQL URLs. Decide whether dead `MYSQL_*` resolution and MySQL schema/config files should be removed or supported in a separately reviewed cleanup; active runtime currently rejects MySQL URLs.
4. **Condition data contract:** If the business requires New/Second Hand as a reliable catalogue filter, approve a canonical existing-data field and migration/backfill plan first. Current KitCulture `product_type` is free text and not a safe condition enum. No migration is proposed or executed.
5. **Cross-module permissions:** Validate actual admin effective role/permission maps against business ownership and regression tests; fix only confirmed mismatches after approval.

## Priority 2: Authentication Rejection Diagnosis

1. Identify whether the affected account is customer, Kitz admin, Operations, MarketHub seller, rental seller, or MarketHub admin.
2. Trace the login and subsequent `/me` call in the same application origin; inspect status/error code, cookie presence/attributes (not value), request ID and server logs.
3. Read the correct DB record/session, status/verification/role grants with owner-authorized read-only queries.
4. For a confirmed defect, draft a narrow fix and test session expiry, logout/revocation, wrong-role access, verification state, cookie attributes, CSRF/Origin, and account ownership. Get explicit approval before deploying auth logic or user/role updates.

## Priority 3: HTTP 5xx Diagnosis

- **Local 503:** Start/inspect local API health and DB configuration, identify exact failing GET endpoints, confirm database and pool are actually configured. Do not change production settings to make local dev work.
- **Production 503:** Use request ID to determine the unavailable dependency (Kitz DB, Admin DB, MarketHub schema/grant, Redis, email, M-PESA configuration, or hosting). Do not assume database.
- **502:** Check Cloudinary/object storage or Daraja upstream request, timeout and safe provider response details.
- **500:** Match logs to operation tag; classify SQL/constraint/business/provider failure before changing code.
- **401/403/404:** Verify intended auth/role/resource semantics before treating as an outage.

## Priority 4: Tests and Release Gate

- Unit/route tests for exact condition filter mapping only after an approved data contract exists.
- Read-only DB contract checks for declared schema/columns/indexes/FKs/checks and runtime grants.
- Auth tests for customers, each admin portal class, Operations bridge, seller/rental seller and MarketHub admin.
- Test customer catalogue filters, cart, checkout, M-PESA sandbox, callback idempotency, inventory, wishlist and WhatsApp URL/message against approved fixtures/sandbox.
- Cross-portal regression screenshots and route checks; ensure no CSS selectors reach admin, seller, staff or Super Admin DOM.
- Stage deployment on the existing hosting configuration, run health/rollback checks, and deploy only after owner approval and verified backup/recovery requirements.

## Current Redesign Workstream (Already Authorized)

The customer-only visual work in `src/customer-marketplace.css` and `src/customer-portal.css` changes presentation, not business logic or persistence. It uses existing catalogue, cart, wishlist, WhatsApp and checkout handlers. It does not add a condition column or fake a payment. Build passes. Live checkout, M-PESA, authentication, catalogue responses and cross-portal screenshots remain unverified because local API calls returned 503 and live provider credentials/telemetry are not available in this workspace.

## Approval Boundary

No database/auth/backend repair is included in this work. Review these diagnostic reports first. Explicit approval is required for every production repair, migration, permission change, secret/provider change, or deployment.