# Kitz Runtime Permission Repair

**Status:** Owner approval and live database execution required. No production SQL has been executed.

## Root cause

The Kitz runtime connects with `kitz_runtime`, not `postgres`. The Render catalogue failure `42501 permission denied for table teams` proves that at least one public application table lacks a grant for the runtime role.

The root risk is broader than `teams`: the runtime role may lack grants for other public tables, sequences, future-table default privileges, or effective RLS access. Repository evidence enables RLS on public tables, but live RLS policies and ACLs have not been verified.

## Teams access

`teams` is accessed directly by Drizzle in `server/src/modules/catalogue/routes.ts`:

- Products are left-joined to `teams`.
- Teams are joined to `leagues`.
- Team names, slugs, and IDs are selected and filtered.
- The query also directly accesses `products`, `categories`, `teams`, `leagues`, and `jersey_categories`.

This is a direct left join, not only an ORM relationship-cache lookup.

## Static application table set

The staged repair grants the runtime role the normal application DML set for these public tables when they exist:

- `users`, `customer_addresses`
- `categories`, `leagues`, `teams`, `jersey_categories`, `products`
- `product_images`, `product_videos`, `homepage_slides`, `product_variants`
- `wishlists`, `product_reviews`, `product_ratings`, `inventory_movements`
- `carts`, `cart_items`, `orders`, `order_items`
- `support_requests`, `support_messages`
- `notification_campaigns`, `notification_recipients`
- `payments`, `payment_refunds`, `payment_reconciliations`
- `laundry_service_areas`, `laundry_bookings`, `laundry_booking_events`, `laundry_payments`, `laundry_payment_events`
- `inventory_suppliers`, `inventory_purchase_orders`, `inventory_purchase_order_lines`, `inventory_returns`
- `marketing_coupons`, `marketing_coupon_redemptions`, `marketing_email_campaigns`
- `delivery_zones`, `expense_categories`, `expenses`
- `application_settings`, `roles`, `user_roles`, `user_sessions`
- `email_verification_tokens`, `password_reset_tokens`, `email_delivery_logs`, `audit_logs`
- `monitoring_events`, `monitoring_alerts`, `monitoring_detection_history`, `monitoring_detection_rules`, `monitoring_worker_state`

The migration intentionally excludes Admin and Operations tables. It does not modify MarketHub objects or the `marketplace` schema.

## Complete missing-privileges determination

Live table ACLs, ownership, sequences, RLS policies, and role attributes must be compared before describing the exact live missing set. The owner can run this read-only audit as `kitz_runtime` or a separate catalog reader:

```sql
SELECT r.rolname,
       r.rolsuper,
       r.rolbypassrls,
       r.rolcreaterole,
       r.rolcreatedb,
       r.rolreplication,
       r.rolcanlogin
FROM pg_roles r
WHERE r.rolname = 'kitz_runtime';

SELECT c.relname AS table_name,
       pg_get_userbyid(c.relowner) AS table_owner,
       c.relrowsecurity AS rls_enabled,
       c.relforcerowsecurity AS rls_forced,
       has_table_privilege('kitz_runtime', c.oid, 'SELECT') AS can_select,
       has_table_privilege('kitz_runtime', c.oid, 'INSERT') AS can_insert,
       has_table_privilege('kitz_runtime', c.oid, 'UPDATE') AS can_update,
       has_table_privilege('kitz_runtime', c.oid, 'DELETE') AS can_delete
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'p')
ORDER BY c.relname;

SELECT sequence_name
FROM information_schema.sequences
WHERE sequence_schema = 'public'
ORDER BY sequence_name;

SELECT sequencename,
       has_sequence_privilege('kitz_runtime', schemaname || '.' || sequencename, 'USAGE') AS can_usage,
       has_sequence_privilege('kitz_runtime', schemaname || '.' || sequencename, 'SELECT') AS can_select
FROM pg_sequences
WHERE schemaname = 'public'
ORDER BY sequencename;

SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;

SELECT defaclrole::regrole AS default_owner,
       defaclnamespace::regnamespace AS schema_name,
       defaclobjtype,
       defaclacl
FROM pg_default_acl
WHERE defaclnamespace = 'public'::regnamespace;

SELECT n.nspname AS schema_name,
       r.rolname AS grantee,
       has_schema_privilege(r.oid, n.oid, 'USAGE') AS can_usage,
       has_schema_privilege(r.oid, n.oid, 'CREATE') AS can_create
FROM pg_namespace n
CROSS JOIN pg_roles r
WHERE n.nspname = 'public'
  AND r.rolname = 'kitz_runtime';
```

## Staged SQL repair

The idempotent repair is at:

- `supabase/migrations/20261208000000_kitz_runtime_permissions.sql`
- SHA-256: `389007EBAE43FC563FA44CD3E590B9768460378C8377DD09F548EF4E41E9A1F2`

It:

1. Refuses to run if `kitz_runtime` is superuser, `BYPASSRLS`, `CREATEROLE`, `CREATEDB`, or replication, including inherited elevated membership.
2. Grants `USAGE` on `public`.
3. Grants `SELECT` on every existing Kitz public runtime table.
4. Grants `INSERT, UPDATE` on the application write table set and targeted `DELETE` only on tables used by deletion workflows.
5. Grants `USAGE, SELECT` only on sequences owned/dependent on those Kitz runtime tables.
6. Adds future default `SELECT` table privileges and `USAGE, SELECT` sequence privileges for `public` objects.
7. Preserves RLS policies and table ownership.
8. Does not grant elevated attributes or ownership.

## RLS ownership issue

`20261105000000_enable_public_rls.sql` enables RLS for every public table. The static migration does not show a matching public policy inventory. A role with table grants but no applicable RLS policy may receive zero rows or write denial despite correct ACLs.

Do not use `BYPASSRLS` to work around this. The database owner must review `pg_policies` and create policies for legitimate runtime behavior only.

## Deployment instructions

1. Confirm the owner-approved Supabase project and database target.
2. Confirm a backup or PITR recovery point exists.
3. Run the read-only catalog and ACL queries above.
4. Verify `kitz_runtime` has login only and no elevated attributes.
5. Review RLS policies for every runtime table.
6. Obtain explicit database-owner approval for the staged migration.
7. Execute only `20261208000000_kitz_runtime_permissions.sql` with an approved migration owner.
8. Deploy no application change with it.
9. Run `npm run db:kitz-permissions:verify` using the approved runtime URL and CA.
10. Restart or redeploy Kitz and verify all catalogue endpoints.

## Runtime regression checks

After approval and SQL execution:

```text
GET /health/ready
GET /api/v1/store/homepage
GET /api/v1/products?limit=60&page=1
GET /api/v1/products/best-sellers?limit=6
GET /api/v1/products/new-arrivals?limit=8
GET /api/v1/products/featured?limit=60&page=1
GET /api/v1/products/trending?limit=60&page=1
```

Use `npm run db:kitz-permissions:verify` to confirm identity, ACLs, RLS state, and catalogue row visibility.

## Not executed

No production SQL, migration, role attribute change, table ownership change, RLS policy change, or MarketHub object change was executed.
