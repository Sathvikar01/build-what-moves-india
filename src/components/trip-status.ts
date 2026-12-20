import type { DemoState } from "../domain/types";
import { travelMinutes, DEMO_TIME_SCALE, TRUCK_SPEED_KMH } from "../domain/travel";

export const formatKm = (km: number) => (km < 1 ? Math.round(km * 1000) + " m" : km.toFixed(1) + " km");

export function tripStatusFor(state: DemoState, replayKm?: number) {
  const lead = state.route.roadPathByVehicle[0];
  if (!lead) return null;
  const dc = state.dayCycle;
  const replay = replayKm !== undefined;
  const stops = state.route.routes.find((r) => r.vehicleId === lead.vehicleId)?.stops ?? [];
  const parked = !replay && dc.phase === "at_depot";
  const totalKm = lead.distanceKm;
  const progressKm = Math.min(totalKm, replayKm ?? dc.progressKm);
  const remainingKm = totalKm - progressKm;
  const servicing = !replay && dc.phase === "servicing";
  const index = replay ? lead.stopDistancesKm.findIndex((d) => d > progressKm) : dc.nextStopIndex;
  const nextStopIndex = parked || !stops[index] ? null : index;
  const nextStopKm = nextStopIndex === null ? null : lead.stopDistancesKm[index];
  const nextStopLabel = nextStopIndex === null ? null : stops[index].label;
  const legKm = Math.max(0, (nextStopKm ?? totalKm) - progressKm);
  const etaToNextMinutes = Math.ceil(travelMinutes(legKm));
  let service = 0;
  const arrivals = stops.map((stop, i) => {
    if (nextStopIndex === null || i < index) return null;
    const minutes = Math.ceil(travelMinutes(Math.max(0, lead.stopDistancesKm[i] - progressKm)) + service);
    service += stop.serviceMinutes;
    return minutes;
  });
  const label =
    parked || (replay && remainingKm === 0)
      ? "At depot"
      : nextStopIndex === null
        ? "Returning to depot"
        : (servicing ? "Collecting at " : "Next · ") + (index + 1) + ". " + nextStopLabel;
  const sub = parked
    ? "Next shift in " + Math.ceil(dc.nextDepartureInMinutes / 60) + " hr"
    : (servicing ? "Collection in progress" : formatKm(legKm) + " · " + etaToNextMinutes + " min") +
      " · " +
      (state.route.roadGeometrySource === "osm_overpass" ? "OSM roads" : "Demo grid") +
      (replay ? "" : " · " + TRUCK_SPEED_KMH + " km/h · " + DEMO_TIME_SCALE + "×");
  return {
    totalKm,
    remainingKm,
    progressKm,
    servicing,
    parked,
    replay,
    arrivals,
    legKm,
    nextStopIndex,
    nextStopKm,
    nextStopLabel,
    etaToNextMinutes,
    etaMinutes: Math.ceil(travelMinutes(remainingKm) + service),
    label,
    sub,
  };
}
export type TripStatus = NonNullable<ReturnType<typeof tripStatusFor>>;

// The pilot simulates one resident. A truck's next job may be for someone
// else, so a pickup estimate must be tied to that resident's requested work.
export function pickupStatusFor(state: DemoState, trip = tripStatusFor(state)) {
  const latest = state.signals.find((signal) => signal.id.startsWith("sig-api-"));
  const workId = latest?.id ?? "user-pickup";
  const index = state.route.routes[0]?.stops.findIndex((s) => s.workId === workId) ?? -1;
  const collected = latest
    ? latest.status === "collected"
    : state.userLocation?.servedOnDay === state.dayCycle.day;
  const etaMinutes = trip?.arrivals[index] ?? null;
  const reason = state.route.unassigned.find((item) => item.id === workId)?.reason;
  const status = collected
    ? "collected"
    : reason?.startsWith("Outside")
      ? "outside_pilot"
      : reason?.startsWith("Blocked")
        ? "blocked"
        : etaMinutes === null
          ? "queued"
          : "assigned";
  return { workId, status, etaMinutes };
}
