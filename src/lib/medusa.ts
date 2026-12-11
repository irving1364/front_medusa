import Medusa from "@medusajs/js-sdk"
import type { Product, Collection } from "@/types"
import { readFinishConfig } from "@/lib/finishes"

const BACKEND_URL = (process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000").trim()
const PUBLISHABLE_API_KEY = (process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY || "").trim()

let medusaClient: Medusa | null = null

export function getMedusaClient(): Medusa {
  if (!medusaClient) {
    // In the browser, use the Next.js proxy (/api/medusa) to avoid CORS.
    // IMPORTANT: Must be an absolute URL because Medusa SDK uses `new URL()` internally.
    const baseUrl = typeof window !== "undefined"
      ? window.location.origin + "/api/medusa"
      : BACKEND_URL

    medusaClient = new Medusa({
      baseUrl,
      debug: process.env.NODE_ENV === "development",
      publishableKey: PUBLISHABLE_API_KEY,
    })
  }
  return medusaClient
}

// ─── Medusa shapes (subset we read) ─────────────────────────────────

export interface MedusaProduct {
  id: string
  title: string
  subtitle: string | null
  description: string | null
  handle: string
  status: string
  thumbnail: string | null
  material?: string | null
  length?: number | null
  width?: number | null
  height?: number | null
  images: { id: string; url: string }[]
  variants: {
    id: string
    title: string
    sku: string | null
    length?: number | null
    width?: number | null
    height?: number | null
    // Only present when the request includes region_id (Store API never returns raw `prices`)
    calculated_price?: { calculated_amount: number; currency_code: string } | null
  }[]
  collection: { id: string; title: string; handle: string } | null
  categories?: { id: string; name: string; handle: string }[] | null
  metadata: Record<string, unknown> | null
  created_at: string
}

export interface MedusaRegion {
  id: string
  name: string
  currency_code: string
}

export interface MedusaCart {
  id: string
  items: MedusaLineItem[]
  total: number
  subtotal: number
  currency_code: string
}

export interface MedusaLineItem {
  id: string
  title: string
  thumbnail: string | null
  quantity: number
  unit_price: number
  product_id: string
  variant_id: string
  product_handle: string
  /** Colours chosen on the product page ({ finishes, finish_label }) */
  metadata?: Record<string, unknown> | null
}

// Fields requested for every product query. `*` adds a relation, `+` adds a field.
export const PRODUCT_FIELDS = "*variants,*variants.calculated_price,*images,*collection,*categories,+metadata,+material,+length,+width,+height"

// ─── Region ─────────────────────────────────────────────────────────

const PREFERRED_CURRENCY = "pab"
let regionPromise: Promise<MedusaRegion | null> | null = null

/** Resolves the store region once per session (prefers PAB, falls back to the first region). */
export async function getRegion(): Promise<MedusaRegion | null> {
  if (!regionPromise) {
    regionPromise = getMedusaClient().store.region
      .list()
      .then((res) => {
        const regions = (res.regions || []) as MedusaRegion[]
        return regions.find((r) => r.currency_code === PREFERRED_CURRENCY) || regions[0] || null
      })
      .catch((error) => {
        console.error("Error fetching regions:", error)
        regionPromise = null
        return null
      })
  }
  return regionPromise
}

// ─── Mapping ────────────────────────────────────────────────────────

function toText(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null
  return String(value)
}

function toFeatures(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String).filter(Boolean)
  if (typeof value === "string") return value.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean)
  return []
}

const fmtDim = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/.0$/, ""))
const dimsOf = (l?: number | null, w?: number | null, h?: number | null) => (l || w || h ? `${[l, w, h].map((n) => (n ? fmtDim(n) : "—")).join(" × ")} cm` : null)

const AVAILABILITIES = ["available", "on_order", "custom", "unavailable"]

