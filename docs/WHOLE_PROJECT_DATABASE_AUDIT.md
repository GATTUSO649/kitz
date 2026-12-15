# Whole-Project Database Audit

**Inspection date:** 2026-12-15  
**Mode:** Read-only source/schema/migration review. No database connection, production query, migration, permission change, or row read/write was performed.  
**Authoritative boundary:** This report inventories repository declarations. Live database state, current migration ledger, RLS status, role attributes, exact installed indexes/constraints, and row parity remain unverified.

## Findings Summary

1. There are three application database scopes: Kitz `public` customer/commerce, a separate Kitz admin/operations database (also `public`), and MarketHub's `marketplace` schema. MarketHub is coded to share the customer Supabase project only with schema and role separation.
2. Current Kitz runtime uses PostgreSQL/Drizzle and two pools. `database.ts` rejects non-PostgreSQL URLs, despite legacy MySQL schemas/configuration and `MYSQL_*` fallback logic remaining in the repository.
3. Kitz RLS enablement and runtime policies are migration-driven. The latest customer policy migration creates an unconditional `FOR ALL` policy for `kitz_runtime` on listed tables. That is not per-customer RLS isolation; application predicates and server credential control are the data boundary.
4. MarketHub migration code explicitly targets `marketplace`; no RLS enable/policy statements were found in its dedicated MarketHub Drizzle migration files. Provisioned/live policies may exist outside the repo and must be checked.
5. Source declares a football product `product_type` string but no explicit product condition column. The customer visual now reports condition only when the stored free-text field exactly indicates it; it does not invent a new/used classification.
6. Live schema/migration discrepancies are unresolved. The 2026-12-05 static discrepancy report is historical and cannot establish current production state; see caveats below.

## Production Catalogue Anomaly (Read-Only GET)

A read-only request to `https://kitz.onrender.com/api/v1/products?limit=1` returned product id `1` (`liverpool-liverpool-2025-26-home`) with base price `500.00`, sale price `450.00`, `productType: null`, and variant prices of `1.00` for the returned sizes. The existing customer product card chooses `variant.price` before product sale/base price. If this returned data is representative and intentional, it can render a one-shilling product price; if not, this is a production data/configuration anomaly requiring product-owner verification. Do not repair by rewriting prices or changing order calculations without approval. The same row's missing product type means the new/second-hand condition cannot be reliably classified from this record.

## Connections and Pooling

| Application | Connection variables | Database/schema | Pool behavior |
| --- | --- | --- | --- |
| Kitz customer, catalogue, orders, customer auth | `DATABASE_URL` | PostgreSQL `public` | `pg.Pool` max 10, 8s connect timeout, 30s idle timeout |
| Kitz admin/operations identity | `ADMIN_DATABASE_URL` | Separate PostgreSQL database `public` | Separate `pg.Pool` max 10; production expects `admin_runtime`; same target as customer database rejected |
| MarketHub | `MARKETPLACE_DATABASE_URL`, compatible `DATABASE_URL` fallback | PostgreSQL `marketplace` schema | `pg.Pool` max 2, 5s connect timeout, 30s idle timeout |

TLS uses certificate verification; production Kitz configuration requires CA data for each runtime pool. MarketHub additionally validates the configured schema, host, user, database name, role and CA. No live pool stats or connectivity test were run. The local browser did receive catalogue API HTTP 503 responses; the source has explicit unavailable behavior when the Kitz DB is not configured, but the exact response endpoint/body was not captured in the browser snapshot.

## Schema and Table/Column Inventory

Columns below are exact current Drizzle column names as loaded from local schema modules. PK/FK/index/check counts are model metadata, not a live `pg_catalog` result. Most `id` tables declare `id` as PK; explicit composite PKs are called out. FKs, named indexes, unique constraints and checks are defined beside each table in the source files.

### Kitz `public` commerce schema: 49 tables

