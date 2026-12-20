import { write } from "@/src/server/http";
export async function POST(req: Request, context: { params: Promise<{ reportId: string }> }) {
  return write(req, `reports/${(await context.params).reportId}/confirmation`);
}
