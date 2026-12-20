import { z } from "zod";
import type { Account, Operations } from "./operations";
import { emptyOperations } from "./operations";
import type { GarbageReport, WasteSignal, GeoPoint, CleanupProof } from "./types";
import { hygieneRiskSchema, obstructionSchema, calculatePriority } from "./priority";
import { optimizeRoutes, type WorkStop } from "./optimizer";
import { ROAD_BOUNDS, pointAtDistance } from "./road-graph";
import { haversineKm } from "./geo";
import { travelMinutes } from "./travel";
import { getRoadNetwork, realRoadTrip, roadAccess } from "../server/road-network";
import { MAHADEVAPURA_LOCATIONS } from "../data/locations";

import { Problem } from "./problem";

const field = { kind: "field", label: "Field submission", isSynthetic: false } as const;
const location = z.object({
  lat: z.number().min(ROAD_BOUNDS.minLat).max(ROAD_BOUNDS.maxLat),
  lng: z.number().min(ROAD_BOUNDS.minLng).max(ROAD_BOUNDS.maxLng),
});
const category = z.string().trim().min(1).max(40);
// The optimizer's estimate includes a 1.25 road multiplier. GPS checks
// use great-circle metres, without that multiplier.
const metres = (a: GeoPoint, b: GeoPoint) => (haversineKm(a, b) * 1000) / 1.25;

export function roadside(p: GeoPoint) {
  const snap = roadAccess(getRoadNetwork(), p);
  if (!snap || metres(snap.point, p) > 250)
    throw new Problem(422, "Choose a location within 250 m of a supported street.");
  return snap.point;
}
function locality(p: GeoPoint) {
  return Object.values(MAHADEVAPURA_LOCATIONS).sort(
    (a, b) => metres(a.location, p) - metres(b.location, p),
  )[0].locality;
}
export function buildJob(path: string, input: unknown) {
  const now = new Date().toISOString();
  const common = z.object({ location, category }).parse(input);
  roadside(common.location);
  const base = { ...common, locality: locality(common.location), source: field, createdAt: now };
  let item: WasteSignal | GarbageReport;
  if (path === "signals") {
    const data = z
      .object({
        type: z.enum(["have_waste", "waste_outside"]),
        amountBand: z.enum(["small", "medium", "large"]),
      })
      .parse(input);
    item = { ...base, ...data, id: "sig-" + crypto.randomUUID(), status: "queued" };
  } else {
    const r = z
      .object({
        title: z.string().trim().min(3).max(120),
        hygiene: z.enum(["low", "moderate", "high", "severe"]),
        obstruction: z.enum(["none", "partial", "significant", "traffic_lane"]),
        photoAssetId: z.uuid(),
      })
      .parse(input);
    const id = "rep-" + crypto.randomUUID();
    item = {
      ...base,
      id,
      title: r.title,
      photoUrl: r.photoAssetId,
      status: "submitted",
      priority: calculatePriority({
        reportId: id,
        observedAt: now,
        hygieneRisk: r.hygiene,
        obstruction: r.obstruction,
        trafficLaneBlocked: r.obstruction === "traffic_lane",
        reportAgeHours: 0,
      }),
    };
  }
  return item;
}