| Table | Columns |
| --- | --- |
| `users` | `id, email, password_hash, full_name, phone, email_verified_at, marketing_consent_at, created_at, updated_at` |
| `customer_addresses` | `id, user_id, label, recipient_name, phone, address, county, town, estate, landmark, instructions, latitude, longitude, is_default, created_at, updated_at` |
| `categories` | `id, name, slug, sort_order, active` |
| `leagues` | `id, name, slug, country, country_code, season, sort_order, active` |
| `teams` | `id, league_id, name, slug, sort_order, active` |
| `jersey_categories` | `id, name, slug, sort_order, active` |
| `products` | `id, category_id, team_id, jersey_category_id, name, slug, description, price, sale_price, cost, season, product_type, image_url, published, featured, trending, created_at, updated_at` |
| `product_images` | `id, product_id, public_id, image_url, format, byte_size, width, height, alt_text, sort_order, is_primary, created_at` |
| `product_videos` | `id, product_id, video_url, title, sort_order, created_at` |
| `homepage_slides` | `id, image_url, title, subtitle, promotional_message, cta_label, destination_url, sort_order, display_duration_seconds, active, starts_at, ends_at, created_at, updated_at` |
| `product_variants` | `id, product_id, sku, size, price, stock, updated_at` |
| `wishlists` | `id, user_id, product_id, created_at` |
| `product_reviews` | `id, product_id, user_id, rating, body, created_at, updated_at` |
| `product_ratings` | `id, product_id, visitor_id, rating, created_at, updated_at` |
| `inventory_movements` | `id, variant_id, movement_type, quantity_change, note, created_at` |
| `carts` | `id, user_id, anonymous_token_hash, expires_at, created_at` |
| `cart_items` | `id, cart_id, variant_id, quantity, created_at` |
| `orders` | `id, order_number, idempotency_key, user_id, status, payment_method, currency, subtotal, delivery_fee, discount, total, delivery_address_snapshot, created_at, updated_at` |
| `order_items` | `id, order_id, product_id, variant_id, product_name_snapshot, size_snapshot, customization_snapshot, quantity, unit_price` |
| `support_requests` | `id, user_id, order_id, category, subject, message, status, admin_response, created_at, updated_at` |
| `support_messages` | `id, support_request_id, sender_type, body, latitude, longitude, product_name, product_price, product_image_url, product_url, delivered_at, read_at, created_at` |
| `notification_campaigns` | `id, type, title, body, href, audience_type, audience_user_id, created_by_admin_id, created_at` |
| `notification_recipients` | `id, campaign_id, user_id, read_at, created_at` |
| `payments` | `id, application_id, order_id, provider, provider_request_id, merchant_request_id, merchant_shortcode, provider_receipt, amount, status, provider_result_code, payer_phone, payer_name, transaction_at, verification_message, created_at, updated_at` |
| `payment_refunds` | `id, payment_id, order_id, amount, reason, status, provider_reference, resolution_note, created_by_admin_id, resolved_by_admin_id, resolved_at, created_at` |
| `payment_reconciliations` | `id, settlement_date, internal_amount, provider_amount, note, reconciled_by_admin_id, created_at, updated_at` |
| `laundry_service_areas` | `id, name, active, sort_order, created_by_admin_id, created_at, updated_at` |
| `laundry_bookings` | `id, reference, idempotency_key, name, phone, location, location_latitude, location_longitude, service_name, quantity, quantity_unit, pickup_address, preferred_pickup_at, delivery_address, preferred_delivery_at, amount_due, status, created_at, updated_at` |
| `laundry_booking_events` | `id, booking_id, previous_status, new_status, actor_type, actor_admin_user_id, note, created_at` |
| `laundry_payments` | `id, booking_id, idempotency_key, amount, method, payment_date, transaction_reference, notes, status, recorded_by_admin_id, created_at, updated_at` |
| `laundry_payment_events` | `id, payment_id, booking_id, actor_admin_user_id, event_type, before, after, created_at` |
| `inventory_suppliers` | `id, name, contact_name, email, phone, notes, active, created_at, updated_at` |
| `inventory_purchase_orders` | `id, supplier_id, status, note, expected_at, created_by_admin_id, approved_by_admin_id, approved_at, received_at, created_at, updated_at` |
| `inventory_purchase_order_lines` | `id, purchase_order_id, variant_id, quantity_ordered, quantity_received, unit_cost` |
| `inventory_returns` | `id, order_id, order_item_id, variant_id, quantity, reason, status, resolution_note, created_by_admin_id, resolved_by_admin_id, received_at, created_at` |
| `marketing_coupons` | `id, code, discount_type, value, minimum_subtotal, max_redemptions, redemption_count, starts_at, ends_at, active, created_by_admin_id, created_at` |
| `marketing_coupon_redemptions` | `id, coupon_id, order_id, user_id, discount_amount, redeemed_at` |
| `marketing_email_campaigns` | `id, subject, body, status, recipient_count, accepted_count, failed_count, created_by_admin_id, created_at` |
| `delivery_zones` | `id, name, fee, active` |
| `expense_categories` | `id, name, active` |
| `expenses` | `id, category_id, description, amount, incurred_at, created_by, created_at` |
| `application_settings` | `key, value, updated_by, updated_at` |
| `roles` | `id, key, label` |
| `user_roles` | `user_id, role_id` (composite PK) |
| `user_sessions` | `id, user_id, token_hash, expires_at, created_at` |
| `email_verification_tokens` | `id, user_id, token_hash, expires_at, consumed_at` |
| `password_reset_tokens` | `id, user_id, token_hash, expires_at, consumed_at` |
| `email_delivery_logs` | `id, user_id, order_id, notification_type, recipient_email, provider_message_id, status, attempts, created_at, last_attempt_at, error_category, error_message` |
| `audit_logs` | `id, actor_user_id, action, target_type, target_id, created_at` |

