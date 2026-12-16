DO $role_check$
DECLARE
  runtime_role record;
BEGIN
  SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls
  INTO runtime_role
  FROM pg_roles
  WHERE rolname = 'admin_runtime';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Required Admin runtime role admin_runtime does not exist.';
  END IF;

  IF NOT runtime_role.rolcanlogin
    OR runtime_role.rolsuper
    OR runtime_role.rolcreatedb
    OR runtime_role.rolcreaterole
    OR runtime_role.rolreplication
    OR runtime_role.rolbypassrls THEN
    RAISE EXCEPTION 'Admin runtime role must be a non-elevated login role without BYPASSRLS.';
  END IF;
END
$role_check$;

ALTER TABLE public.admin_users DROP CONSTRAINT IF EXISTS admin_users_role_check;
ALTER TABLE public.admin_users ADD CONSTRAINT admin_users_role_check
  CHECK (role IS NULL OR role IN (
    'super_admin', 'it_admin', 'sales_admin', 'kits_admin', 'finance_admin',
    'inventory_admin', 'marketing_admin', 'content_admin', 'second_hand_admin',
    'rental_admin', 'seller_support_admin', 'marketplace_finance_admin',
    'marketplace_moderator', 'laundry_admin'
 ));

INSERT INTO public.admin_role_permissions (role, permission)
VALUES
  ('kits_admin', 'sales.view'),
  ('kits_admin', 'sales.manage_orders'),
  ('kits_admin', 'sales.manage_customers'),
  ('kits_admin', 'sales.manage_products'),
  ('kits_admin', 'sales.manage_catalogue'),
  ('kits_admin', 'application.manage_settings'),
  ('kits_admin', 'audit.view')
ON CONFLICT (role, permission) DO NOTHING;
