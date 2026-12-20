import { z } from "zod";
import { buildJob, collect, manage, reviewReport, type DispatchStore } from "../domain/dispatch";
import type { Account, Operations } from "../domain/operations";
import { Problem } from "../domain/problem";
import { profiles, isBrowserUser } from "./browser-session";
import { transaction, readState, read } from "./browser-data";

function browserStore(state: Operations, store: IDBObjectStore): DispatchStore {
  const drivers = [profiles.collector, profiles.relief];
  return {
    async collectorId(name) {
      return drivers.find((p) => p.name === name)?.id;
    },
    async active(id) {
      return drivers.some((p) => p.id === id);
    },
    async status(id, status) {
      const job = [...state.signals, ...state.reports].find((j) => j.id === id);
      if (job) Object.assign(job, { status });
    },
    async saveProof(proof) {
      state.proofs = [proof, ...state.proofs.filter((p) => p.reportId !== proof.reportId)];
    },
    async attachPair(user, job, before, after) {
      const [a, b] = await Promise.all([before, after].map((id) => read<string>(store, "hash:" + id)));
      if (!a || !b || a === b) throw new Problem(422, "Choose different before and after photos.");
    },
  };
}

export async function browserWrite(user: Account, path: string, input: unknown) {
  if (!isBrowserUser(user)) throw new Error("Select a browser profile.");
  try {
    await transaction(true, async (store) => {
      const state = await readState(store);
      const db = browserStore(state, store);
      const [, id, action] = path.split("/");
      let message: string;
      let job: string | undefined;
      if (user.role === "citizen" && (path === "signals" || path === "reports")) {
        const item = buildJob(path, input);
        if ("priority" in item) {
          if (!item.photoUrl || !(await read(store, "hash:" + item.photoUrl)))
            throw new Problem(422, "Choose a photo.");
          state.reports.unshift(item);
          message = "Report received";
        } else {
          state.signals.unshift(item);
          message = "Pickup requested";
        }
        job = item.id;
      } else if (user.role === "citizen" && action === "confirmation") {
        const report = state.reports.find((r) => r.id === id && r.status === "cleaned");
        if (!report || !state.proofs.some((p) => p.reportId === id && p.status === "accepted"))
          throw new Problem(409, "No matching cleanup to confirm.");
        const { outcome } = z
          .object({ outcome: z.enum(["cleaned", "partial", "still_present"]) })
          .parse(input);
        report.status = outcome === "cleaned" ? "confirmed" : "reopened";
        message = report.status === "confirmed" ? "Cleanup confirmed" : "Report reopened";
        job = id;
      } else if (user.role === "bbmp" && action === "review") {
        reviewReport(
          state.reports.find((r) => r.id === id),
          id,
          input,
        );
        message = "Report reviewed";
        job = id;
      } else if (user.role === "bbmp") {
        message = await manage(db, state, path, input);
      } else if (user.role === "collector" && path.startsWith("collector/")) {
        message = await collect(db, user, state, path, input);
        if (id === "stops") job = action.replace(/^stop-/, "");
      } else throw new Problem(403, "Choose the right workspace for this action.");
      if (job && !job.startsWith("bin-")) {
        const cursor = (state.events.at(-1)?.cursor ?? 0) + 1;
        state.events.push({
          id: String(cursor),
          cursor,
          version: 1,
          type: message,
          occurredAt: state.now,
          entityId: job,
          message,
        });
        state.events = state.events.slice(-30);
      }
      state.lastAction = message;
      store.put(state, "state");
    });
    return "";
  } catch (err) {
    if (err instanceof Problem) return err.message;
    if (err instanceof z.ZodError) return "Check the fields and choose a location in Mahadevapura.";
    return "Could not save in this browser. Check available storage and try again.";
  }
}
