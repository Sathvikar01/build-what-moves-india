import { optimizeRoutes, type WorkStop } from "../domain/optimizer";
import { TRUCK_SPEED_KMH, DEMO_TIME_SCALE, travelMinutes, roadFactorFor } from "../domain/travel";
import type { GeoPoint, RoutePlan } from "../domain/types";
import { createDemoState, SYNTHETIC_SOURCE, toWorkStops } from "../data/demo";
import { makeCitizenReport } from "../domain/simulate";
import { binStatusFor, driftUserLocation, householdDump } from "../domain/simulate";
import { pointAtDistance, ROAD_BOUNDS } from "../domain/road-graph";
import { getRoadNetwork, realRoadTrip } from "./road-network";
import type { DemoEvent, DemoState, WasteSignal } from "../domain/types";

type UploadedAsset = {
  contentType: string;
  bytes: Uint8Array;
  role: "citizen" | "collector" | "system";
  storedAt: string;
  storage: "memory";
};
type StoreGlobal = typeof globalThis & {
  __wasteDemoState?: DemoState;
  __wasteIdempotency?: Map<string, unknown>;
  __wasteUploads?: Map<string, UploadedAsset>;
  __wasteDayEngine?: ReturnType<typeof setInterval>;
  __wasteResetGeneration?: number;
};
const root = globalThis as StoreGlobal;
const IDEMPOTENCY_LIMIT = 200;
const UPLOAD_LIMIT = 120;
const EVENT_LIMIT = 250;

export function getState() {
  if (root.__wasteDemoState) return root.__wasteDemoState;
  const initial = createDemoState();
  initial.route = planRoutes(initial, "seed_reset", true);
  root.__wasteDemoState = initial;
  return initial;
}

// ─── End-to-end day-cycle engine ─────────────────────────────────────────────
// One vehicle runs one collection round per simulated day on the ACO + A*
// real-road plan. Households continuously add waste (per-bin %/h rates plus
// instant dumps); when the truck reaches a stop it HALTS for a few seconds
// before the bin is emptied; bins that hit 100% raise an overflow alert which
// is dispatched as top priority and re-orders the route. After the trip the
// truck parks at the depot while the night is fast-forwarded, then the next
// day's route is planned from the new fill levels.
const ENGINE_INTERVAL_MS = 1000;
const TRAVEL_SIM_SECONDS_PER_WALL = DEMO_TIME_SCALE; // x10 demo time while driving (25 km/h)
const OVERNIGHT_SIM_SECONDS_PER_WALL = 14400; // 4 sim-hours per wall second at depot

const DWELL_WALL_MS = 4000; // truck halts this long before emptying a stop
const DUMP_INTERVAL_WALL_MS = 12000; // a resident dumps waste roughly every 12s
const OVERFLOW_FILL_PERCENT = 100; // overflow alert threshold
const OVERFLOW_REPLAN_COOLDOWN_MS = 15000; // batch overflow reroutes into one per window
const USER_DRIFT_WALL_MS = 40000; // the mock citizen wanders roughly every 40s
let lastDumpWallMs = 0;
let dumpSeq = 0;
let lastOverflowReplanWallMs = 0;
let lastUserDriftWallMs = Date.now();
let userDriftSeq = 0;
function plusSeconds(iso: string, seconds: number) {
  return new Date(Date.parse(iso) + seconds * 1000).toISOString();
}

function growBins(state: DemoState, simHours: number) {
  for (const bin of state.bins) {
    if (bin.status === "offline") continue;
    // Whole numbers only: round the accumulated growth before the clamp.
    bin.fillPercent = Math.min(100, Math.round(bin.fillPercent + (bin.fillRatePerHour ?? 4) * simHours));
    bin.status = binStatusFor(bin.fillPercent);
  }
}

function engineEvent(state: DemoState, type: string, entityId: string, message: string) {
  append(state, type, entityId, message);
}

function append(state: DemoState, type: string, entityId: string, message: string) {
  const cursor = (state.events.at(-1)?.cursor ?? 0) + 1;
  const item: DemoEvent = {
    id: `evt-api-${cursor}-${crypto.randomUUID().slice(0, 8)}`,
    cursor,
    type,
    entityId,
    version: 1,
    occurredAt: state.now,
    message,
  };
  state.events.push(item);
  if (state.events.length > EVENT_LIMIT) state.events.splice(0, state.events.length - EVENT_LIMIT);
  return item;
}

