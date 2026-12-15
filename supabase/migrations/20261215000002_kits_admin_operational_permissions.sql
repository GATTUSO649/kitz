INSERT INTO "admin_role_permissions" ("role", "permission")
SELECT 'kits_admin', "permission"
FROM "admin_permissions"
WHERE "permission" NOT IN (
  'administrators.manage',
  'administrators.view',
  'roles.manage',
  'permissions.manage',
  'invitations.manage',
  'sessions.revoke',
  'it.view_operations',
  'it.manage_monitoring'
)
ON CONFLICT ("role", "permission") DO NOTHING;
