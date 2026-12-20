import { database, endpoint, Problem } from "@/src/server/db";
import { account } from "@/src/server/session";
import { z } from "zod";
export async function GET(_: Request, ctx: { params: Promise<{ assetId: string }> }) {
  return endpoint(async () => {
    const user = await account();
    const id = z.uuid().parse((await ctx.params).assetId);
    const result = await database().query(
      `SELECT a.content FROM vmh.assets a LEFT JOIN vmh.jobs j ON j.id=a.job_id
   WHERE a.id=$1 AND ((a.owner_id=$2 AND a.job_id IS NULL) OR j.owner_id=$2 OR ($3='bbmp' AND j.id IS NOT NULL) OR
   ($3='collector' AND EXISTS(SELECT 1 FROM vmh.dispatch WHERE snapshot->>'assignedCollector'=($2::uuid)::text
   AND snapshot->'route'->>'status'='published' AND snapshot->'route'->'routes'->0->'stops' @> jsonb_build_array(jsonb_build_object('workId',j.id)))))`,
      [id, user.id, user.role],
    );
    if (!result.rowCount) throw new Problem(404, "Photo unavailable.");
    return new Response(new Uint8Array(result.rows[0].content), {
      headers: {
        "Content-Type": "image/webp",
        "Cache-Control": "private, no-store",
        "Cross-Origin-Resource-Policy": "same-origin",
      },
    });
  });
}
