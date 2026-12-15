# Whole-Project HTTP Error Investigation

**Inspection date:** 2026-12-15  
**Method:** Static handler/route tracing plus read-only browser snapshots. No synthetic production requests, payment requests, or destructive probes were run.

## Observed Evidence

- Shared local browser page `http://localhost:5173/marketplace` recorded several API resources returning HTTP 503. The snapshot did not include each request URL/body/request ID. Kitz catalogue and store handlers explicitly return 503 when database-backed services are not configured; local API readiness/database logs are required to prove the exact endpoint and underlying condition.
- Navigating from the local dev-only dashboard preview to `/account/marketplace` recorded one HTTP 401 event and then redirected to `/login?returnTo=%2Faccount%2Fmarketplace`. The browser did not capture the failed request URL/body; the preview identity exists only on the dashboard route, so this does not establish a valid production-account rejection.
- Shared production browser page `https://kitz.onrender.com/account/marketplace` rendered authenticated account/catalogue content. Recent browser events recorded `ERR_CONNECTION_TIMED_OUT`, `ERR_NAME_NOT_RESOLVED`, and `ERR_NETWORK_CHANGED`; those are browser/network failures, not HTTP status codes. The browser evidence did not include a corresponding Render request ID or origin status/body.
- Therefore there is **no evidence in this inspection that production emitted a specific 401, 403, 404, 500, 502, or 503**. The report below maps code origins and normal/error branches; it is not a claim that those statuses occurred live.

## Status-Origin Map

| Status | Kitz source origins | MarketHub source origins | Diagnostic meaning |
| --- | --- | --- | --- |
| `401` | `authenticate` for missing/expired `kc_session`; customer/admin/Operations invalid credential handlers; auth `/me`; order/account ownership requiring sign-in. | Seller/admin/rental auth middleware and bad login; internal service token auth. | Missing/expired/wrong session, invalid credentials, or deliberately generic verification rejection; not automatically a DB issue. |
| `403` | Origin/CORS/WAF/IP checks; admin role/permission map; Super Admin-only operations; invalid cross-origin mutation. | Origin policy; seller role/portal/active-assignment checks; admin role/capability checks. | Authenticated but not authorized, rejected origin, policy, account state or portal mismatch. |
| `404` | Unknown API fallback; missing product/account/address/order/booking/image/video; admin registration explicitly unavailable. | Unknown API/page fallback; absent listing, seller, shop, application or payment. | Route/resource absent or deliberately concealed as not found; does not identify a database outage. |
| `500` | Generic Express error handler for unclassified app/query failures; non-connection DB query errors map to generic 500; validation of some persisted admin settings may expose a controlled 500. | Generic app error handler; selected stored-setting/payment/business errors. | Inspect request ID, operation tag, logs and sanitized DB diagnostics. Do not infer DB from status alone. |
| `502` | Upload storage `StorageError` defaults to 502 for upstream storage/provider responses (`server/src/modules/admin/image-storage.ts`). | Rental Daraja payment provider failure and seller image upload/provider failure branches return 502. | Upstream provider/storage failure; may be Cloudinary, image storage or Daraja, not necessarily database. |
| `503` | Explicit DB-not-configured checks; DB connection failures; independent admin/operations DB unavailable; Redis/shared rate-limit store unavailable; M-PESA not configured; email/storage/catalogue service unavailable. `/health/ready` and `/health/admin/ready` distinguish customer/admin DB pools. | Missing marketplace pool, schema/relation/privilege readiness failure, DB connection/query failure, Redis rate-limit outage, email/provider/config unavailable; `/health/ready` can report not-ready. | Service dependency unavailable. Identify exact endpoint and error code before attributing it to a DB. |

## Error Handling and Observability

- Kitz Express request logs include request IDs and operation labels (`response.locals.databaseOperation`) for several data paths. Database diagnostics classify missing relation/schema, permission denied, connection, timeout and query failure. Connection errors become 503; other DB errors become generic 500.
- Kitz `/health` and `/health/live` are liveness only; `/health/ready` probes the customer DB; `/health/admin/ready` probes the separate admin DB. Readiness is not a full check for Redis, email, Daraja, Cloudinary or MarketHub.
- MarketHub sets `X-Request-Id`, logs selected rejected statuses, safely classifies database errors, and separates `/health/control-plane-ready` and `/health/ready`. Its application readiness inspects required relations and table privileges in the MarketHub schema, email/Kitz-admin config and worker failures.
- Hosting proxies (Render/edge/DNS) can produce connection failures or 502/503 before Express. Those cannot be located from app source; provider request logs and response headers are needed.

## Local 503 Trace

Source-level likely origin for the local storefront's 503s is one of the Kitz `catalogueRouter` and store settings handlers in `server/src/modules/catalogue/routes.ts`: they return `503 CATALOGUE_UNAVAILABLE` / service-specific unavailable code when `db` is null, and the Express error handler maps DB connection errors to `503 DATABASE_UNAVAILABLE`. No local response body or exact failing URL was captured, so this is a leading code-path explanation, not a verified endpoint attribution.

## Required Trace Procedure for a Reported Failure

1. Capture exact URL/method, UTC timestamp, request ID, status, response error code, and app/origin. Redact cookies and user data.
2. Check whether request reached the app: provider access log/edge status versus Express request log.
3. For `401/403`, inspect cookie presence/attributes and correct identity DB, role/status/verification and route permission. Never share token contents.
4. For `404`, confirm path registration, deployment version and whether the resource is intentionally hidden.
5. For `500`, find the request ID, operation tag, error type, safe DB diagnostic and stack/log context.
6. For `502`, identify which upstream (Daraja, storage, email proxy, hosting) and provider response/timeout.
7. For `503`, inspect the specific pool readiness, DNS/TLS/auth, database/schema grants, Redis status, provider configuration, queue/workers, and proxy status.
8. Verify recovery with a harmless GET/health check; do not retry an order/payment mutation unless its idempotency and provider state are understood.

## HTTP Conclusion

The inspected code has distinct and intentional origins for all requested status families. Current browser evidence shows local API 503s and production network/DNS errors, not a database-confirmed production failure. A 502 is explicitly used for external-provider/storage failures. Obtain request IDs and provider logs before any incident attribution or repair.