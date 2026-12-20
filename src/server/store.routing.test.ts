import { expect, it, describe } from "vitest";
import { emptyOperations } from "../domain/operations";
import { plan, matchFix, roadside } from "./store";
import { tripStatusFor } from "../components/trip-status";
import { MAHADEVAPURA_LOCATIONS } from "../data/locations";
import { realRoadTrip, getRoadNetwork } from "./road-network";
import { pointAtDistance } from "../domain/road-graph";

const source = { kind: "field" as const, label: "Test", isSynthetic: false };
const depot = { lat: 12.9685, lng: 77.7358 };
const site = MAHADEVAPURA_LOCATIONS.itplGate.location;
function assigned() {
  const s = emptyOperations(new Date().toISOString());
  s.dayCycle.depot = roadside(depot);
  s.vehicles = [
    {
      id: "truck",
      label: "Truck",
      type: "auto_tipper",
      status: "available",
      capacityLitres: 1200,
      loadLitres: 0,
      location: s.dayCycle.depot,
      heading: 0,
      lastSeenAt: s.now,
      source,
    },
  ];
  return s;
}
describe("field dispatch", () => {
  it("starts with no invented jobs, vehicles, or routes", () => {
    const state = emptyOperations("");
    expect(state.vehicles).toEqual([]);
    expect(() => plan(state)).toThrow("Assign");
    const s = assigned();
    plan(s);
    expect(s.route.routes[0].stops).toEqual([]);
    expect(s.route.roadPathByVehicle).toEqual([]);
  });
  it("keeps full bins first, rejects overload and leaves the reported location intact", () => {
    const s = assigned();
    for (const [i, fill] of [80, 100, 79].entries())
      s.bins.push({
        id: "b" + i,
        label: "Bin",
        locality: "Whitefield",
        location: site,
        capacityLitres: 1100,
        fillPercent: fill,
        status: "filling",
        accepted: [],
        lastUpdatedAt: s.now,
        source,
      });
    plan(s);
    const { stops } = s.route.routes[0];
    expect(stops.map((x) => x.workId)).toEqual(["b1"]);
    expect(s.route.unassigned.map((x) => x.id)).toEqual(["b0"]);
    expect(s.bins[1].location).toEqual(site);
    const trip = s.route.roadPathByVehicle[0];
    expect(trip.path[0]).toEqual(trip.path.at(-1));
    expect(trip.stopPoints[0]).toEqual(stops[0].location);
    expect(trip.stopPoints[0]).not.toEqual(site);
    expect(tripStatusFor(s)?.arrivals[0]).toBeGreaterThan(0);
  });
  it("keeps distinct visits to a shared roadside point and respects batch and shift limits", () => {
    const s = assigned();
    for (let i = 0; i < 18; i++)
      s.signals.push({
        id: "sig" + i,
        type: "have_waste",
        category: "mixed",
        amountBand: "small",
        locality: "Whitefield",
        location: site,
        status: "queued",
        createdAt: s.now,
        source,
      });
    plan(s);
    const trip = s.route.roadPathByVehicle[0];
    expect(trip.stopPoints).toHaveLength(8);
    expect(new Set(trip.stopDistancesKm).size).toBe(1);
    expect(s.route.unassigned).toHaveLength(10);
    const eta = tripStatusFor(s)!.arrivals;
    expect(eta[7]! - eta[0]!).toBe(35);
  });
  it("matches GPS to the active leg and rejects distant fixes and locations", () => {
    const trip = realRoadTrip(getRoadNetwork(), [depot, site, depot]);
    const half = trip.stopDistancesKm[0] / 2;
    const fix = pointAtDistance(trip.path, half, 1.25)!.location;
    expect(matchFix(trip.path, 0, trip.stopDistancesKm[0], fix)).toBeCloseTo(half, 4);
    expect(() => matchFix(trip.path, 0, half, { lat: 12.91, lng: 77.66 })).toThrow("GPS");
    expect(() => roadside({ lat: 0, lng: 0 })).toThrow("250 m");
  });
  it("generates complete directed distances for a full dispatch batch", { timeout: 60000 }, () => {
    const s = assigned();
    const points = Object.values(MAHADEVAPURA_LOCATIONS);
    for (let i = 0; i < 16; i++) {
      const { locality, location } = points[i % points.length];
      s.signals.push({
        id: "sig" + i,
        type: "have_waste",
        category: "mixed",
        amountBand: "small",
        locality,
        location: { lat: location.lat + (i >= points.length ? 0.0003 : 0), lng: location.lng },
        status: "queued",
        createdAt: s.now,
        source,
      });
    }
    plan(s);
    expect(s.route.routes[0].stops.length).toBeGreaterThan(0);
    expect(s.route.roadDistanceKm).toBeLessThanOrEqual(45);
    expect(s.route.roadGeometrySource).toBe("osm_overpass");
  });
});
