/** Clause the client wants after every lead time shown to the public (same text as the quote PDF). */
export const LEAD_TIME_NOTE = "sujeto a confirmación de la programación de producción"

/**
 * Lead time as shown to the public, split for layout: main = "Hasta 20 días hábiles,", note = the clause.
 * Read together they say "Hasta 20 días hábiles, sujeto a confirmación de la programación de producción".
 */
export const leadTimeParts = (value: string | null | undefined): { main: string; note: string } | null => {
  const text = (value || "").trim()
  if (!text) return null
  const at = text.search(/,?\s*sujeto a confirmaci[oó]n/i)
  if (at >= 0) return { main: `${text.slice(0, at).trim()},`, note: text.slice(at).replace(/^,?\s*/, "") }
  return { main: `${text.replace(/[\s.,;]+$/, "")},`, note: LEAD_TIME_NOTE }
}
