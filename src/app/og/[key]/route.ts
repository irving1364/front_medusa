import { ogSource, renderOgImage } from "@/lib/og-render"

export const runtime = "nodejs"

/** GET /og/<base64url of the image URL>.jpg — light link-preview image for WhatsApp, Facebook, LinkedIn… */
export async function GET(_req: Request, ctx: { params: Promise<{ key: string }> }) {
  const { key } = await ctx.params
  return renderOgImage(ogSource(key))
}
