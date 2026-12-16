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

DELETE FROM public.admin_role_permissions
WHERE role = 'kits_admin'
  AND permission LIKE 'sales.%';

INSERT INTO public.admin_role_permissions (role, permission)
VALUES
  ('kits_admin', 'kits.dashboard.view'),
  ('kits_admin', 'kits.products.view'),
  ('kits_admin', 'kits.products.manage'),
  ('kits_admin', 'kits.orders.view'),
  ('kits_admin', 'kits.orders.manage'),
  ('kits_admin', 'kits.payments.view'),
  ('kits_admin', 'kits.customers.view'),
  ('kits_admin', 'kits.customers.manage'),
  ('kits_admin', 'kits.inventory.view'),
  ('kits_admin', 'kits.inventory.manage'),
  ('kits_admin', 'kits.catalogue.manage'),
  ('kits_admin', 'kits.support.view'),
  ('kits_admin', 'kits.support.manage'),
  ('kits_admin', 'kits.marketing.manage'),
  ('kits_admin', 'kits.reports.view'),
  ('kits_admin', 'kits.notifications.manage'),
  ('kits_admin', 'kits.settings.manage'),
  ('kits_admin', 'kits.audit.view')
ON CONFLICT (role, permission) DO NOTHING;
