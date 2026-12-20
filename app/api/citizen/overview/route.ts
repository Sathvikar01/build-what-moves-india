import { getState } from "../../../../src/server/store";
import { pickupStatusFor } from "../../../../src/components/trip-status";
import { ok, requireRole } from "../../../../src/server/http";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const denied = requireRole(request, ["citizen"]);
  if (denied) return denied;
  const s = getState();
  const trip = pickupStatusFor(s);
  return ok(
    {
      zone: {
        name: "Mahadevapura pilot",
        wards: [28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50],
      },
      vehicles: s.vehicles
        .filter((v) => v.status !== "offline")
        .map((v) => ({
          ...v,
          location: { lat: Number(v.location.lat.toFixed(3)), lng: Number(v.location.lng.toFixed(3)) },
        })),
      nextCollection: { vehicleId: s.vehicles[0].id, ...trip },
      nearbyBins: s.bins.slice(0, 5),
      myReports: s.reports.filter((r) => r.id.startsWith("rep-api-") || r.id.startsWith("rep-citizen-")),
      activity: s.events.slice(-20),
      syntheticTelemetry: true,
    },
    200,
    s.events.at(-1)?.cursor,
  );
}
