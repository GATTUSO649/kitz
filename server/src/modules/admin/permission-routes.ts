import { defaultAdministratorPermissions, type AdministratorPermission } from './administration.js'
import type { AdministratorRole } from '../../database/admin-schema.js'

type PermissionRule = {
  path: RegExp
  read: readonly AdministratorPermission[]
  write?: readonly AdministratorPermission[]
}

const rules: PermissionRule[] = [
  { path: /^\/dashboard\/?$/, read: ['analytics.system', 'sales.view', 'kits.dashboard.view', 'finance.view', 'inventory.dashboard.view'] },
  { path: /^\/finance\/refunds(?:\/|$)/, read: ['finance.manage_refunds'], write: ['finance.manage_refunds'] },
  { path: /^\/finance\/reconciliation\/?$/, read: ['finance.view'], write: ['finance.manage_reconciliation'] },
  { path: /^\/(?:payments)(?:\/|$)/, read: ['finance.view_transactions', 'kits.payments.view'] },
  { path: /^\/reports\/financial\/?$/, read: ['finance.view', 'kits.reports.view'] },
  { path: /^\/finance\/settings\/?$/, read: ['finance.view'], write: ['finance.manage_settings'] },
  { path: /^\/expenses(?:\/|$)/, read: ['finance.view'], write: ['finance.manage_expenses'] },
  { path: /^\/inventory\/suppliers(?:\/|$)/, read: ['inventory.suppliers.view', 'inventory.manage_suppliers'], write: ['inventory.suppliers.manage', 'inventory.manage_suppliers'] },
  { path: /^\/inventory\/purchase-orders\/[^/]+\/receive\/?$/, read: ['inventory.purchase_orders.view'], write: ['inventory.receiving.manage'] },
  { path: /^\/inventory\/purchase-orders\/?$/, read: ['inventory.purchase_orders.view'], write: ['inventory.purchase_orders.create'] },
  { path: /^\/inventory\/purchase-orders\/[^/]+\/?$/, read: ['inventory.purchase_orders.view'], write: ['inventory.purchase_orders.approve'] },
  { path: /^\/inventory\/returns(?:\/|$)/, read: ['inventory.returns.view'], write: ['inventory.returns.approve'] },
  { path: /^\/inventory(?:\/|$)/, read: ['inventory.stock.movements.view', 'inventory.manage_stock', 'kits.inventory.view'], write: ['inventory.stock.adjust', 'inventory.manage_stock', 'kits.inventory.manage'] },
  { path: /^\/products\/[^/]+\/variants\/[^/]+\/stock\/?$/, read: ['inventory.stock.view', 'inventory.manage_stock', 'kits.inventory.view'], write: ['inventory.stock.adjust', 'inventory.manage_stock', 'kits.inventory.manage'] },
  { path: /^\/(?:leagues|jersey-categories)(?:\/|$)/, read: ['sales.manage_catalogue', 'kits.catalogue.manage', 'content.manage_categories'], write: ['sales.manage_catalogue', 'kits.catalogue.manage', 'content.manage_categories'] },
  { path: /^\/products(?:\/|$)/, read: ['sales.manage_products', 'kits.products.view', 'content.manage_products', 'inventory.stock.view'], write: ['sales.manage_products', 'kits.products.manage', 'content.manage_products'] },
  { path: /^\/categories(?:\/|$)/, read: ['sales.manage_catalogue', 'kits.catalogue.manage', 'content.manage_categories'], write: ['sales.manage_catalogue', 'kits.catalogue.manage', 'content.manage_categories'] },
  { path: /^\/(?:football|catalogue-options)(?:\/|$)/, read: ['sales.manage_catalogue', 'kits.catalogue.manage', 'content.manage_categories'], write: ['sales.manage_catalogue', 'kits.catalogue.manage', 'content.manage_categories'] },
  { path: /^\/homepage(?:\/|$)/, read: ['sales.manage_catalogue', 'content.manage_content'], write: ['sales.manage_catalogue', 'content.manage_content'] },
  { path: /^\/orders\/[^/]+\/status\/?$/, read: ['sales.view', 'kits.orders.view', 'inventory.manage_fulfilment'], write: ['sales.manage_orders', 'kits.orders.manage', 'inventory.manage_fulfilment'] },
  { path: /^\/orders(?:\/|$)/, read: ['sales.view', 'kits.orders.view', 'inventory.fulfillment.view', 'inventory.manage_fulfilment'], write: ['sales.manage_orders', 'kits.orders.manage', 'inventory.fulfillment.manage', 'inventory.manage_fulfilment'] },
  { path: /^\/guest-orders(?:\/|$)/, read: ['sales.view', 'kits.orders.view'], write: ['sales.manage_orders', 'kits.orders.manage'] },
  { path: /^\/customers(?:\/|$)/, read: ['sales.manage_customers', 'kits.customers.view'], write: ['sales.manage_customers', 'kits.customers.manage'] },
  { path: /^\/support(?:\/|$)/, read: ['sales.manage_customers', 'kits.support.view'], write: ['sales.manage_customers', 'kits.support.manage'] },
  { path: /^\/delivery\/zones(?:\/|$)/, read: ['sales.manage_orders', 'kits.orders.view', 'inventory.manage_fulfilment'], write: ['sales.manage_orders', 'kits.orders.manage', 'inventory.manage_fulfilment'] },
  { path: /^\/notifications(?:\/|$)/, read: ['sales.manage_customers', 'kits.notifications.manage', 'marketing.notifications.manage', 'marketing.campaigns.view', 'marketing.manage_campaigns'], write: ['sales.manage_customers', 'kits.notifications.manage', 'marketing.notifications.manage', 'marketing.campaigns.publish', 'marketing.manage_campaigns'] },
  { path: /^\/marketing\/coupons(?:\/|$)/, read: ['marketing.coupons.view', 'kits.marketing.manage'], write: ['marketing.coupons.manage', 'kits.marketing.manage'] },
  { path: /^\/marketing\/audiences\/?$/, read: ['marketing.audiences.view'] },
  { path: /^\/marketing\/email-campaigns\/?$/, read: ['marketing.email.view'], write: ['marketing.email.send'] },
  { path: /^\/settings\/?$/, read: ['application.manage_settings', 'kits.settings.manage'], write: ['application.manage_settings', 'kits.settings.manage'] },
  { path: /^\/laundry\/dashboard\/?$/, read: ['laundry.dashboard.view'] },
  { path: /^\/laundry\/bookings\/[^/]+\/payments(?:\/|$)/, read: ['laundry.payments.view'], write: ['laundry.payments.manage'] },
  { path: /^\/laundry\/bookings(?:\/|$)/, read: ['laundry.bookings.view'], write: ['laundry.bookings.manage'] },
  { path: /^\/laundry\/payments(?:\/|$)/, read: ['laundry.payments.view'], write: ['laundry.payments.manage'] },
  { path: /^\/laundry\/locations(?:\/|$)/, read: ['laundry.services.manage'], write: ['laundry.services.manage'] },
  { path: /^\/laundry\/services(?:\/|$)/, read: ['laundry.services.manage'], write: ['laundry.services.manage'] },
  { path: /^\/laundry\/(?:pickups|processing|deliveries|customers|reports|settings|staff)(?:\/|$)/, read: ['laundry.dashboard.view'], write: ['laundry.operations.manage'] },
  { path: /^\/audit\/?$/, read: ['audit.view', 'kits.audit.view', 'inventory.audit.view', 'marketing.audit.view'] },
]

