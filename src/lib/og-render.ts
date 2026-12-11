import "server-only"
import sharp from "sharp"

/** Hosts whose images may be turned into link previews (never an arbitrary URL). */
const ALLOWED = [/\.up\.railway\.app$/, /^(www\.)?karvenmedical\.com$/, /\.vercel\.app$/, ...(process.env.NODE_ENV === "production" ? [] : [/^localhost$/])]

/** "/og/<base64url of the source>.jpg": a plain path ending in .jpg, which every link-preview crawler accepts. */
export const ogKey = (src: string) => `${Buffer.from(src).toString("base64url")}.jpg`
export const ogSource = (key: string) => { try { return Buffer.from(key.replace(/\.jpg$/, ""), "base64url").toString("utf8") } catch { return "" } }

/**
 * Link preview image: 1200×630 JPEG on white, the whole product visible.
 * WhatsApp skips the preview when og:image is too heavy (old product photos are 1–1.5 MB PNGs);
 * this keeps it at 20–60 KB whatever was uploaded. The source URL carries an upload timestamp, so it is cached for good.
 */
export async function renderOgImage(src: string): Promise<Response> {
  let url: URL
  try { url = new URL(src) } catch { return new Response("Bad src", { status: 400 }) }
  if (!/^https?:$/.test(url.protocol) || !ALLOWED.some((r) => r.test(url.hostname))) return new Response("Host not allowed", { status: 400 })
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) }).catch(() => null)
  if (!res?.ok) return new Response("Image not found", { status: 404 })
  try {
    const jpeg = await sharp(Buffer.from(await res.arrayBuffer()), { limitInputPixels: 60_000_000 })
      .rotate()
      .resize(1200, 630, { fit: "contain", background: "#ffffff" })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer()
    return new Response(new Uint8Array(jpeg), {
      headers: { "content-type": "image/jpeg", "content-length": String(jpeg.length), "cache-control": "public, max-age=31536000, s-maxage=31536000, immutable" },
    })
  } catch {
    return new Response("Unreadable image", { status: 422 })
  }
}
