import { bigint, boolean, check, index, integer, jsonb, pgSchema, text, timestamp, uniqueIndex, uuid, varchar, type AnyPgColumn } from 'drizzle-orm/pg-core'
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
  status: varchar('status', { length: 24 }).notNull().default('active'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('marketplace_shops_slug_uq').on(table.slug),
  uniqueIndex('marketplace_shops_seller_account_uq').on(table.sellerAccountId),
  index('marketplace_shops_status_idx').on(table.status),
  index('marketplace_shops_category_idx').on(table.categoryId),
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
  check('marketplace_payments_purpose_ck', sql`${table.purpose} IN ('PRODUCT_PUBLICATION', 'CONTACT_UNLOCK')`),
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