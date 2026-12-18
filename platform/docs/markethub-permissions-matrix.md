# MarketHub Database Permissions Matrix

**Status:** Proposed owner-reviewed configuration. None of these grants has been applied. The current schema code defines 40 Marketplace application tables; live role identity and ACLs still require the protected preflight.

## Identity model

| Identity | URL login setting | Actual PostgreSQL role | Intended capabilities |
| --- | --- | --- | --- |
| Runtime | `MARKETPLACE_DATABASE_USER` | `MARKETPLACE_DATABASE_ROLE=markethub_runtime` | API DML on the exact table contract below; Marketplace schema `USAGE` only |
| Migrator | `MARKETPLACE_MIGRATION_DATABASE_USER` | `MARKETPLACE_MIGRATION_DATABASE_ROLE=markethub_migrator` | Marketplace schema `USAGE`; read-only Supabase ledger; `SET ROLE` to the non-login schema owner only inside an approved migration transaction |
| Preflight | `MARKETHUB_PREFLIGHT_DATABASE_LOGIN` | `MARKETHUB_PREFLIGHT_DATABASE_USER=markethub_preflight` | System-catalog inspection; Marketplace schema `USAGE`; read-only Supabase ledger; no application table or sequence privileges |
| DDL owner capability | None; `NOLOGIN` | `MARKETPLACE_SCHEMA_OWNER_ROLE=markethub_schema_owner` | Owns only the 39 Marketplace application tables; `CREATE` on Marketplace; no cluster privileges, memberships, or login |

Pooler URL logins can include a project suffix. `*_USER` values must match the URL login; `*_ROLE` values must match PostgreSQL `current_user`. Do not treat them as interchangeable.

## Runtime table privileges

The matrix below is derived from the application readiness contract in `server/src/app.ts` and checked against server-side SQL call sites. `DELETE` is granted only where a real hard-delete path exists. Product removal is a soft status update, not row deletion.

| Marketplace table | Runtime privileges | Rationale |
| --- | --- | --- |
| `marketplace_admin_invitations` | SELECT, INSERT, UPDATE | Invitation review and lifecycle |
| `marketplace_admin_users` | SELECT, INSERT, UPDATE | Verified admin identity synchronization |
| `marketplace_admin_sessions` | SELECT, INSERT, DELETE | Session creation, validation, revocation |
| `marketplace_admin_verification_tokens` | SELECT, INSERT, UPDATE | Admin verification lifecycle |
| `marketplace_audit_logs` | SELECT, INSERT | Audit reads and append-only writes |
| `marketplace_categories` | SELECT, INSERT, UPDATE | Category management and browse |
| `marketplace_subcategories` | SELECT, INSERT, UPDATE | Subcategory management and browse |
| `marketplace_counties` | SELECT | Location lookup |
| `marketplace_contact_unlocks` | SELECT, INSERT | Buyer contact-entitlement records |
| `marketplace_email_events` | SELECT, INSERT, UPDATE | Transactional email outbox |
| `marketplace_notifications` | SELECT, INSERT, UPDATE | Notification lifecycle |
| `marketplace_payments` | SELECT, INSERT, UPDATE | Payment creation and verified state transitions |
| `marketplace_payment_callbacks` | SELECT, INSERT, UPDATE | Authenticated callback/reconciliation records |
| `marketplace_product_access` | SELECT, INSERT, DELETE | Short-lived submission/status token records |
| `marketplace_product_images` | SELECT, INSERT, DELETE | Product image metadata and removal |
| `marketplace_product_reports` | SELECT, INSERT, UPDATE | User reports and moderation state |
| `marketplace_product_reviews` | SELECT, INSERT, UPDATE | Public reviews and administrator moderation |
| `marketplace_product_views` | INSERT | Public view analytics only |
| `marketplace_products` | SELECT, INSERT, UPDATE | Listing operations; removal is soft-delete |
| `marketplace_seller_accounts` | SELECT, INSERT, UPDATE | Seller account and verification lifecycle |
| `marketplace_seller_sessions` | SELECT, INSERT, DELETE | Seller session creation and revocation |
| `marketplace_seller_verification_tokens` | SELECT, INSERT, UPDATE | Seller verification lifecycle |
| `marketplace_seller_password_reset_tokens` | SELECT, INSERT, UPDATE | Password recovery lifecycle |
| `marketplace_sellers` | SELECT, INSERT, UPDATE | Seller contact/location records |
| `marketplace_rental_plans` | SELECT, INSERT, UPDATE | Shop-plan administration |
| `marketplace_rental_assignments` | SELECT, INSERT, UPDATE | Assignment lifecycle and rental seller context |
| `marketplace_rental_invoices` | SELECT, INSERT, UPDATE | Billing generation, overdue state, and payment reconciliation |
| `marketplace_rental_maintenance` | SELECT, INSERT, UPDATE | Seller maintenance requests and admin resolution |
| `marketplace_rental_notifications` | SELECT, INSERT, UPDATE | Rental lifecycle notifications |
| `marketplace_rental_payments` | SELECT, INSERT, UPDATE | Payment initiation and verified state transitions |
| `marketplace_rental_tenancies` | SELECT, INSERT, UPDATE | Tenancy lifecycle and seller context |
| `marketplace_rental_units` | SELECT, INSERT, UPDATE | Rental unit availability and administration |
| `marketplace_shop_rental_application` | SELECT, INSERT, UPDATE | Rental application lifecycle |
| `marketplace_shop_rental_application_history` | SELECT, INSERT | Append-only application history |
| `marketplace_shops` | SELECT, INSERT, UPDATE | Shop management |
| `marketplace_shop_subscriptions` | SELECT, INSERT, UPDATE | Shop subscription lifecycle |
| `marketplace_shop_activation_tokens` | SELECT, INSERT, UPDATE | Shop activation lifecycle |
| `marketplace_shop_categories` | SELECT, INSERT, UPDATE | Shop category management |
| `marketplace_settings` | SELECT, INSERT, UPDATE | Marketplace settings management |

`marketplace_featured_products` is intentionally omitted: no backend module queries it; featured status is stored on `marketplace_products`. The readiness contract was updated accordingly.

## Schema, sequence, and ledger privileges

| Identity | `marketplace` schema | Application tables | Sequences | Supabase migration ledger |
| --- | --- | --- | --- | --- |
| Runtime | USAGE; no CREATE | Exact matrix above; no ownership | None required by current schema | No access |
| Migrator login | USAGE; no direct CREATE | No DML; no ownership | No direct access | SELECT only |
| Preflight | USAGE; no CREATE | No SELECT/DML | No privileges | SELECT only |
| `markethub_schema_owner` | USAGE, CREATE | Owns 40 application tables; DDL through `SET ROLE` | Verify sequence state during preflight | No access |

The runtime contract includes the seven physical-rental tables and their required API operations. The live schema must be preflighted for the exact generated table/privilege contract and any application sequences before rollout.

## Important shared-schema boundary

The current Supabase database grants `USAGE` on schema `public` to `PUBLIC`. Revoking that shared grant could affect Kitz and is deliberately excluded. The intended isolation is therefore: no MarketHub runtime DML or CREATE on `public`, no public object ownership, no membership in broad roles, and no public table ACLs. If the owner requires literal absence of even inherited `public` schema USAGE, that requires separate Kitz impact analysis and explicit authorization; do not silently revoke it.

No RLS policies are proposed here. Marketplace currently uses a private Express API role and API-level authorization, while Supabase `anon`/`authenticated` lack Marketplace schema access. Enabling RLS without request-scoped policies would break valid API operations. Approve an application-context policy design before changing RLS.
