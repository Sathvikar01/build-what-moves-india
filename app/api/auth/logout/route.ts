import { endpoint } from "@/src/server/db";
import { signOut } from "@/src/server/session";
export function POST(req: Request) {
  return endpoint(async () => signOut(req));
}
