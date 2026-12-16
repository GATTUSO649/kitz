import { and, eq, isNull } from 'drizzle-orm'
import { adminDb } from '../../config/database.js'
import { adminRolePermissions, adminUserPermissions, administratorRoles, type AdministratorRole } from '../../database/admin-schema.js'
import { administratorPermissions, defaultAdministratorPermissions, type AdministratorPermission } from './administration.js'

export const permissionDescriptions: Record<AdministratorPermission, string> = {
  'administrators.manage': 'Activate, suspend, disable, and manage administrator accounts.',
  'administrators.view': 'View the administrator directory and account details.',
  'roles.manage': 'Assign administrator portal roles and configure role permissions.',
  'permissions.manage': 'Review and edit role permissions and individual access overrides.',
  'invitations.manage': 'Create, resend, and review administrator invitations.',
  'sessions.revoke': 'Revoke administrator sessions.',
  'audit.view': 'View administrator audit events and account history.',
  'analytics.system': 'View system-wide and cross-portal business summaries.',
  'application.manage_settings': 'Manage supported shared application business settings.',
  'kits.dashboard.view': 'View the dedicated football-kits dashboard and catalogue KPIs.',
  'kits.products.view': 'View football-kits catalogue products and variants.',
  'kits.products.manage': 'Create, edit, publish, and retire football-kits products.',
  'kits.orders.view': 'View football-kit customer and guest orders.',
  'kits.orders.manage': 'Manage football-kit order status and fulfillment.',
  'kits.payments.view': 'View football-kit payment and M-Pesa records.',
  'kits.customers.view': 'View football-kit customer records.',
  'kits.customers.manage': 'Manage football-kit customer support records.',
  'kits.inventory.view': 'View football-kit stock levels and movements.',
  'kits.inventory.manage': 'Adjust football-kit size stock and inventory movements.',
  'kits.catalogue.manage': 'Manage football-kit categories, leagues, clubs, and imagery.',
  'kits.support.view': 'View football-kit support requests.',
  'kits.support.manage': 'Respond to football-kit support requests.',
  'kits.marketing.manage': 'Manage football-kit promotions and coupons.',
  'kits.reports.view': 'View football-kit financial and operational reports.',
  'kits.notifications.manage': 'Create and manage football-kit customer notifications.',
  'kits.settings.manage': 'Manage football-kit portal settings.',
  'kits.audit.view': 'View football-kit administrator activity and audit events.',
  'it.view_operations': 'View IT operations and monitoring information.',
  'it.manage_monitoring': 'Manage authorized IT monitoring and incidents.',
  'sales.view': 'View sales, orders, and customer operations.',
  'sales.manage_orders': 'Manage order status and fulfillment workflow.',
  'sales.manage_customers': 'View and manage customer support records.',
  'sales.manage_products': 'Create, edit, publish, and retire product catalogue records.',
  'sales.manage_catalogue': 'Manage categories, teams, collections, and catalogue imagery.',
  'finance.view': 'View finance summaries and financial reports.',
  'finance.view_transactions': 'View payment and transaction records.',
  'finance.manage_reconciliation': 'Record and update payment settlement reconciliation.',
  'finance.manage_refunds': 'Authorize and process refunds.',
  'finance.manage_expenses': 'Create and manage business expenses.',
  'finance.manage_settings': 'Manage the finance-owned M-Pesa display and receiving details.',
  'inventory.dashboard.view': 'View inventory KPIs and stock summaries.',
  'inventory.stock.view': 'View product variants and current stock.',
  'inventory.stock.adjust': 'Increase or decrease stock with an audited reason.',
  'inventory.stock.movements.view': 'View stock movement history.',
  'inventory.suppliers.view': 'View supplier records when configured.',
  'inventory.suppliers.manage': 'Manage supplier records when configured.',
  'inventory.purchase_orders.view': 'View purchase orders when configured.',
  'inventory.purchase_orders.create': 'Create purchase orders when configured.',
  'inventory.purchase_orders.approve': 'Approve purchase orders when configured.',
  'inventory.receiving.manage': 'Record goods receiving when configured.',
  'inventory.fulfillment.view': 'View fulfillment and dispatch queues.',
  'inventory.fulfillment.manage': 'Manage authorized fulfillment actions.',
  'inventory.returns.view': 'View return records when configured.',
  'inventory.returns.approve': 'Approve eligible returns when configured.',
  'inventory.reports.view': 'View inventory reports.',
  'inventory.reports.export': 'Export authorized inventory reports.',
  'inventory.audit.view': 'View inventory audit activity.',
  'inventory.settings.manage': 'Manage inventory settings when configured.',
  'inventory.manage_stock': 'View stock levels and make audited stock adjustments.',
  'inventory.manage_suppliers': 'Manage suppliers and purchase workflows.',
  'inventory.manage_fulfilment': 'Manage fulfillment, dispatch, and delivery workflow.',
  'marketing.manage_campaigns': 'Manage authorized marketing and notification campaigns.',
  'marketing.manage_promotions': 'Manage promotions, coupons, and discounts.',
  'marketing.dashboard.view': 'View marketing campaign summaries.',
  'marketing.campaigns.view': 'View campaign records and history.',
  'marketing.campaigns.create': 'Create campaign records.',
  'marketing.campaigns.edit': 'Edit campaign records when supported.',
  'marketing.campaigns.approve': 'Approve campaigns when an approval workflow exists.',
  'marketing.campaigns.publish': 'Publish authorized campaign communications.',
  'marketing.promotions.view': 'View promotions when configured.',
  'marketing.promotions.manage': 'Manage promotions when configured.',
  'marketing.coupons.view': 'View coupons when configured.',
  'marketing.coupons.manage': 'Manage coupons when configured.',
  'marketing.audiences.view': 'View authorized audience summaries.',
  'marketing.audiences.manage': 'Manage audiences when consent-aware segmentation exists.',
  'marketing.email.view': 'View email campaign delivery when configured.',
  'marketing.email.create': 'Create email campaigns when configured.',
  'marketing.email.send': 'Send email campaigns when configured.',
  'marketing.notifications.manage': 'Create and manage customer notifications.',
  'marketing.content.manage': 'Manage promotional content when configured.',
  'marketing.analytics.view': 'View marketing analytics where tracking exists.',
  'marketing.reports.export': 'Export authorized marketing reports.',
  'marketing.audit.view': 'View marketing audit activity.',
  'marketing.settings.manage': 'Manage marketing settings when configured.',
  'content.manage_products': 'Manage product records and imagery.',
  'content.manage_categories': 'Manage product categories and catalogue structure.',
  'content.manage_content': 'Manage homepage and website content.',
  'marketplace.dashboard.read': 'View MarketHub marketplace operations.',
  'marketplace.listings.read': 'View marketplace listings for support and moderation.',
  'marketplace.listings.manage': 'Manage marketplace listings.',
  'marketplace.categories.manage': 'Manage marketplace categories.',
  'marketplace.finance.read': 'View MarketHub payment and revenue records.',
  'marketplace.finance.reconcile': 'Reconcile MarketHub payments.',
  'marketplace.support.manage': 'Manage marketplace seller support requests.',
  'marketplace.moderation.manage': 'Review and moderate marketplace listings and reports.',
  'marketplace.settings.manage': 'Manage MarketHub marketplace settings.',
  'laundry.dashboard.view': 'View Laundry operations and financial summaries.',
  'laundry.bookings.view': 'View Laundry booking and customer pickup records.',
  'laundry.bookings.manage': 'Create and manage Laundry bookings.',
  'laundry.payments.view': 'View Laundry payment records and financial reports.',
  'laundry.payments.manage': 'Record and correct Laundry customer payments.',
  'laundry.services.manage': 'Manage Laundry service areas, services, prices, and quotations.',
  'laundry.operations.manage': 'Manage Laundry pickup, processing, delivery, and staff assignments.',
}

