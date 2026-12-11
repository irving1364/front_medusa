import { renderOgImage } from "@/lib/og-render"

export const runtime = "nodejs"

/** GET /og-image?src=<image url> — kept for links already shared; new pages point at /og/<key>.jpg. */
export async function GET(req: Request) {
  return renderOgImage(new URL(req.url).searchParams.get("src") || "")
}