### Kitz admin/operations database `public`: 39 tables

| Table | Columns |
| --- | --- |
| `admin_users` | `id, email, password_hash, full_name, role_number, role, status, email_verified_at, suspended_at, suspended_reason, last_login_at, password_updated_at, created_at` |
| `admin_sessions` | `id, admin_user_id, token_hash, expires_at, webauthn_verified_at, created_at` |
| `admin_biometric_credentials` | `id, admin_user_id, credential_id, public_key, sign_count, transports, device_type, backed_up, label, created_at, last_used_at, revoked_at` |
| `admin_biometric_challenges` | `id, admin_user_id, admin_session_id, challenge, purpose, expires_at, consumed_at, created_at` |
| `admin_biometric_events` | `id, admin_user_id, admin_session_id, event_type, succeeded, failure_code, source_hash, created_at` |
| `admin_biometric_recovery_requests` | `id, admin_user_id, admin_session_id, token_hash, status, expires_at, consumed_at, created_at` |
| `admin_verification_tokens` | `id, admin_user_id, token_hash, expires_at, consumed_at` |
| `admin_audit_logs` | `id, admin_user_id, action, target_type, target_id, created_at` |
| `admin_setup_locks` | `id, purpose` |
| `admin_permissions` | `id, permission, description, created_at` |
| `admin_role_permissions` | `role, permission, created_at` (composite PK) |
| `admin_user_permissions` | `admin_user_id, permission, granted, granted_by_admin_user_id, created_at, revoked_at` (composite PK) |
| `admin_invitations` | `id, invitation_id, admin_user_id, email, role, token_hash, password_hash, expires_at, consumed_at, delivered_at, delivery_status, delivery_error_code, created_at` |
| `admin_login_attempts` | `id, identity, admin_user_id, success, failure_code, request_id, ip_hash, created_at` |
| `operations_users` | `id, email, password_hash, admin_user_id, full_name, role, disabled_at, last_login_at, created_at` |
| `operations_sessions` | `id, operations_user_id, admin_user_id, admin_session_id, token_hash, expires_at, created_at` |
| `operations_operators` | `admin_user_id, granted_by_admin_user_id, it_role, granted_at, revoked_at, revoked_by_admin_user_id` (PK: `admin_user_id`) |
| `operations_incidents` | `id, incident_number, severity, status, title, description, affected_component, created_by_admin_user_id, created_by_operations_user_id, assigned_admin_user_id, assigned_operations_user_id, root_cause, resolution_notes, detected_at, resolved_at, created_at, updated_at` |
| `operations_incident_events` | `id, incident_id, actor_admin_user_id, actor_operations_user_id, event_type, message, created_at` |
| `operations_audit_events` | `id, actor_admin_user_id, actor_operations_user_id, actor_type, action, target_type, target_id, details, created_at` |
| `waf_ip_policies` | `id, name, action, type, value, enabled, priority, reason, expires_at, created_by_operations_user_id, created_by_admin_user_id, created_at, updated_at` |
| `monitoring_events` | `id, event_id, event_type, category, severity, occurred_at, source_service, instance_id, request_id, correlation_id, related_resource_id, metadata, ingested_at` |
| `monitoring_detection_rules` | `id, rule_id, name, description, condition, threshold, window_seconds, severity, cooldown_seconds, enabled, recommended_response, created_at, updated_at` |
| `monitoring_alerts` | `id, deduplication_key, detection_rule_id, source_event_id, severity, description, affected_service, status, first_occurrence, last_occurrence, occurrence_count, assigned_operations_user_id, resolution_information, notification_suppressed_until, created_at, updated_at` |
| `monitoring_detection_history` | `id, rule_id, group_key, last_event_id, last_evaluated_at, last_alerted_at, last_match_count` |
| `security_scans` | `id, scan_id, requested_by_operations_user_id, requested_by_admin_user_id, status, scope, module_count, finding_count, summary, error_code, started_at, completed_at, created_at` |
| `security_scan_modules` | `id, scan_id, module, status, finding_count, unsupported_reason, error_code, started_at, completed_at, created_at` |
| `security_findings` | `id, finding_id, scan_module_id, deduplication_key, source, title, description, severity, cve, cwe, cvss_score, affected_component, affected_file, affected_endpoint, evidence, remediation, lifecycle_status, verification_status, first_observed_at, last_observed_at, resolved_at` |
| `security_finding_events` | `id, finding_id, actor_operations_user_id, from_status, to_status, note, created_at` |
| `security_scanner_health` | `scanner, state, last_checked_at, last_successful_at, last_failure_at, failure_count, error_code` |
| `security_scan_schedules` | `id, schedule_id, enabled, scope, cron_expression, next_run_at, last_run_at, created_at, updated_at` |
| `monitoring_worker_state` | `worker_name, last_heartbeat_at, last_success_at, last_failure_at, failure_count, last_error_code, updated_at` |
| `admin_database_migration_runs` | `migration_id, source_identity, target_identity, status, summary, error_code, started_at, completed_at` |

