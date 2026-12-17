import { and, asc, count, desc, eq, gte, gt, ilike, inArray, isNull, lte, lt, or, sql } from 'drizzle-orm'
import { Router } from 'express'
import { z } from 'zod'
import { createSecurityRateLimiter } from '../../security/distributed-rate-limit.js'
import { database } from '../../database/connection.js'
import { marketplaceAdminUsers, marketplaceCategories, marketplaceCounties, marketplaceProductImages, marketplaceProductReports, marketplaceProductViews, marketplaceProducts, marketplaceSellers, marketplaceSettings, marketplaceShopCategories, marketplaceShops, marketplaceSubcategories } from '../../database/schema.js'
import { parseMarketplaceFeeRanges, resolveFeeForPrice } from './security.js'
import { parseMarketplaceSocialLinks } from './social-links.js'
import { enqueueMarketplaceEmail } from '../email/outbox.js'
import { downloadMarketplaceShareImage, marketplaceImageDeliveryUrl } from './images.js'

export const marketplaceRouter = Router()
const productViewLimiter = createSecurityRateLimiter('marketplace.product-view', { windowMs: 60_000, limit: 30 })
const productReportLimiter = createSecurityRateLimiter('marketplace.product-report', { windowMs: 60 * 60_000, limit: 5 })
const productShareImageLimiter = createSecurityRateLimiter('marketplace.product-share-image', { windowMs: 60_000, limit: 12 })
const productSearchLimiter = createSecurityRateLimiter('marketplace.product-search', { windowMs: 60_000, limit: 30 })

marketplaceRouter.get('/settings/footer-social-links', async (_request, response, next) => {
  if (!database) {
    response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Marketplace settings are temporarily unavailable.' } })
    return
  }
  try {
    const [setting] = await database.select({ value: marketplaceSettings.value }).from(marketplaceSettings).where(eq(marketplaceSettings.key, 'footer_social_links')).limit(1)
    const result = parseMarketplaceSocialLinks(setting?.value ?? {})
    response.setHeader('Cache-Control', 'public, max-age=300')
    response.json({ data: result.success ? result.data : { facebookUrl: null, instagramUrl: null, tiktokUrl: null, xUrl: null, youtubeUrl: null, telegramUrl: null, whatsappPhone: null, whatsappUrl: null, contactEmail: null, contactPhone: null } })
  } catch (error) {
    next(error)
  }
})

const listingQuery = z.object({
  q: z.string().trim().max(120).optional(),
  category: z.string().trim().max(120).optional(),
  shop: z.string().trim().lowercase().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(180).optional(),
  subcategory: z.string().trim().max(120).optional(),
  county: z.string().trim().max(100).optional(),
  subcounty: z.string().trim().max(100).optional(),
  town: z.string().trim().max(100).optional(),
  condition: z.enum(['new', 'like_new', 'good', 'fair', 'used']).optional(),
  minPrice: z.coerce.number().int().min(0).optional(),
  maxPrice: z.coerce.number().int().min(0).optional(),
  publishedAfter: z.coerce.date().optional(),
  publishedBefore: z.coerce.date().optional(),
  negotiable: z.enum(['true', 'false']).optional(),
  featured: z.enum(['true', 'false', 'all']).optional(),
  sort: z.enum(['newest', 'oldest', 'price_low', 'price_high', 'updated']).default('newest'),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  limit: z.coerce.number().int().min(1).max(48).default(24),
}).refine((value) => value.minPrice === undefined || value.maxPrice === undefined || value.minPrice <= value.maxPrice, {
  message: 'Minimum price cannot exceed maximum price.',
  path: ['minPrice'],
})

marketplaceRouter.get('/categories', async (_request, response, next) => {
  if (!database) {
    response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Marketplace data is temporarily unavailable.' } })
    return
  }
  try {
    const categories = await database.select({ id: marketplaceCategories.id, name: marketplaceCategories.name, slug: marketplaceCategories.slug })
      .from(marketplaceCategories)
      .where(and(eq(marketplaceCategories.active, true), isNull(marketplaceCategories.parentId)))
      .orderBy(asc(marketplaceCategories.sortOrder), asc(marketplaceCategories.name))
    const subcategories = categories.length
      ? await database.select({ id: marketplaceSubcategories.id, categoryId: marketplaceSubcategories.categoryId, name: marketplaceSubcategories.name, slug: marketplaceSubcategories.slug })
        .from(marketplaceSubcategories)
        .where(and(eq(marketplaceSubcategories.active, true), inArray(marketplaceSubcategories.categoryId, categories.map(({ id }) => id))))
        .orderBy(asc(marketplaceSubcategories.sortOrder), asc(marketplaceSubcategories.name))
      : []
    response.json({ data: categories.map((item) => ({ ...item, subcategories: subcategories.filter((subcategory) => subcategory.categoryId === item.id).map(({ id, name, slug }) => ({ id, name, slug })) })) })
  } catch (error) {
    next(error)
  }
})

