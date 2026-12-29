import "server-only"
import { mapMedusaProduct, PRODUCT_FIELDS, type MedusaProduct, type MedusaRegion } from "@/lib/medusa"
import { SITE_COMPANY, isSiteLine, toNode, type CategoryNode } from "@/lib/categories"
import type { Finish, Product } from "@/types"

/**
 * Server-side Medusa Store API access for SSR and metadata (SEO): product pages,
 * line pages, sitemap. Mirrors the client helpers in medusa.ts but uses plain fetch
 * with ISR caching so crawlers get complete HTML.
 */
const BACKEND = (process.env.MEDUSA_BACKEND_URL || process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000").trim().replace(/\/$/, "")
const KEY = (process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY || "").trim()
const REVALIDATE = 300

/** Company of this storefront: categories, colours and projects are filtered by it; products, carts and orders follow the publishable key's sales channel. */
export { SITE_COMPANY }

async function storeGet<T>(path: string, params: Record<string, string | number | undefined> = {}, revalidate = REVALIDATE): Promise<T | null> {
  const qs = Object.entries(params).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join("&")
  try {
    const res = await fetch(`${BACKEND}/store${path}${qs ? `?${qs}` : ""}`, {
      headers: { "x-publishable-api-key": KEY },
      next: { revalidate },
    })
    if (!res.ok) return null
    return (await res.json()) as T
  } catch (error) {
    console.error(`Medusa server fetch failed: ${path}`, error)
    return null
  }
}

export async function serverGetRegion(): Promise<MedusaRegion | null> {
  const data = await storeGet<{ regions: MedusaRegion[] }>("/regions")
  const regions = data?.regions || []
  return regions.find((r) => r.currency_code === "pab") || regions[0] || null
}

export async function serverGetProducts(params: { limit?: number; handle?: string; category_id?: string; collection_id?: string; revalidate?: number } = {}): Promise<Product[]> {
  const region = await serverGetRegion()
  const data = await storeGet<{ products: MedusaProduct[] }>("/products", {
    limit: params.limit ?? 100,
    handle: params.handle,
    category_id: params.category_id,
    collection_id: params.collection_id,
    region_id: region?.id,
    fields: PRODUCT_FIELDS,
  }, params.revalidate)
  const products = data?.products || []
  // Optional manual order: product metadata `home_order` (1, 2, 3…) set in the Medusa admin.
  const order = (p: MedusaProduct) => Number((p.metadata as Record<string, unknown> | null)?.home_order ?? Number.POSITIVE_INFINITY)
  products.sort((a, b) => order(a) - order(b))
  return products.map(mapMedusaProduct)
}

/** Handle of the Medusa collection whose products appear in the home rail ("Piezas de catálogo"). */
export const FEATURED_COLLECTION_HANDLE = "destacados"

/**
 * Products for the home rail: the "Destacados" collection curated in the Medusa admin,
 * ordered by metadata `home_order`; falls back to the newest products with a photo.
 */
export async function serverGetFeaturedProducts(limit = 3): Promise<Product[]> {
  // No data cache for the curated list: the page itself is regenerated every 60 s (see app/page.tsx),
  // so admin changes in Destacados show up within a minute instead of stacking two 5-minute caches.
  const FRESH = 0
  const col = await storeGet<{ collections: { id: string }[] }>("/collections", { handle: FEATURED_COLLECTION_HANDLE, limit: 1 }, FRESH)
  const id = col?.collections?.[0]?.id
  const featured = id ? (await serverGetProducts({ collection_id: id, limit: 12, revalidate: FRESH })).filter((p) => p.thumbnail) : []
  if (featured.length >= limit) return featured.slice(0, limit)
  const rest = (await serverGetProducts({ limit: 12, revalidate: FRESH })).filter((p) => p.thumbnail && !featured.some((f) => f.id === p.id))
  return [...featured, ...rest].slice(0, limit)
}

export async function serverGetProductByHandle(handle: string): Promise<Product | null> {
  // Same 60 s as the product page: an edit in the admin (colours, price, photos) shows within a minute
  const products = await serverGetProducts({ handle, limit: 1, revalidate: 60 })
  return products[0] || null
}

/** A product in any status for the admin "Vista previa" link; only with the shared secret, never cached. */
export async function serverGetProductPreview(handle: string, token: string | undefined): Promise<Product | null> {
  const secret = process.env.PROJECT_PREVIEW_SECRET
  if (!token || !secret || token !== secret) return null
  const data = await storeGet<{ product: MedusaProduct }>(`/product-preview/${encodeURIComponent(handle)}`, { preview: token }, 0)
  return data?.product ? mapMedusaProduct(data.product) : null
}

/** Active colours of this company's palette ("Colores y acabados" in the admin). Same refresh as the product page. */
export async function serverGetFinishes(): Promise<Finish[]> {
  const data = await storeGet<{ finishes: Finish[] }>("/finishes", { company: SITE_COMPANY }, 60)
  return data?.finishes || []
}

/** Where an old product URL now lives (set when the handle of a published product is changed in the admin). */
export async function serverGetProductRedirect(handle: string): Promise<string | null> {
  const data = await storeGet<{ to_handle: string }>(`/product-redirects/${encodeURIComponent(handle)}`, {}, 300)
  return data?.to_handle || null
}

interface ServerCategory {
  id: string
  name: string
  handle: string
  description: string | null
  rank: number | null
  parent_category_id: string | null
  metadata: Record<string, unknown> | null
  category_children?: ServerCategory[]
}

export async function serverGetCategoryTree(): Promise<CategoryNode[]> {
  const data = await storeGet<{ product_categories: ServerCategory[] }>("/product-categories", {
    include_descendants_tree: "true",
    parent_category_id: "null",
    limit: 50,
    fields: "id,name,handle,description,rank,parent_category_id,metadata,*category_children",
  })
  return (data?.product_categories || [])
    .filter((c) => !c.parent_category_id && isSiteLine(c.metadata))
    .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
    .map((c) => toNode(c, null))
}

/** Public site origin for canonical URLs, sitemap and JSON-LD. Set NEXT_PUBLIC_SITE_URL in the host. */
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000")
).replace(/\/$/, "")
