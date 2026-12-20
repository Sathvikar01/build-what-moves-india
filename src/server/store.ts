import type { PoolClient } from "pg";
import type { Account, Operations } from "../domain/operations";
import { emptyOperations } from "../domain/operations";
import type { GarbageReport, WasteSignal, CleanupProof } from "../domain/types";
import { workspaceView } from "../domain/workspace";
import { Problem } from "./db";
import { buildJob, reviewReport, type DispatchStore } from "../domain/dispatch";
export { plan, matchFix, roadside } from "../domain/dispatch";

async function attach(db: PoolClient, user: Account, asset: string, job: string) {
  const result = await db.query(
    "UPDATE vmh.assets SET job_id=$1 WHERE id=$2 AND owner_id=$3 AND job_id IS NULL",
    [job, asset, user.id],
  );
  if (!result.rowCount) throw new Problem(409, "This photo is unavailable. Upload it again.");
}
export async function submitJob(db: PoolClient, user: Account, path: string, input: unknown) {
  const item = buildJob(path, input);
  await db.query("INSERT INTO vmh.jobs(id,owner_id,kind,item) VALUES($1,$2,$3,$4)", [
    item.id,
    user.id,
    path === "signals" ? "signal" : "report",
    item,
  ]);
  if ("photoUrl" in item && item.photoUrl) await attach(db, user, item.photoUrl, item.id);
  return item.id;
}

type JobRow = { item: WasteSignal | GarbageReport; proof: CleanupProof | null };
export async function snapshot(db: PoolClient, user: Account, lock = false) {
  const now = new Date().toISOString();
  if (lock)
    await db.query("INSERT INTO vmh.dispatch(id,snapshot) VALUES(1,$1) ON CONFLICT DO NOTHING", [
      emptyOperations(now),
    ]);
  const r = await db.query("SELECT snapshot FROM vmh.dispatch WHERE id=1" + (lock ? " FOR UPDATE" : ""));
  const state: Operations = r.rows[0]?.snapshot ?? emptyOperations(now);
  state.now = now;
  const activeIds = state.route.routes[0]?.stops.map((s) => s.workId) ?? [];
  const citizen = user.role === "citizen";
  const collector = user.role === "collector";
  const visible = state.assignedCollector === user.id && state.route.status === "published";
  const { rows } = await db.query<JobRow>(
    citizen
      ? "SELECT item,proof FROM vmh.jobs WHERE owner_id=$1 ORDER BY created_at DESC LIMIT 200"
      : collector
        ? "SELECT item,proof FROM vmh.jobs WHERE id=ANY($1::text[]) ORDER BY created_at DESC"
        : "SELECT item,proof FROM vmh.jobs WHERE item->>'status' NOT IN ('confirmed','collected') OR id=ANY($1::text[]) ORDER BY created_at DESC",
    [citizen ? user.id : collector && !visible ? [] : activeIds],
  );
  state.reports = [];
  state.signals = [];
  state.proofs = [];
  for (const { item, proof } of rows) {
    if ("priority" in item) state.reports.push(item);
    else state.signals.push(item);
    if (proof) state.proofs.push(proof);
  }
  if (citizen) {
    const activity = await db.query(
      `SELECT a.seq,a.operation,a.created_at,a.job_id FROM vmh.actions a JOIN vmh.jobs j ON j.id=a.job_id WHERE j.owner_id=$1 ORDER BY seq DESC LIMIT 30`,
      [user.id],
    );
    state.events = activity.rows.reverse().map((a) => ({
      id: String(a.seq),
      cursor: Number(a.seq),
      version: 1,
      type: a.operation,
      occurredAt: a.created_at.toISOString(),
      entityId: a.job_id,
      message: a.operation,
    }));
  }
  return workspaceView(state, user, lock);
}

export async function saveDispatch(db: PoolClient, state: Operations, message: string) {
  state.lastAction = message;
  await db.query("UPDATE vmh.dispatch SET snapshot=$1,updated_at=now() WHERE id=1", [
    { ...state, signals: [], reports: [], proofs: [], recommendations: [] },
  ]);
}

export function dispatchStore(db: PoolClient): DispatchStore {
  return {
    async collectorId(name) {
      const account = await db.query(
        "SELECT id FROM vmh.accounts WHERE username=$1 AND role='collector' AND enabled",
        [name],
      );
      return account.rows[0]?.id;
    },
    async active(id) {
      const account = await db.query(
        "SELECT 1 FROM vmh.accounts WHERE id=$1 AND enabled AND role='collector'",
        [id],
      );
      return !!account.rowCount;
    },
    async status(id, status) {
      await db.query("UPDATE vmh.jobs SET item=jsonb_set(item,'{status}',to_jsonb($2::text)) WHERE id=$1", [
        id,
        status,
      ]);
    },
    async saveProof(proof) {
      await db.query("UPDATE vmh.jobs SET proof=$1 WHERE id=$2", [proof, proof.reportId]);
    },
    async attachPair(user, job, before, after) {
      for (const asset of [before, after]) await attach(db, user, asset, job);
      const duplicate = await db.query(
        "SELECT 1 FROM vmh.assets a JOIN vmh.assets b ON a.content=b.content WHERE a.id=$1 AND b.id=$2",
        [before, after],
      );
      if (duplicate.rowCount) throw new Problem(422, "Choose different before and after photos.");
    },
  };
}

export async function review(db: PoolClient, id: string, input: unknown) {
  const row = await db.query("SELECT item FROM vmh.jobs WHERE id=$1 AND kind='report' FOR UPDATE", [id]);
  const item = reviewReport(row.rows[0]?.item, id, input);
  await db.query("UPDATE vmh.jobs SET item=$2 WHERE id=$1", [id, item]);
}
