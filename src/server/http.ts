import { type PoolClient } from "pg";
import { z } from "zod";
import { collect, manage } from "../domain/dispatch";
import { account } from "./session";
import { endpoint, limit, Problem, sameOrigin, send, transaction } from "./db";
import { snapshot, dispatchStore, saveDispatch, submitJob, review } from "./store";
import type { Role, Account } from "../domain/operations";

export async function mutate(
  request: Request,
  path: string,
  roles: Role[],
  fn: (db: PoolClient, user: Account) => Promise<{ message: string; job?: string; assetId?: string }>,
) {
  sameOrigin(request);
  const user = await account(roles);
  const key = z
    .string()
    .regex(/^[a-zA-Z0-9:_-]{8,120}$/)
    .parse(request.headers.get("idempotency-key"));
  await limit("writes:" + user.id, user.role === "citizen" ? 40 : 200, 60);
  return transaction(async (db) => {
    const inserted = await db.query(
      "INSERT INTO vmh.actions(actor,key,operation) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING seq",
      [user.id, key, path],
    );
    if (!inserted.rowCount) {
      const previous = await db.query("SELECT receipt FROM vmh.actions WHERE actor=$1 AND key=$2", [
        user.id,
        key,
      ]);
      if (previous.rows[0].receipt.path !== path) throw new Problem(409, "Operation already used.");
      return send(previous.rows[0].receipt.data);
    }
    const result = await fn(db, user);
    await db.query("UPDATE vmh.actions SET receipt=$1,operation=$2,job_id=$3 WHERE seq=$4", [
      { path, data: result },
      result.message,
      result.job ?? null,
      inserted.rows[0].seq,
    ]);
    return send(result);
  });
}

export function write(request: Request, path: string) {
  const resident = /^(signals|reports|reports\/rep-[0-9a-f-]+\/confirmation)$/.test(path);
  const collector =
    /^collector\/(location|finish|acknowledge|stops\/stop-(sig|rep|bin)-[0-9a-f-]+\/(action|proof))$/.test(
      path,
    );
  const staff =
    /^(dispatch\/(assign|bin|transfer)|routing\/(optimize|publish)|reports\/rep-[0-9a-f-]+\/review)$/.test(
      path,
    );
  if (!resident && !collector && !staff)
    return endpoint(async () => {
      throw new Problem(400, "Invalid operation.");
    });
  return endpoint(() =>
    mutate(request, path, [resident ? "citizen" : collector ? "collector" : "bbmp"], async (db, user) => {
      const input = await request.json();
      if (path === "reports" || path === "signals")
        return {
          job: await submitJob(db, user, path, input),
          message: path === "reports" ? "Report received" : "Pickup requested",
        };
      const [, id, action] = path.split("/");
      if (action === "confirmation") {
        const { outcome } = z
          .object({ outcome: z.enum(["cleaned", "partial", "still_present"]) })
          .parse(input);
        const status = outcome === "cleaned" ? "confirmed" : "reopened";
        const result = await db.query(
          "UPDATE vmh.jobs SET item=jsonb_set(item,'{status}',to_jsonb($1::text)) WHERE id=$2 AND owner_id=$3 AND item->>'status'='cleaned' AND proof->>'status'='accepted'",
          [status, id, user.id],
        );
        if (!result.rowCount) throw new Problem(409, "No matching cleanup to confirm.");
        return { job: id, message: status === "confirmed" ? "Cleanup confirmed" : "Report reopened" };
      }
      if (action === "review") {
        await review(db, id, input);
        return { job: id, message: "Report reviewed" };
      }
      const state = await snapshot(db, user, true);
      const message = collector
        ? await collect(dispatchStore(db), user, state, path, input)
        : await manage(dispatchStore(db), state, path, input);
      await saveDispatch(db, state, message);
      return { message, job: collector && id === "stops" ? action.replace(/^stop-/, "") : undefined };
    }),
  );
}