### MarketHub `marketplace` schema: 40 tables

| Table | Columns |
| --- | --- |
| `marketplace_admin_invitations` | `id, admin_user_id, token_hash, expires_at, consumed_at, created_at` |
| `marketplace_admin_sessions` | `id, admin_user_id, token_hash, expires_at, created_at` |
| `marketplace_admin_users` | `id, kitz_admin_id, email, full_name, password_hash, role, active, email_verified_at, created_at, updated_at` |
| `marketplace_admin_verification_tokens` | `id, admin_user_id, token_hash, expires_at, consumed_at, created_at` |
| `marketplace_audit_logs` | `id, admin_user_id, action, resource_type, resource_id, metadata, created_at` |
| `marketplace_categories` | `id, name, slug, parent_id, active, sort_order, created_at, updated_at` |
| `marketplace_contact_unlocks` | `id, product_id, payment_id, token_hash, expires_at, created_at` |
| `marketplace_counties` | `id, code, name, active` |
| `marketplace_email_events` | `id, event_key, kind, recipient_email, payload, status, attempts, next_attempt_at, locked_at, provider_message_id, last_error_code, created_at, sent_at` |
| `marketplace_featured_products` | `product_id, starts_at, ends_at, created_at` |
| `marketplace_notifications` | `id, seller_id, kind, status, provider_reference, created_at, sent_at` |
| `marketplace_payment_callbacks` | `id, payment_id, payload_hash, payload, outcome, created_at, processed_at` |
| `marketplace_payments` | `id, application_id, payment_reference, merchant_request_id, checkout_request_id, purpose, product_id, amount_kes, phone, customer_email, status, access_token_hash, provider_details, provider_receipt, stk_push_submitted_at, stk_push_response_at, callback_received_at, verification_completed_at, finalized_at, provider_response_code, provider_response_description, failure_category, failure_reason, transaction_at, verified_at, last_reconciliation_at, reconciliation_attempts, callback_processed_at, created_at, updated_at` |
| `marketplace_product_access` | `id, product_id, token_hash, expires_at, created_at` |
| `marketplace_product_images` | `id, product_id, storage_key, image_url, content_type, byte_size, width, height, is_primary, sort_order, created_at` |
| `marketplace_product_reports` | `id, product_id, reason, details, reporter_email, status, created_at, resolved_at` |
| `marketplace_product_views` | `id, product_id, created_at` |
| `marketplace_products` | `id, reference, slug, title, description, category_id, subcategory_id, seller_id, shop_id, condition, price_kes, negotiable, status, featured, published_at, expires_at, created_at, updated_at` |
| `marketplace_rental_assignments` | `id, assignment_reference, unit_id, seller_account_id, application_id, tenancy_start_at, billing_start_at, rent_due_day, agreement_duration_months, monthly_rent_kes, security_deposit_kes, special_conditions, status, assigned_by_admin_id, terminated_at, termination_reason, created_at, updated_at` |
| `marketplace_rental_invoices` | `id, invoice_reference, tenancy_id, unit_id, seller_account_id, billing_period, due_at, amount_kes, paid_kes, balance_kes, status, created_at, updated_at` |
| `marketplace_rental_maintenance` | `id, request_reference, unit_id, seller_account_id, description, photographs, priority, status, assigned_personnel, repair_cost_kes, resolution_notes, resolved_at, created_at, updated_at` |
| `marketplace_rental_notifications` | `id, recipient_role, recipient_account_id, type, title, body, read_at, created_at` |
| `marketplace_rental_payments` | `id, payment_reference, invoice_id, tenancy_id, seller_account_id, amount_kes, payment_method, transaction_code, merchant_request_id, checkout_request_id, phone, status, callback_received_at, verified_at, failure_reason, receipt_url, created_at, updated_at` |
| `marketplace_rental_plans` | `id, code, name, monthly_price_kes, listing_allowance, image_allowance, features, active, created_at, updated_at` |
| `marketplace_rental_tenancies` | `id, tenancy_reference, assignment_id, unit_id, seller_account_id, agreement_document_url, starts_at, ends_at, monthly_rent_kes, security_deposit_kes, status, created_at, updated_at` |
| `marketplace_rental_units` | `id, unit_number, name, building, market, county_id, town, exact_location, floor, size_sqm, category_id, monthly_rent_kes, security_deposit_kes, description, facilities, photographs, status, administrative_notes, created_at, updated_at` |
| `marketplace_seller_accounts` | `id, email, password_hash, status, terms_accepted_at, email_verified_at, created_at, updated_at` |
| `marketplace_seller_password_reset_tokens` | `id, seller_account_id, token_hash, expires_at, consumed_at, created_at` |
| `marketplace_seller_sessions` | `id, seller_account_id, token_hash, expires_at, created_at` |
| `marketplace_seller_verification_tokens` | `id, seller_account_id, token_hash, expires_at, consumed_at, created_at` |
| `marketplace_sellers` | `id, account_id, name, phone, whatsapp, email, county_id, subcounty, town, area, created_at` |
| `marketplace_settings` | `key, value, updated_at` |
| `marketplace_shop_activation_tokens` | `id, seller_account_id, application_id, token_hash, expires_at, consumed_at, created_at` |
| `marketplace_shop_categories` | `id, name, slug, active, sort_order, created_at, updated_at` |
| `marketplace_shop_rental_application` | `id, application_reference, source_submission_id, full_name, email, phone, alternative_phone, county, town, business_name, business_category, business_description, has_physical_shop, business_location, preferred_shop_name, preferred_slug, business_phone, business_email, preferred_plan_code, launch_date, product_categories, estimated_product_count, additional_information, documents, declarations, status, admin_notes, seller_account_id, shop_id, created_at, updated_at` |
| `marketplace_shop_rental_application_history` | `id, application_id, admin_user_id, from_status, to_status, note, created_at` |
| `marketplace_shop_subscriptions` | `id, shop_id, plan_id, status, starts_at, expires_at, created_at, updated_at` |
| `marketplace_shops` | `id, seller_account_id, seller_id, name, slug, description, logo_url, cover_url, category_id, category, status, created_at, updated_at` |
| `marketplace_subcategories` | `id, category_id, name, slug, active, sort_order, created_at` |

