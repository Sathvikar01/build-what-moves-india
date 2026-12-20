import { endpoint } from "@/src/server/db";
import { signIn } from "@/src/server/session";
export function POST(req: Request) {
  return endpoint(async () => signIn(req, false));
}