marketplaceRouter.get('/products', productSearchLimiter, async (request, response, next) => {
  const parsed = listingQuery.safeParse(request.query)
  if (!parsed.success) {
    response.status(400).json({ error: { code: 'INVALID_QUERY', message: 'Search filters are invalid.', details: parsed.error.issues.map(({ path, message }) => ({ field: path.join('.'), message })) } })
    return
  }
  if (!database) {
    response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Marketplace data is temporarily unavailable.' } })
    return
  }
  const filters = parsed.data
  if (filters.minPrice !== undefined && filters.maxPrice !== undefined && filters.minPrice > filters.maxPrice) {
    response.status(400).json({ error: { code: 'INVALID_QUERY', message: 'Minimum price cannot exceed maximum price.' } })
    return
  }
  try {
    const conditions = [eq(marketplaceProducts.status, 'published'), gt(marketplaceProducts.expiresAt, new Date()), isNull(marketplaceProducts.shopId)]
    if (filters.q) conditions.push(or(ilike(marketplaceProducts.title, `%${filters.q}%`), ilike(marketplaceProducts.description, `%${filters.q}%`))!)
    if (filters.category) conditions.push(eq(marketplaceCategories.slug, filters.category))
    if (filters.shop) conditions.push(eq(marketplaceShops.slug, filters.shop))
    if (filters.subcategory) conditions.push(eq(marketplaceSubcategories.slug, filters.subcategory))
    if (filters.county) conditions.push(eq(marketplaceCounties.name, filters.county))
    if (filters.subcounty) conditions.push(eq(marketplaceSellers.subcounty, filters.subcounty))
    if (filters.town) conditions.push(eq(marketplaceSellers.town, filters.town))
    if (filters.condition) conditions.push(eq(marketplaceProducts.condition, filters.condition))
    if (filters.minPrice !== undefined) conditions.push(gte(marketplaceProducts.priceKes, filters.minPrice))
    if (filters.maxPrice !== undefined) conditions.push(lte(marketplaceProducts.priceKes, filters.maxPrice))
    if (filters.publishedAfter) conditions.push(gt(marketplaceProducts.publishedAt, filters.publishedAfter))
    if (filters.publishedBefore) conditions.push(lt(marketplaceProducts.publishedAt, filters.publishedBefore))
    if (filters.negotiable !== undefined) conditions.push(eq(marketplaceProducts.negotiable, filters.negotiable === 'true'))
    if (filters.featured !== undefined && filters.featured !== 'all') conditions.push(eq(marketplaceProducts.featured, filters.featured === 'true'))
    const orderBy = filters.sort === 'oldest' ? asc(marketplaceProducts.publishedAt)
      : filters.sort === 'price_low' ? asc(marketplaceProducts.priceKes)
        : filters.sort === 'price_high' ? desc(marketplaceProducts.priceKes)
          : filters.sort === 'updated' ? desc(marketplaceProducts.updatedAt)
            : desc(marketplaceProducts.publishedAt)
    const where = and(...conditions)
    const offset = (filters.page - 1) * filters.limit
    const [rows, countRows] = await Promise.all([
      database.select({
        id: marketplaceProducts.id,
        reference: marketplaceProducts.reference,
        slug: marketplaceProducts.slug,
        title: marketplaceProducts.title,
        description: marketplaceProducts.description,
        condition: marketplaceProducts.condition,
        priceKes: marketplaceProducts.priceKes,
        negotiable: marketplaceProducts.negotiable,
        featured: marketplaceProducts.featured,
        publishedAt: marketplaceProducts.publishedAt,
        category: marketplaceCategories.name,
        categorySlug: marketplaceCategories.slug,
        subcategory: marketplaceSubcategories.name,
        subcategorySlug: marketplaceSubcategories.slug,
        county: marketplaceCounties.name,
        subcounty: marketplaceSellers.subcounty,
        town: marketplaceSellers.town,
        shopId: marketplaceShops.id,
        shopName: marketplaceShops.name,
        shopSlug: marketplaceShops.slug,
      }).from(marketplaceProducts)
        .innerJoin(marketplaceCategories, eq(marketplaceProducts.categoryId, marketplaceCategories.id))
        .leftJoin(marketplaceSubcategories, eq(marketplaceProducts.subcategoryId, marketplaceSubcategories.id))
        .innerJoin(marketplaceSellers, eq(marketplaceProducts.sellerId, marketplaceSellers.id))
        .innerJoin(marketplaceCounties, eq(marketplaceSellers.countyId, marketplaceCounties.id))
        .leftJoin(marketplaceShops, eq(marketplaceProducts.shopId, marketplaceShops.id))
        .where(where).orderBy(orderBy).limit(filters.limit).offset(offset),
      database.select({ total: count() }).from(marketplaceProducts)
        .innerJoin(marketplaceCategories, eq(marketplaceProducts.categoryId, marketplaceCategories.id))
        .leftJoin(marketplaceSubcategories, eq(marketplaceProducts.subcategoryId, marketplaceSubcategories.id))
        .innerJoin(marketplaceSellers, eq(marketplaceProducts.sellerId, marketplaceSellers.id))
        .innerJoin(marketplaceCounties, eq(marketplaceSellers.countyId, marketplaceCounties.id))
        .leftJoin(marketplaceShops, eq(marketplaceProducts.shopId, marketplaceShops.id))
        .where(where),
    ])
    const images = rows.length
      ? await database.select({ productId: marketplaceProductImages.productId, imageUrl: marketplaceProductImages.imageUrl, isPrimary: marketplaceProductImages.isPrimary, sortOrder: marketplaceProductImages.sortOrder })
        .from(marketplaceProductImages)
        .where(inArray(marketplaceProductImages.productId, rows.map((row) => row.id)))
        .orderBy(desc(marketplaceProductImages.isPrimary), asc(marketplaceProductImages.sortOrder))
      : []
    const primaryImageByProduct = new Map<string, string>()
    for (const image of images) if (!primaryImageByProduct.has(image.productId)) primaryImageByProduct.set(image.productId, marketplaceImageDeliveryUrl(image.imageUrl, 640))
    const total = Number(countRows[0]?.total ?? 0)
    response.json({
      data: rows.map(({ id, ...row }) => ({ ...row, imageUrl: primaryImageByProduct.get(id) ?? null })),
      pagination: { page: filters.page, limit: filters.limit, total, hasMore: offset + rows.length < total },
    })
  } catch (error) {
    next(error)
  }
})

