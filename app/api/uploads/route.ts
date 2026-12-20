import sharp from "sharp";
import { mutate } from "@/src/server/http";
import { endpoint, Problem } from "@/src/server/db";

export function POST(request: Request) {
  return endpoint(() =>
    mutate(request, "uploads", ["citizen", "collector"], async (db, user) => {
      if (Number(request.headers.get("content-length")) > 4200000)
        throw new Problem(413, "Upload a smaller image.");
      const photo = (await request.formData()).get("photo");
      if (!(photo instanceof File) || photo.size > 4000000)
        throw new Problem(422, "Choose a valid photo up to 4 MB.");
      const image = sharp(Buffer.from(await photo.arrayBuffer()), { limitInputPixels: 16000000 });
      const meta = await image.metadata().catch(() => null);
      if (!meta || !["webp", "jpeg", "png"].includes(meta.format))
        throw new Problem(415, "Choose JPEG, PNG or WebP.");
      const bytes = await image
        .rotate()
        .resize({ width: 1400, height: 1400, fit: "inside", withoutEnlargement: true })
        .webp()
        .toBuffer()
        .catch(() => null);
      if (!bytes) throw new Problem(422, "Unable to process photo.");
      const result = await db.query("INSERT INTO vmh.assets(owner_id,content) VALUES($1,$2) RETURNING id", [
        user.id,
        bytes,
      ]);
      return { assetId: result.rows[0].id, message: "Photo stored" };
    }),
  );
}