export function workFor(state: Operations): WorkStop[] {
  const work: WorkStop[] = [];
  const waiting = new Set(state.proofs.filter((p) => p.status === "pending_sync").map((p) => p.reportId));
  for (const report of state.reports) {
    if (["confirmed", "cleaned", "submitted", "reopened"].includes(report.status) || waiting.has(report.id))
      continue;
    const audit = report.priority.audit;
    work.push({
      id: report.id,
      kind: "report",
      label: report.title,
      locality: report.locality,
      location: roadside(report.location),
      volumeLitres: Number(audit.factors.find((f) => f.key === "garbageAmount")?.rawValue ?? 0),
      serviceMinutes: 8,
      priorityScore: audit.effectiveScore,
      binFill: 0,
      citizenDemand: 0,
      reportSeverity: audit.effectiveScore / 100,
      urbanDensity: 0,
      priorityFactors: audit.factors.map(({ key, contribution, explanation }) => ({
        key,
        contribution,
        explanation,
      })),
    });
  }
  for (const s of state.signals) {
    if (["collected", "cancelled"].includes(s.status)) continue;
    work.push({
      id: s.id,
      kind: "signal",
      label: s.type === "have_waste" ? "Household pickup" : "Kerbside pickup",
      locality: s.locality,
      location: roadside(s.location),
      volumeLitres: { small: 70, medium: 160, large: 300 }[s.amountBand],
      serviceMinutes: 5,
      priorityScore: s.type === "have_waste" ? 55 : 72,
      binFill: 0,
      citizenDemand: 1,
      reportSeverity: 0,
      urbanDensity: 0,
    });
  }
  for (const bin of state.bins) {
    if (bin.status === "offline" || bin.fillPercent < 80) continue;
    work.push({
      id: bin.id,
      kind: "bin",
      label: bin.label,
      locality: bin.locality,
      location: roadside(bin.location),
      volumeLitres: Math.ceil((bin.capacityLitres * bin.fillPercent) / 100),
      serviceMinutes: 6,
      priorityScore: bin.fillPercent,
      binFill: bin.fillPercent / 100,
      citizenDemand: 0,
      reportSeverity: 0,
      urbanDensity: 0,
    });
  }
  return work;
}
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

function roadMatrixFor(state: Operations, work: WorkStop[]) {
  const fromVehicle: Record<string, Record<string, number>> = {};
  const betweenStops: Record<string, number> = {};
  const toDepot: Record<string, number> = {};
  const depot = state.dayCycle.depot ?? state.vehicles[0].location;
  for (const vehicle of state.vehicles) {
    fromVehicle[vehicle.id] = Object.fromEntries(
      work.map((s) => [s.id, roadKm(vehicle.location, s.location)]),
    );
  }
  for (const stop of work) {
    toDepot[stop.id] = roadKm(stop.location, depot);
    for (const target of work) {
      if (stop !== target) betweenStops[stop.id + ">" + target.id] = roadKm(stop.location, target.location);
    }
  }
  return { fromVehicle, betweenStops, toDepot };
}

// Dispatch reviews a bounded batch. Additional requests remain in the queue.
export function plan(state: Operations) {
  const v = state.vehicles[0],
    dc = state.dayCycle;
  if (!v || !dc.depot) throw new Problem(409, "Assign a vehicle and depot first.");
  const jobs = workFor(state)
    .filter((s) => !dc.blockedWorkIds?.includes(s.id))
    .reverse()
    .sort((a, b) => b.priorityScore - a.priorityScore);
  // Do not let oversize jobs monopolize the bounded road-distance batch.
  const oversize = jobs.filter((s) => s.volumeLitres > v.capacityLitres - v.loadLitres);
  const feasible = jobs.filter((s) => s.volumeLitres <= v.capacityLitres - v.loadLitres);
  const batch = feasible.slice(0, 16);
  const depot = dc.depot;
  const route = optimizeRoutes([v], batch, "dispatch", 1, state.route, {
    forceFirstWorkIds: batch.filter((s) => s.binFill === 1).map((s) => s.id),
    depot,
    roadDistanceMatrix: roadMatrixFor(state, batch),
    travelledKm: dc.distanceBeforePlanKm,
    completedStops: dc.completedStops,
    elapsedMinutes:
      dc.phase === "at_depot"
        ? 0
        : Math.max(0, (Date.parse(state.now) - Date.parse(dc.dayStartedAt)) / 60000),
  });
  for (const s of oversize)
    route.unassigned.push({ id: s.id, reason: "Requires more capacity than the assigned truck." });
  for (const s of feasible.slice(batch.length))
    route.unassigned.push({ id: s.id, reason: "Waiting for the next dispatch batch." });
  for (const id of dc.blockedWorkIds ?? [])
    route.unassigned.push({ id, reason: "Access blocked this shift." });
  route.id = crypto.randomUUID();
  const main = route.routes[0];
  const trip = realRoadTrip(getRoadNetwork(), [v.location, ...main.stops.map((s) => s.location), depot]);
  route.roadPathByVehicle = trip.path.length > 1 || main.stops.length ? [{ vehicleId: v.id, ...trip }] : [];
  route.roadPath = trip.path;
  route.roadDistanceKm = trip.distanceKm;
  route.distanceMode = route.roadGeometrySource = "osm_overpass";
  main.totalDistanceKm = route.totalDistanceKm = Number(trip.distanceKm.toFixed(2));
  main.totalMinutes = route.totalMinutes = Math.ceil(
    travelMinutes(trip.distanceKm) + main.stops.reduce((sum, s) => sum + s.serviceMinutes, 0),
  );
  for (const stop of main.stops) stop.distanceSource = "osm_overpass";
  state.acknowledged = false;
  dc.progressKm = 0;
  dc.nextStopIndex = 0;
  state.route = route;
}