marketplaceRouter.get('/products/:slug', async (request, response, next) => {
  const slug = z.string().min(1).max(180).safeParse(request.params.slug)
  if (!slug.success) {
    response.status(400).json({ error: { code: 'INVALID_LISTING', message: 'The listing reference is invalid.' } })
    return
  }
  if (!database) {
    response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Marketplace data is temporarily unavailable.' } })
    return
  }
  try {
    const [product] = await database.select({
      id: marketplaceProducts.id,
      reference: marketplaceProducts.reference,
      slug: marketplaceProducts.slug,
      title: marketplaceProducts.title,
      description: marketplaceProducts.description,
      condition: marketplaceProducts.condition,
      priceKes: marketplaceProducts.priceKes,
      negotiable: marketplaceProducts.negotiable,
      publishedAt: marketplaceProducts.publishedAt,
      category: marketplaceCategories.name,
      subcategory: marketplaceSubcategories.name,
      county: marketplaceCounties.name,
      subcounty: marketplaceSellers.subcounty,
      town: marketplaceSellers.town,
      shopId: marketplaceShops.id,
      shopName: marketplaceShops.name,
      shopSlug: marketplaceShops.slug,
    }).from(marketplaceProducts)
      .innerJoin(marketplaceCategories, eq(marketplaceProducts.categoryId, marketplaceCategories.id))
      .leftJoin(marketplaceSubcategories, eq(marketplaceProducts.subcategoryId, marketplaceSubcategories.id))
      .innerJoin(marketplaceSellers, eq(marketplaceProducts.sellerId, marketplaceSellers.id))
      .innerJoin(marketplaceCounties, eq(marketplaceSellers.countyId, marketplaceCounties.id))
      .leftJoin(marketplaceShops, eq(marketplaceProducts.shopId, marketplaceShops.id))
      .where(and(eq(marketplaceProducts.slug, slug.data), eq(marketplaceProducts.status, 'published'), gt(marketplaceProducts.expiresAt, new Date()), eq(marketplaceCategories.active, true), isNull(marketplaceProducts.shopId)))
      .limit(1)
    if (!product) {
      response.status(404).json({ error: { code: 'LISTING_NOT_FOUND', message: 'This listing is not available.' } })
      return
    }
    const images = await database.select({ imageUrl: marketplaceProductImages.imageUrl, isPrimary: marketplaceProductImages.isPrimary, sortOrder: marketplaceProductImages.sortOrder })
      .from(marketplaceProductImages)
      .where(eq(marketplaceProductImages.productId, product.id))
      .orderBy(desc(marketplaceProductImages.isPrimary), asc(marketplaceProductImages.sortOrder))
    const [feeSetting] = await database.select({ value: marketplaceSettings.value }).from(marketplaceSettings).where(eq(marketplaceSettings.key, 'marketplace_fee_ranges')).limit(1)
    let contactUnlockFeeKes: number | null
    try { contactUnlockFeeKes = resolveFeeForPrice(product.priceKes, parseMarketplaceFeeRanges(feeSetting?.value).contactUnlock) }
    catch { return response.status(503).json({ error: { code: 'FEE_RANGES_UNAVAILABLE', message: 'Contact unlock fee ranges are unavailable.' } }) }
    const publicProduct = {
      reference: product.reference,
      slug: product.slug,
      title: product.title,
      description: product.description,
      condition: product.condition,
      priceKes: product.priceKes,
      negotiable: product.negotiable,
      publishedAt: product.publishedAt,
      category: product.category,
      subcategory: product.subcategory,
      county: product.county,
      subcounty: product.subcounty,
      town: product.town,
      shop: product.shopId && product.shopName && product.shopSlug ? { id: product.shopId, name: product.shopName, slug: product.shopSlug } : null,
    }
    response.json({ data: { ...publicProduct, contactUnlockFeeKes, images: images.map(({ imageUrl }) => marketplaceImageDeliveryUrl(imageUrl, 1200)) } })
  } catch (error) {
    next(error)
  }
})