// Labelled synthetic evidence used when the autonomous day-cycle engine
// services a report stop without a human collector. The demo never shows a
// cleanup confirmation without evidence, so the engine attaches clearly
// labelled placeholder images instead of skipping the proof stage.
const DEMO_EVIDENCE: { id: string; caption: string }[] = [
  { id: "evidence/demo-before", caption: "SYNTHETIC DEMO EVIDENCE · BEFORE · auto-serviced by day-cycle engine" },
  { id: "evidence/demo-after", caption: "SYNTHETIC DEMO EVIDENCE · AFTER · auto-serviced by day-cycle engine" },
];
function ensureDemoEvidence() {
  for (const item of DEMO_EVIDENCE) {
    if (root.__wasteUploads?.has(item.id)) continue;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420"><rect width="640" height="420" fill="#dcebe1"/><rect x="14" y="14" width="612" height="392" fill="none" stroke="#176b48" stroke-width="3" stroke-dasharray="10 7"/><text x="320" y="200" font-family="sans-serif" font-size="26" font-weight="700" fill="#14241c" text-anchor="middle">Synthetic demo evidence</text><text x="320" y="240" font-family="sans-serif" font-size="17" fill="#5d6c64" text-anchor="middle">${item.caption.split(" · ").slice(0, 2).join(" · ")}</text><text x="320" y="272" font-family="sans-serif" font-size="15" fill="#5d6c64" text-anchor="middle">No camera capture — engine-serviced stop</text></svg>`;
    registerUploadedAsset(item.id, {
      contentType: "image/svg+xml",
      bytes: new TextEncoder().encode(svg),
      role: "system",
      storedAt: new Date().toISOString(),
      storage: "memory",
    });
  }
}

// Distances are directional. Cache by coordinates so the live pickup and
// moving vehicle never inherit a previous location's cost.
const distances = new Map<string, number>();
function roadKm(from: GeoPoint, to: GeoPoint) {
  const key = [from.lat, from.lng, to.lat, to.lng].join(",");
  const cached = distances.get(key);
  if (cached !== undefined) return cached;
  const km = realRoadTrip(getRoadNetwork(), [from, to]).distanceKm;
  if (distances.size >= 2048) distances.clear();
  distances.set(key, km);
  return km;
}

function roadMatrixFor(state: DemoState, work: WorkStop[]) {
  const fromVehicle: Record<string, Record<string, number>> = {};
  const betweenStops: Record<string, number> = {};
  const toDepot: Record<string, number> = {};
  const depot = state.dayCycle.depot ?? state.vehicles[0].location;
  for (const vehicle of state.vehicles) {
    fromVehicle[vehicle.id] = Object.fromEntries(work.map((s) => [s.id, roadKm(vehicle.location, s.location)]));
  }
  for (const stop of work) {
    toDepot[stop.id] = roadKm(stop.location, depot);
    for (const target of work) {
      if (stop !== target) betweenStops[stop.id + ">" + target.id] = roadKm(stop.location, target.location);
    }
  }
  return { fromVehicle, betweenStops, toDepot };
}

function inPilot({ lat, lng }: GeoPoint) {
  return (
    lat >= ROAD_BOUNDS.minLat &&
    lat <= ROAD_BOUNDS.maxLat &&
    lng >= ROAD_BOUNDS.minLng &&
    lng <= ROAD_BOUNDS.maxLng
  );
}

