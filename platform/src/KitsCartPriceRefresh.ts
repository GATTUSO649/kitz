export type RefreshableCartLine = {
  variantId: number
  unitPrice: number
  imageUrl?: string | null
}

export async function refreshKitsCartPrices<T extends RefreshableCartLine>(
  cart: T[],
  fetchVariants: () => Promise<Array<{ id: number; price?: string | null; productPrice: string; productSalePrice?: string | null; stock: number }>>,
): Promise<T[]> {
  try {
    const variants = await fetchVariants()
    const byId = new Map(variants.map((variant) => [variant.id, variant]))
    return cart.map((item) => {
      const variant = byId.get(item.variantId)
      if (!variant) return item
      const livePrice = Number(variant.price ?? variant.productSalePrice ?? variant.productPrice)
      return Number.isFinite(livePrice) && livePrice > 0 ? { ...item, unitPrice: livePrice } : item
    })
  } catch {
    return cart
  }
}
