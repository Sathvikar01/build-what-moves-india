import { emptyOperations, type Operations, type Account } from "./operations";
import { MAHADEVAPURA_LOCATIONS } from "../data/locations";
import { tripStatusFor } from "../components/trip-status";

export function workspaceView(state: Operations, user: Account, lock = false) {
  const { now, events } = state;
  const activeIds = state.route.routes[0]?.stops.map((s) => s.workId) ?? [];
  const collector = user.role === "collector";
  const visible = state.assignedCollector === user.id && state.route.status === "published";
  if (user.role === "citizen") {
    const latest = state.signals[0];
    const stop = state.route.routes[0]?.stops.findIndex((s) => s.workId === latest?.id) ?? -1;
    const eta = state.route.status === "published" ? tripStatusFor(state)?.arrivals[stop] : null;
    const pickup = latest ? { status: latest.status, etaMinutes: eta ?? undefined } : undefined;
    return {
      ...emptyOperations(now),
      reports: state.reports,
      signals: state.signals,
      proofs: state.proofs.map((p) => ({ ...p, gps: undefined })),
      bins: state.bins,
      events,
      pickup,
    };
  }
  if (collector && !visible) return emptyOperations(now);
  if (collector && !lock) {
    state.bins = state.bins.filter((b) => activeIds.includes(b.id));
    state.route.unassigned = [];
  }
  if (!collector) {
    const counts = new Map<string, number>();
    for (const item of [...state.reports, ...state.signals])
      if (!["collected", "confirmed", "cleaned"].includes(item.status))
        counts.set(item.locality, (counts.get(item.locality) ?? 0) + 1);
    state.recommendations = Array.from(counts)
      .sort((a, b) => b[1] - a[1])
      .map(([label, count], i) => ({
        id: label,
        label,
        locality: label,
        location: Object.values(MAHADEVAPURA_LOCATIONS).find((m) => m.locality === label)!.location,
        rank: i + 1,
        score: count,
        reasons: [count + " open request" + (count === 1 ? "" : "s")],
        features: [],
        warnings: ["Site survey required"],
        requiresFieldValidation: true,
        confidence: 0,
      }));
  }
  return state;
}