function planRoutes(state: DemoState, trigger: string, initial = false): RoutePlan {
  const dc = state.dayCycle;
  const blocked = new Set(dc.blockedWorkIds);

  const initialIds = new Set(state.route.routes[0]?.stops.map((s) => s.workId));
  const eligible = toWorkStops(state).filter((s) => !blocked.has(s.id));
  const work = eligible.filter((s) => inPilot(s.location) && (!initial || initialIds.has(s.id)));
  const depot = dc.depot ?? state.vehicles[0].location;
  const forceFirstWorkIds = work.filter((s) => s.kind === "bin" && s.binFill >= 1).map((s) => s.id);
  const plan = optimizeRoutes(state.vehicles, work, trigger, state.seed, initial ? undefined : state.route, {
    forceFirstWorkIds,
    depot,
    roadDistanceMatrix: roadMatrixFor(state, work),
    completedStops: dc.completedStops,
    travelledKm: dc.distanceBeforePlanKm,
    elapsedMinutes: (Date.parse(state.now) - Date.parse(dc.dayStartedAt)) / 60000,
  });
  for (const stop of eligible) {
    if (!inPilot(stop.location)) plan.unassigned.push({ id: stop.id, reason: "Outside the pilot road network." });
    else if (initial && !initialIds.has(stop.id))
      plan.unassigned.push({ id: stop.id, reason: "Queued for the next route calculation." });
  }
  for (const id of blocked)
    plan.unassigned.push({ id, reason: "Blocked access. Deferred for the rest of this shift." });
  plan.status = "active";
  if (initial) plan.id = "route-4242";
  const vehicle = state.vehicles[0];
  vehicle.routeId = plan.id;
  const route = plan.routes[0];
  if (!route) return plan;
  const points = route.stops.map((s) => s.location);
  const trip = realRoadTrip(getRoadNetwork(), [vehicle.location, ...points, depot]);
  plan.roadPathByVehicle = [{ vehicleId: vehicle.id, ...trip }];
  plan.roadPath = trip.path;
  plan.roadDistanceKm = trip.distanceKm;
  plan.distanceMode = plan.roadGeometrySource = "osm_overpass";
  route.totalDistanceKm = plan.totalDistanceKm = Number(trip.distanceKm.toFixed(2));
  route.totalMinutes = plan.totalMinutes = Math.round(
    travelMinutes(trip.distanceKm) + route.stops.reduce((sum, s) => sum + s.serviceMinutes, 0),
  );
  for (const stop of route.stops) stop.distanceSource = "osm_overpass";
  if (route.stops[0]) route.stops[0].status = "en_route";
  for (const report of state.reports) {
    const stop = route.stops.find((s) => s.workId === report.id);
    if (stop) report.status = stop.status === "en_route" ? "en_route" : "assigned";
    else if (report.status === "assigned" || report.status === "en_route") report.status = "acknowledged";
  }
  for (const signal of state.signals) {
    if (signal.status === "collected" || signal.status === "cancelled") continue;
    const stop = route.stops.find((s) => s.workId === signal.id);
    signal.status = stop ? "assigned" : "queued";
    signal.etaMinutes = stop?.etaMinutes;
    signal.routeId = stop ? plan.id : undefined;
  }
  return plan;
}

function replanMidTrip(state: DemoState, trigger: string): RoutePlan {
  const dc = state.dayCycle;
  // Finish the exact job we arrived at, even if demand changes during dwell.
  if (dc.phase !== "en_route") {
    dc.pendingReplan = trigger;
    return state.route;
  }
  dc.distanceBeforePlanKm = (dc.distanceBeforePlanKm ?? 0) + dc.progressKm;
  dc.progressKm = 0;
  dc.nextStopIndex = 0;
  delete dc.pendingReplan;
  return planRoutes(state, trigger);
}

// ─── Overflow alerts (top priority) ──────────────────────────────────────────
// The bin the truck is currently heading toward (or halted at), if any.
function currentTargetBin(state: DemoState) {
  const dc = state.dayCycle;
  const stops = state.route.routes[0]?.stops ?? [];
  if (!stops.length) return null;
  const stop = stops[dc.nextStopIndex];
  if (!stop || stop.kind !== "bin") return null;
  return state.bins.find((bin) => bin.id === stop.workId) ?? null;
}

function handleOverflows(state: DemoState) {
  // Never reshuffle while the truck is halted mid-service: the stop being
  // emptied must be the one that gets collected when dwell ends.
  if (state.dayCycle.phase !== "en_route") return;
  const fullBins = state.bins.filter(
    (bin) =>
      bin.status !== "offline" &&
      bin.fillPercent >= OVERFLOW_FILL_PERCENT &&
      !state.dayCycle.blockedWorkIds?.includes(bin.id),
  );
  if (!fullBins.length) return;
  for (const bin of fullBins) {
    if (bin.overflowedAt) continue;
    bin.overflowedAt = state.now;
    engineEvent(
      state,
      "alert.bin.overflow",
      bin.id,
      `OVERFLOW ALERT: ${bin.label} at 100% - flagged for dispatch.`,
    );
    engineEvent(
      state,
      "notification.citizen",
      bin.id,
      `A bin near ${bin.locality} overflowed. Dispatch has been notified.`,
    );
    state.lastAction = `Overflow alert - ${bin.label} flagged for dispatch`;
  }
  // If the truck already targets an overflowed bin, let it finish that leg;
  // every other full bin is re-pinned to the front right after it arrives.
  const target = currentTargetBin(state);
  if (target && (target.fillPercent >= OVERFLOW_FILL_PERCENT || target.overflowedAt)) return;
  // Cooldown: one overflow re-plan per window so consecutive fills batch into
  // a single reroute instead of resetting the truck's leg every second.
  const nowMs = Date.now();
  if (nowMs - lastOverflowReplanWallMs < OVERFLOW_REPLAN_COOLDOWN_MS) return;
  lastOverflowReplanWallMs = nowMs;
  // A plan made after the overflow has already evaluated these jobs.
  const pending = fullBins.some((bin) => {
    const deferred =
      state.route.trigger === "bin_overflow_alert" && state.route.unassigned.some((job) => job.id === bin.id);
    return !deferred && state.vehicles[0].loadLitres + bin.capacityLitres <= state.vehicles[0].capacityLitres;
  });
  if (!pending) return;
  state.route = replanMidTrip(state, "bin_overflow_alert");
  engineEvent(state, "route.revised", state.route.id, "Route reviewed for overflow priority.");
}