marketplaceRouter.get('/products/:slug/images/:imageIndex/share', productShareImageLimiter, async (request, response, next) => {
  const slug = z.string().min(1).max(180).safeParse(request.params.slug)
  const imageIndex = z.coerce.number().int().min(0).max(4).safeParse(request.params.imageIndex)
  if (!slug.success || !imageIndex.success) {
    response.status(400).json({ error: { code: 'INVALID_LISTING_IMAGE', message: 'The listing image is unavailable.' } })
    return
  }
  if (!database) {
    response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Marketplace data is temporarily unavailable.' } })
    return
  }
  try {
    const [product] = await database.select({ id: marketplaceProducts.id }).from(marketplaceProducts)
      .innerJoin(marketplaceCategories, eq(marketplaceProducts.categoryId, marketplaceCategories.id))
      .where(and(eq(marketplaceProducts.slug, slug.data), eq(marketplaceProducts.status, 'published'), gt(marketplaceProducts.expiresAt, new Date()), eq(marketplaceCategories.active, true), isNull(marketplaceProducts.shopId)))
      .limit(1)
    if (!product) {
      response.status(404).json({ error: { code: 'LISTING_NOT_FOUND', message: 'This listing is not available.' } })
      return
    }
    const images = await database.select({ imageUrl: marketplaceProductImages.imageUrl, isPrimary: marketplaceProductImages.isPrimary, sortOrder: marketplaceProductImages.sortOrder })
      .from(marketplaceProductImages)
      .where(eq(marketplaceProductImages.productId, product.id))
      .orderBy(desc(marketplaceProductImages.isPrimary), asc(marketplaceProductImages.sortOrder))
    const selectedImage = images[imageIndex.data]
    const image = selectedImage ? await downloadMarketplaceShareImage(selectedImage.imageUrl) : null
    if (!image) {
      response.status(422).json({ error: { code: 'LISTING_IMAGE_NOT_AVAILABLE', message: 'This listing image cannot be shared right now.' } })
      return
    }
    response.setHeader('Cache-Control', 'public, max-age=900')
    response.setHeader('Content-Type', image.contentType)
    response.setHeader('Content-Length', image.bytes.byteLength)
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.send(image.bytes)
  } catch (error) {
    next(error)
  }
})

