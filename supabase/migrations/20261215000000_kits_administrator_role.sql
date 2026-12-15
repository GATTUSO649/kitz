ALTER TABLE "admin_users" DROP CONSTRAINT IF EXISTS "admin_users_role_check";
ALTER TABLE "admin_users" ADD CONSTRAINT "admin_users_role_check"
  CHECK ("role" IS NULL OR "role" IN (
    'super_admin', 'it_admin', 'sales_admin', 'kits_admin', 'finance_admin',
    'inventory_admin', 'marketing_admin', 'content_admin', 'second_hand_admin',
    'rental_admin', 'seller_support_admin', 'marketplace_finance_admin',
    'marketplace_moderator', 'laundry_admin'
 ));

INSERT INTO "admin_role_permissions" ("role", "permission") VALUES
  ('kits_admin', 'sales.view'),
  ('kits_admin', 'sales.manage_orders'),
  ('kits_admin', 'sales.manage_customers'),
  ('kits_admin', 'sales.manage_products'),
  ('kits_admin', 'sales.manage_catalogue'),
  ('kits_admin', 'application.manage_settings'),
  ('kits_admin', 'audit.view')
ON CONFLICT ("role", "permission") DO NOTHING;