### Keys, indexes and constraints

- Kitz commerce schemas define primary keys per table, foreign keys for ownership and commerce relationships, unique slugs/SKUs/order/session tokens, and checks for status, payment method/provider, amount and business-state values. Drizzle metadata inventory: 49 tables, 40 declared indexes, 54 FKs, and 28 checks in the loaded source model.
- Admin/Operations schema uses 33 tables, 39 declared indexes, 41 FKs, and 29 checks; `user_role`/permission/operations-operator tables use composite or natural keys where shown above.
- MarketHub schema uses 39 tables, 82 declared indexes, 52 FKs, and 18 checks in the loaded model.
- Those are model counts only. Constraint names and exact predicates are in the three schema files and SQL migration history; live catalog equivalence is unknown.
- No tracked SQL view/function/trigger declarations were found in the reviewed migration directories. This does not rule out provider-managed objects, extensions, or manually provisioned objects.

## RLS, Roles, and Permissions

- `20261105000000_enable_public_rls.sql` enables RLS on every table then present in Kitz `public`.
- `20261213000001_kitz_runtime_customer_rls_policies.sql` conditionally enables RLS on named tables and installs `kitz_runtime_all FOR ALL ... USING (true) WITH CHECK (true)`. Grants determine operation availability, but the policy itself is not row isolation.
- `20261208000000_kitz_runtime_permissions.sql` contains a guard rejecting elevated `kitz_runtime` attributes/inherited elevation and grants per-table operations. This is SQL source, not proof the live role passes the guard.
- `20261117000000_admin_database_boundary.sql` removes public-schema admin-user foreign keys to Kitz admin identities, reflecting separate DB ownership. Admin runtime grants/policies are in later migrations.
- MarketHub readiness checks required relations and per-table privileges for the `marketplace` schema. Dedicated MarketHub migrations statically show no RLS/policy statements; verify the live schema before treating database-level RLS as protection.
- App DB identity: `users`, `user_sessions`, `roles`, `user_roles`; Admin DB identity: `admin_users`, `admin_sessions`, permissions/invitations/biometrics; MarketHub seller/admin records are in `marketplace`.

