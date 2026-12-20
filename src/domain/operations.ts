import type {
  Vehicle,
  SmartBin,
  WasteSignal,
  GarbageReport,
  RoutePlan,
  PlacementRecommendation,
  CleanupProof,
  DayCycle,
  ActivityEvent,
} from "./types";
export type Role = "citizen" | "collector" | "bbmp";
export type Account = { id: string; name: string; role: Role };
export type Operations = {
  now: string;
  vehicles: Vehicle[];
  bins: SmartBin[];
  signals: WasteSignal[];
  reports: GarbageReport[];
  route: RoutePlan;
  recommendations: PlacementRecommendation[];
  proofs: CleanupProof[];
  events: ActivityEvent[];
  lastAction: string;
  dayCycle: DayCycle;
  pickup?: { status: string; etaMinutes?: number };
  assignedCollector?: string;
  collectorName?: string;
  acknowledged?: boolean;
};
export function emptyOperations(now: string): Operations {
  return {
    now,
    vehicles: [],
    bins: [],
    reports: [],
    signals: [],
    events: [],
    proofs: [],
    recommendations: [],
    lastAction: "No dispatch activity yet.",
    dayCycle: {
      day: 0,
      phase: "at_depot",
      progressKm: 0,
      nextStopIndex: 0,
      dayStartedAt: now,
      dwellUntilWallMs: 0,
      litresCollectedToday: 0,
      binsServicedToday: 0,
      binsServicedTotal: 0,
      nextDepartureInMinutes: 0,
    },
    route: {
      id: "",
      version: 0,
      status: "completed",
      algorithm: "multi-signal-aco-inspired-v1",
      seed: 0,
      trigger: "awaiting_dispatch",
      generatedAt: now,
      weights: { smartBinFill: 0, citizenDemand: 0, reportSeverity: 0, urbanDensity: 0, travelEfficiency: 0 },
      routes: [],
      unassigned: [],
      totalDistanceKm: 0,
      totalMinutes: 0,
      fallbackUsed: false,
      distanceMode: "osm_overpass",
      roadPath: [],
      roadDistanceKm: 0,
      roadPathByVehicle: [],
      roadGeometrySource: "osm_overpass",
    },
  };
}
