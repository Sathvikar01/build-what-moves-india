import { endpoint, send, transaction } from "@/src/server/db";
import { account } from "@/src/server/session";
import { snapshot } from "@/src/server/store";
export function GET() {
  return endpoint(async () => {
    const user = await account(["bbmp"]);
    const state = await transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
      return snapshot(db, user);
    });
    return send(
      state.reports.sort((a, b) => b.priority.audit.effectiveScore - a.priority.audit.effectiveScore),
    );
  });
}