// ─── Mock citizen live location ──────────────────────────────────────────────
// The mock citizen wanders slowly around Whitefield. Every move updates the
// state's userLocation and — while the truck is driving with this round's
// handover still pending — re-runs ACO + A* so the vehicle follows the citizen.
// Servicing/at-depot phases skip the mid-trip replan: the daily plan already
// starts from the newest position.
function maybeDriftUser(state: DemoState) {
  if (!state.userLocation || state.dayCycle.phase === "servicing") return;
  const nowMs = Date.now();
  if (nowMs - lastUserDriftWallMs < USER_DRIFT_WALL_MS) return;
  lastUserDriftWallMs = nowMs;
  const user = state.userLocation;
  const step = driftUserLocation(user.location, userDriftSeq++);
  user.location = step.location;
  user.updatedAt = state.now;
  engineEvent(
    state,
    "citizen.location_updated",
    user.id,
    `Mock citizen moved ~${step.meters} m within Whitefield; live GPS updated.`,
  );
  if (state.dayCycle.phase !== "en_route") return;
  const stops = state.route.routes[0]?.stops ?? [];
  const pendingPickup = stops.find(
    (s) => s.kind === "pickup" && s.status !== "collected" && s.status !== "blocked" && s.status !== "skipped",
  );
  if (!pendingPickup) return;
  state.route = replanMidTrip(state, "citizen_location_update");
  engineEvent(state, "route.revised", state.route.id, "Route recomputed for the citizen's updated live location.");
}

function finishStop(state: DemoState, manual = false) {
  const dc = state.dayCycle;
  const stop = state.route.routes[0].stops[dc.nextStopIndex];
  const vehicle = state.vehicles[0];
  const bin = state.bins.find((b) => b.id === stop.workId);
  const litres = bin ? Math.round((bin.capacityLitres * bin.fillPercent) / 100) : stop.volumeLitres;
  if (vehicle.loadLitres + litres > vehicle.capacityLitres) {
    // A bin can grow between planning and arrival. Never empty waste
    // that cannot actually fit in the truck.
    stop.status = "skipped";
    dc.pendingReplan = "capacity_changed";
  } else {
    vehicle.loadLitres += litres;
    dc.litresCollectedToday += litres;
    dc.completedStops = (dc.completedStops ?? 0) + 1;
    state.now = plusSeconds(state.now, 60 * stop.serviceMinutes);
    stop.status = "collected";
    if (bin) {
      bin.fillPercent = 0;
      bin.status = "available";
      bin.lastUpdatedAt = state.now;
      delete bin.overflowedAt;
      dc.binsServicedToday++;
      dc.binsServicedTotal++;
      append(state, "bin.collected", bin.id, `Emptied ${bin.label} · ${litres} L collected.`);
    } else if (stop.kind === "signal" || stop.kind === "pickup") {
      if (stop.kind === "pickup" && state.userLocation) state.userLocation.servedOnDay = dc.day;
      state.signals = state.signals.map((s) => (s.id === stop.workId ? { ...s, status: "collected" } : s));
      append(state, "signal.collected", stop.workId, `Pickup completed at ${stop.locality}.`);
    } else if (manual) {
      state.proofs.unshift({
        id: "proof-api-" + crypto.randomUUID(),
        reportId: stop.workId,
        stopId: stop.id,
        capturedAt: state.now,
        status: "pending_sync",
        note: "Before and after photos required.",
        source: SYNTHETIC_SOURCE,
      });
    } else {
      ensureDemoEvidence();
      const [beforeAssetId, afterAssetId] = DEMO_EVIDENCE.map((e) => e.id);
      state.proofs.unshift({
        id: "proof-auto-" + crypto.randomUUID(),
        reportId: stop.workId,
        stopId: stop.id,
        capturedAt: state.now,
        status: "accepted",
        beforeAssetId,
        afterAssetId,
        gps: stop.location,
        gpsMode: "demo",
        checklist: { segregated: true, areaSwept: true, accessClear: true },
        note: "Synthetic demo evidence from automatic collection.",
        source: SYNTHETIC_SOURCE,
      });
      state.reports = state.reports.map((r) => (r.id === stop.workId ? { ...r, status: "cleaned" } : r));
      append(
        state,
        "cleanup.proof_accepted",
        stop.workId,
        `Auto-collected ${stop.label} with synthetic evidence.`,
      );
      append(state, "notification.citizen", stop.workId, "Please confirm the cleanup.");
    }
  }
  dc.phase = "en_route";
  dc.nextStopIndex++;
  dc.manualService = false;
  dc.dwellUntilWallMs = 0;
  vehicle.status = "en_route";
  const next = state.route.routes[0].stops[dc.nextStopIndex];
  if (next) {
    next.status = "en_route";
    const report = state.reports.find((r) => r.id === next.workId);
    if (report) report.status = "en_route";
  }
  if (dc.pendingReplan) {
    state.route = replanMidTrip(state, dc.pendingReplan);
    append(state, "route.revised", state.route.id, "Updated route after service.");
  }
  state.lastAction = state.route.routes[0].stops[dc.nextStopIndex]?.label ?? "Returning to depot";
}

