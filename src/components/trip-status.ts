import type { Operations } from "../domain/operations";
import { travelMinutes, TRUCK_SPEED_KMH } from "../domain/travel";

export const formatKm = (km: number) => (km < 1 ? Math.round(km * 1000) + " m" : km.toFixed(1) + " km");

export function tripStatusFor(state: Operations, replayKm?: number) {
  const lead = state.route.roadPathByVehicle[0];
  if (!lead) return null;
  const dc = state.dayCycle;
  const replay = replayKm !== undefined;
  const stops = state.route.routes.find((r) => r.vehicleId === lead.vehicleId)?.stops ?? [];
  const parked = !replay && dc.phase === "at_depot" && state.route.status !== "proposed";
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
    ? "Ready for dispatch"
    : (servicing ? "Collection in progress" : formatKm(legKm) + " · " + etaToNextMinutes + " min") +
      " · Estimate at " +
      TRUCK_SPEED_KMH +
      " km/h";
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