export function administratorPermissionsForRoute(method: string, path: string): readonly AdministratorPermission[] | null {
  const rule = rules.find((candidate) => candidate.path.test(path))
  if (!rule) return null
  return method === 'GET' || method === 'HEAD' ? rule.read : rule.write ?? rule.read
}

export function hasAnyPermission(granted: ReadonlySet<AdministratorPermission>, required: readonly AdministratorPermission[]) {
  return required.some((permission) => granted.has(permission))
}

export function hasDedicatedAdministratorGuard(path: string) {
  return path === '/me' || path.startsWith('/it/') || /^\/portal\/(?:super_admin|it_admin|sales_admin|kits_admin|finance_admin|inventory_admin|marketing_admin|content_admin|second_hand_admin|rental_admin|seller_support_admin|marketplace_finance_admin|marketplace_moderator|laundry_admin)$/.test(path)
}

const portalPermissions: Record<AdministratorRole, AdministratorPermission> = {
  super_admin: 'analytics.system',
  it_admin: 'it.view_operations',
  sales_admin: 'sales.view',
  kits_admin: 'kits.dashboard.view',
  finance_admin: 'finance.view',
  inventory_admin: 'inventory.dashboard.view',
  marketing_admin: 'marketing.dashboard.view',
  content_admin: 'content.manage_products',
  second_hand_admin: 'marketplace.dashboard.read',
  rental_admin: 'marketplace.dashboard.read',
  seller_support_admin: 'marketplace.support.manage',
  marketplace_finance_admin: 'marketplace.finance.read',
  marketplace_moderator: 'marketplace.moderation.manage',
  laundry_admin: 'laundry.dashboard.view',
}

export function administratorPortalPermission(role: string): AdministratorPermission | null {
  return role in portalPermissions ? portalPermissions[role as AdministratorRole] : null
}

const salesDashboardFields = [
  'period', 'from', 'to', 'totalOrders', 'pendingOrders', 'totalCustomers', 'newCustomers', 'returningCustomers',
  'totalProducts', 'publishedProducts', 'recentOrders', 'bestSellers', 'worstSellers', 'salesByCategory', 'salesByLocation',
] as const

export function projectDashboardForRole(role: string | null, data: Record<string, unknown>, granted?: ReadonlySet<AdministratorPermission>) {
  if (role === 'super_admin') return data
  const permissions = granted ?? (role && role in defaultAdministratorPermissions ? defaultAdministratorPermissions[role as keyof typeof defaultAdministratorPermissions] : new Set<AdministratorPermission>())
  const fields = new Set<string>(['period', 'from', 'to'])
  if (permissions.has('sales.view') || permissions.has('kits.dashboard.view')) for (const field of salesDashboardFields) fields.add(field)
  if (permissions.has('kits.dashboard.view')) for (const field of ['inventoryUnits', 'lowStockVariants', 'outOfStockVariants', 'paidRevenue', 'paidOrderCount', 'averageOrderValue']) fields.add(field)
  if (permissions.has('finance.view')) for (const field of ['paidRevenue', 'paidOrderCount', 'averageOrderValue', 'paidPayments', 'revenueTrend']) fields.add(field)
  if (permissions.has('inventory.manage_stock')) for (const field of ['inventoryUnits', 'lowStockVariants', 'outOfStockVariants']) fields.add(field)
  return Object.fromEntries([...fields].filter((field) => field in data).map((field) => [field, data[field]]))
}