// The same dispatch rules run inside a PostgreSQL transaction or a browser test transaction.
export interface DispatchStore {
  collectorId(name: string): Promise<string | undefined>;
  active(id: string | undefined): Promise<boolean>;
  status(id: string, status: string): Promise<void>;
  saveProof(proof: CleanupProof): Promise<void>;
  attachPair(user: Account, job: string, before: string, after: string): Promise<void>;
}
export async function manage(db: DispatchStore, state: Operations, path: string, input: unknown) {
  const route = state.route;
  const dc = state.dayCycle;
  if (path === "dispatch/assign") {
    if (route.status === "published" || dc.phase !== "at_depot")
      throw new Problem(409, "Complete the active shift first.");
    const r = z
      .object({
        label: z.string().trim().min(3).max(32),
        capacity: z.number().int().min(50).max(50000),
        collector: z.string().trim().toLowerCase(),
        depot: location,
      })
      .parse(input);
    const account = await db.collectorId(r.collector);
    if (!account) throw new Problem(422, "No active collector with that username.");
    const depot = roadside(r.depot);
    state.assignedCollector = account;
    state.collectorName = r.collector;
    state.vehicles = [
      {
        id: crypto.randomUUID(),
        label: r.label,
        capacityLitres: r.capacity,
        type: "auto_tipper",
        location: depot,
        status: "available",
        lastSeenAt: state.now,
        heading: 0,
        loadLitres: 0,
        source: field,
      },
    ];
    state.dayCycle = {
      ...emptyOperations(state.now).dayCycle,
      day: dc.day + 1,
      depot,
      binsServicedTotal: dc.binsServicedTotal,
    };
    state.route = { ...emptyOperations(state.now).route, version: route.version + 1 };
    return "Vehicle assigned";
  }
  if (path === "dispatch/bin") {
    const r = z
      .object({
        label: z.string().trim().min(2).max(70),
        capacity: z.number().int().min(1).max(50000),
        fill: z.number().min(0).max(100),
        location,
      })
      .parse(input);
    roadside(r.location);
    const prev = state.bins.find((b) => b.label === r.label);
    const id = prev?.id ?? "bin-" + crypto.randomUUID();
    if (route.status === "published" && route.routes[0].stops.some((s) => s.workId === id))
      throw new Problem(409, "Bin is on a published route.");
    state.bins = [
      ...state.bins.filter((b) => b.id !== id),
      {
        id,
        label: r.label,
        capacityLitres: r.capacity,
        location: r.location,
        locality: locality(r.location),
        fillPercent: r.fill,
        status: r.fill >= 94 ? "full" : r.fill >= 70 ? "filling" : "available",
        lastUpdatedAt: state.now,
        source: field,
        accepted: ["wet", "dry"],
      },
    ];
    if (route.status === "proposed")
      state.route = { ...emptyOperations(state.now).route, version: route.version + 1 };
    return "Bin reading saved";
  }
  const truck = state.vehicles[0];
  if (!truck) throw new Problem(409, "Assign a vehicle first.");
  if (path === "dispatch/transfer") {
    const { routeId, collector } = z
      .object({ routeId: z.uuid(), collector: z.string().trim().toLowerCase().min(3).max(40) })
      .parse(input);
    if (route.status !== "published" || routeId !== route.id)
      throw new Problem(409, "The assignment has changed.");
    const account = await db.collectorId(collector);
    if (!account || account === state.assignedCollector)
      throw new Problem(422, "Choose a different active collector.");
    state.assignedCollector = account;
    state.collectorName = collector;
    state.acknowledged = false;
    route.version++;
    route.id = crypto.randomUUID();
    truck.routeId = route.id;
    return "Collector reassigned";
  }
  if (path === "routing/optimize") {
    if (route.status === "published" || dc.phase !== "at_depot")
      throw new Problem(409, "Finish this round before planning another.");
    plan(state);
    return "Route calculated";
  }
  if (path === "routing/publish") {
    if (!(await db.active(state.assignedCollector)))
      throw new Problem(409, "Assign an active collector first.");
    const { version } = z.object({ version: z.number() }).parse(input);
    if (route.version !== version || route.status !== "proposed" || !route.routes[0]?.stops.length)
      throw new Problem(409, "Calculate a route with pending stops first.");
    route.status = "published";
    dc.phase = "en_route";
    dc.dayStartedAt = state.now;
    truck.status = "en_route";
    truck.routeId = route.id;
    for (const [i, stop] of route.routes[0].stops.entries()) {
      if (i === 0) stop.status = "en_route";
      await db.status(stop.workId, i === 0 ? "en_route" : "assigned");
    }
    return "Route published";
  }
  throw new Problem(404, "Unknown dispatch action.");
}

