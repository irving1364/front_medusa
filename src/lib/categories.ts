import { getMedusaClient } from "@/lib/medusa"

/**
 * Company this storefront belongs to (code in the admin's "Empresas"). Lines are shown only when marked
 * for it (metadata.companies; missing = KARVEN, the only web before companies were split). Read on the
 * server and in the browser, so it comes from NEXT_PUBLIC_COMPANY_CODE with a per-site default.
 */
export const SITE_COMPANY = (process.env.NEXT_PUBLIC_COMPANY_CODE || process.env.COMPANY_CODE || "karven").trim().toLowerCase()
/** True when a category line (by its metadata) belongs to this site's company. */
export const isSiteLine = (meta: Record<string, unknown> | null | undefined) =>
  (Array.isArray(meta?.companies) && meta.companies.length ? meta.companies.map(String) : ["karven"]).includes(SITE_COMPANY)

/** Prefix of a category code ("MED-01" -> "MED"); the three product lines. */
export type LineCode = "MED" | "VET" | "TEC"

export interface CategoryNode {
  id: string
  handle: string
  name: string
  /** "MED", "VET", "TEC" for parents; "MED-01"… for children */
  code: string
  /** "01" for parents, "01".."08" for children (from the code) */
  number: string
  line: LineCode
  description: string
  /** "Productos incluidos" for children; empty for parents */
  items: string
  image: string
  parentHandle: string | null
  children: CategoryNode[]
}

interface MedusaCategory {
  id: string
  name: string
  handle: string
  description: string | null
  rank: number | null
  parent_category_id: string | null
  metadata: Record<string, unknown> | null
  category_children?: MedusaCategory[]
}

/** Photos of each line's care environment (client images, 1600×1200), used on the home cards and line previews. */
const LINE_IMAGE: Record<LineCode, string> = {
  MED: "/images/lineas/mobiliario-medico.webp",
  VET: "/images/lineas/mobiliario-veterinario.webp",
  TEC: "/images/lineas/mobiliario-tecnico.webp",
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "")

function lineOf(code: string): LineCode {
  const prefix = code.split("-")[0].toUpperCase()
  return prefix === "VET" || prefix === "TEC" ? prefix : "MED"
}

export function toNode(c: MedusaCategory, parentHandle: string | null): CategoryNode {
  const meta = c.metadata || {}
  const code = typeof meta.code === "string" ? meta.code : c.handle.toUpperCase()
  const line = lineOf(code)
  const number = typeof meta.number === "string" ? meta.number : code.includes("-") ? code.split("-")[1] : "00"
  const children = [...(c.category_children || [])]
    .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
    .map((child) => toNode(child, c.handle))
  return {
    id: c.id,
    handle: c.handle,
    name: c.name,
    code,
    number,
    line,
    description: c.description || "",
    items: typeof meta.items === "string" ? meta.items : "",
    // metadata.photo is the photo uploaded from the admin ("Categorías" in Productos web) and always wins.
    // Without it, lines use the client's environment photos and subcategories their seeded image.
    image: str(meta.photo) || (!parentHandle ? LINE_IMAGE[line] : str(meta.image) || LINE_IMAGE[line]),
    parentHandle,
    children,
  }
}

/** Fetches the full tree (parents with their children) from the Store API. */
export async function fetchCategoryTree(): Promise<CategoryNode[]> {
  const client = getMedusaClient()
  const res = await client.store.category.list({
    include_descendants_tree: true,
    parent_category_id: "null",
    limit: 50,
    fields: "id,name,handle,description,rank,parent_category_id,metadata,*category_children",
  } as unknown as Parameters<typeof client.store.category.list>[0])
  const roots = ((res.product_categories || []) as unknown as MedusaCategory[])
    .filter((c) => !c.parent_category_id && isSiteLine(c.metadata))
    .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
  return roots.map((c) => toNode(c, null))
}

export function flatten(tree: CategoryNode[]): CategoryNode[] {
  return tree.flatMap((p) => [p, ...p.children])
}