function arrive(state: DemoState, manual = false) {
  const dc = state.dayCycle;
  const stop = state.route.routes[0].stops[dc.nextStopIndex];
  const target = state.route.roadPathByVehicle[0].stopDistancesKm[dc.nextStopIndex];
  if (manual) state.now = plusSeconds(state.now, travelMinutes(Math.max(0, target - dc.progressKm)) * 60);
  dc.progressKm = target;
  dc.phase = "servicing";
  dc.manualService = manual;
  dc.dwellUntilWallMs = Date.now() + (manual ? 120000 : DWELL_WALL_MS);
  stop.status = "arrived";
  Object.assign(state.vehicles[0], {
    status: "collecting",
    location: { ...stop.location },
    lastSeenAt: state.now,
  });
  state.lastAction = "Collecting at " + stop.label;
  append(state, "stop.arrived", stop.id, state.lastAction);
}

function drive(state: DemoState, seconds: number) {
  const dc = state.dayCycle;
  const entry = state.route.roadPathByVehicle[0];
  if (!entry) return;
  const vehicle = state.vehicles[0];
  const stopKm = entry.stopDistancesKm[dc.nextStopIndex];
  const end = stopKm ?? entry.distanceKm;
  const km = Math.min(Math.max(0, end - dc.progressKm), (TRUCK_SPEED_KMH * seconds) / 3600);
  state.now = plusSeconds(state.now, travelMinutes(km) * 60);
  growBins(state, km / TRUCK_SPEED_KMH);
  dc.progressKm += km;
  const at = pointAtDistance(entry.path, dc.progressKm, roadFactorFor(state.route.roadGeometrySource));
  if (at) Object.assign(vehicle, { location: at.location, heading: at.bearing, lastSeenAt: state.now });
  if (dc.progressKm + 1e-8 < end) return;
  if (stopKm !== undefined) return arrive(state);
  dc.progressKm = entry.distanceKm;
  dc.phase = "at_depot";
  dc.nextDepartureInMinutes = 16 * 60;
  vehicle.status = "available";
  vehicle.location = { ...(dc.depot ?? vehicle.location) };
  state.route.status = "completed";
  state.lastAction = `Day ${dc.day} complete · ${dc.litresCollectedToday} L collected`;
  append(state, "day.completed", "scenario-mahadevapura", state.lastAction);
}

