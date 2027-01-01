import { bigint, boolean, check, foreignKey, index, integer, jsonb, pgSchema, text, timestamp, uniqueIndex, uuid, varchar, type AnyPgColumn } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'

const marketplaceSchema = pgSchema('marketplace')
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow()

export const marketplaceCategories = marketplaceSchema.table('marketplace_categories', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 100 }).notNull(),
  slug: varchar('slug', { length: 120 }).notNull(),
  parentId: uuid('parent_id').references((): AnyPgColumn => marketplaceCategories.id, { onDelete: 'set null' }),
  active: boolean('active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  ...{ createdAt: createdAt(), updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow() },
}, (table) => [uniqueIndex('marketplace_categories_slug_uq').on(table.slug), index('marketplace_categories_parent_idx').on(table.parentId, table.sortOrder)])

export const marketplaceSubcategories = marketplaceSchema.table('marketplace_subcategories', {
  id: uuid('id').primaryKey().defaultRandom(),
  categoryId: uuid('category_id').notNull().references(() => marketplaceCategories.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 100 }).notNull(),
  slug: varchar('slug', { length: 120 }).notNull(),
  active: boolean('active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: createdAt(),
}, (table) => [uniqueIndex('marketplace_subcategories_slug_uq').on(table.slug), index('marketplace_subcategories_category_idx').on(table.categoryId, table.sortOrder)])

export const marketplaceCounties = marketplaceSchema.table('marketplace_counties', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: varchar('code', { length: 3 }).notNull(),
  name: varchar('name', { length: 100 }).notNull(),
  active: boolean('active').notNull().default(true),
}, (table) => [uniqueIndex('marketplace_counties_code_uq').on(table.code), uniqueIndex('marketplace_counties_name_uq').on(table.name)])

export const marketplaceSellerAccounts = marketplaceSchema.table('marketplace_seller_accounts', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: varchar('email', { length: 254 }).notNull(),
  passwordHash: varchar('password_hash', { length: 100 }).notNull(),
  status: varchar('status', { length: 20 }).notNull().default('pending'),
  termsAcceptedAt: timestamp('terms_accepted_at', { withTimezone: true }),
  emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex('marketplace_seller_accounts_email_uq').on(table.email), check('marketplace_seller_accounts_status_ck', sql`${table.status} IN ('pending', 'active', 'suspended')`)])

export const marketplaceSellerSessions = marketplaceSchema.table('marketplace_seller_sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  sellerAccountId: uuid('seller_account_id').notNull().references(() => marketplaceSellerAccounts.id, { onDelete: 'cascade' }),
  tokenHash: varchar('token_hash', { length: 64 }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, (table) => [uniqueIndex('marketplace_seller_sessions_token_uq').on(table.tokenHash), index('marketplace_seller_sessions_account_idx').on(table.sellerAccountId, table.expiresAt)])

export const marketplaceSellerVerificationTokens = marketplaceSchema.table('marketplace_seller_verification_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  sellerAccountId: uuid('seller_account_id').notNull().references(() => marketplaceSellerAccounts.id, { onDelete: 'cascade' }),
  tokenHash: varchar('token_hash', { length: 64 }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (table) => [uniqueIndex('marketplace_seller_verification_token_uq').on(table.tokenHash), index('marketplace_seller_verification_account_idx').on(table.sellerAccountId, table.expiresAt)])

export const marketplaceShopRentalApplications = marketplaceSchema.table('marketplace_shop_rental_application', {
  id: uuid('id').primaryKey().defaultRandom(),
  applicationReference: varchar('application_reference', { length: 32 }).notNull(),
  sourceSubmissionId: varchar('source_submission_id', { length: 120 }).notNull(),
  fullName: varchar('full_name', { length: 160 }).notNull(),
  email: varchar('email', { length: 254 }).notNull(),
  phone: varchar('phone', { length: 16 }).notNull(),
  alternativePhone: varchar('alternative_phone', { length: 16 }),
  county: varchar('county', { length: 100 }).notNull(),
  town: varchar('town', { length: 120 }).notNull(),
  businessName: varchar('business_name', { length: 160 }).notNull(),
  businessCategory: varchar('business_category', { length: 120 }).notNull(),
  businessDescription: text('business_description').notNull(),
  hasPhysicalShop: boolean('has_physical_shop').notNull().default(false),
  businessLocation: varchar('business_location', { length: 240 }).notNull(),
  preferredShopName: varchar('preferred_shop_name', { length: 160 }).notNull(),
  preferredSlug: varchar('preferred_slug', { length: 180 }).notNull(),
  businessPhone: varchar('business_phone', { length: 16 }).notNull(),
  businessEmail: varchar('business_email', { length: 254 }).notNull(),
  preferredPlanCode: varchar('preferred_plan_code', { length: 80 }).notNull().default('standard'),
  launchDate: timestamp('launch_date', { withTimezone: true }),
  productCategories: jsonb('product_categories').$type<string[]>().notNull().default([]),
  estimatedProductCount: integer('estimated_product_count').notNull().default(0),
  additionalInformation: text('additional_information'),
  documents: jsonb('documents').$type<Record<string, string>>().notNull().default({}),
  declarations: jsonb('declarations').$type<Record<string, boolean>>().notNull().default({}),
  status: varchar('status', { length: 24 }).notNull().default('pending'),
  adminNotes: text('admin_notes'),
  sellerAccountId: uuid('seller_account_id').references(() => marketplaceSellerAccounts.id, { onDelete: 'set null' }),
  shopId: uuid('shop_id'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('marketplace_shop_rental_application_reference_uq').on(table.applicationReference),
  uniqueIndex('marketplace_shop_rental_application_source_uq').on(table.sourceSubmissionId),
  index('marketplace_shop_rental_application_status_idx').on(table.status, table.createdAt),
  index('marketplace_shop_rental_application_email_idx').on(table.email),
  check('marketplace_shop_rental_application_status_ck', sql`${table.status} IN ('draft', 'submitted', 'under_review', 'additional_info_required', 'approved', 'rejected', 'withdrawn')`),
])

export const marketplaceShopRentalApplicationHistory = marketplaceSchema.table('marketplace_shop_rental_application_history', {
  id: uuid('id').primaryKey().defaultRandom(),
  applicationId: uuid('application_id').notNull().references(() => marketplaceShopRentalApplications.id, { onDelete: 'cascade' }),
  adminUserId: uuid('admin_user_id').references(() => marketplaceAdminUsers.id, { onDelete: 'set null' }),
  fromStatus: varchar('from_status', { length: 24 }),
  toStatus: varchar('to_status', { length: 24 }).notNull(),
  note: text('note'),
  createdAt: createdAt(),
}, (table) => [index('marketplace_shop_rental_application_history_idx').on(table.applicationId, table.createdAt)])

export const marketplaceRentalPlans = marketplaceSchema.table('marketplace_rental_plans', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: varchar('code', { length: 80 }).notNull(),
  name: varchar('name', { length: 120 }).notNull(),
  monthlyPriceKes: bigint('monthly_price_kes', { mode: 'number' }).notNull(),
  annualPriceKes: bigint('annual_price_kes', { mode: 'number' }).notNull().default(0),
  listingAllowance: integer('listing_allowance').notNull().default(20),
  imageAllowance: integer('image_allowance').notNull().default(8),
  features: jsonb('features').$type<string[]>().notNull().default([]),
  description: text('description'),
  freePlan: boolean('free_plan').notNull().default(false),
  recommended: boolean('recommended').notNull().default(false),
  gracePeriodDays: integer('grace_period_days').notNull().default(0),
  sortOrder: integer('sort_order').notNull().default(0),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex('marketplace_rental_plans_code_uq').on(table.code), index('marketplace_rental_plans_active_idx').on(table.active)])

export const marketplaceShopCategories = marketplaceSchema.table('marketplace_shop_categories', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 120 }).notNull(),
  slug: varchar('slug', { length: 180 }).notNull(),
  active: boolean('active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('marketplace_shop_categories_slug_uq').on(table.slug),
  index('marketplace_shop_categories_active_idx').on(table.active, table.sortOrder),
])

