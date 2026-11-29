import type { CSSProperties } from "react"
import type { Finish, FinishChoice, FinishConfig, FinishGroup, ProductFinishes } from "@/types"

export const FINISH_GROUPS: { value: FinishGroup; label: string; short: string }[] = [
  { value: "structure", label: "Color de estructura", short: "Estructura" },
  { value: "upholstery", label: "Color de tapiz", short: "Tapiz" },
]

const readChoice = (v: unknown): FinishChoice => (v === "all" ? "all" : Array.isArray(v) ? v.map(String) : null)

/** metadata.finishes as written by the admin's "Colores y acabados" block; null when the product offers no colours. */
export function readFinishConfig(value: unknown): FinishConfig | null {
  if (!value || typeof value !== "object") return null
  const o = value as Record<string, unknown>
  const config: FinishConfig = {
    structure: readChoice(o.structure),
    upholstery: readChoice(o.upholstery),
    images: o.images && typeof o.images === "object" ? (o.images as FinishConfig["images"]) : {},
  }
  return config.structure || config.upholstery ? config : null
}

/** The colours of the palette a product offers, in palette order (null when none are left). */
export function resolveFinishes(config: FinishConfig | null, palette: Finish[]): ProductFinishes | null {
  if (!config) return null
  const pick = (group: FinishGroup) => {
    const choice = config[group]
    if (!choice) return []
    const list = palette.filter((f) => f.group === group)
    return choice === "all" ? list : list.filter((f) => choice.includes(f.id))
  }
  const result = { structure: pick("structure"), upholstery: pick("upholstery"), images: config.images }
  return result.structure.length || result.upholstery.length ? result : null
}

export const finishLabel = (f: Pick<Finish, "name" | "code">) => (f.code ? `${f.name} (${f.code})` : f.name)

export const swatchStyle = (f: Pick<Finish, "hex" | "metallic">): CSSProperties =>
  f.metallic
    ? { background: `linear-gradient(135deg, #eef0f1 0%, ${f.hex} 38%, #9aa0a4 52%, ${f.hex} 66%, #f4f5f6 100%)` }
    : { background: f.hex }

export type PickedFinishes = Partial<Record<FinishGroup, Finish>>

/** "Estructura: Antracita (RAL 7016) · Tapiz: Azul Navy" */
export const finishSummary = (picked: PickedFinishes) =>
  FINISH_GROUPS.filter((g) => picked[g.value]).map((g) => `${g.short}: ${finishLabel(picked[g.value]!)}`).join(" · ")

/** Line item metadata: a snapshot of the chosen colours (names survive later palette edits). */
export function finishMetadata(picked: PickedFinishes): Record<string, unknown> | undefined {
  const groups = FINISH_GROUPS.filter((g) => picked[g.value])
  if (!groups.length) return undefined
  const finishes = Object.fromEntries(groups.map((g) => {
    const f = picked[g.value]!
    return [g.value, { id: f.id, name: f.name, code: f.code, hex: f.hex, metallic: f.metallic }]
  }))
  return { finishes, finish_label: finishSummary(picked) }
}

/** Label stored on a cart line, if any. */
export const lineFinishLabel = (metadata: Record<string, unknown> | null | undefined) =>
  typeof metadata?.finish_label === "string" && metadata.finish_label ? metadata.finish_label : null

/** Index of the photo that best shows the chosen colours (both match > one matches), or null to keep the current one. */
export function photoFor(images: { url: string }[], tags: FinishConfig["images"], picked: PickedFinishes): number | null {
  let best: number | null = null
  let bestScore = 0
  images.forEach((img, i) => {
    const t = tags[img.url]
    if (!t) return
    let score = 0
    for (const g of FINISH_GROUPS) {
      if (!t[g.value]) continue
      if (picked[g.value]?.id === t[g.value]) score += 2
      else if (picked[g.value]) { score = -1; break }
    }
    if (score > bestScore) { bestScore = score; best = i }
  })
  return best
}
