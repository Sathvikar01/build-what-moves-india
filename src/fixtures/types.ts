import type {GeoPoint,SourceMeta,Vehicle,SmartBin,WasteSignal,GarbageReport,RoutePlan,PlacementRecommendation,CleanupProof,DayCycle} from "../domain/types";
// A resident/household dumping waste into a bin. The day-cycle engine creates
// these so the fill jump is visible on the map (pulsing person marker) and in
// the audit feed, on top of the continuous per-bin trickle growth.
export interface WasteDump { id: string; binId: string; binLabel: string; locality: string; location: GeoPoint; litres: number; at: string }
export interface DemoEvent { id: string; cursor: number; type: string; entityId: string; version: number; occurredAt: string; message: string }

// The mock citizen's live position. Labelled synthetic telemetry: the day-cycle
// engine drifts it around Whitefield, and it enters every route plan as a
// "pickup" work stop so ACO/A* route the vehicle to the citizen too.
// `servedOnDay` records the last day the truck completed that handover so the
// stop disappears from later replans until the next simulated day.
export interface UserLocation {
  id: string; label: string; locality: string;
  location: GeoPoint;
  updatedAt: string;
  servedOnDay?: number;
  source: SourceMeta;
}

export interface DemoState {
  seed: number; now: string; tick: number; vehicles: Vehicle[]; bins: SmartBin[]; signals: WasteSignal[];
  reports: GarbageReport[]; route: RoutePlan; recommendations: PlacementRecommendation[]; proofs: CleanupProof[];
  dumps: WasteDump[];
  userLocation?: UserLocation;
  events: DemoEvent[]; selectedReportId?: string; lastAction: string; dayCycle: DayCycle;
}
