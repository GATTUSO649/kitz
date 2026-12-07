-- Owner-reviewed repair for the Kitz public-schema runtime role.
-- Run this only after role identity, backups, and RLS policy review are approved.
-- This migration does not grant elevated attributes, create policies, change ownership,
-- or modify the MarketHub schema.

DO $$
DECLARE
    role_record record;
BEGIN
    SELECT rolsuper, rolinherit, rolcreaterole, rolcreatedb, rolcanlogin,
           rolreplication, rolbypassrls
    INTO role_record
    FROM pg_roles
    WHERE rolname = 'kitz_runtime';

    IF role_record IS NULL THEN
        RAISE EXCEPTION 'kitz_runtime role does not exist';
    END IF;

    IF role_record.rolsuper
       OR role_record.rolcreaterole
       OR role_record.rolcreatedb
       OR role_record.rolreplication
       OR role_record.rolbypassrls THEN
        RAISE EXCEPTION 'kitz_runtime has an elevated attribute; permission repair refused';
    END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO kitz_runtime;

DO $$
DECLARE
    table_name text;
    runtime_tables text[] := ARRAY[
        'users', 'customer_addresses', 'categories', 'leagues', 'teams',
        'jersey_categories', 'products', 'product_images', 'product_videos',
        'homepage_slides', 'product_variants', 'wishlists', 'product_reviews',
        'product_ratings', 'inventory_movements', 'carts', 'cart_items',
        'orders', 'order_items', 'support_requests', 'support_messages',
        'notification_campaigns', 'notification_recipients', 'payments',
        'payment_refunds', 'payment_reconciliations', 'laundry_service_areas',
        'laundry_bookings', 'laundry_booking_events', 'laundry_payments',
        'laundry_payment_events', 'inventory_suppliers', 'inventory_purchase_orders',
        'inventory_purchase_order_lines', 'inventory_returns', 'marketing_coupons',
        'marketing_coupon_redemptions', 'marketing_email_campaigns', 'delivery_zones',
        'expense_categories', 'expenses', 'application_settings', 'roles',
        'user_roles', 'user_sessions', 'email_verification_tokens',
        'password_reset_tokens', 'email_delivery_logs', 'audit_logs',
        'monitoring_events', 'monitoring_alerts', 'monitoring_detection_history',
        'monitoring_detection_rules', 'monitoring_worker_state'
    ];
BEGIN
    FOREACH table_name IN ARRAY runtime_tables
    LOOP
        IF to_regclass(format('public.%I', table_name)) IS NOT NULL THEN
            EXECUTE format(
                'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO kitz_runtime',
                table_name
            );
        END IF;
    END LOOP;
END
$$;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO kitz_runtime;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO kitz_runtime;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT USAGE, SELECT ON SEQUENCES TO kitz_runtime;