## Migration History and Schema Drift Risk

- Repository contains 31 Supabase migration files at the root, 23 Kitz Drizzle migrations, three admin Drizzle migrations, 13 dedicated MarketHub Drizzle migrations, and three legacy/unqualified platform Drizzle migrations (source inventory on 2026-12-15).
- The Kitz project has more than one schema/migration representation (Supabase and Drizzle). MarketHub additionally has a dedicated `marketplace` migration directory, a legacy unqualified platform migration directory, a manifest/approval registry, and a read-only audit/preflight system. Do not mix or replay histories without owner-approved ledger reconciliation.
- The 2026-12-05 `MARKETHUB_DATABASE_RECONCILIATION_DISCREPANCY_REPORT.md` reported static table-history gaps and no live catalog evidence on that date. It is not current evidence and must be rerun against an owner-confirmed read-only target.
- Dated readiness documentation identifies unresolved historical project migration parity and runtime-role/RLS bypass checks. Verify current role attributes, memberships, grants, RLS/FORCE RLS, migration ledger, and schema fingerprint using authorized read-only preflight.

## Modules and Their Data Access

- Customer auth/account: `users`, `user_sessions`, `customer_addresses`, `wishlists`, support and notification tables.
- Football catalogue: `products`, `product_variants`, `product_images`, `product_videos`, `categories`, `teams`, `leagues`, `jersey_categories`, ratings/reviews.
- Orders/payments: `orders`, `order_items`, `payments`, coupon/redemption, delivery, refunds/reconciliation, inventory movements.
- Admin business APIs: the same Kitz public commerce pool for products/orders/settings plus separate admin identity/permissions pool.
- Operations/IT: `adminDb` and admin schema operational/security tables; some operational monitors also read Kitz `orders`/`payments` through the commerce pool.
- MarketHub APIs: Marketplace relations through explicit schema-bound Drizzle definitions and a dedicated runtime connection/role.
- Source review found ownership predicates in account/order handlers; a live isolation test across distinct accounts was not run.
- Supabase-managed schemas such as `auth`, `storage`, and installed extensions cannot be enumerated from repository declarations. No application source query to `auth.users` or Supabase Auth API was found; live managed-schema object inventory requires an authorized read-only catalog query.

## Required Read-Only Production Checks

1. Verify project/database identity, current user, actual schema, PostgreSQL version, TLS, pool connectivity and timeout state.
2. Compare all tables/columns/types/defaults/nullability/identity sequences, PK/FK/unique/check constraints and indexes with source migrations.
3. Read the migration ledgers and compare all expected/remote-only versions; never update a ledger as a repair shortcut.
4. Inspect grants, inherited memberships, `rolsuper`, `rolbypassrls`, ownership, sequence permissions, RLS enabled/forced flags and policy expressions.
5. Compare customer/admin/MarketHub schema and pool target identities; verify service-specific grants and queries in read-only transactions.
6. Capture pool waiting counts, connection errors and slow-query/request IDs. No such live metrics were available in this audit.

## Database Conclusion

No live database integrity or connectivity claim can be made from static source alone. Repository declarations show the intended object model and runtime routing; current production state needs authorized read-only catalog/ledger evidence. No database repair is performed or proposed as an already-approved change.