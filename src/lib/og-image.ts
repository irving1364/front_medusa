import "server-only"
import { SITE_URL } from "@/lib/medusa-server"
import { ogKey } from "@/lib/og-render"

export interface OgImage { url: string; alt: string; width?: number; height?: number; type?: string }

/**
 * Open Graph image for a product or project photo, served through /og/<key>.jpg: a light 1200×630 JPEG.
 * WhatsApp drops the preview when the image is heavy (the first products were uploaded as 1–1.5 MB PNGs),
 * so the original file is never linked directly. Explicit dimensions let the large preview render on the first share.
 */
export const ogImage = async (url: string, alt: string): Promise<OgImage> => {
  const absolute = new URL(url, SITE_URL).toString()
  return { url: `/og/${ogKey(absolute)}`, alt, width: 1200, height: 630, type: "image/jpeg" }
}
