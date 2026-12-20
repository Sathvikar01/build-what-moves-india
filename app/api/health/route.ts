import { database, endpoint, send } from "@/src/server/db";
export const dynamic = "force-dynamic";
export function GET() {
  return endpoint(async () => {
    await database().query(
      "SELECT 1 FROM vmh.accounts,vmh.sessions,vmh.limits,vmh.jobs,vmh.assets,vmh.actions,vmh.dispatch LIMIT 0",
    );
    return send({ ready: true });
  });
}