const rentalShopProductQuery = z.object({
  q: z.string().trim().max(120).optional(),
  category: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  limit: z.coerce.number().int().min(1).max(48).default(24),
})

marketplaceRouter.get('/rental-shop/products', productSearchLimiter, async (request, response, next) => {
  const parsed = rentalShopProductQuery.safeParse(request.query)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_QUERY', message: 'Rental shop product filters are invalid.' } })
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Rental shop products are temporarily unavailable.' } })
  try {
    const { q, category, page, limit } = parsed.data
    const conditions = [eq(marketplaceProducts.status, 'published'), gt(marketplaceProducts.expiresAt, new Date()), eq(marketplaceShops.status, 'active')]
    if (q) conditions.push(or(ilike(marketplaceProducts.title, `%${q}%`), ilike(marketplaceProducts.description, `%${q}%`), ilike(marketplaceShops.name, `%${q}%`))!)
    if (category) conditions.push(eq(marketplaceCategories.slug, category))
    const where = and(...conditions)
    const offset = (page - 1) * limit
    const [products, totalRows, categoryRows] = await Promise.all([
      database.select({
        id: marketplaceProducts.id,
        reference: marketplaceProducts.reference,
        slug: marketplaceProducts.slug,
        title: marketplaceProducts.title,
        description: marketplaceProducts.description,
        condition: marketplaceProducts.condition,
        priceKes: marketplaceProducts.priceKes,
        negotiable: marketplaceProducts.negotiable,
        featured: marketplaceProducts.featured,
        publishedAt: marketplaceProducts.publishedAt,
        category: marketplaceCategories.name,
        categorySlug: marketplaceCategories.slug,
        county: marketplaceCounties.name,
        town: marketplaceSellers.town,
        shopName: marketplaceShops.name,
        shopSlug: marketplaceShops.slug,
      }).from(marketplaceProducts)
        .innerJoin(marketplaceCategories, eq(marketplaceProducts.categoryId, marketplaceCategories.id))
        .innerJoin(marketplaceSellers, eq(marketplaceProducts.sellerId, marketplaceSellers.id))
        .innerJoin(marketplaceCounties, eq(marketplaceSellers.countyId, marketplaceCounties.id))
        .innerJoin(marketplaceShops, eq(marketplaceProducts.shopId, marketplaceShops.id))
        .where(where).orderBy(desc(marketplaceProducts.publishedAt)).limit(limit).offset(offset),
      database.select({ total: count() }).from(marketplaceProducts)
        .innerJoin(marketplaceCategories, eq(marketplaceProducts.categoryId, marketplaceCategories.id))
        .innerJoin(marketplaceSellers, eq(marketplaceProducts.sellerId, marketplaceSellers.id))
        .innerJoin(marketplaceShops, eq(marketplaceProducts.shopId, marketplaceShops.id))
        .where(where),
      database.selectDistinct({ name: marketplaceCategories.name }).from(marketplaceProducts)
        .innerJoin(marketplaceCategories, eq(marketplaceProducts.categoryId, marketplaceCategories.id))
        .innerJoin(marketplaceShops, eq(marketplaceProducts.shopId, marketplaceShops.id))
        .where(and(eq(marketplaceProducts.status, 'published'), gt(marketplaceProducts.expiresAt, new Date()), eq(marketplaceShops.status, 'active'), eq(marketplaceCategories.active, true)))
        .orderBy(asc(marketplaceCategories.name)),
    ])
    const images = products.length ? await database.select({ productId: marketplaceProductImages.productId, imageUrl: marketplaceProductImages.imageUrl, isPrimary: marketplaceProductImages.isPrimary, sortOrder: marketplaceProductImages.sortOrder })
      .from(marketplaceProductImages).where(inArray(marketplaceProductImages.productId, products.map((product) => product.id)))
      .orderBy(desc(marketplaceProductImages.isPrimary), asc(marketplaceProductImages.sortOrder)) : []
    const imageByProduct = new Map<string, string>()
    for (const image of images) if (!imageByProduct.has(image.productId)) imageByProduct.set(image.productId, marketplaceImageDeliveryUrl(image.imageUrl, 640))
    const total = Number(totalRows[0]?.total ?? 0)
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: products.map(({ id, ...product }) => ({ ...product, imageUrl: imageByProduct.get(id) ?? null })), categories: categoryRows.map(({ name }) => name), pagination: { page, limit, total, hasMore: offset + products.length < total } })
  } catch (error) { next(error) }
})

