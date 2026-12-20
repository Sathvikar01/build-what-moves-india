import { write } from "@/src/server/http";
export async function POST(req: Request, context: { params: Promise<{ stopId: string }> }) {
  return write(req, `collector/stops/${(await context.params).stopId}/action`);
}