function engineTick() {
  const state = structuredClone(getState());
  const dc = state.dayCycle;

  // Residents dump waste day and night, in every phase - an instant fill jump
  // on top of the continuous trickle, logged for the audit feed.
  if (Date.now() - lastDumpWallMs >= DUMP_INTERVAL_WALL_MS) {
    lastDumpWallMs = Date.now();
    const dump = householdDump(state, dumpSeq++);
    if (dump) {
      const after = Math.round(state.bins.find((b) => b.id === dump.binId)?.fillPercent ?? 0);
      engineEvent(
        state,
        "waste.dumped",
        dump.binId,
        `Resident dumped ~${dump.litres} L at ${dump.binLabel}; bin now at ${after}%.`,
      );
    }
  }
  maybeDriftUser(state);
  handleOverflows(state);
  if (dc.phase === "en_route") {
    drive(state, TRAVEL_SIM_SECONDS_PER_WALL);
  } else if (dc.phase === "servicing") {
    if (Date.now() >= dc.dwellUntilWallMs) finishStop(state, dc.manualService);
  } else if (dc.phase === "at_depot") {
    // Overnight fast-forward: waste accumulates, countdown to the next shift.
    state.now = plusSeconds(state.now, OVERNIGHT_SIM_SECONDS_PER_WALL);
    growBins(state, OVERNIGHT_SIM_SECONDS_PER_WALL / 3600);
    dc.nextDepartureInMinutes = Math.max(0, dc.nextDepartureInMinutes - OVERNIGHT_SIM_SECONDS_PER_WALL / 60);
    const added = Math.round(
      state.bins.reduce((sum, b) => sum + (b.capacityLitres * (b.fillRatePerHour ?? 4)) / 100, 0) * 4,
    );
    handleOverflows(state);
    state.lastAction = `Depot; next collection in ${Math.floor(dc.nextDepartureInMinutes / 60)}h ${dc.nextDepartureInMinutes % 60}m (overnight fast-forward)`;
    if (dc.nextDepartureInMinutes <= 0) {
      // New day: plan a fresh route from the overnight bin fills.
      dc.day++;
      dc.phase = "en_route";
      dc.progressKm = 0;
      dc.nextStopIndex = 0;
      dc.litresCollectedToday = 0;
      dc.binsServicedToday = 0;
      dc.dayStartedAt = state.now;
      dc.nextDepartureInMinutes = 0;
      state.vehicles[0].loadLitres = 0;
      state.vehicles[0].status = "en_route";
      dc.blockedWorkIds = [];
      dc.completedStops = 0;
      dc.distanceBeforePlanKm = 0;
      delete dc.pendingReplan;
      state.route = planRoutes(state, "daily_cycle");
      state.lastAction = `Day ${dc.day}; route planned for ${state.route.routes[0]?.stops.length ?? 0} stops from overnight demand`;
      engineEvent(
        state,
        "day.started",
        "scenario-mahadevapura",
        `Day ${dc.day}: households added ~${added} L overnight; new route planned for ${state.route.routes[0]?.stops.length ?? 0} stops.`,
      );
    }
  }
  setState(state);
}

export function startDayEngine() {
  if (root.__wasteDayEngine) return;
  root.__wasteDayEngine = setInterval(() => {
    try {
      engineTick();
    } catch {
      /* keep the demo alive on tick errors */
    }
  }, ENGINE_INTERVAL_MS);
}
// Only run the live engine inside the Node server runtime — never during
// `next build` static analysis, where a ticking interval would be discarded
// anyway and could leave build workers holding timers.
if (process.env.NEXT_PHASE !== "phase-production-build" && process.env.NEXT_RUNTIME !== "edge") {
  startDayEngine();
}

export function setState(state: DemoState) {
  root.__wasteDemoState = state;
  return state;
}