marketplaceRouter.get('/shops', async (_request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Marketplace shops are temporarily unavailable.' } })
  try {
    const shops = await database.select({
      id: marketplaceShops.id,
      name: marketplaceShops.name,
      slug: marketplaceShops.slug,
      description: marketplaceShops.description,
      logoUrl: marketplaceShops.logoUrl,
      coverUrl: marketplaceShops.coverUrl,
      categoryName: sql<string | null>`coalesce(${marketplaceShopCategories.name}, ${marketplaceShops.category})`,
      categorySlug: marketplaceShopCategories.slug,
    }).from(marketplaceShops)
      .leftJoin(marketplaceShopCategories, eq(marketplaceShops.categoryId, marketplaceShopCategories.id))
      .where(and(eq(marketplaceShops.status, 'active'), or(isNull(marketplaceShopCategories.id), eq(marketplaceShopCategories.active, true))))
      .orderBy(desc(marketplaceShops.createdAt)).limit(100)
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: shops })
  } catch (error) { next(error) }
})

marketplaceRouter.get('/shops/:slug', async (request, response, next) => {
  const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(180).safeParse(request.params.slug)
  if (!slug.success) return response.status(400).json({ error: { code: 'INVALID_SHOP', message: 'The shop URL is invalid.' } })
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Marketplace shops are temporarily unavailable.' } })
  try {
    const [shop] = await database.select({
      id: marketplaceShops.id,
      name: marketplaceShops.name,
      slug: marketplaceShops.slug,
      description: marketplaceShops.description,
      logoUrl: marketplaceShops.logoUrl,
      coverUrl: marketplaceShops.coverUrl,
      categoryName: sql<string | null>`coalesce(${marketplaceShopCategories.name}, ${marketplaceShops.category})`,
      categorySlug: marketplaceShopCategories.slug,
      status: marketplaceShops.status,
    }).from(marketplaceShops)
      .leftJoin(marketplaceShopCategories, eq(marketplaceShops.categoryId, marketplaceShopCategories.id))
      .where(and(eq(marketplaceShops.slug, slug.data), eq(marketplaceShops.status, 'active')))
      .limit(1)
    if (!shop) return response.status(404).json({ error: { code: 'SHOP_NOT_FOUND', message: 'This shop is not available.' } })
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: shop })
  } catch (error) { next(error) }
})

marketplaceRouter.get('/shops/:slug/products', async (request, response, next) => {
  const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(180).safeParse(request.params.slug)
  if (!slug.success) return response.status(400).json({ error: { code: 'INVALID_SHOP', message: 'The shop URL is invalid.' } })
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Shop products are temporarily unavailable.' } })
  try {
    const [shop] = await database.select({ id: marketplaceShops.id }).from(marketplaceShops).where(and(eq(marketplaceShops.slug, slug.data), eq(marketplaceShops.status, 'active'))).limit(1)
    if (!shop) return response.status(404).json({ error: { code: 'SHOP_NOT_FOUND', message: 'This shop is not available.' } })
    const products = await database.select({
      reference: marketplaceProducts.reference,
      slug: marketplaceProducts.slug,
      title: marketplaceProducts.title,
      description: marketplaceProducts.description,
      condition: marketplaceProducts.condition,
      priceKes: marketplaceProducts.priceKes,
      negotiable: marketplaceProducts.negotiable,
      featured: marketplaceProducts.featured,
      publishedAt: marketplaceProducts.publishedAt,
      category: marketplaceCategories.name,
      county: marketplaceCounties.name,
      town: marketplaceSellers.town,
    }).from(marketplaceProducts)
      .innerJoin(marketplaceCategories, eq(marketplaceProducts.categoryId, marketplaceCategories.id))
      .innerJoin(marketplaceSellers, eq(marketplaceProducts.sellerId, marketplaceSellers.id))
      .innerJoin(marketplaceCounties, eq(marketplaceSellers.countyId, marketplaceCounties.id))
      .where(and(eq(marketplaceProducts.shopId, shop.id), eq(marketplaceProducts.status, 'published'), gt(marketplaceProducts.expiresAt, new Date())))
      .orderBy(desc(marketplaceProducts.publishedAt)).limit(100)
    const images = products.length ? await database.select({ productReference: marketplaceProducts.reference, imageUrl: marketplaceProductImages.imageUrl, isPrimary: marketplaceProductImages.isPrimary, sortOrder: marketplaceProductImages.sortOrder })
      .from(marketplaceProductImages).innerJoin(marketplaceProducts, eq(marketplaceProductImages.productId, marketplaceProducts.id))
      .where(inArray(marketplaceProducts.reference, products.map((product) => product.reference)))
      .orderBy(desc(marketplaceProductImages.isPrimary), asc(marketplaceProductImages.sortOrder)) : []
    const imageByReference = new Map<string, string>()
    for (const image of images) if (!imageByReference.has(image.productReference)) imageByReference.set(image.productReference, marketplaceImageDeliveryUrl(image.imageUrl, 640))
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: products.map((product) => ({ ...product, imageUrl: imageByReference.get(product.reference) ?? null })) })
  } catch (error) { next(error) }
})