export const marketplaceShops = marketplaceSchema.table('marketplace_shops', {
  id: uuid('id').primaryKey().defaultRandom(),
  sellerAccountId: uuid('seller_account_id').notNull().references(() => marketplaceSellerAccounts.id, { onDelete: 'restrict' }),
  sellerId: uuid('seller_id').references(() => marketplaceSellers.id, { onDelete: 'set null' }),
  name: varchar('name', { length: 160 }).notNull(),
  slug: varchar('slug', { length: 180 }).notNull(),
  description: text('description'),
  logoUrl: varchar('logo_url', { length: 2048 }),
  coverUrl: varchar('cover_url', { length: 2048 }),
  categoryId: uuid('category_id').references(() => marketplaceShopCategories.id, { onDelete: 'set null' }),
  category: varchar('category', { length: 120 }),
  mpesaTillNumber: varchar('mpesa_till_number', { length: 20 }),
  deliveryLocations: text('delivery_locations').notNull().default('[]'),
  status: varchar('status', { length: 24 }).notNull().default('active'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('marketplace_shops_slug_uq').on(table.slug),
  uniqueIndex('marketplace_shops_seller_account_uq').on(table.sellerAccountId),
  index('marketplace_shops_status_idx').on(table.status),
  index('marketplace_shops_category_idx').on(table.categoryId),
  check('marketplace_shops_mpesa_till_ck', sql`${table.mpesaTillNumber} IS NULL OR ${table.mpesaTillNumber} ~ '^[0-9]{5,20}$'`),
])

export const marketplaceShopSubscriptions = marketplaceSchema.table('marketplace_shop_subscriptions', {
  id: uuid('id').primaryKey().defaultRandom(),
  shopId: uuid('shop_id').notNull().references(() => marketplaceShops.id, { onDelete: 'cascade' }),
  planId: uuid('plan_id').notNull().references(() => marketplaceRentalPlans.id, { onDelete: 'restrict' }),
  status: varchar('status', { length: 24 }).notNull().default('pending'),
  billingCycle: varchar('billing_cycle', { length: 12 }).notNull().default('monthly'),
  billingAmountKes: bigint('billing_amount_kes', { mode: 'number' }).notNull().default(0),
  startsAt: timestamp('starts_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  gracePeriodEndsAt: timestamp('grace_period_ends_at', { withTimezone: true }),
  nextRenewalAt: timestamp('next_renewal_at', { withTimezone: true }),
  autoRenew: boolean('auto_renew').notNull().default(false),
  cancelRenewalAt: timestamp('cancel_renewal_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index('marketplace_shop_subscriptions_shop_status_idx').on(table.shopId, table.status, table.expiresAt)])

export const marketplaceShopSubscriptionPayments = marketplaceSchema.table('marketplace_shop_subscription_payments', {
  id: uuid('id').primaryKey().defaultRandom(),
  paymentReference: varchar('payment_reference', { length: 40 }).notNull(),
  subscriptionId: uuid('subscription_id').notNull().references(() => marketplaceShopSubscriptions.id, { onDelete: 'cascade' }),
  shopId: uuid('shop_id').notNull().references(() => marketplaceShops.id, { onDelete: 'cascade' }),
  sellerAccountId: uuid('seller_account_id').notNull().references(() => marketplaceSellerAccounts.id, { onDelete: 'restrict' }),
  planId: uuid('plan_id').notNull().references(() => marketplaceRentalPlans.id, { onDelete: 'restrict' }),
  billingCycle: varchar('billing_cycle', { length: 12 }).notNull(),
  amountKes: bigint('amount_kes', { mode: 'number' }).notNull(),
  phone: varchar('phone', { length: 16 }),
  transactionCode: varchar('transaction_code', { length: 64 }),
  merchantRequestId: varchar('merchant_request_id', { length: 100 }),
  checkoutRequestId: varchar('checkout_request_id', { length: 100 }),
  status: varchar('status', { length: 24 }).notNull().default('pending'),
  providerDetails: jsonb('provider_details').$type<Record<string, unknown>>().notNull().default({}),
  callbackReceivedAt: timestamp('callback_received_at', { withTimezone: true }),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  failureReason: varchar('failure_reason', { length: 240 }),
  receiptUrl: varchar('receipt_url', { length: 2048 }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('marketplace_shop_subscription_payments_reference_uq').on(table.paymentReference),
  uniqueIndex('marketplace_shop_subscription_payments_checkout_uq').on(table.checkoutRequestId),
  index('marketplace_shop_subscription_payments_status_idx').on(table.status, table.createdAt),
  check('marketplace_shop_subscription_payments_cycle_ck', sql`${table.billingCycle} IN ('monthly', 'annual')`),
  check('marketplace_shop_subscription_payments_status_ck', sql`${table.status} IN ('pending', 'succeeded', 'failed', 'cancelled', 'expired', 'reversed', 'refunded')`),
])

export const marketplaceRentalUnits = marketplaceSchema.table('marketplace_rental_units', {
  id: uuid('id').primaryKey().defaultRandom(),
  unitNumber: varchar('unit_number', { length: 40 }).notNull(),
  name: varchar('name', { length: 160 }).notNull(),
  building: varchar('building', { length: 160 }).notNull(),
  market: varchar('market', { length: 160 }).notNull(),
  countyId: uuid('county_id').references(() => marketplaceCounties.id, { onDelete: 'restrict' }),
  town: varchar('town', { length: 120 }).notNull(),
  exactLocation: varchar('exact_location', { length: 240 }).notNull(),
  floor: varchar('floor', { length: 40 }),
  sizeSqm: integer('size_sqm'),
  categoryId: uuid('category_id').references(() => marketplaceShopCategories.id, { onDelete: 'set null' }),
  monthlyRentKes: bigint('monthly_rent_kes', { mode: 'number' }).notNull(),
  securityDepositKes: bigint('security_deposit_kes', { mode: 'number' }).notNull().default(0),
  description: text('description'),
  facilities: jsonb('facilities').$type<string[]>().notNull().default([]),
  photographs: jsonb('photographs').$type<string[]>().notNull().default([]),
  status: varchar('status', { length: 24 }).notNull().default('available'),
  administrativeNotes: text('administrative_notes'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('marketplace_rental_units_number_location_uq').on(table.building, table.market, table.unitNumber),
  index('marketplace_rental_units_status_idx').on(table.status),
  check('marketplace_rental_units_status_ck', sql`${table.status} IN ('available', 'occupied', 'reserved', 'maintenance', 'suspended', 'vacated')`),
])

export const marketplaceRentalAssignments = marketplaceSchema.table('marketplace_rental_assignments', {
  id: uuid('id').primaryKey().defaultRandom(),
  assignmentReference: varchar('assignment_reference', { length: 32 }).notNull(),
  unitId: uuid('unit_id').notNull().references(() => marketplaceRentalUnits.id, { onDelete: 'restrict' }),
  sellerAccountId: uuid('seller_account_id').notNull().references(() => marketplaceSellerAccounts.id, { onDelete: 'restrict' }),
  applicationId: uuid('application_id').references(() => marketplaceShopRentalApplications.id, { onDelete: 'set null' }),
  tenancyStartAt: timestamp('tenancy_start_at', { withTimezone: true }).notNull(),
  billingStartAt: timestamp('billing_start_at', { withTimezone: true }).notNull(),
  rentDueDay: integer('rent_due_day').notNull().default(1),
  agreementDurationMonths: integer('agreement_duration_months').notNull().default(12),
  monthlyRentKes: bigint('monthly_rent_kes', { mode: 'number' }).notNull(),
  securityDepositKes: bigint('security_deposit_kes', { mode: 'number' }).notNull().default(0),
  specialConditions: text('special_conditions'),
  status: varchar('status', { length: 24 }).notNull().default('active'),
  assignedByAdminId: uuid('assigned_by_admin_id').references(() => marketplaceAdminUsers.id, { onDelete: 'set null' }),
  terminatedAt: timestamp('terminated_at', { withTimezone: true }),
  terminationReason: text('termination_reason'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('marketplace_rental_assignments_reference_uq').on(table.assignmentReference),
  uniqueIndex('marketplace_rental_assignments_active_unit_uq').on(table.unitId).where(sql`${table.status} = 'active'`),
  index('marketplace_rental_assignments_seller_idx').on(table.sellerAccountId, table.status),
  check('marketplace_rental_assignments_status_ck', sql`${table.status} IN ('active', 'terminated', 'reassigned', 'expired')`),
])

export const marketplaceRentalTenancies = marketplaceSchema.table('marketplace_rental_tenancies', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenancyReference: varchar('tenancy_reference', { length: 32 }).notNull(),
  assignmentId: uuid('assignment_id').notNull().references(() => marketplaceRentalAssignments.id, { onDelete: 'restrict' }),
  unitId: uuid('unit_id').notNull().references(() => marketplaceRentalUnits.id, { onDelete: 'restrict' }),
  sellerAccountId: uuid('seller_account_id').notNull().references(() => marketplaceSellerAccounts.id, { onDelete: 'restrict' }),
  agreementDocumentUrl: varchar('agreement_document_url', { length: 2048 }),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
  monthlyRentKes: bigint('monthly_rent_kes', { mode: 'number' }).notNull(),
  securityDepositKes: bigint('security_deposit_kes', { mode: 'number' }).notNull().default(0),
  status: varchar('status', { length: 24 }).notNull().default('active'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('marketplace_rental_tenancies_reference_uq').on(table.tenancyReference),
  index('marketplace_rental_tenancies_seller_status_idx').on(table.sellerAccountId, table.status),
  check('marketplace_rental_tenancies_status_ck', sql`${table.status} IN ('draft', 'active', 'expiring', 'expired', 'terminated')`),
])

export const marketplaceRentalInvoices = marketplaceSchema.table('marketplace_rental_invoices', {
  id: uuid('id').primaryKey().defaultRandom(),
  invoiceReference: varchar('invoice_reference', { length: 32 }).notNull(),
  tenancyId: uuid('tenancy_id').notNull().references(() => marketplaceRentalTenancies.id, { onDelete: 'restrict' }),
  unitId: uuid('unit_id').notNull().references(() => marketplaceRentalUnits.id, { onDelete: 'restrict' }),
  sellerAccountId: uuid('seller_account_id').notNull().references(() => marketplaceSellerAccounts.id, { onDelete: 'restrict' }),
  billingPeriod: varchar('billing_period', { length: 7 }).notNull(),
  dueAt: timestamp('due_at', { withTimezone: true }).notNull(),
  amountKes: bigint('amount_kes', { mode: 'number' }).notNull(),
  paidKes: bigint('paid_kes', { mode: 'number' }).notNull().default(0),
  balanceKes: bigint('balance_kes', { mode: 'number' }).notNull(),
  status: varchar('status', { length: 24 }).notNull().default('pending'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('marketplace_rental_invoices_reference_uq').on(table.invoiceReference),
  uniqueIndex('marketplace_rental_invoices_tenancy_period_uq').on(table.tenancyId, table.billingPeriod),
  index('marketplace_rental_invoices_status_due_idx').on(table.status, table.dueAt),
  check('marketplace_rental_invoices_status_ck', sql`${table.status} IN ('pending', 'paid', 'partially_paid', 'overdue', 'reversed', 'cancelled')`),
])

export const marketplaceRentalPayments = marketplaceSchema.table('marketplace_rental_payments', {
  id: uuid('id').primaryKey().defaultRandom(),
  paymentReference: varchar('payment_reference', { length: 40 }).notNull(),
  invoiceId: uuid('invoice_id').notNull().references(() => marketplaceRentalInvoices.id, { onDelete: 'restrict' }),
  tenancyId: uuid('tenancy_id').notNull().references(() => marketplaceRentalTenancies.id, { onDelete: 'restrict' }),
  sellerAccountId: uuid('seller_account_id').notNull().references(() => marketplaceSellerAccounts.id, { onDelete: 'restrict' }),
  amountKes: bigint('amount_kes', { mode: 'number' }).notNull(),
  paymentMethod: varchar('payment_method', { length: 24 }).notNull().default('mpesa'),
  transactionCode: varchar('transaction_code', { length: 64 }),
  merchantRequestId: varchar('merchant_request_id', { length: 100 }),
  checkoutRequestId: varchar('checkout_request_id', { length: 100 }),
  phone: varchar('phone', { length: 16 }),
  status: varchar('status', { length: 24 }).notNull().default('pending'),
  callbackReceivedAt: timestamp('callback_received_at', { withTimezone: true }),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  failureReason: varchar('failure_reason', { length: 240 }),
  receiptUrl: varchar('receipt_url', { length: 2048 }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('marketplace_rental_payments_reference_uq').on(table.paymentReference),
  index('marketplace_rental_payments_status_idx').on(table.status, table.createdAt),
  check('marketplace_rental_payments_status_ck', sql`${table.status} IN ('pending', 'succeeded', 'failed', 'reversed', 'refunded')`),
])

export const marketplaceRentalMaintenance = marketplaceSchema.table('marketplace_rental_maintenance', {
  id: uuid('id').primaryKey().defaultRandom(),
  requestReference: varchar('request_reference', { length: 32 }).notNull(),
  unitId: uuid('unit_id').notNull().references(() => marketplaceRentalUnits.id, { onDelete: 'restrict' }),
  sellerAccountId: uuid('seller_account_id').notNull().references(() => marketplaceSellerAccounts.id, { onDelete: 'restrict' }),
  description: text('description').notNull(),
  photographs: jsonb('photographs').$type<string[]>().notNull().default([]),
  priority: varchar('priority', { length: 24 }).notNull().default('normal'),
  status: varchar('status', { length: 24 }).notNull().default('open'),
  assignedPersonnel: varchar('assigned_personnel', { length: 160 }),
  repairCostKes: bigint('repair_cost_kes', { mode: 'number' }).notNull().default(0),
  resolutionNotes: text('resolution_notes'),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('marketplace_rental_maintenance_reference_uq').on(table.requestReference),
  index('marketplace_rental_maintenance_status_idx').on(table.status, table.priority),
  check('marketplace_rental_maintenance_priority_ck', sql`${table.priority} IN ('low', 'normal', 'high', 'urgent')`),
  check('marketplace_rental_maintenance_status_ck', sql`${table.status} IN ('open', 'assigned', 'in_progress', 'completed', 'rejected')`),
])

export const marketplaceRentalNotifications = marketplaceSchema.table('marketplace_rental_notifications', {
  id: uuid('id').primaryKey().defaultRandom(),
  recipientRole: varchar('recipient_role', { length: 24 }).notNull(),
  recipientAccountId: uuid('recipient_account_id'),
  type: varchar('type', { length: 48 }).notNull(),
  title: varchar('title', { length: 160 }).notNull(),
  body: text('body').notNull(),
  readAt: timestamp('read_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (table) => [index('marketplace_rental_notifications_recipient_idx').on(table.recipientRole, table.recipientAccountId, table.readAt)])

export const marketplaceShopActivationTokens = marketplaceSchema.table('marketplace_shop_activation_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  sellerAccountId: uuid('seller_account_id').notNull().references(() => marketplaceSellerAccounts.id, { onDelete: 'cascade' }),
  applicationId: uuid('application_id').notNull().references(() => marketplaceShopRentalApplications.id, { onDelete: 'cascade' }),
  tokenHash: varchar('token_hash', { length: 64 }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (table) => [uniqueIndex('marketplace_shop_activation_token_uq').on(table.tokenHash), index('marketplace_shop_activation_account_idx').on(table.sellerAccountId, table.expiresAt)])

export const marketplaceSellerPasswordResetTokens = marketplaceSchema.table('marketplace_seller_password_reset_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  sellerAccountId: uuid('seller_account_id').notNull().references(() => marketplaceSellerAccounts.id, { onDelete: 'cascade' }),
  tokenHash: varchar('token_hash', { length: 64 }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (table) => [uniqueIndex('marketplace_seller_password_reset_token_uq').on(table.tokenHash), index('marketplace_seller_password_reset_account_idx').on(table.sellerAccountId, table.expiresAt)])

export const marketplaceSellers = marketplaceSchema.table('marketplace_sellers', {
  id: uuid('id').primaryKey().defaultRandom(),
  accountId: uuid('account_id').references(() => marketplaceSellerAccounts.id, { onDelete: 'set null' }),
  name: varchar('name', { length: 120 }).notNull(),
  phone: varchar('phone', { length: 16 }).notNull(),
  whatsapp: varchar('whatsapp', { length: 16 }),
  email: varchar('email', { length: 254 }),
  countyId: uuid('county_id').notNull().references(() => marketplaceCounties.id, { onDelete: 'restrict' }),
  subcounty: varchar('subcounty', { length: 100 }).notNull(),
  town: varchar('town', { length: 100 }).notNull(),
  area: varchar('area', { length: 120 }),
  createdAt: createdAt(),
}, (table) => [index('marketplace_sellers_account_idx').on(table.accountId), index('marketplace_sellers_county_idx').on(table.countyId), index('marketplace_sellers_subcounty_town_idx').on(table.subcounty, table.town)])

export const marketplaceProducts = marketplaceSchema.table('marketplace_products', {
  id: uuid('id').primaryKey().defaultRandom(),
  reference: varchar('reference', { length: 24 }).notNull(),
  slug: varchar('slug', { length: 180 }).notNull(),
  title: varchar('title', { length: 160 }).notNull(),
  description: text('description').notNull(),
  categoryId: uuid('category_id').notNull().references(() => marketplaceCategories.id, { onDelete: 'restrict' }),
  subcategoryId: uuid('subcategory_id').references(() => marketplaceSubcategories.id, { onDelete: 'set null' }),
  sellerId: uuid('seller_id').notNull().references(() => marketplaceSellers.id, { onDelete: 'restrict' }),
  shopId: uuid('shop_id').references(() => marketplaceShops.id, { onDelete: 'set null' }),
  condition: varchar('condition', { length: 20 }).notNull(),
  specifications: jsonb('specifications').$type<Record<string, string | number | boolean | string[]>>().notNull().default({}),
  priceKes: bigint('price_kes', { mode: 'number' }).notNull(),
  negotiable: boolean('negotiable').notNull().default(false),
  rentalAvailable: boolean('rental_available').notNull().default(false),
  rentalDailyRateKes: bigint('rental_daily_rate_kes', { mode: 'number' }),
  rentalAvailableFrom: timestamp('rental_available_from', { withTimezone: true }),
  rentalAvailableTo: timestamp('rental_available_to', { withTimezone: true }),
  status: varchar('status', { length: 24 }).notNull().default('pending_payment'),
  featured: boolean('featured').notNull().default(false),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('marketplace_products_reference_uq').on(table.reference),
  uniqueIndex('marketplace_products_slug_uq').on(table.slug),
  index('marketplace_products_publication_idx').on(table.status, table.publishedAt),
  index('marketplace_products_category_price_idx').on(table.categoryId, table.priceKes),
  index('marketplace_products_featured_idx').on(table.featured, table.publishedAt),
  index('marketplace_products_created_idx').on(table.createdAt),
  index('marketplace_products_condition_status_idx').on(table.condition, table.status, table.publishedAt),
  check('marketplace_products_price_positive_ck', sql`${table.priceKes} > 0`),
  check('marketplace_products_condition_ck', sql`${table.condition} IN ('new', 'like_new', 'good', 'fair', 'used')`),
  check('marketplace_products_status_ck', sql`${table.status} IN ('pending_payment', 'pending_approval', 'published', 'sold', 'expired', 'suspended', 'removed')`),
])

export const marketplaceProductRentalRequests = marketplaceSchema.table('marketplace_product_rental_requests', {
  id: uuid('id').primaryKey().defaultRandom(),
  reference: varchar('reference', { length: 24 }).notNull(),
  productId: uuid('product_id').notNull().references(() => marketplaceProducts.id, { onDelete: 'cascade' }),
  shopId: uuid('shop_id').notNull().references(() => marketplaceShops.id, { onDelete: 'cascade' }),
  customerName: varchar('customer_name', { length: 160 }).notNull(),
  customerPhone: varchar('customer_phone', { length: 16 }).notNull(),
  customerEmail: varchar('customer_email', { length: 254 }),
  county: varchar('county', { length: 100 }),
  town: varchar('town', { length: 100 }),
  area: varchar('area', { length: 160 }),
  startAt: timestamp('start_at', { withTimezone: true }).notNull(),
  endAt: timestamp('end_at', { withTimezone: true }).notNull(),
  quantity: integer('quantity').notNull().default(1),
  dailyRateKes: bigint('daily_rate_kes', { mode: 'number' }).notNull(),
  estimatedTotalKes: bigint('estimated_total_kes', { mode: 'number' }).notNull(),
  notes: text('notes'),
  status: varchar('status', { length: 24 }).notNull().default('pending'),
  sellerResponse: text('seller_response'),
  acceptedAt: timestamp('accepted_at', { withTimezone: true }),
  declinedAt: timestamp('declined_at', { withTimezone: true }),
  cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('marketplace_product_rental_requests_reference_uq').on(table.reference),
  index('marketplace_product_rental_requests_product_status_idx').on(table.productId, table.status, table.startAt, table.endAt),
  index('marketplace_product_rental_requests_shop_status_idx').on(table.shopId, table.status, table.createdAt),
  check('marketplace_product_rental_requests_quantity_ck', sql`${table.quantity} > 0 AND ${table.quantity} <= 5`),
  check('marketplace_product_rental_requests_status_ck', sql`${table.status} IN ('pending', 'accepted', 'active', 'completed', 'declined', 'cancelled', 'expired')`),
])

export const marketplaceProductImages = marketplaceSchema.table('marketplace_product_images', {
  id: uuid('id').primaryKey().defaultRandom(),
  productId: uuid('product_id').notNull().references(() => marketplaceProducts.id, { onDelete: 'cascade' }),
  storageKey: varchar('storage_key', { length: 512 }).notNull(),
  imageUrl: varchar('image_url', { length: 2048 }).notNull(),
  contentType: varchar('content_type', { length: 50 }).notNull(),
  byteSize: integer('byte_size').notNull(),
  width: integer('width').notNull(),
  height: integer('height').notNull(),
  isPrimary: boolean('is_primary').notNull().default(false),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: createdAt(),
}, (table) => [index('marketplace_product_images_order_idx').on(table.productId, table.isPrimary, table.sortOrder)])

export const marketplacePayments = marketplaceSchema.table('marketplace_payments', {
  id: uuid('id').primaryKey().defaultRandom(),
  applicationId: varchar('application_id', { length: 16 }).$type<'KITZ' | 'MARKETHUB'>().notNull().default('MARKETHUB'),
  paymentReference: varchar('payment_reference', { length: 40 }).notNull(),
  merchantRequestId: varchar('merchant_request_id', { length: 100 }).notNull(),
  checkoutRequestId: varchar('checkout_request_id', { length: 100 }),
  purpose: varchar('purpose', { length: 32 }).notNull(),
  productId: uuid('product_id').references(() => marketplaceProducts.id, { onDelete: 'restrict' }),
  amountKes: bigint('amount_kes', { mode: 'number' }).notNull(),
  phone: varchar('phone', { length: 16 }).notNull(),
  customerEmail: varchar('customer_email', { length: 254 }),
  status: varchar('status', { length: 24 }).notNull().default('initiated'),
  accessTokenHash: varchar('access_token_hash', { length: 64 }),
  providerDetails: jsonb('provider_details').$type<Record<string, unknown> | null>(),
  providerReceipt: varchar('provider_receipt', { length: 32 }),
  stkPushSubmittedAt: timestamp('stk_push_submitted_at', { withTimezone: true }),
  stkPushResponseAt: timestamp('stk_push_response_at', { withTimezone: true }),
  callbackReceivedAt: timestamp('callback_received_at', { withTimezone: true }),
  verificationCompletedAt: timestamp('verification_completed_at', { withTimezone: true }),
  finalizedAt: timestamp('finalized_at', { withTimezone: true }),
  providerResponseCode: varchar('provider_response_code', { length: 48 }),
  providerResponseDescription: varchar('provider_response_description', { length: 240 }),
  failureCategory: varchar('failure_category', { length: 48 }),
  failureReason: varchar('failure_reason', { length: 240 }),
  transactionAt: timestamp('transaction_at', { withTimezone: true }),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  lastReconciliationAt: timestamp('last_reconciliation_at', { withTimezone: true }),
  reconciliationAttempts: integer('reconciliation_attempts').notNull().default(0),
  callbackProcessedAt: timestamp('callback_processed_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('marketplace_payments_reference_uq').on(table.paymentReference),
  uniqueIndex('marketplace_payments_merchant_uq').on(table.merchantRequestId),
  uniqueIndex('marketplace_payments_checkout_uq').on(table.checkoutRequestId),
  index('marketplace_payments_status_created_idx').on(table.status, table.createdAt),
  check('marketplace_payments_purpose_ck', sql`${table.purpose} IN ('PRODUCT_PUBLICATION', 'CONTACT_UNLOCK', 'RENTAL_REQUEST')`),
  check('marketplace_payments_application_id_ck', sql`${table.applicationId} = 'MARKETHUB'`),
  check('marketplace_payments_status_ck', sql`${table.status} IN ('initiated', 'pending', 'processing', 'succeeded', 'failed', 'cancelled', 'expired', 'ambiguous', 'reversed', 'refunded')`),
  check('marketplace_payments_amount_positive_ck', sql`${table.amountKes} > 0`),
])

export const marketplacePaymentCallbacks = marketplaceSchema.table('marketplace_payment_callbacks', {
  id: uuid('id').primaryKey().defaultRandom(),
  paymentId: uuid('payment_id').notNull().references(() => marketplacePayments.id, { onDelete: 'restrict' }),
  payloadHash: varchar('payload_hash', { length: 64 }).notNull(),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  outcome: varchar('outcome', { length: 24 }).notNull().default('received'),
  receivedAt: createdAt(),
  processedAt: timestamp('processed_at', { withTimezone: true }),
}, (table) => [uniqueIndex('marketplace_payment_callbacks_hash_uq').on(table.payloadHash), index('marketplace_payment_callbacks_payment_idx').on(table.paymentId)])

export const marketplaceContactUnlocks = marketplaceSchema.table('marketplace_contact_unlocks', {
  id: uuid('id').primaryKey().defaultRandom(),
  productId: uuid('product_id').notNull().references(() => marketplaceProducts.id, { onDelete: 'restrict' }),
  paymentId: uuid('payment_id').notNull().references(() => marketplacePayments.id, { onDelete: 'restrict' }),
  tokenHash: varchar('token_hash', { length: 64 }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, (table) => [uniqueIndex('marketplace_contact_unlock_payment_uq').on(table.paymentId), uniqueIndex('marketplace_contact_unlock_token_uq').on(table.tokenHash), index('marketplace_contact_unlock_product_idx').on(table.productId, table.expiresAt)])

export const marketplaceProductAccess = marketplaceSchema.table('marketplace_product_access', {
  id: uuid('id').primaryKey().defaultRandom(),
  productId: uuid('product_id').notNull().references(() => marketplaceProducts.id, { onDelete: 'cascade' }),
  tokenHash: varchar('token_hash', { length: 64 }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, (table) => [uniqueIndex('marketplace_product_access_token_uq').on(table.tokenHash), index('marketplace_product_access_product_idx').on(table.productId, table.expiresAt)])

export const marketplaceAdminUsers = marketplaceSchema.table('marketplace_admin_users', {
  id: uuid('id').primaryKey().defaultRandom(),
  kitzAdminId: integer('kitz_admin_id'),
  email: varchar('email', { length: 254 }).notNull(),
  fullName: varchar('full_name', { length: 120 }).notNull().default(''),
  passwordHash: varchar('password_hash', { length: 100 }).notNull(),
  role: varchar('role', { length: 32 }).notNull(),
  active: boolean('active').notNull().default(true),
  emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex('marketplace_admin_users_email_uq').on(table.email), uniqueIndex('marketplace_admin_users_kitz_id_uq').on(table.kitzAdminId)])

export const marketplaceAdminInvitations = marketplaceSchema.table('marketplace_admin_invitations', {
  id: uuid('id').primaryKey().defaultRandom(),
  adminUserId: uuid('admin_user_id').notNull().references(() => marketplaceAdminUsers.id, { onDelete: 'cascade' }),
  tokenHash: varchar('token_hash', { length: 64 }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (table) => [uniqueIndex('marketplace_admin_invitations_token_uq').on(table.tokenHash), index('marketplace_admin_invitations_admin_idx').on(table.adminUserId, table.expiresAt)])

export const marketplaceAdminVerificationTokens = marketplaceSchema.table('marketplace_admin_verification_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  adminUserId: uuid('admin_user_id').notNull().references(() => marketplaceAdminUsers.id, { onDelete: 'cascade' }),
  tokenHash: varchar('token_hash', { length: 64 }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (table) => [uniqueIndex('marketplace_admin_verification_token_uq').on(table.tokenHash), index('marketplace_admin_verification_user_idx').on(table.adminUserId, table.expiresAt)])

export const marketplaceAdminSessions = marketplaceSchema.table('marketplace_admin_sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  adminUserId: uuid('admin_user_id').notNull().references(() => marketplaceAdminUsers.id, { onDelete: 'cascade' }),
  tokenHash: varchar('token_hash', { length: 64 }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, (table) => [uniqueIndex('marketplace_admin_sessions_token_uq').on(table.tokenHash), index('marketplace_admin_sessions_user_idx').on(table.adminUserId, table.expiresAt)])

export const marketplaceAuditLogs = marketplaceSchema.table('marketplace_audit_logs', {
  id: uuid('id').primaryKey().defaultRandom(),
  adminUserId: uuid('admin_user_id').references(() => marketplaceAdminUsers.id, { onDelete: 'set null' }),
  action: varchar('action', { length: 100 }).notNull(),
  resourceType: varchar('resource_type', { length: 80 }).notNull(),
  resourceId: varchar('resource_id', { length: 100 }),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: createdAt(),
}, (table) => [index('marketplace_audit_logs_created_idx').on(table.createdAt), index('marketplace_audit_logs_resource_idx').on(table.resourceType, table.resourceId)])

export const marketplaceSettings = marketplaceSchema.table('marketplace_settings', {
  key: varchar('key', { length: 100 }).primaryKey(),
  value: jsonb('value').$type<unknown>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const marketplaceProductReports = marketplaceSchema.table('marketplace_product_reports', {
  id: uuid('id').primaryKey().defaultRandom(),
  productId: uuid('product_id').notNull().references(() => marketplaceProducts.id, { onDelete: 'restrict' }),
  reason: varchar('reason', { length: 60 }).notNull(),
  details: varchar('details', { length: 1000 }),
  reporterEmail: varchar('reporter_email', { length: 254 }),
  status: varchar('status', { length: 24 }).notNull().default('open'),
  createdAt: createdAt(),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
}, (table) => [index('marketplace_product_reports_status_idx').on(table.status, table.createdAt), index('marketplace_product_reports_product_idx').on(table.productId)])

export const marketplaceProductReviews = marketplaceSchema.table('marketplace_product_reviews', {
  id: uuid('id').primaryKey().defaultRandom(),
  productId: uuid('product_id').notNull().references(() => marketplaceProducts.id, { onDelete: 'cascade' }),
  paymentId: uuid('payment_id').references(() => marketplacePayments.id, { onDelete: 'set null' }),
  customerName: varchar('customer_name', { length: 120 }).notNull(),
  rating: integer('rating').notNull(),
  body: varchar('body', { length: 2000 }).notNull(),
  status: varchar('status', { length: 24 }).notNull().default('published'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('marketplace_product_reviews_product_idx').on(table.productId, table.status, table.createdAt),
  index('marketplace_product_reviews_payment_idx').on(table.paymentId),
  uniqueIndex('marketplace_product_reviews_payment_uq').on(table.productId, table.paymentId),
  check('marketplace_product_reviews_rating_ck', sql`${table.rating} >= 1 AND ${table.rating} <= 5`),
  check('marketplace_product_reviews_status_ck', sql`${table.status} IN ('published', 'hidden', 'removed')`),
])

export const matrixPlatformAccounts = marketplaceSchema.table('matrix_platform_accounts', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: varchar('email', { length: 254 }).notNull(),
  passwordHash: varchar('password_hash', { length: 100 }).notNull(),
  name: varchar('name', { length: 160 }).notNull(),
  phone: varchar('phone', { length: 24 }).notNull(),
  status: varchar('status', { length: 24 }).notNull().default('pending'),
  emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('matrix_platform_accounts_email_uq').on(table.email),
  check('matrix_platform_accounts_status_ck', sql`${table.status} IN ('pending', 'active', 'suspended')`),
])

export const matrixPlatformSessions = marketplaceSchema.table('matrix_platform_sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  accountId: uuid('account_id').notNull().references(() => matrixPlatformAccounts.id, { onDelete: 'cascade' }),
  tokenHash: varchar('token_hash', { length: 64 }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, (table) => [
  uniqueIndex('matrix_platform_sessions_token_uq').on(table.tokenHash),
  index('matrix_platform_sessions_account_idx').on(table.accountId, table.expiresAt),
])

export const matrixPasswordResetTokens = marketplaceSchema.table('matrix_password_reset_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  accountId: uuid('account_id').notNull().references(() => matrixPlatformAccounts.id, { onDelete: 'cascade' }),
  tokenHash: varchar('token_hash', { length: 64 }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (table) => [
  uniqueIndex('matrix_password_reset_token_hash_uq').on(table.tokenHash),
  index('matrix_password_reset_account_idx').on(table.accountId, table.expiresAt),
])

export const matrixLoginAttempts = marketplaceSchema.table('matrix_login_attempts', {
  id: uuid('id').primaryKey().defaultRandom(),
  accountId: uuid('account_id').references(() => matrixPlatformAccounts.id, { onDelete: 'set null' }),
  emailNormalized: varchar('email_normalized', { length: 254 }).notNull(),
  ipHash: varchar('ip_hash', { length: 64 }).notNull(),
  succeeded: boolean('succeeded').notNull(),
  createdAt: createdAt(),
}, (table) => [
  index('matrix_login_attempts_email_idx').on(table.emailNormalized, table.createdAt),
  index('matrix_login_attempts_ip_idx').on(table.ipHash, table.createdAt),
])

export const matrixAccount2fa = marketplaceSchema.table('matrix_account_2fa', {
  id: uuid('id').primaryKey().defaultRandom(),
  accountId: uuid('account_id').notNull().references(() => matrixPlatformAccounts.id, { onDelete: 'cascade' }),
  secretEncrypted: text('secret_encrypted').notNull(),
  enabled: boolean('enabled').notNull().default(false),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  recoveryCodesEncrypted: text('recovery_codes_encrypted'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex('matrix_account_2fa_account_uq').on(table.accountId)])

export const matrixPlatformBusinesses = marketplaceSchema.table('matrix_platform_businesses', {
  id: uuid('id').primaryKey().defaultRandom(),
  publicId: varchar('public_id', { length: 32 }).notNull(),
  name: varchar('name', { length: 160 }).notNull(),
  slug: varchar('slug', { length: 180 }).notNull(),
  businessType: varchar('business_type', { length: 120 }).notNull(),
  ownerAccountId: uuid('owner_account_id').notNull().references(() => matrixPlatformAccounts.id, { onDelete: 'restrict' }),
  phone: varchar('phone', { length: 24 }).notNull(),
  email: varchar('email', { length: 254 }).notNull(),
  country: varchar('country', { length: 100 }).notNull().default('Kenya'),
  county: varchar('county', { length: 100 }).notNull(),
  town: varchar('town', { length: 120 }).notNull(),
  address: varchar('address', { length: 240 }).notNull(),
  status: varchar('status', { length: 24 }).notNull().default('pending'),
  captivePortalBranding: jsonb('captive_portal_branding').$type<Record<string, string>>().notNull().default({}),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('matrix_platform_businesses_public_id_uq').on(table.publicId),
  uniqueIndex('matrix_platform_businesses_slug_uq').on(table.slug),
  uniqueIndex('matrix_platform_businesses_owner_uq').on(table.ownerAccountId),
  index('matrix_platform_businesses_status_idx').on(table.status, table.createdAt),
  check('matrix_platform_businesses_status_ck', sql`${table.status} IN ('pending', 'active', 'suspended', 'rejected')`),
])

export const matrixPlatformMemberships = marketplaceSchema.table('matrix_platform_memberships', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  accountId: uuid('account_id').notNull().references(() => matrixPlatformAccounts.id, { onDelete: 'cascade' }),
  role: varchar('role', { length: 32 }).notNull().default('staff'),
  permissions: jsonb('permissions').$type<string[]>().notNull().default([]),
  status: varchar('status', { length: 24 }).notNull().default('active'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('matrix_platform_memberships_business_account_uq').on(table.businessId, table.accountId),
  index('matrix_platform_memberships_account_idx').on(table.accountId, table.status),
  check('matrix_platform_memberships_role_ck', sql`${table.role} IN ('owner', 'manager', 'cashier', 'technical_staff', 'customer_support', 'staff')`),
])

export const matrixPlatformLocations = marketplaceSchema.table('matrix_platform_locations', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 160 }).notNull(),
  county: varchar('county', { length: 100 }).notNull(),
  town: varchar('town', { length: 120 }).notNull(),
  address: varchar('address', { length: 240 }),
  status: varchar('status', { length: 24 }).notNull().default('active'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index('matrix_platform_locations_business_idx').on(table.businessId, table.status)])

export const matrixPlatformRouters = marketplaceSchema.table('matrix_platform_routers', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  locationId: uuid('location_id').references(() => matrixPlatformLocations.id, { onDelete: 'set null' }),
  name: varchar('name', { length: 160 }).notNull(),
  identity: varchar('identity', { length: 160 }),
  description: text('description'),
  provisioningStatus: varchar('provisioning_status', { length: 24 }).notNull().default('not_started'),
  model: varchar('model', { length: 120 }),
  routerosVersion: varchar('routeros_version', { length: 80 }),
  gatewayIp: varchar('gateway_ip', { length: 45 }),
  managementAddress: varchar('management_address', { length: 240 }),
  connectionMethod: varchar('connection_method', { length: 32 }).notNull().default('agent'),
  credentialsEncrypted: text('credentials_encrypted'),
  status: varchar('status', { length: 24 }).notNull().default('offline'),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  lastError: text('last_error'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index('matrix_platform_routers_business_idx').on(table.businessId, table.status)])

export const matrixRouterProvisioningTokens = marketplaceSchema.table('matrix_router_provisioning_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  routerId: uuid('router_id').notNull().references(() => matrixPlatformRouters.id, { onDelete: 'cascade' }),
  tokenHash: varchar('token_hash', { length: 64 }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  status: varchar('status', { length: 24 }).notNull().default('active'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('matrix_router_provisioning_token_hash_uq').on(table.tokenHash),
  index('matrix_router_provisioning_router_idx').on(table.routerId, table.status, table.expiresAt),
  index('matrix_router_provisioning_business_idx').on(table.businessId, table.status),
])

export const matrixRouterProvisioningAttempts = marketplaceSchema.table('matrix_router_provisioning_attempts', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  routerId: uuid('router_id').notNull().references(() => matrixPlatformRouters.id, { onDelete: 'cascade' }),
  tokenId: uuid('token_id').notNull().references(() => matrixRouterProvisioningTokens.id, { onDelete: 'cascade' }),
  stage: varchar('stage', { length: 32 }).notNull(),
  status: varchar('status', { length: 24 }).notNull(),
  ipAddress: varchar('ip_address', { length: 45 }),
  userAgent: varchar('user_agent', { length: 255 }),
  details: text('details'),
  createdAt: createdAt(),
}, (table) => [index('matrix_router_provision_attempt_router_idx').on(table.routerId, table.createdAt)])

export const matrixRouterConnectionSessions = marketplaceSchema.table('matrix_router_connection_sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  routerId: uuid('router_id').notNull().references(() => matrixPlatformRouters.id, { onDelete: 'cascade' }),
  tokenId: uuid('token_id').notNull().references(() => matrixRouterProvisioningTokens.id, { onDelete: 'cascade' }),
  sessionSecretHash: varchar('session_secret_hash', { length: 64 }).notNull(),
  status: varchar('status', { length: 24 }).notNull().default('pending'),
  ipAddress: varchar('ip_address', { length: 45 }),
  connectedAt: timestamp('connected_at', { withTimezone: true }),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index('matrix_router_connection_router_idx').on(table.routerId, table.status, table.lastSeenAt)])

export const matrixRouterHeartbeats = marketplaceSchema.table('matrix_router_heartbeats', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  routerId: uuid('router_id').notNull().references(() => matrixPlatformRouters.id, { onDelete: 'cascade' }),
  sessionId: uuid('session_id').references(() => matrixRouterConnectionSessions.id, { onDelete: 'cascade' }),
  identity: varchar('identity', { length: 160 }),
  model: varchar('model', { length: 120 }),
  routerosVersion: varchar('routeros_version', { length: 80 }),
  ipAddress: varchar('ip_address', { length: 45 }),
  uptimeSeconds: integer('uptime_seconds'),
  cpuUsage: integer('cpu_usage'),
  memoryUsagePercent: integer('memory_usage_percent'),
  createdAt: createdAt(),
}, (table) => [index('matrix_router_heartbeat_router_idx').on(table.routerId, table.createdAt)])

export const matrixRouterSyncHistory = marketplaceSchema.table('matrix_router_sync_history', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  routerId: uuid('router_id').notNull().references(() => matrixPlatformRouters.id, { onDelete: 'cascade' }),
  syncType: varchar('sync_type', { length: 40 }).notNull(),
  status: varchar('status', { length: 24 }).notNull(),
  details: text('details'),
  createdAt: createdAt(),
}, (table) => [index('matrix_router_sync_router_idx').on(table.routerId, table.createdAt)])

export const matrixPlatformHotspotPackages = marketplaceSchema.table('matrix_platform_hotspot_packages', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  locationId: uuid('location_id').references(() => matrixPlatformLocations.id, { onDelete: 'set null' }),
  routerId: uuid('router_id').references(() => matrixPlatformRouters.id, { onDelete: 'set null' }),
  name: varchar('name', { length: 160 }).notNull(),
  description: text('description'),
  priceKes: bigint('price_kes', { mode: 'number' }).notNull().default(0),
  durationSeconds: integer('duration_seconds').notNull(),
  dataLimitMb: bigint('data_limit_mb', { mode: 'number' }),
  downloadSpeedKbps: integer('download_speed_kbps'),
  uploadSpeedKbps: integer('upload_speed_kbps'),
  deviceLimit: integer('device_limit').notNull().default(1),
  status: varchar('status', { length: 24 }).notNull().default('active'),
  syncStatus: varchar('sync_status', { length: 32 }).notNull().default('pending'),
  syncError: text('sync_error'),
  syncedAt: timestamp('synced_at', { withTimezone: true }),
  routerProfileName: varchar('router_profile_name', { length: 80 }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index('matrix_platform_packages_business_idx').on(table.businessId, table.status), uniqueIndex('matrix_platform_packages_business_id_uq').on(table.businessId, table.id)])

export const matrixPlatformLeads = marketplaceSchema.table('matrix_platform_leads', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 160 }).notNull(),
  phone: varchar('phone', { length: 24 }).notNull(),
  email: varchar('email', { length: 254 }),
  location: varchar('location', { length: 240 }),
  source: varchar('source', { length: 40 }).notNull().default('manual'),
  stage: varchar('stage', { length: 24 }).notNull().default('new'),
  estimatedValueKes: bigint('estimated_value_kes', { mode: 'number' }).notNull().default(0),
  notes: text('notes'),
  assignedAccountId: uuid('assigned_account_id').references(() => matrixPlatformAccounts.id, { onDelete: 'set null' }),
  createdByAccountId: uuid('created_by_account_id').references(() => matrixPlatformAccounts.id, { onDelete: 'set null' }),
  convertedCustomerId: uuid('converted_customer_id').references(() => matrixPlatformCustomers.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('matrix_platform_leads_business_stage_idx').on(table.businessId, table.stage, table.updatedAt),
  index('matrix_platform_leads_business_phone_idx').on(table.businessId, table.phone),
  check('matrix_platform_leads_stage_ck', sql`${table.stage} IN ('new','contacted','qualified','survey','converted','lost')`),
  check('matrix_platform_leads_source_ck', sql`${table.source} IN ('manual','website','referral','campaign','walk_in','import')`),
])

export const matrixPlatformCustomers = marketplaceSchema.table('matrix_platform_customers', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 160 }),
  phone: varchar('phone', { length: 24 }).notNull(),
  status: varchar('status', { length: 24 }).notNull().default('active'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex('matrix_platform_customers_business_phone_uq').on(table.businessId, table.phone), index('matrix_platform_customers_business_idx').on(table.businessId, table.status)])

export const matrixPlatformHotspotSessions = marketplaceSchema.table('matrix_platform_hotspot_sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  routerId: uuid('router_id').notNull().references(() => matrixPlatformRouters.id, { onDelete: 'cascade' }),
  customerId: uuid('customer_id').references(() => matrixPlatformCustomers.id, { onDelete: 'set null' }),
  packageId: uuid('package_id').references(() => matrixPlatformHotspotPackages.id, { onDelete: 'set null' }),
  activationId: uuid('activation_id').references(() => matrixAccessActivations.id, { onDelete: 'set null' }),
  username: varchar('username', { length: 160 }).notNull(),
  ipAddress: varchar('ip_address', { length: 64 }),
  macAddress: varchar('mac_address', { length: 32 }),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  status: varchar('status', { length: 24 }).notNull().default('active'),
  bytesIn: bigint('bytes_in', { mode: 'number' }).notNull().default(0),
  bytesOut: bigint('bytes_out', { mode: 'number' }).notNull().default(0),
  createdAt: createdAt(),
}, (table) => [
  uniqueIndex('matrix_platform_hotspot_sessions_business_id_uq').on(table.businessId, table.id),
  index('matrix_platform_sessions_business_status_idx').on(table.businessId, table.status, table.startedAt),
])

export const matrixRadiusNas = marketplaceSchema.table('matrix_radius_nas', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  routerId: uuid('router_id').notNull().references(() => matrixPlatformRouters.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 160 }).notNull(),
  identifier: varchar('identifier', { length: 255 }).notNull(),
  secretEncrypted: text('secret_encrypted'),
  coaPort: integer('coa_port').notNull().default(3799),
  status: varchar('status', { length: 24 }).notNull().default('active'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('matrix_radius_nas_business_id_uq').on(table.businessId, table.id),
  uniqueIndex('matrix_radius_nas_router_uq').on(table.businessId, table.routerId),
  uniqueIndex('matrix_radius_nas_identifier_uq').on(table.businessId, table.identifier),
  check('matrix_radius_nas_status_ck', sql`${table.status} IN ('active', 'disabled')`),
  check('matrix_radius_nas_coa_port_ck', sql`${table.coaPort} BETWEEN 1 AND 65535`),
])

export const matrixPlatformPppoeAccounts = marketplaceSchema.table('matrix_platform_pppoe_accounts', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  customerId: uuid('customer_id').notNull().references(() => matrixPlatformCustomers.id, { onDelete: 'restrict' }),
  routerId: uuid('router_id').notNull().references(() => matrixPlatformRouters.id, { onDelete: 'restrict' }),
  packageId: uuid('package_id').notNull().references(() => matrixPlatformHotspotPackages.id, { onDelete: 'restrict' }),
  username: varchar('username', { length: 160 }).notNull(),
  passwordEncrypted: text('password_encrypted').notNull(),
  ipAssignment: varchar('ip_assignment', { length: 24 }).notNull().default('pool'),
  staticIp: varchar('static_ip', { length: 45 }),
  status: varchar('status', { length: 24 }).notNull().default('active'),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  suspendedAt: timestamp('suspended_at', { withTimezone: true }),
  suspendedReason: text('suspended_reason'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('matrix_pppoe_business_id_uq').on(table.businessId, table.id),
  uniqueIndex('matrix_pppoe_username_uq').on(table.businessId, table.username),
  index('matrix_pppoe_business_status_idx').on(table.businessId, table.status, table.expiresAt),
  index('matrix_pppoe_customer_idx').on(table.businessId, table.customerId, table.status),
  check('matrix_pppoe_ip_assignment_ck', sql`${table.ipAssignment} IN ('pool', 'static')`),
  check('matrix_pppoe_status_ck', sql`${table.status} IN ('active', 'suspended', 'expired', 'disabled')`),
])

export const matrixRadiusSessions = marketplaceSchema.table('matrix_radius_sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  nasId: uuid('nas_id').notNull(),
  pppoeAccountId: uuid('pppoe_account_id'),
  hotspotSessionId: uuid('hotspot_session_id'),
  acctSessionId: varchar('acct_session_id', { length: 128 }).notNull(),
  username: varchar('username', { length: 160 }).notNull(),
  framedIp: varchar('framed_ip', { length: 45 }),
  callingStationId: varchar('calling_station_id', { length: 64 }),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  status: varchar('status', { length: 24 }).notNull().default('active'),
  bytesIn: bigint('bytes_in', { mode: 'number' }).notNull().default(0),
  bytesOut: bigint('bytes_out', { mode: 'number' }).notNull().default(0),
  packetsIn: bigint('packets_in', { mode: 'number' }).notNull().default(0),
  packetsOut: bigint('packets_out', { mode: 'number' }).notNull().default(0),
  terminationCause: varchar('termination_cause', { length: 80 }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  foreignKey({ name: 'matrix_radius_business_nas_fk', columns: [table.businessId, table.nasId], foreignColumns: [matrixRadiusNas.businessId, matrixRadiusNas.id] }).onDelete('restrict'),
  foreignKey({ name: 'matrix_radius_business_pppoe_fk', columns: [table.businessId, table.pppoeAccountId], foreignColumns: [matrixPlatformPppoeAccounts.businessId, matrixPlatformPppoeAccounts.id] }).onDelete('set null'),
  foreignKey({ name: 'matrix_radius_business_hotspot_fk', columns: [table.businessId, table.hotspotSessionId], foreignColumns: [matrixPlatformHotspotSessions.businessId, matrixPlatformHotspotSessions.id] }).onDelete('set null'),
  uniqueIndex('matrix_radius_session_uq').on(table.businessId, table.nasId, table.acctSessionId),
  index('matrix_radius_sessions_active_idx').on(table.businessId, table.status, table.startedAt),
  check('matrix_radius_status_ck', sql`${table.status} IN ('active', 'stopped', 'expired', 'rejected')`),
])

export const matrixRadcheck = marketplaceSchema.table('radcheck', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  username: varchar('username', { length: 64 }).notNull(),
  attribute: varchar('attribute', { length: 64 }).notNull(),
  op: varchar('op', { length: 2 }).notNull().default(':='),
  value: varchar('value', { length: 253 }).notNull(),
  createdAt: createdAt(),
}, (table) => [index('radcheck_business_username_idx').on(table.businessId, table.username)])

export const matrixRadreply = marketplaceSchema.table('radreply', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  username: varchar('username', { length: 64 }).notNull(),
  attribute: varchar('attribute', { length: 64 }).notNull(),
  op: varchar('op', { length: 2 }).notNull().default(':='),
  value: varchar('value', { length: 253 }).notNull(),
  createdAt: createdAt(),
}, (table) => [index('radreply_business_username_idx').on(table.businessId, table.username)])

export const matrixRadusergroup = marketplaceSchema.table('radusergroup', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  username: varchar('username', { length: 64 }).notNull(),
  groupname: varchar('groupname', { length: 64 }).notNull(),
  priority: integer('priority').notNull().default(1),
}, (table) => [index('radusergroup_business_username_idx').on(table.businessId, table.username, table.priority)])

export const matrixPppoeEvents = marketplaceSchema.table('matrix_pppoe_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  accountId: uuid('account_id').notNull(),
  actorAccountId: uuid('actor_account_id').references(() => matrixPlatformAccounts.id, { onDelete: 'set null' }),
  eventType: varchar('event_type', { length: 40 }).notNull(),
  previousStatus: varchar('previous_status', { length: 24 }),
  nextStatus: varchar('next_status', { length: 24 }),
  details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: createdAt(),
}, (table) => [
  foreignKey({ name: 'matrix_pppoe_event_account_fk', columns: [table.businessId, table.accountId], foreignColumns: [matrixPlatformPppoeAccounts.businessId, matrixPlatformPppoeAccounts.id] }).onDelete('cascade'),
  index('matrix_pppoe_events_account_idx').on(table.businessId, table.accountId, table.createdAt),
])

export const matrixPlatformVoucherBatches = marketplaceSchema.table('matrix_platform_voucher_batches', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'restrict' }),
  packageId: uuid('package_id').notNull(),
  createdBy: uuid('created_by').references(() => matrixPlatformAccounts.id, { onDelete: 'set null' }),
  batchReference: varchar('batch_reference', { length: 48 }).notNull(),
  quantity: integer('quantity').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (table) => [
  uniqueIndex('matrix_platform_voucher_batches_business_id_uq').on(table.businessId, table.id),
  uniqueIndex('matrix_platform_voucher_batches_reference_uq').on(table.businessId, table.batchReference),
  foreignKey({ name: 'matrix_platform_voucher_batches_package_fk', columns: [table.businessId, table.packageId], foreignColumns: [matrixPlatformHotspotPackages.businessId, matrixPlatformHotspotPackages.id] }).onDelete('restrict'),
  index('matrix_platform_voucher_batches_business_idx').on(table.businessId, table.createdAt),
  check('matrix_platform_voucher_batches_quantity_ck', sql`${table.quantity} BETWEEN 1 AND 500`),
])

export const matrixPlatformVouchers = marketplaceSchema.table('matrix_platform_vouchers', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  packageId: uuid('package_id').notNull().references(() => matrixPlatformHotspotPackages.id, { onDelete: 'restrict' }),
  batchId: uuid('batch_id'),
  codeHash: varchar('code_hash', { length: 64 }).notNull(),
  codeHint: varchar('code_hint', { length: 12 }).notNull(),
  status: varchar('status', { length: 24 }).notNull().default('unused'),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  redeemedAt: timestamp('redeemed_at', { withTimezone: true }),
  redeemedByDeviceId: uuid('redeemed_by_device_id').references(() => matrixCustomerDevices.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('matrix_platform_vouchers_code_uq').on(table.codeHash),
  index('matrix_platform_vouchers_business_status_idx').on(table.businessId, table.status),
  foreignKey({ name: 'matrix_platform_vouchers_business_batch_fk', columns: [table.businessId, table.batchId], foreignColumns: [matrixPlatformVoucherBatches.businessId, matrixPlatformVoucherBatches.id] }).onDelete('restrict'),
  index('matrix_platform_vouchers_batch_idx').on(table.businessId, table.batchId, table.createdAt),
])

export const matrixPlatformPayments = marketplaceSchema.table('matrix_platform_payments', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  purpose: varchar('purpose', { length: 24 }).notNull(),
  packageId: uuid('package_id').references(() => matrixPlatformHotspotPackages.id, { onDelete: 'set null' }),
  customerId: uuid('customer_id').references(() => matrixPlatformCustomers.id, { onDelete: 'set null' }),
  phone: varchar('phone', { length: 24 }).notNull(),
  amountKes: bigint('amount_kes', { mode: 'number' }).notNull(),
  paymentConfigId: uuid('payment_config_id'),
  checkoutRequestId: varchar('checkout_request_id', { length: 160 }),
  merchantRequestId: varchar('merchant_request_id', { length: 160 }),
  receiptNumber: varchar('receipt_number', { length: 80 }),
  status: varchar('status', { length: 24 }).notNull().default('pending'),
  callbackPayload: jsonb('callback_payload').$type<Record<string, unknown>>(),
  provisioningStatus: varchar('provisioning_status', { length: 32 }).notNull().default('not_required'),
  provisioningError: text('provisioning_error'),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('matrix_platform_payments_business_idx').on(table.businessId, table.purpose, table.status, table.createdAt),
  index('matrix_platform_payments_config_idx').on(table.paymentConfigId, table.createdAt),
  foreignKey({ name: 'matrix_platform_payments_business_config_fk', columns: [table.businessId, table.paymentConfigId], foreignColumns: [matrixPlatformPaymentConfigs.businessId, matrixPlatformPaymentConfigs.id] }).onDelete('restrict'),
  uniqueIndex('matrix_platform_payments_receipt_uq').on(table.receiptNumber),
  check('matrix_platform_payments_purpose_ck', sql`${table.purpose} IN ('hotspot', 'subscription')`),
])

export const matrixPlatformPaymentConfigs = marketplaceSchema.table('matrix_platform_payment_configs', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  version: integer('version').notNull(),
  environment: varchar('environment', { length: 16 }).notNull(),
  shortcode: varchar('shortcode', { length: 20 }).notNull(),
  tillNumber: varchar('till_number', { length: 20 }),
  transactionType: varchar('transaction_type', { length: 40 }).notNull(),
  credentialsCiphertext: text('credentials_ciphertext').notNull(),
  active: boolean('active').notNull().default(true),
  createdBy: uuid('created_by').references(() => matrixPlatformAccounts.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('matrix_platform_payment_configs_business_version_uq').on(table.businessId, table.version),
  uniqueIndex('matrix_platform_payment_configs_business_id_uq').on(table.businessId, table.id),
  uniqueIndex('matrix_platform_payment_configs_active_business_uq').on(table.businessId).where(sql`${table.active}`),
  index('matrix_platform_payment_configs_business_idx').on(table.businessId, table.active, table.version),
  check('matrix_platform_payment_configs_version_ck', sql`${table.version} > 0`),
  check('matrix_platform_payment_configs_environment_ck', sql`${table.environment} IN ('sandbox', 'production')`),
  check('matrix_platform_payment_configs_transaction_ck', sql`${table.transactionType} IN ('CustomerPayBillOnline', 'CustomerBuyGoodsOnline')`),
])

export const matrixPlatformSubscriptionPlans = marketplaceSchema.table('matrix_platform_subscription_plans', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: varchar('code', { length: 80 }).notNull(),
  name: varchar('name', { length: 120 }).notNull(),
  monthlyPriceKes: bigint('monthly_price_kes', { mode: 'number' }).notNull(),
  routerLimit: integer('router_limit').notNull(),
  features: jsonb('features').$type<string[]>().notNull().default([]),
  active: boolean('active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex('matrix_platform_subscription_plans_code_uq').on(table.code)])

export const matrixPlatformSubscriptions = marketplaceSchema.table('matrix_platform_subscriptions', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  planId: uuid('plan_id').notNull().references(() => matrixPlatformSubscriptionPlans.id, { onDelete: 'restrict' }),
  status: varchar('status', { length: 24 }).notNull().default('trial'),
  startsAt: timestamp('starts_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  gracePeriodEndsAt: timestamp('grace_period_ends_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index('matrix_platform_subscriptions_business_status_idx').on(table.businessId, table.status, table.expiresAt)])

export const matrixPlatformNotifications = marketplaceSchema.table('matrix_platform_notifications', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  recipientAccountId: uuid('recipient_account_id').references(() => matrixPlatformAccounts.id, { onDelete: 'cascade' }),
  type: varchar('type', { length: 80 }).notNull(),
  title: varchar('title', { length: 160 }).notNull(),
  body: text('body').notNull(),
  readAt: timestamp('read_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (table) => [index('matrix_platform_notifications_recipient_idx').on(table.recipientAccountId, table.readAt, table.createdAt)])

export const matrixPlatformAuditLogs = marketplaceSchema.table('matrix_platform_audit_logs', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  actorAccountId: uuid('actor_account_id').references(() => matrixPlatformAccounts.id, { onDelete: 'set null' }),
  action: varchar('action', { length: 120 }).notNull(),
  resourceType: varchar('resource_type', { length: 120 }).notNull(),
  resourceId: uuid('resource_id'),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: createdAt(),
}, (table) => [index('matrix_platform_audit_business_idx').on(table.businessId, table.createdAt)])

export const matrixPlatformSupportTickets = marketplaceSchema.table('matrix_platform_support_tickets', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  createdByAccountId: uuid('created_by_account_id').notNull().references(() => matrixPlatformAccounts.id, { onDelete: 'restrict' }),
  category: varchar('category', { length: 32 }).notNull(),
  subject: varchar('subject', { length: 180 }).notNull(),
  status: varchar('status', { length: 24 }).notNull().default('open'),
  priority: varchar('priority', { length: 16 }).notNull().default('normal'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
}, (table) => [
  uniqueIndex('matrix_platform_support_ticket_business_id_uq').on(table.businessId, table.id),
  index('matrix_platform_support_ticket_business_idx').on(table.businessId, table.status, table.updatedAt),
  index('matrix_platform_support_ticket_creator_idx').on(table.createdByAccountId, table.createdAt),
  check('matrix_platform_support_ticket_category_ck', sql`${table.category} IN ('billing', 'network', 'account', 'feedback', 'other')`),
  check('matrix_platform_support_ticket_status_ck', sql`${table.status} IN ('open', 'in_progress', 'resolved', 'closed')`),
  check('matrix_platform_support_ticket_priority_ck', sql`${table.priority} IN ('low', 'normal', 'high', 'urgent')`),
])

export const matrixPlatformSupportComments = marketplaceSchema.table('matrix_platform_support_comments', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  ticketId: uuid('ticket_id').notNull(),
  authorAccountId: uuid('author_account_id').notNull().references(() => matrixPlatformAccounts.id, { onDelete: 'restrict' }),
  body: text('body').notNull(),
  createdAt: createdAt(),
}, (table) => [
  foreignKey({ name: 'matrix_platform_support_comment_ticket_fk', columns: [table.businessId, table.ticketId], foreignColumns: [matrixPlatformSupportTickets.businessId, matrixPlatformSupportTickets.id] }).onDelete('cascade'),
  check('matrix_platform_support_comment_body_ck', sql`char_length(${table.body}) BETWEEN 1 AND 5000`),
  index('matrix_platform_support_comment_ticket_idx').on(table.businessId, table.ticketId, table.createdAt),
])

export const matrixPlatformReferralCodes = marketplaceSchema.table('matrix_platform_referral_codes', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  accountId: uuid('account_id').notNull().references(() => matrixPlatformAccounts.id, { onDelete: 'cascade' }),
  code: varchar('code', { length: 32 }).notNull(),
  rewardKes: bigint('reward_kes', { mode: 'number' }).notNull().default(0),
  status: varchar('status', { length: 24 }).notNull().default('active'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('matrix_platform_referral_codes_business_id_uq').on(table.businessId, table.id),
  uniqueIndex('matrix_platform_referral_codes_code_uq').on(table.code),
  index('matrix_platform_referral_codes_business_idx').on(table.businessId, table.status, table.createdAt),
  check('matrix_platform_referral_codes_reward_ck', sql`${table.rewardKes} >= 0`),
  check('matrix_platform_referral_codes_status_ck', sql`${table.status} IN ('active', 'disabled')`),
])

export const matrixPlatformReferrals = marketplaceSchema.table('matrix_platform_referrals', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  referralCodeId: uuid('referral_code_id').notNull(),
  referredAccountId: uuid('referred_account_id').notNull().references(() => matrixPlatformAccounts.id, { onDelete: 'cascade' }),
  status: varchar('status', { length: 24 }).notNull().default('pending'),
  qualifyingEvent: varchar('qualifying_event', { length: 80 }),
  rewardedAt: timestamp('rewarded_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('matrix_platform_referrals_business_id_uq').on(table.businessId, table.id),
  foreignKey({ name: 'matrix_platform_referrals_business_code_fk', columns: [table.businessId, table.referralCodeId], foreignColumns: [matrixPlatformReferralCodes.businessId, matrixPlatformReferralCodes.id] }).onDelete('restrict'),
  uniqueIndex('matrix_platform_referrals_account_uq').on(table.referredAccountId),
  index('matrix_platform_referrals_business_status_idx').on(table.businessId, table.status, table.createdAt),
  check('matrix_platform_referrals_status_ck', sql`${table.status} IN ('pending', 'qualified', 'rewarded', 'cancelled')`),
])

export const matrixPlatformReferralRewards = marketplaceSchema.table('matrix_platform_referral_rewards', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  referralId: uuid('referral_id').notNull(),
  accountId: uuid('account_id').notNull().references(() => matrixPlatformAccounts.id, { onDelete: 'cascade' }),
  amountKes: bigint('amount_kes', { mode: 'number' }).notNull(),
  status: varchar('status', { length: 24 }).notNull().default('pending'),
  idempotencyKey: varchar('idempotency_key', { length: 160 }).notNull(),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  paidAt: timestamp('paid_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (table) => [
  foreignKey({ name: 'matrix_platform_referral_rewards_business_referral_fk', columns: [table.businessId, table.referralId], foreignColumns: [matrixPlatformReferrals.businessId, matrixPlatformReferrals.id] }).onDelete('restrict'),
  uniqueIndex('matrix_platform_referral_rewards_idempotency_uq').on(table.businessId, table.idempotencyKey),
  index('matrix_platform_referral_rewards_business_status_idx').on(table.businessId, table.status, table.createdAt),
  check('matrix_platform_referral_rewards_amount_ck', sql`${table.amountKes} > 0`),
  check('matrix_platform_referral_rewards_status_ck', sql`${table.status} IN ('pending', 'approved', 'paid', 'cancelled')`),
])

export const matrixPlatformExpenses = marketplaceSchema.table('matrix_platform_expenses', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  category: varchar('category', { length: 64 }).notNull(),
  description: varchar('description', { length: 240 }).notNull(),
  amountKes: bigint('amount_kes', { mode: 'number' }).notNull(),
  incurredAt: timestamp('incurred_at', { withTimezone: true }).notNull().defaultNow(),
  receiptReference: varchar('receipt_reference', { length: 120 }),
  createdByAccountId: uuid('created_by_account_id').references(() => matrixPlatformAccounts.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('matrix_platform_expenses_business_date_idx').on(table.businessId, table.incurredAt),
  check('matrix_platform_expenses_amount_ck', sql`${table.amountKes} > 0`),
])

export const matrixPlatformMessages = marketplaceSchema.table('matrix_platform_messages', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  channel: varchar('channel', { length: 24 }).notNull(),
  recipient: varchar('recipient', { length: 254 }).notNull(),
  message: text('message').notNull(),
  status: varchar('status', { length: 24 }).notNull().default('queued'),
  providerReference: varchar('provider_reference', { length: 180 }),
  errorCode: varchar('error_code', { length: 64 }),
  attempts: integer('attempts').notNull().default(0),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  createdByAccountId: uuid('created_by_account_id').references(() => matrixPlatformAccounts.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('matrix_platform_messages_business_status_idx').on(table.businessId, table.status, table.createdAt),
  check('matrix_platform_messages_channel_ck', sql`${table.channel} IN ('sms','email','whatsapp')`),
  check('matrix_platform_messages_status_ck', sql`${table.status} IN ('queued','sending','sent','failed','uncertain')`),
])

export const matrixPlatformInvoices = marketplaceSchema.table('matrix_platform_invoices', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'restrict' }),
  paymentId: uuid('payment_id').notNull(),
  customerId: uuid('customer_id').references(() => matrixPlatformCustomers.id, { onDelete: 'set null' }),
  invoiceReference: varchar('invoice_reference', { length: 48 }).notNull(),
  customerPhone: varchar('customer_phone', { length: 24 }).notNull(),
  currency: varchar('currency', { length: 3 }).notNull().default('KES'),
  subtotalKes: bigint('subtotal_kes', { mode: 'number' }).notNull(),
  taxKes: bigint('tax_kes', { mode: 'number' }).notNull().default(0),
  totalKes: bigint('total_kes', { mode: 'number' }).notNull(),
  status: varchar('status', { length: 16 }).notNull().default('paid'),
  snapshot: jsonb('snapshot').$type<Record<string, unknown>>().notNull().default({}),
  issuedAt: timestamp('issued_at', { withTimezone: true }).notNull().defaultNow(),
  paidAt: timestamp('paid_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, (table) => [
  uniqueIndex('matrix_platform_invoices_payment_uq').on(table.paymentId),
  uniqueIndex('matrix_platform_invoices_business_reference_uq').on(table.businessId, table.invoiceReference),
  uniqueIndex('matrix_platform_invoices_business_id_uq').on(table.businessId, table.id),
  foreignKey({ name: 'matrix_platform_invoices_business_payment_fk', columns: [table.businessId, table.paymentId], foreignColumns: [matrixPlatformPayments.businessId, matrixPlatformPayments.id] }).onDelete('restrict'),
  index('matrix_platform_invoices_business_date_idx').on(table.businessId, table.issuedAt),
  check('matrix_platform_invoices_currency_ck', sql`${table.currency} = 'KES'`),
  check('matrix_platform_invoices_amount_ck', sql`${table.subtotalKes} >= 0 AND ${table.taxKes} >= 0 AND ${table.totalKes} = ${table.subtotalKes} + ${table.taxKes}`),
  check('matrix_platform_invoices_status_ck', sql`${table.status} IN ('paid', 'issued', 'void')`),
])

export const matrixPlatformLedgerEntries = marketplaceSchema.table('matrix_platform_ledger_entries', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'restrict' }),
  invoiceId: uuid('invoice_id').notNull(),
  paymentId: uuid('payment_id').notNull(),
  entryType: varchar('entry_type', { length: 24 }).notNull(),
  amountKes: bigint('amount_kes', { mode: 'number' }).notNull(),
  currency: varchar('currency', { length: 3 }).notNull().default('KES'),
  idempotencyKey: varchar('idempotency_key', { length: 160 }).notNull(),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: createdAt(),
}, (table) => [
  foreignKey({ name: 'matrix_platform_ledger_entries_business_invoice_fk', columns: [table.businessId, table.invoiceId], foreignColumns: [matrixPlatformInvoices.businessId, matrixPlatformInvoices.id] }).onDelete('restrict'),
  foreignKey({ name: 'matrix_platform_ledger_entries_business_payment_fk', columns: [table.businessId, table.paymentId], foreignColumns: [matrixPlatformPayments.businessId, matrixPlatformPayments.id] }).onDelete('restrict'),
  uniqueIndex('matrix_platform_ledger_entries_business_idempotency_uq').on(table.businessId, table.idempotencyKey),
  index('matrix_platform_ledger_entries_business_date_idx').on(table.businessId, table.createdAt),
  check('matrix_platform_ledger_entries_type_ck', sql`${table.entryType} IN ('internet_payment', 'refund', 'adjustment')`),
  check('matrix_platform_ledger_entries_amount_ck', sql`${table.amountKes} <> 0 AND ${table.currency} = 'KES'`),
])

export const matrixPlatformAdminAssignments = marketplaceSchema.table('matrix_platform_admin_assignments', {
  id: uuid('id').primaryKey().defaultRandom(),
  marketplaceAdminUserId: uuid('marketplace_admin_user_id').notNull().references(() => marketplaceAdminUsers.id, { onDelete: 'cascade' }),
  assignedByAdminUserId: uuid('assigned_by_admin_user_id').references(() => marketplaceAdminUsers.id, { onDelete: 'set null' }),
  status: varchar('status', { length: 24 }).notNull().default('active'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('matrix_platform_admin_assignments_user_uq').on(table.marketplaceAdminUserId),
  check('matrix_platform_admin_assignments_status_ck', sql`${table.status} IN ('active', 'suspended', 'revoked')`),
])

export const matrixRouterAgents = marketplaceSchema.table('matrix_router_agents', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  routerId: uuid('router_id').notNull().references(() => matrixPlatformRouters.id, { onDelete: 'cascade' }),
  agentId: varchar('agent_id', { length: 128 }).notNull(),
  publicKey: text('public_key'),
  tokenHash: varchar('token_hash', { length: 64 }),
  status: varchar('status', { length: 24 }).notNull().default('pending'),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex('matrix_router_agents_agent_uq').on(table.agentId), uniqueIndex('matrix_router_agents_router_uq').on(table.routerId)])

export const matrixRouterCommands = marketplaceSchema.table('matrix_router_commands', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  routerId: uuid('router_id').notNull().references(() => matrixPlatformRouters.id, { onDelete: 'cascade' }),
  agentId: uuid('agent_id').references(() => matrixRouterAgents.id, { onDelete: 'set null' }),
  commandType: varchar('command_type', { length: 80 }).notNull(),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
  status: varchar('status', { length: 24 }).notNull().default('queued'),
  result: jsonb('result').$type<Record<string, unknown>>(),
  error: text('error'),
  queuedAt: timestamp('queued_at', { withTimezone: true }).notNull().defaultNow(),
  startedAt: timestamp('started_at', { withTimezone: true }),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdBy: uuid('created_by').references(() => matrixPlatformAccounts.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index('matrix_router_commands_router_status_idx').on(table.routerId, table.status, table.queuedAt), index('matrix_router_commands_business_status_idx').on(table.businessId, table.status, table.queuedAt)])

export const matrixRouterEvents = marketplaceSchema.table('matrix_router_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  routerId: uuid('router_id').notNull().references(() => matrixPlatformRouters.id, { onDelete: 'cascade' }),
  agentId: uuid('agent_id').references(() => matrixRouterAgents.id, { onDelete: 'set null' }),
  eventType: varchar('event_type', { length: 80 }).notNull(),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
  severity: varchar('severity', { length: 24 }).notNull().default('info'),
  createdAt: createdAt(),
}, (table) => [index('matrix_router_events_router_idx').on(table.routerId, table.createdAt)])

export const matrixWorkerJobs = marketplaceSchema.table('matrix_worker_jobs', {
  id: uuid('id').primaryKey().defaultRandom(),
  jobName: varchar('job_name', { length: 80 }).notNull(),
  jobKey: varchar('job_key', { length: 160 }).notNull(),
  status: varchar('status', { length: 24 }).notNull().default('queued'),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
  attempts: integer('attempts').notNull().default(0),
  maximumAttempts: integer('maximum_attempts').notNull().default(5),
  availableAt: timestamp('available_at', { withTimezone: true }).notNull().defaultNow(),
  startedAt: timestamp('started_at', { withTimezone: true }),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  failedAt: timestamp('failed_at', { withTimezone: true }),
  lastError: text('last_error'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex('matrix_worker_jobs_name_key_uq').on(table.jobName, table.jobKey), index('matrix_worker_jobs_ready_idx').on(table.status, table.availableAt)])

export const matrixWorkerLocks = marketplaceSchema.table('matrix_worker_locks', {
  lockName: varchar('lock_name', { length: 120 }).primaryKey(),
  ownerId: varchar('owner_id', { length: 160 }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const matrixCaptivePortals = marketplaceSchema.table('matrix_captive_portals', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  enabled: boolean('enabled').notNull().default(false),
  logoUrl: text('logo_url'),
  backgroundUrl: text('background_url'),
  primaryColor: varchar('primary_color', { length: 20 }).notNull().default('#1769aa'),
  welcomeMessage: text('welcome_message'),
  supportPhone: varchar('support_phone', { length: 24 }),
  supportEmail: varchar('support_email', { length: 254 }),
  externalLoginUrl: text('external_login_url'),
  loginMethod: varchar('login_method', { length: 40 }).notNull().default('hotspot_user'),
  template: varchar('template', { length: 40 }).notNull().default('aurora'),
  readinessStatus: varchar('readiness_status', { length: 40 }).notNull().default('not_configured'),
  lastReadinessAt: timestamp('last_readiness_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex('matrix_captive_portals_business_uq').on(table.businessId)])

export const matrixCustomerDevices = marketplaceSchema.table('matrix_customer_devices', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  customerId: uuid('customer_id').notNull().references(() => matrixPlatformCustomers.id, { onDelete: 'cascade' }),
  macAddress: varchar('mac_address', { length: 32 }),
  ipAddress: varchar('ip_address', { length: 64 }),
  deviceName: varchar('device_name', { length: 160 }),
  firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
  active: boolean('active').notNull().default(false),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index('matrix_customer_devices_business_idx').on(table.businessId, table.active, table.lastSeenAt)])

export const matrixAccessActivations = marketplaceSchema.table('matrix_access_activations', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  routerId: uuid('router_id').notNull().references(() => matrixPlatformRouters.id, { onDelete: 'cascade' }),
  packageId: uuid('package_id').references(() => matrixPlatformHotspotPackages.id, { onDelete: 'set null' }),
  customerId: uuid('customer_id').references(() => matrixPlatformCustomers.id, { onDelete: 'set null' }),
  paymentId: uuid('payment_id').references(() => matrixPlatformPayments.id, { onDelete: 'set null' }),
  voucherId: uuid('voucher_id').references(() => matrixPlatformVouchers.id, { onDelete: 'set null' }),
  deviceId: uuid('device_id').references(() => matrixCustomerDevices.id, { onDelete: 'set null' }),
  username: varchar('username', { length: 160 }).notNull(),
  passwordEncrypted: text('password_encrypted'),
  status: varchar('status', { length: 32 }).notNull().default('pending'),
  activationType: varchar('activation_type', { length: 24 }).notNull(),
  activatedAt: timestamp('activated_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  provisionAttempts: integer('provision_attempts').notNull().default(0),
  lastError: text('last_error'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex('matrix_access_activation_payment_uq').on(table.paymentId), uniqueIndex('matrix_access_activation_voucher_uq').on(table.voucherId), index('matrix_access_activation_business_status_idx').on(table.businessId, table.status, table.expiresAt)])

export const matrixDetectionScans = marketplaceSchema.table('matrix_detection_scans', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  routerId: uuid('router_id').notNull().references(() => matrixPlatformRouters.id, { onDelete: 'cascade' }),
  scanType: varchar('scan_type', { length: 32 }).notNull(),
  status: varchar('status', { length: 24 }).notNull().default('queued'),
  overallStatus: varchar('overall_status', { length: 40 }),
  compatibilityStatus: varchar('compatibility_status', { length: 40 }),
  internetStatus: varchar('internet_status', { length: 40 }),
  hotspotStatus: varchar('hotspot_status', { length: 40 }),
  networkStatus: varchar('network_status', { length: 40 }),
  startedAt: timestamp('started_at', { withTimezone: true }),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  evidence: jsonb('evidence').$type<Record<string, unknown>>().notNull().default({}),
  findings: jsonb('findings').$type<unknown[]>().notNull().default([]),
  recommendations: jsonb('recommendations').$type<unknown[]>().notNull().default([]),
  error: text('error'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index('matrix_detection_scans_router_idx').on(table.routerId, table.createdAt), index('matrix_detection_scans_business_idx').on(table.businessId, table.createdAt)])

export const matrixDetectionFindings = marketplaceSchema.table('matrix_detection_findings', {
  id: uuid('id').primaryKey().defaultRandom(),
  scanId: uuid('scan_id').notNull().references(() => matrixDetectionScans.id, { onDelete: 'cascade' }),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  routerId: uuid('router_id').notNull().references(() => matrixPlatformRouters.id, { onDelete: 'cascade' }),
  detector: varchar('detector', { length: 32 }).notNull(),
  findingCode: varchar('finding_code', { length: 80 }).notNull(),
  severity: varchar('severity', { length: 16 }).notNull().default('warning'),
  title: varchar('title', { length: 160 }).notNull(),
  description: text('description').notNull(),
  affectedComponent: varchar('affected_component', { length: 160 }),
  evidence: jsonb('evidence').$type<Record<string, unknown>>().notNull().default({}),
  recommendedAction: text('recommended_action'),
  manualIntervention: boolean('manual_intervention').notNull().default(false),
  acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
  acknowledgedBy: uuid('acknowledged_by').references(() => matrixPlatformAccounts.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (table) => [index('matrix_detection_findings_router_idx').on(table.routerId, table.severity, table.createdAt)])

export const matrixRouterSnapshots = marketplaceSchema.table('matrix_router_snapshots', {
  id: uuid('id').primaryKey().defaultRandom(),
  routerId: uuid('router_id').notNull().references(() => matrixPlatformRouters.id, { onDelete: 'cascade' }),
  businessId: uuid('business_id').notNull().references(() => matrixPlatformBusinesses.id, { onDelete: 'cascade' }),
  snapshotType: varchar('snapshot_type', { length: 32 }).notNull(),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
  collectedAt: timestamp('collected_at', { withTimezone: true }).notNull().defaultNow(),
  createdAt: createdAt(),
}, (table) => [index('matrix_router_snapshots_router_idx').on(table.routerId, table.snapshotType, table.collectedAt)])

export const marketplaceProductViews = marketplaceSchema.table('marketplace_product_views', {
  id: uuid('id').primaryKey().defaultRandom(),
  productId: uuid('product_id').notNull().references(() => marketplaceProducts.id, { onDelete: 'cascade' }),
  viewedAt: createdAt(),
}, (table) => [index('marketplace_product_views_product_time_idx').on(table.productId, table.viewedAt)])

export const marketplaceFeaturedProducts = marketplaceSchema.table('marketplace_featured_products', {
  productId: uuid('product_id').primaryKey().references(() => marketplaceProducts.id, { onDelete: 'cascade' }),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
})

export const marketplaceNotifications = marketplaceSchema.table('marketplace_notifications', {
  id: uuid('id').primaryKey().defaultRandom(),
  sellerId: uuid('seller_id').references(() => marketplaceSellers.id, { onDelete: 'set null' }),
  kind: varchar('kind', { length: 50 }).notNull(),
  status: varchar('status', { length: 24 }).notNull().default('pending'),
  providerReference: varchar('provider_reference', { length: 100 }),
  createdAt: createdAt(),
  sentAt: timestamp('sent_at', { withTimezone: true }),
}, (table) => [index('marketplace_notifications_status_idx').on(table.status, table.createdAt)])

export const marketplaceEmailEvents = marketplaceSchema.table('marketplace_email_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  eventKey: varchar('event_key', { length: 180 }).notNull(),
  kind: varchar('kind', { length: 48 }).notNull(),
  recipientEmail: varchar('recipient_email', { length: 254 }).notNull(),
  payload: jsonb('payload').$type<Record<string, string | number | null>>().notNull().default({}),
  status: varchar('status', { length: 16 }).notNull().default('pending'),
  attempts: integer('attempts').notNull().default(0),
  nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
  lockedAt: timestamp('locked_at', { withTimezone: true }),
  providerMessageId: varchar('provider_message_id', { length: 180 }),
  lastErrorCode: varchar('last_error_code', { length: 48 }),
  createdAt: createdAt(),
  sentAt: timestamp('sent_at', { withTimezone: true }),
}, (table) => [
  uniqueIndex('marketplace_email_events_key_uq').on(table.eventKey),
  index('marketplace_email_events_delivery_idx').on(table.status, table.nextAttemptAt, table.createdAt),
  check('marketplace_email_events_status_ck', sql`${table.status} IN ('pending', 'sending', 'sent', 'failed', 'uncertain')`),
  check('marketplace_email_events_attempts_ck', sql`${table.attempts} >= 0`),
])