export function reset() {
  lastOverflowReplanWallMs = 0;
  lastDumpWallMs = Date.now();
  dumpSeq = 0;
  userDriftSeq = 0;
  lastUserDriftWallMs = Date.now();
  const generation = (root.__wasteResetGeneration ?? 0) + 1;
  root.__wasteResetGeneration = generation;
  const next = createDemoState();
  next.route = planRoutes(next, "seed_reset", true);
  // Fresh scenario: drop demo-scoped uploads so orphaned evidence cannot be
  // referenced by the reset state; event cursors keep climbing so sync
  // clients stay correctly ordered across resets.
  root.__wasteUploads = new Map();
  next.events[0] = {
    ...next.events[0],
    id: `evt-api-reset-${generation}`,
    cursor: (getState().events.at(-1)?.cursor ?? 0) + 1,
  };
  return setState(next);
}
export function tick(seconds = 30) {
  const state = structuredClone(getState());
  if (state.dayCycle.phase === "en_route") drive(state, seconds);
  else if (state.dayCycle.phase === "servicing" && !state.dayCycle.manualService) finishStop(state);
  state.tick = (state.tick ?? 0) + 1;
  append(state, "demo.ticked", "scenario-mahadevapura", `Simulation stepped (tick ${state.tick}).`);
  return setState(state);
}
export function createSignal(input: {
  type: "have_waste" | "waste_outside";
  category: string;
  amountBand: "small" | "medium" | "large";
  location: { lat: number; lng: number };
}) {
  const state = structuredClone(getState());
  const signal: WasteSignal = {
    id: `sig-api-${crypto.randomUUID().slice(0, 8)}`,
    type: input.type,
    category: input.category,
    amountBand: input.amountBand,
    locality: "Whitefield",
    location: input.location,
    status: "queued",
    createdAt: state.now,
    source: SYNTHETIC_SOURCE,
  };
  state.signals.unshift(signal);
  append(state, "signal.created", signal.id, "Citizen signal received.");
  state.route = replanMidTrip(state, "new_citizen_signal");
  append(
    state,
    state.dayCycle.pendingReplan ? "route.queued" : "route.revised",
    state.route.id,
    state.dayCycle.pendingReplan
      ? "Route change queued until departure."
      : "Route recomputed after citizen demand.",
  );
  setState(state);
  return { signal, etaMinutes: signal.etaMinutes, route: state.route };
}

export function createReport(input: {
  title: string;
  category: string;
  location: { lat: number; lng: number };
  hygiene: "none" | "low" | "moderate" | "high" | "severe";
  obstruction: "none" | "partial" | "significant" | "traffic_lane";
  photoAssetId: string;
}) {
  if (!hasUploadedAsset(input.photoAssetId, "citizen")) throw new Error("REPORT_ASSET_NOT_FOUND");
  const state = structuredClone(getState());
  const id = `rep-api-${crypto.randomUUID().slice(0, 8)}`;
  const report = makeCitizenReport({
    id,
    title: input.title,
    category: input.category,
    location: input.location,
    photoUrl: input.photoAssetId,
    hygiene: input.hygiene === "none" ? "low" : input.hygiene,
    obstruction: input.obstruction,
    now: state.now,
    source: SYNTHETIC_SOURCE,
  });
  state.reports.unshift(report);
  append(state, "report.submitted", id, "Citizen report submitted with persisted photo and priority audit.");
  append(state, "priority.updated", id, `Priority calculated at ${report.priority.audit.effectiveScore}.`);
  state.route = replanMidTrip(state, "new_garbage_report");
  append(
    state,
    state.dayCycle.pendingReplan ? "route.queued" : "route.revised",
    state.route.id,
    state.dayCycle.pendingReplan ? "Report queued until departure." : "Route revised after report.",
  );
  setState(state);
  return { report, priority: report.priority, route: state.route };
}
export function reoptimize(trigger = "manual") {
  const state = structuredClone(getState());
  state.route = replanMidTrip(state, trigger);
  append(state, "route.revised", state.route.id, `Route revised: ${trigger}.`);
  setState(state);
  return state.route;
}
export function publish() {
  const state = structuredClone(getState());
  state.route = { ...state.route, status: "published", version: state.route.version + 1 };
  append(state, "route.published", state.route.id, "Route revision published to collectors.");
  setState(state);
  return state.route;
}
export function actOnStop(stopId: string, action: "arrived" | "blocked" | "collected") {
  const state = structuredClone(getState());
  const dc = state.dayCycle;
  const stop = state.route.routes[0]?.stops[dc.nextStopIndex];
  if (!stop || stop.id !== stopId || dc.phase === "at_depot") throw new Error("NOT_FOUND");
  const workId = stop.workId;
  if (action === "arrived") {
    if (dc.phase !== "en_route") throw new Error("INVALID_STATUS_TRANSITION");
    arrive(state, true);
  } else if (action === "collected") {
    if (dc.phase !== "servicing" || stop.status !== "arrived") throw new Error("INVALID_STATUS_TRANSITION");
    const bin = state.bins.find((b) => b.id === stop.workId);
    if (
      bin &&
      state.vehicles[0].loadLitres + Math.round((bin.capacityLitres * bin.fillPercent) / 100) >
        state.vehicles[0].capacityLitres
    ) {
      finishStop(state, true);
      setState(state);
      throw new Error("CAPACITY_CHANGED");
    }
    finishStop(state, true);
  } else {
    (dc.blockedWorkIds ??= []).push(workId);
    dc.phase = "en_route";
    dc.manualService = false;
    dc.dwellUntilWallMs = 0;
    state.vehicles[0].status = "en_route";
    state.route = replanMidTrip(state, "blocked_access");
    append(state, "route.revised", state.route.id, "Blocked stop deferred until the next shift.");
    append(
      state,
      "notification.citizen",
      workId,
      "Collector could not access the site. Dispatch has been notified.",
    );
  }
  append(state, `route_stop.${action}`, stopId, `Collector marked stop ${action}.`);
  setState(state);
  return {
    stopId,
    workId,
    action,
    proofRequired: action === "collected" && stop.kind === "report",
    report: state.reports.find((r) => r.id === workId),
  };
}