marketplaceRouter.post('/products/:slug/views', productViewLimiter, async (request, response) => {
  const slug = z.string().min(1).max(180).safeParse(request.params.slug)
  if (!slug.success) {
    response.status(400).json({ error: { code: 'INVALID_LISTING', message: 'The listing reference is invalid.' } })
    return
  }
  if (!database) {
    response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Marketplace data is temporarily unavailable.' } })
    return
  }
  const [product] = await database.select({ id: marketplaceProducts.id }).from(marketplaceProducts)
    .where(and(eq(marketplaceProducts.slug, slug.data), eq(marketplaceProducts.status, 'published'), gt(marketplaceProducts.expiresAt, new Date()), isNull(marketplaceProducts.shopId))).limit(1)
  if (product) await database.insert(marketplaceProductViews).values({ productId: product.id })
  response.status(202).json({ data: { recorded: Boolean(product) } })
})

marketplaceRouter.post('/products/:slug/reports', productReportLimiter, async (request, response) => {
  const slug = z.string().min(1).max(180).safeParse(request.params.slug)
  const report = z.object({ reason: z.enum(['fraud', 'prohibited', 'misleading', 'duplicate', 'other']), details: z.string().trim().max(1000).optional(), email: z.string().trim().email().max(254).optional().or(z.literal('')) }).safeParse(request.body)
  if (!slug.success || !report.success) {
    response.status(400).json({ error: { code: 'INVALID_REPORT', message: 'Choose a report reason and check the optional details.' } })
    return
  }
  if (!database) {
    response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Marketplace reports are temporarily unavailable.' } })
    return
  }
  const [product] = await database.select({ id: marketplaceProducts.id, reference: marketplaceProducts.reference, title: marketplaceProducts.title }).from(marketplaceProducts)
    .where(and(eq(marketplaceProducts.slug, slug.data), eq(marketplaceProducts.status, 'published'), gt(marketplaceProducts.expiresAt, new Date()), isNull(marketplaceProducts.shopId))).limit(1)
  if (!product) {
    response.status(404).json({ error: { code: 'LISTING_NOT_FOUND', message: 'This listing is not available.' } })
    return
  }
  const [created] = await database.transaction(async (transaction) => {
    const [createdReport] = await transaction.insert(marketplaceProductReports).values({ productId: product.id, reason: report.data.reason, details: report.data.details || null, reporterEmail: report.data.email || null }).returning({ id: marketplaceProductReports.id })
    if (!createdReport) return []
    const admins = await transaction.select({ email: marketplaceAdminUsers.email }).from(marketplaceAdminUsers)
      .where(and(eq(marketplaceAdminUsers.active, true), inArray(marketplaceAdminUsers.role, ['super_admin', 'seller_support_admin', 'marketplace_moderator'])))
    for (const admin of admins) await enqueueMarketplaceEmail(transaction, {
      eventKey: `report:${createdReport.id}:admin-notification:${admin.email}`,
      to: admin.email,
      kind: 'admin_product_report',
      data: { title: product.title, reference: product.reference, reason: report.data.reason },
    })
    return [createdReport]
  })
  response.status(201).json({ data: { reportReference: created?.id } })
})