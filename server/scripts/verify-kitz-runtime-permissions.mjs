import 'dotenv/config'
import pg from 'pg'
import { createPostgresSslOptions } from '../src/config/postgres-ssl.mjs'

const databaseUrl = process.env.DATABASE_URL?.trim()
const caContents = process.env.SUPABASE_CA_CERT?.trim()
const caFile = process.env.SUPABASE_CA_CERT_FILE?.trim()

if (!databaseUrl) throw new Error('DATABASE_URL is required')

const ssl = createPostgresSslOptions({ caFile, caContents }, {
  requireCa: process.env.NODE_ENV === 'production',
  connectionName: 'Kitz DATABASE_URL',
})

const connectionUrl = new URL(databaseUrl)
for (const key of ['sslmode', 'ssl', 'sslcert', 'sslkey', 'sslrootcert']) {
  connectionUrl.searchParams.delete(key)
}

const client = new pg.Client({ connectionString: connectionUrl.toString(), ssl, application_name: 'kitz-runtime-permission-verifier' })
await client.connect()

try {
  const identity = await client.query(`
    SELECT current_database() AS database_name,
           current_user AS current_role,
           (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS superuser,
           (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) AS bypassrls,
           (SELECT rolcreaterole FROM pg_roles WHERE rolname = current_user) AS createrole,
           (SELECT rolcreatedb FROM pg_roles WHERE rolname = current_user) AS createdb,
           (SELECT rolreplication FROM pg_roles WHERE rolname = current_user) AS replication
  `)

  const privileges = await client.query(`
    SELECT c.relname AS table_name,
           has_table_privilege(current_user, c.oid, 'SELECT') AS can_select,
           has_table_privilege(current_user, c.oid, 'INSERT') AS can_insert,
           has_table_privilege(current_user, c.oid, 'UPDATE') AS can_update,
           has_table_privilege(current_user, c.oid, 'DELETE') AS can_delete,
           c.relrowsecurity AS rls_enabled,
           c.relforcerowsecurity AS rls_forced,
           pg_get_userbyid(c.relowner) AS table_owner
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND c.relname IN (
        'users','customer_addresses','categories','leagues','teams','jersey_categories',
        'products','product_images','product_videos','homepage_slides','product_variants',
        'wishlists','product_reviews','product_ratings','inventory_movements','carts',
        'cart_items','orders','order_items','support_requests','support_messages',
        'notification_campaigns','notification_recipients','payments','payment_refunds',
        'payment_reconciliations','laundry_service_areas','laundry_bookings',
        'laundry_booking_events','laundry_payments','laundry_payment_events',
        'inventory_suppliers','inventory_purchase_orders','inventory_purchase_order_lines',
        'inventory_returns','marketing_coupons','marketing_coupon_redemptions',
        'marketing_email_campaigns','delivery_zones','expense_categories','expenses',
        'application_settings','roles','user_roles','user_sessions',
        'email_verification_tokens','password_reset_tokens','email_delivery_logs','audit_logs',
        'monitoring_events','monitoring_alerts','monitoring_detection_history',
        'monitoring_detection_rules','monitoring_worker_state'
      )
    ORDER BY c.relname
  `)

  const rlsPolicies = await client.query(`
    SELECT schemaname, tablename, policyname, permissive, roles, cmd
    FROM pg_policies
    WHERE schemaname = 'public'
    ORDER BY tablename, policyname
  `)

  const catalogue = await client.query(`
    SELECT count(*)::integer AS products,
           (SELECT count(*)::integer FROM public.categories) AS categories,
           (SELECT count(*)::integer FROM public.leagues) AS leagues,
           (SELECT count(*)::integer FROM public.teams) AS teams,
           (SELECT count(*)::integer FROM public.jersey_categories) AS jersey_categories
    FROM public.products
  `)

  console.log(JSON.stringify({
    identity: identity.rows[0],
    tablePrivileges: privileges.rows,
    rlsPolicies: rlsPolicies.rows,
    catalogue: catalogue.rows[0],
  }, null, 2))
} finally {
  await client.end()
}
