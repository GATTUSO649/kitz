# MarketHub Migration Audit

## Evidence scope

This is a local static audit. No Supabase migration ledger was supplied, so the actual remote pending, applied, and remote-only migration sets are unknown. Do not interpret ledger-free empty lists as confirmation that nothing is pending.

- Commit: local
- Supabase migrations discovered: 28
- Changed Supabase migrations audited for marketplace-only scope: 0
- Expected Marketplace tables in Drizzle schema: 39
- Tables represented in Supabase migrations: 14
- Pending migrations: unknown (no ledger supplied)
- Remote-only migrations: none reported
- Supabase Data API exposes marketplace: no
- New public tables auto-exposed: no

## Migration inventory

| Version | File | Target schemas | Affected objects | Marketplace table creates | Indexes | Constraints | FKs | Policies | RLS enables | Destructive/risky operations |
|---|---|---|---|---:|---:|---:|---:|---:|---:|---|
| 20261103000000 | 20261103000000_initial_baseline.sql | public, public (unqualified) | public (unqualified).application_settings<br>public (unqualified).audit_logs<br>public (unqualified).cart_items<br>public (unqualified).carts<br>public (unqualified).categories<br>public (unqualified).customer_addresses<br>public (unqualified).delivery_zones<br>public (unqualified).email_delivery_logs<br>public (unqualified).email_verification_tokens<br>public (unqualified).expense_categories<br>public (unqualified).expenses<br>public (unqualified).homepage_slides<br>public (unqualified).inventory_movements<br>public (unqualified).jersey_categories<br>public (unqualified).leagues<br>public (unqualified).notification_campaigns<br>public (unqualified).notification_recipients<br>public (unqualified).order_items<br>public (unqualified).orders<br>public (unqualified).password_reset_tokens<br>public (unqualified).payments<br>public (unqualified).product_images<br>public (unqualified).product_ratings<br>public (unqualified).product_reviews<br>public (unqualified).product_variants<br>public (unqualified).product_videos<br>public (unqualified).products<br>public (unqualified).roles<br>public (unqualified).support_messages<br>public (unqualified).support_requests<br>public (unqualified).teams<br>public (unqualified).user_roles<br>public (unqualified).user_sessions<br>public (unqualified).users<br>public (unqualified).wishlists<br>public (unqualified).admin_audit_logs<br>public (unqualified).admin_sessions<br>public (unqualified).admin_setup_locks<br>public (unqualified).admin_users<br>public (unqualified).admin_verification_tokens<br>public (unqualified).operations_audit_events<br>public (unqualified).operations_incident_events<br>public (unqualified).operations_incidents<br>public (unqualified).operations_operators<br>public (unqualified).operations_sessions<br>public (unqualified).operations_users<br>public.users<br>public.carts<br>public.product_variants<br>public.orders<br>public.expense_categories<br>public.notification_campaigns<br>public.products<br>public.categories<br>public.teams<br>public.jersey_categories<br>public.support_requests<br>public.leagues<br>public.roles<br>public.admin_users<br>public.operations_users<br>public.operations_incidents | 0 | 35 | 54 | 54 | 0 | 0 | none |
| 20261103000001 | 20261103000001_migration_0001.sql | public, public (unqualified) | public (unqualified).operations_operators<br>public.admin_users | 0 | 1 | 2 | 1 | 0 | 0 | none |
| 20261103000002 | 20261103000002_migration_0002.sql | public (unqualified) | public (unqualified).monitoring_events | 0 | 3 | 0 | 0 | 0 | 0 | none |
| 20261103000003 | 20261103000003_migration_0003.sql | public (unqualified) | public (unqualified).monitoring_events | 0 | 0 | 0 | 0 | 0 | 0 | none |
| 20261103000004 | 20261103000004_migration_0004.sql | public, public (unqualified) | public (unqualified).monitoring_alerts<br>public (unqualified).monitoring_detection_history<br>public (unqualified).monitoring_detection_rules<br>public (unqualified).monitoring_worker_state<br>public.monitoring_detection_rules<br>public.monitoring_events<br>public.operations_users | 0 | 5 | 3 | 3 | 0 | 0 | none |
| 20261103000005 | 20261103000005_migration_0005.sql | public (unqualified) | public (unqualified).monitoring_detection_rules | 0 | 0 | 1 | 0 | 0 | 0 | DROP |
| 20261103000006 | 20261103000006_migration_0006.sql | public (unqualified) | public (unqualified).monitoring_detection_history | 0 | 0 | 0 | 0 | 0 | 0 | none |
| 20261103000007 | 20261103000007_migration_0007.sql | public (unqualified) | public (unqualified).monitoring_events | 0 | 1 | 0 | 0 | 0 | 0 | none |
| 20261103000008 | 20261103000008_migration_0008.sql | public (unqualified) | public (unqualified).monitoring_detection_rules | 0 | 0 | 1 | 0 | 0 | 0 | DROP |
| 20261103000009 | 20261103000009_vulnerability_management.sql | public (unqualified) | public (unqualified).operations_users<br>public (unqualified).security_scans<br>public (unqualified).security_scan_modules<br>public (unqualified).security_findings<br>public (unqualified).security_finding_events<br>public (unqualified).security_scanner_health<br>public (unqualified).security_scan_schedules<br>public (unqualified).admin_users | 0 | 6 | 1 | 0 | 0 | 0 | none |
| 20261103000010 | 20261103000010_administrator_ecosystem.sql | public (unqualified) | public (unqualified).admin_users<br>public (unqualified).admin_permissions<br>public (unqualified).admin_role_permissions<br>public (unqualified).admin_user_permissions<br>public (unqualified).admin_invitations<br>public (unqualified).admin_login_attempts | 0 | 6 | 2 | 0 | 0 | 0 | none |
| 20261105000000 | 20261105000000_enable_public_rls.sql | public (dynamic) | public (dynamic).(dynamic SQL) | 0 | 0 | 0 | 0 | 0 | 1 | none |
| 20261106000000 | 20261106000000_marketplace_administrator_roles.sql | public (unqualified) | public (unqualified).admin_users | 0 | 0 | 1 | 0 | 0 | 0 | DROP |
| 20261106000001 | 20261106000001_marketplace_admin_approval_state.sql | public (unqualified) | public (unqualified).admin_users | 0 | 0 | 1 | 0 | 0 | 0 | DROP |
| 20261106000002 | 20261106000002_payment_application_id.sql | public (unqualified) | public (unqualified).payments | 0 | 0 | 1 | 0 | 0 | 0 | none |
| 20261107000000 | 20261107000000_admin_account_deletion_audit.sql | public | public.admin_audit_logs<br>public.admin_users | 0 | 0 | 1 | 1 | 0 | 0 | DROP |
| 20261108000000 | 20261108000000_seller_terms_acceptance.sql | marketplace | marketplace.marketplace_seller_accounts | 0 | 0 | 0 | 0 | 0 | 0 | none |
| 20261112000000 | 20261112000000_laundry_administrator_role.sql | public (unqualified) | public (unqualified).admin_users | 0 | 0 | 1 | 0 | 0 | 0 | DROP |
| 20261113000000 | 20261113000000_laundry_operations.sql | public, public (unqualified) | public (unqualified).laundry_bookings<br>public (unqualified).laundry_service_areas<br>public (unqualified).laundry_booking_events<br>public (unqualified).laundry_payments<br>public (unqualified).laundry_payment_events<br>public.laundry_bookings<br>public.admin_users<br>public.laundry_payments | 0 | 7 | 8 | 8 | 0 | 5 | none |
| 20261113000001 | 20261113000001_laundry_permission_grants.sql | unknown | unknown | 0 | 0 | 0 | 0 | 0 | 0 | none |
| 20261113000002 | 20261113000002_laundry_delivery_fields.sql | public (unqualified) | public (unqualified).laundry_bookings | 0 | 0 | 0 | 0 | 0 | 0 | none |
| 20261117000000 | 20261117000000_admin_database_boundary.sql | public | public.laundry_booking_events<br>public.laundry_payment_events<br>public.laundry_payments<br>public.laundry_service_areas | 0 | 0 | 0 | 0 | 0 | 0 | DROP |
| 20261121000001 | 20261121000001_marketplace_shop_rental.sql | marketplace | marketplace.marketplace_rental_plans<br>marketplace.marketplace_shop_activation_tokens<br>marketplace.marketplace_shop_rental_application_history<br>marketplace.marketplace_shop_rental_application<br>marketplace.marketplace_shop_subscriptions<br>marketplace.marketplace_shop_categories<br>marketplace.marketplace_shops<br>marketplace.marketplace_products<br>marketplace.marketplace_seller_accounts<br>marketplace.marketplace_admin_users<br>marketplace.marketplace_sellers | 7 | 16 | 11 | 11 | 0 | 0 | none |
| 20261122000001 | 20261122000001_marketplace_shop_application_lifecycle.sql | marketplace | marketplace.marketplace_shop_rental_application | 0 | 0 | 1 | 0 | 0 | 0 | DROP |
| 20261203120000 | 20261203120000_rental_schema_completion.sql | marketplace | marketplace.marketplace_rental_units<br>marketplace.marketplace_rental_assignments<br>marketplace.marketplace_rental_tenancies<br>marketplace.marketplace_rental_invoices<br>marketplace.marketplace_rental_payments<br>marketplace.marketplace_rental_maintenance<br>marketplace.marketplace_rental_notifications<br>marketplace.marketplace_counties<br>marketplace.marketplace_shop_categories<br>marketplace.marketplace_seller_accounts<br>marketplace.marketplace_shop_rental_application<br>marketplace.marketplace_admin_users | 7 | 15 | 17 | 17 | 0 | 0 | none |
| 20261208000000 | 20261208000000_kitz_runtime_permissions.sql | public, public (dynamic), public (unqualified) | public.(schema)<br>public (unqualified).public<br>public (unqualified).SEQUENCE<br>public (unqualified).TABLES<br>public (unqualified).SEQUENCES<br>public (dynamic).(dynamic SQL) | 0 | 0 | 0 | 0 | 0 | 0 | none |
| 20261208120000 | 20261208120000_marketplace_rental_runtime_grants.sql | marketplace | marketplace.(schema)<br>marketplace.marketplace_rental_assignments<br>marketplace.marketplace_rental_invoices<br>marketplace.marketplace_rental_maintenance<br>marketplace.marketplace_rental_notifications<br>marketplace.marketplace_rental_payments<br>marketplace.marketplace_rental_tenancies<br>marketplace.marketplace_rental_units | 0 | 0 | 0 | 0 | 0 | 0 | none |
| 20261210180000 | 20261210180000_marketplace_runtime_access_repair.sql | marketplace | marketplace.marketplace_payments<br>marketplace.marketplace_admin_sessions<br>marketplace.marketplace_product_access<br>marketplace.marketplace_product_images<br>marketplace.marketplace_seller_sessions | 0 | 0 | 0 | 0 | 0 | 0 | none |

## Assessment

- WARNING: Supabase migration history does not define the Marketplace schema baseline for 25 expected tables. Production migration/deployment must remain blocked until the ledger and schema are reconciled.
- No static blockers detected.

This static audit does not apply or approve migrations. Remote identity, migration ledger, permissions, backup readiness, catalog checks, and human approval are separate release gates.