export function mapMedusaProduct(product: MedusaProduct): Product {
  const meta = product.metadata || {}
  const alts = (meta.image_alts && typeof meta.image_alts === "object" ? (meta.image_alts as Record<string, string>) : {}) || {}
  const variants = (product.variants || [])
    .map((v) => ({ id: v.id, title: v.title, sku: v.sku, price: v.calculated_price?.calculated_amount ?? 0, dimensions: dimsOf(v.length, v.width, v.height) }))
    .sort((a, b) => a.price - b.price)
  const variant = product.variants?.find((v) => v.id === variants[0]?.id) || product.variants?.[0]
  const price = variant?.calculated_price?.calculated_amount ?? 0
  return {
    variants,
    priceFrom: variants.length > 1 || meta.price_from === true,
    availability: (AVAILABILITIES.includes(String(meta.availability)) ? meta.availability : "on_order") as Product["availability"],
    // Products saved before the "Productos web" form have no flag: keep showing their price if they have one
    showPrice: meta.show_price === true || (meta.show_price === undefined && price > 0),
    taxIncluded: meta.tax_included === true,
    uses: toText(meta.uses),
    id: product.id,
    title: product.title,
    subtitle: product.subtitle,
    description: product.description,
    handle: product.handle,
    // Fall back to the first gallery image: the admin only sets a thumbnail when one is marked explicitly.
    thumbnail: product.thumbnail || product.images?.[0]?.url || null,
    images: (product.images || []).map((i) => ({ id: i.id, url: i.url, alt: alts[i.url] || "" })),
    price,
    currencyCode: (variant?.calculated_price?.currency_code || PREFERRED_CURRENCY).toUpperCase(),
    variantId: variant?.id || null,
    sku: variant?.sku || null,
    collection: product.collection ? { title: product.collection.title, handle: product.collection.handle } : null,
    categories: (product.categories || []).map((c) => ({ id: c.id, name: c.name, handle: c.handle })),
    material: toText(product.material || meta.material),
    gauge: toText(meta.gauge),
    finish: toText(meta.finish),
    dimensions: toText(meta.dimensions) || dimsOf(product.length, product.width, product.height),
    dimensionsNote: toText(meta.dim_note),
    leadTime: toText(meta.lead_time),
    capacity: toText(meta.capacity),
    wheels: toText(meta.wheels),
    options: toText(meta.options),
    warranty: toText(meta.warranty),
    color: toText(meta.color),
    features: toFeatures(meta.features),
    badge: toText(meta.badge),
    datasheetUrl: toText(meta.datasheet_url),
    datasheetName: toText(meta.datasheet_name),
    finishConfig: readFinishConfig(meta.finishes),
    seoTitle: toText(meta.seo_title),
    seoDescription: toText(meta.seo_description),
    createdAt: product.created_at,
  }
}

// ─── Products ───────────────────────────────────────────────────────

export async function getProducts(params?: {
  limit?: number
  offset?: number
  collection_id?: string[]
  q?: string
}): Promise<{ products: Product[]; count: number }> {
  const client = getMedusaClient()
  try {
    const region = await getRegion()
    const response = await client.store.product.list({
      limit: params?.limit || 12,
      offset: params?.offset || 0,
      ...(region ? { region_id: region.id } : {}),
      ...(params?.collection_id?.length ? { collection_id: params.collection_id } : {}),
      ...(params?.q ? { q: params.q } : {}),
      fields: PRODUCT_FIELDS,
    })
    const products = (response.products as unknown as MedusaProduct[]).map(mapMedusaProduct)
    return { products, count: response.count ?? products.length }
  } catch (error) {
    console.error("Error fetching products:", error)
    return { products: [], count: 0 }
  }
}

export async function getProductByHandle(handle: string): Promise<Product | null> {
  const client = getMedusaClient()
  try {
    // Medusa v2 doesn't support retrieving by handle via GET /store/products/:id.
    // Instead, use the list endpoint with a handle filter.
    const region = await getRegion()
    const response = await client.store.product.list({
      handle,
      limit: 1,
      ...(region ? { region_id: region.id } : {}),
      fields: PRODUCT_FIELDS,
    })
    const raw = response.products?.[0] as unknown as MedusaProduct | undefined
    return raw ? mapMedusaProduct(raw) : null
  } catch (error) {
    console.error(`Error fetching product ${handle}:`, error)
    return null
  }
}