export function acceptProof(
  stopId: string,
  input: {
    beforeAssetId: string;
    afterAssetId: string;
    gps: { lat: number; lng: number };
    gpsMode: "captured" | "demo";
    checklist: Record<string, boolean>;
  },
) {
  const state = structuredClone(getState());
  const proof = state.proofs.find((p) => p.stopId === stopId && p.status === "pending_sync");
  if (!proof) throw new Error("PROOF_NOT_PENDING");
  if (!input.beforeAssetId || !input.afterAssetId || !Object.values(input.checklist).every(Boolean))
    throw new Error("PROOF_INCOMPLETE");
  if (!hasUploadedAsset(input.beforeAssetId, "collector") || !hasUploadedAsset(input.afterAssetId, "collector"))
    throw new Error("PROOF_ASSET_NOT_FOUND");
  proof.status = "accepted";
  proof.beforeAssetId = input.beforeAssetId;
  proof.afterAssetId = input.afterAssetId;
  proof.gps = input.gps;
  proof.gpsMode = input.gpsMode;
  proof.checklist = input.checklist;
  proof.note = `Before/after evidence accepted at ${input.gps.lat.toFixed(4)}, ${input.gps.lng.toFixed(4)} (${input.gpsMode === "demo" ? "labelled demo stop coordinate" : "device-captured GPS"}) with checklist.`;
  state.reports = state.reports.map((r) => (r.id === proof.reportId ? { ...r, status: "cleaned" } : r));
  append(
    state,
    "cleanup.proof_accepted",
    proof.reportId,
    `Cleanup proof accepted after persisted evidence, ${input.gpsMode === "demo" ? "labelled demo coordinates" : "device-captured GPS"}, and checklist validation.`,
  );
  setState(state);
  return { proof, report: state.reports.find((r) => r.id === proof.reportId) };
}
export function confirmReport(reportId: string, outcome: "cleaned" | "partial" | "still_present") {
  const state = structuredClone(getState());
  const report = state.reports.find((r) => r.id === reportId);
  if (!report) throw new Error("NOT_FOUND");
  if (report.status !== "cleaned") throw new Error("INVALID_STATUS_TRANSITION");
  report.status = outcome === "cleaned" ? "confirmed" : "reopened";
  append(
    state,
    outcome === "cleaned" ? "report.confirmed" : "report.reopened",
    reportId,
    outcome === "cleaned" ? "Citizen confirmed cleanup." : "Citizen reopened incomplete cleanup.",
  );
  if (outcome !== "cleaned") state.route = replanMidTrip(state, "citizen_reopened");
  setState(state);
  return report;
}
export function idempotent<T>(key: string, work: () => T): T {
  const cache = (root.__wasteIdempotency ??= new Map());
  const cached = cache.get(key);
  if (cached !== undefined) {
    /* LRU: refresh recency so active keys are never evicted */ cache.delete(key);
    cache.set(key, cached);
    return cached as T;
  }
  const value = work();
  cache.set(key, value);
  if (cache.size > IDEMPOTENCY_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  return value;
}
export function hasUploadedAsset(id: string, role?: UploadedAsset["role"]) {
  const cache = root.__wasteUploads;
  const asset = cache?.get(id);
  if (!asset) return false;
  if (role && role !== "system" && asset.role !== role && asset.role !== "system") return false;
  /* LRU touch */ if (cache) {
    cache.delete(id);
    cache.set(id, asset);
  }
  return asset.bytes.byteLength > 0;
}
export function getUploadedAsset(id: string) {
  return root.__wasteUploads?.get(id) ?? null;
}
export function registerUploadedAsset(id: string, asset: UploadedAsset) {
  const cache = (root.__wasteUploads ??= new Map());
  if (cache.has(id)) cache.delete(id);
  cache.set(id, asset);
  while (cache.size > UPLOAD_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}
