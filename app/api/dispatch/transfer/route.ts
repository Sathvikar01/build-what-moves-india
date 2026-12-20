import { write } from "@/src/server/http";
export async function POST(req: Request) {
  return write(req, `dispatch/transfer`);
}
