import { endpoint, send } from "@/src/server/db";
import { account } from "@/src/server/session";
export function GET() {
  return endpoint(async () => send(await account()));
}