export function reviewReport(item: GarbageReport | undefined, id: string, input: unknown) {
  const { volume } = z
    .object({ volume: z.number().int().min(1).max(50000), ordinaryWaste: z.literal(true) })
    .parse(input);
  if (!item || !["submitted", "reopened"].includes(item.status))
    throw new Problem(409, "This report is no longer pending review.");
  const factors = item.priority.audit.factors;
  const observed = (key: string) => factors.find((f) => f.key === key)?.rawValue;
  const obstruction = obstructionSchema.parse(observed("obstruction"));
  item.priority = calculatePriority({
    reportId: id,
    observedAt: item.createdAt,
    calculatedAt: new Date().toISOString(),
    garbageAmountLitres: volume,
    obstruction,
    hygieneRisk: hygieneRiskSchema.parse(observed("hygieneRisk")),
    trafficLaneBlocked: String(obstruction) === "traffic_lane",
    verifiedSpecialWaste: "none",
    reportAgeHours: (Date.now() - Date.parse(item.createdAt)) / 3600000,
  });
  item.status = "acknowledged";
  return item;
}

// Match a real GPS sample to the unserved part of the current leg only.
// Reject stale or distant fixes instead of advancing the truck by a timer.
export function matchFix(path: GeoPoint[], start: number, end: number, fix: GeoPoint) {
  let offset = 0,
    best = Infinity,
    progress = start;
  const scale = Math.cos((fix.lat * Math.PI) / 180);
  for (let i = 1; i < path.length && offset <= end; i++) {
    const a = path[i - 1],
      b = path[i],
      km = metres(a, b) / 1000;
    if (km > 0 && offset + km >= start) {
      const dx = (b.lng - a.lng) * scale,
        dy = b.lat - a.lat;
      const t = Math.max(
        0,
        (start - offset) / km,
        Math.min(
          1,
          (end - offset) / km,
          ((fix.lng - a.lng) * scale * dx + (fix.lat - a.lat) * dy) / (dx * dx + dy * dy),
        ),
      );
      const d = metres({ lat: a.lat + t * dy, lng: a.lng + (b.lng - a.lng) * t }, fix);
      if (d < best) {
        best = d;
        progress = offset + km * t;
      }
    }
    offset += km;
  }
  if (path.length === 1 && metres(path[0], fix) <= 100) return start;
  if (best > 100) throw new Problem(422, "GPS is too far from the active road. Check your position.");
  return Math.min(end, progress);
}