const permissionSet = new Set<string>(administratorPermissions)

export function resolveAdministratorPermissions(
  role: AdministratorRole | null,
  roleAssignments: readonly string[],
  userOverrides: readonly { permission: string; granted: boolean }[] = [],
): Set<AdministratorPermission> {
  if (!role) return new Set()
  if (role === 'super_admin') return new Set(administratorPermissions)

  const effective = new Set<AdministratorPermission>(roleAssignments.length
    ? roleAssignments.filter((permission): permission is AdministratorPermission => permissionSet.has(permission))
    : defaultAdministratorPermissions[role])

  for (const override of userOverrides) {
    if (!permissionSet.has(override.permission)) continue
    const permission = override.permission as AdministratorPermission
    if (override.granted) effective.add(permission)
    else effective.delete(permission)
  }
  return effective
}

export function validatePermissionSelection(permissions: readonly string[]): permissions is readonly AdministratorPermission[] {
  return new Set(permissions).size === permissions.length && permissions.every((permission) => permissionSet.has(permission))
}

export async function loadAdministratorPermissions(adminUserId: number, role: AdministratorRole | null) {
  if (!adminDb) return null
  if (!role) return new Set<AdministratorPermission>()
  if (role === 'super_admin') return new Set<AdministratorPermission>(administratorPermissions)

  const [roleRows, userRows] = await Promise.all([
    adminDb.select({ permission: adminRolePermissions.permission }).from(adminRolePermissions).where(eq(adminRolePermissions.role, role)),
    adminDb.select({ permission: adminUserPermissions.permission, granted: adminUserPermissions.granted }).from(adminUserPermissions)
      .where(and(eq(adminUserPermissions.adminUserId, adminUserId), isNull(adminUserPermissions.revokedAt))),
  ])
  return resolveAdministratorPermissions(role, roleRows.map(({ permission }) => permission), userRows)
}

export function isAdministratorRole(role: string): role is AdministratorRole {
  return (administratorRoles as readonly string[]).includes(role)
}