export async function getCollections(): Promise<Collection[]> {
  const client = getMedusaClient()
  try {
    const response = await client.store.collection.list({ limit: 50 })
    const collections = (response.collections || []) as { id: string; title: string; handle: string }[]
    return collections.map((c) => ({ id: c.id, title: c.title, handle: c.handle }))
  } catch (error) {
    console.error("Error fetching collections:", error)
    return []
  }
}

// ─── Cart ───────────────────────────────────────────────────────────

const CART_STORAGE_KEY = "karven_cart_id"

export function getStoredCartId(): string | null {
  if (typeof window === "undefined") return null
  return localStorage.getItem(CART_STORAGE_KEY)
}

export function storeCartId(cartId: string): void {
  if (typeof window === "undefined") return
  localStorage.setItem(CART_STORAGE_KEY, cartId)
}

export function removeStoredCartId(): void {
  if (typeof window === "undefined") return
  localStorage.removeItem(CART_STORAGE_KEY)
}

export async function createCart(): Promise<MedusaCart | null> {
  const client = getMedusaClient()
  try {
    const region = await getRegion()
    const response = await client.store.cart.create(
      region ? { region_id: region.id } : { currency_code: PREFERRED_CURRENCY }
    )
    const cart = response.cart as unknown as MedusaCart
    storeCartId(cart.id)
    return cart
  } catch (error) {
    console.error("Error creating cart:", error)
    return null
  }
}

export async function getOrCreateCart(): Promise<MedusaCart | null> {
  const existingId = getStoredCartId()
  if (existingId) {
    const cart = await retrieveCart(existingId)
    if (cart) return cart
    // Cart expired or invalid, create new one
    removeStoredCartId()
  }
  return createCart()
}

export async function retrieveCart(cartId: string): Promise<MedusaCart | null> {
  const client = getMedusaClient()
  try {
    const response = await client.store.cart.retrieve(cartId, {
      fields: "*items,*items.variant,*items.product",
    })
    return response.cart as unknown as MedusaCart
  } catch {
    return null
  }
}

export async function addToCart(cartId: string, variantId: string, quantity: number = 1, metadata?: Record<string, unknown>): Promise<MedusaCart | null> {
  const client = getMedusaClient()
  try {
    // Medusa merges the line with an existing one only when the metadata is equal: same product in two colours = two lines
    const response = await client.store.cart.createLineItem(cartId, { variant_id: variantId, quantity, ...(metadata ? { metadata } : {}) })
    return response.cart as unknown as MedusaCart
  } catch (error) {
    console.error("Error adding to cart:", error)
    return null
  }
}

export async function updateCartItem(cartId: string, lineItemId: string, quantity: number): Promise<MedusaCart | null> {
  const client = getMedusaClient()
  try {
    const response = await client.store.cart.updateLineItem(cartId, lineItemId, { quantity })
    return response.cart as unknown as MedusaCart
  } catch (error) {
    console.error("Error updating cart item:", error)
    return null
  }
}

export async function removeFromCart(cartId: string, lineItemId: string): Promise<MedusaCart | null> {
  const client = getMedusaClient()
  try {
    const response = await client.store.cart.deleteLineItem(cartId, lineItemId)
    return response.cart as unknown as MedusaCart
  } catch (error) {
    console.error("Error removing from cart:", error)
    return null
  }
}

// ─── Formatting ─────────────────────────────────────────────────────

export function formatPrice(amount: number, currencyCode: string = "PAB"): string {
  const symbols: Record<string, string> = { USD: "$", PAB: "B/.", MXN: "MX$", EUR: "€" }
  const code = currencyCode.toUpperCase()
  const sym = symbols[code] || "$"
  // "B/.1,390": no space after the symbol, as the client writes it
  return `${sym}${amount.toLocaleString("es-PA", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`
}