export async function collect(
  db: DispatchStore,
  user: Account,
  state: Operations,
  path: string,
  input: unknown,
) {
  const { route, dayCycle: dc } = state;
  if (state.assignedCollector !== user.id || route.status !== "published")
    throw new Problem(403, "No published assignment.");
  const { routeId } = z.object({ routeId: z.string() }).parse(input);
  if (routeId !== route.id) throw new Problem(409, "This route has changed. Refresh and retry.");
  const truck = state.vehicles[0],
    trip = route.roadPathByVehicle[0],
    stops = route.routes[0].stops;
  const stop = stops[dc.nextStopIndex];
  if (path === "collector/acknowledge") {
    state.acknowledged = true;
    return "Route acknowledged";
  }
  if (path === "collector/location") {
    const { location: fix, sampledAt } = z
      .object({ location, sampledAt: z.number().optional() })
      .parse(input);
    if (dc.phase === "servicing" || (sampledAt != null && Math.abs(Date.now() - sampledAt) > 60000))
      throw new Problem(409, "Use a fresh GPS fix while travelling.");
    if (!stop && trip.distanceKm === 0) throw new Problem(409, "Already at depot.");
    dc.progressKm = matchFix(
      trip.path,
      dc.progressKm,
      trip.stopDistancesKm[dc.nextStopIndex] ?? trip.distanceKm,
      fix,
    );
    truck.location = pointAtDistance(trip.path, dc.progressKm, 1.25)?.location ?? truck.location;
    truck.lastSeenAt = state.now;
    return "Vehicle location updated";
  }
  if (path === "collector/finish") {
    if (stop || state.proofs.some((p) => p.status === "pending_sync"))
      throw new Problem(409, "Finish the remaining stops and evidence first.");
    const fix = z.object({ location }).parse(input).location;
    if (!dc.depot || metres(fix, dc.depot) > 250) throw new Problem(422, "Confirm return at the depot.");
    dc.progressKm = trip.distanceKm;
    dc.phase = "at_depot";
    route.status = "completed";
    truck.location = dc.depot;
    truck.lastSeenAt = state.now;
    truck.status = "available";
    truck.loadLitres = 0;
    dc.completedStops = 0;
    dc.distanceBeforePlanKm = 0;
    dc.blockedWorkIds = [];
    return "Returned to depot";
  }
  const [, , stopId, operation] = path.split("/");
  if (operation === "proof") {
    const proof = state.proofs.find((p) => p.stopId === stopId && p.status === "pending_sync");
    if (!proof) throw new Problem(409, "No pending proof for this stop.");
    const data = z
      .object({
        beforeAssetId: z.uuid(),
        afterAssetId: z.uuid(),
        gps: location,
        gpsMode: z.literal("captured"),
        checklist: z.object({
          segregated: z.literal(true),
          areaSwept: z.literal(true),
          accessClear: z.literal(true),
        }),
      })
      .parse(input);
    const report = state.reports.find((r) => r.id === proof.reportId);
    if (!report || metres(data.gps, report.location) > 250)
      throw new Problem(422, "Capture proof at the reported site.");
    await db.attachPair(user, proof.reportId, data.beforeAssetId, data.afterAssetId);
    const accepted: CleanupProof = {
      ...proof,
      ...data,
      status: "accepted",
      capturedAt: state.now,
      note: "Collector evidence submitted",
    };
    await db.saveProof(accepted);
    await db.status(proof.reportId, "cleaned");
    return "Cleanup evidence submitted";
  }
  if (state.proofs.some((p) => p.status === "pending_sync"))
    throw new Problem(409, "Complete pending evidence before the next stop.");
  if (operation !== "action" || !stop || stop.id !== stopId)
    throw new Problem(409, "The active stop changed.");
  const { action, location: fix } = z
    .object({ action: z.enum(["arrived", "collected", "blocked"]), location: location.optional() })
    .parse(input);
  if (action === "arrived") {
    if (stop.status !== "en_route" || !fix || metres(fix, stop.location) > 250)
      throw new Problem(422, "Confirm arrival within 250 m of the roadside stop.");
    stop.status = "arrived";
    dc.phase = "servicing";
    truck.status = "collecting";
    dc.progressKm = trip.stopDistancesKm[dc.nextStopIndex];
    truck.location = stop.location;
    truck.lastSeenAt = state.now;
    return "Collector arrived";
  }
  if (action === "collected") {
    if (stop.status !== "arrived" || state.proofs.some((p) => p.status === "pending_sync"))
      throw new Problem(409, "Confirm arrival and finish any pending evidence first.");
    if (truck.loadLitres + stop.volumeLitres > truck.capacityLitres)
      throw new Problem(409, "Truck capacity exceeded.");
    if (stop.kind === "report") {
      const proof: CleanupProof = {
        id: crypto.randomUUID(),
        reportId: stop.workId,
        stopId: stop.id,
        capturedAt: state.now,
        status: "pending_sync",
        note: "Awaiting collector photos",
        source: field,
      };
      await db.saveProof(proof);
    } else if (stop.kind === "bin") {
      const bin = state.bins.find((b) => b.id === stop.workId)!;
      bin.fillPercent = 0;
      bin.status = "available";
      bin.lastUpdatedAt = state.now;
      dc.binsServicedToday++;
      dc.binsServicedTotal++;
    } else await db.status(stop.workId, "collected");
    truck.loadLitres += stop.volumeLitres;
    dc.litresCollectedToday += stop.volumeLitres;
    dc.completedStops = (dc.completedStops ?? 0) + 1;
    stop.status = "collected";
    dc.nextStopIndex++;
  } else {
    stop.status = "blocked";
    (dc.blockedWorkIds ??= []).push(stop.workId);
    await db.status(stop.workId, stop.kind === "signal" ? "queued" : "acknowledged");
    // Keep the published suffix and remove the blocked detour from the path.
    const rest = stops.slice(dc.nextStopIndex + 1);
    const updated = realRoadTrip(getRoadNetwork(), [
      truck.location,
      ...rest.map((s) => s.location),
      dc.depot!,
    ]);
    route.roadPathByVehicle = [{ vehicleId: truck.id, ...updated }];
    route.roadPath = updated.path;
    route.roadDistanceKm = updated.distanceKm;
    route.totalDistanceKm = route.routes[0].totalDistanceKm = Number(updated.distanceKm.toFixed(2));
    route.totalMinutes = route.routes[0].totalMinutes = Math.ceil(
      travelMinutes(updated.distanceKm) + rest.reduce((a, s) => a + s.serviceMinutes, 0),
    );
    let load = truck.loadLitres,
      service = 0;
    route.routes[0].stops = rest.map((s, i) => {
      load += s.volumeLitres;
      const distanceKm = updated.stopDistancesKm[i] - (updated.stopDistancesKm[i - 1] ?? 0);
      const etaMinutes = Math.ceil(travelMinutes(updated.stopDistancesKm[i]) + service);
      service += s.serviceMinutes;
      return {
        ...s,
        sequence: i + 1,
        etaMinutes,
        distanceKm,
        explanation: "Access blocked at an earlier stop. Remaining stops keep their order.",
        capacityImpact: {
          volumeLitres: s.volumeLitres,
          projectedLoadLitres: load,
          utilizationPercent: (100 * load) / truck.capacityLitres,
        },
      };
    });
    route.routes[0].projectedLoadLitres = load;
    route.unassigned.push({ id: stop.workId, reason: "Blocked access" });
    route.version++;
    dc.nextStopIndex = 0;
    dc.progressKm = 0;
  }
  dc.phase = "en_route";
  truck.status = "en_route";
  const next = route.routes[0].stops[dc.nextStopIndex];
  if (next) {
    next.status = "en_route";
    await db.status(next.workId, "en_route");
  }
  return action === "blocked" ? "Access blocked" : "Collection recorded";
}
