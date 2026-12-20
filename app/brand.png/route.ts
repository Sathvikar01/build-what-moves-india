import { readFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";

// Apple touch icon and raster fallback, generated from the same vector at build time.
export const dynamic = "force-static";
export async function GET() {
  const icon = await readFile(join(process.cwd(), "public/favicon.svg"));
  const png = await sharp(icon, { density: 288 }).resize(180, 180).png().toBuffer();
  return new Response(new Uint8Array(png), { headers: { "Content-Type": "image/png" } });
}
