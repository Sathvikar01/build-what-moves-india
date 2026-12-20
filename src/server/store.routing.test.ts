import { describe, expect, it } from "vitest";
import { pickupStatusFor, tripStatusFor } from "../components/trip-status";
import { pointAtDistance } from "../domain/road-graph";
import { actOnStop, createSignal, getState, reoptimize, reset, tick } from "./store";
import { optimizeRoutes } from "../domain/optimizer";
import { toWorkStops } from "../data/demo";
import { buildRoadNetwork, realRoadTrip } from "./road-network";

describe("day-cycle routing", () => {
  it("reaches stops at the recorded road distance, including in replay", () => {
    const state = reset();
    const lead = state.route.roadPathByVehicle[0];
    expect(state.route.totalDistanceKm).toBeCloseTo(lead.distanceKm, 2);
    expect(lead.path.length).toBeGreaterThan(100);
    for (const [i, km] of lead.stopDistancesKm.entries()) {
      const position = pointAtDistance(lead.path, km, 1.25)!.location;
      expect(position.lat).toBeCloseTo(lead.stopPoints[i].lat, 7);
      expect(position.lng).toBeCloseTo(lead.stopPoints[i].lng, 7);
      expect(tripStatusFor(state, km - 0.001)?.nextStopIndex).toBe(i);
    }
    expect(tripStatusFor(state, lead.stopDistancesKm.at(-1)! + 0.01)?.nextStopIndex).toBeNull();
    expect(tripStatusFor(state, lead.distanceKm)?.remainingKm).toBe(0);
  });
  it("preserves repeated addresses and doesn't count a drive-by as an arrival", () => {
    const a = { lat: 0, lng: 0 },
      b = { lat: 0, lng: 0.01 },
      c = { lat: 0, lng: 0.02 };
    const roads = buildRoadNetwork([
      { type: "way", geometry: [a, b, c].map((p) => ({ lat: p.lat, lon: p.lng })) },
    ]);
    const t = realRoadTrip(roads, [a, c, b, b, a]);
    expect(t.stopDistancesKm[0]).toBeCloseTo(t.distanceKm / 2);
    expect(t.stopDistancesKm[1]).toBeCloseTo(t.distanceKm * 0.75);
    expect(t.stopDistancesKm[2]).toBe(t.stopDistancesKm[1]);
  });
  it("replans from the current coordinate without changing the depot or skipping work", () => {
    const state = reset();
    const first = state.route.routes[0].stops[0];
    actOnStop(first.id, "arrived");
    expect(getState().vehicles[0].location).toEqual(first.location);
    expect(tripStatusFor(getState())?.etaToNextMinutes).toBe(0);
    actOnStop(first.id, "collected");
    const moved = tick(30);
    const current = moved.route.routes[0].stops[1];
    const plan = reoptimize();
    expect(plan.roadPath[0]).toEqual(moved.vehicles[0].location);
    expect(plan.roadPath.at(-1)).toEqual(state.vehicles[0].location);
    expect(plan.routes[0].stops[0].id).toEqual(current.id);
    expect(plan.routes[0].stops.some((s) => s.id === first.id)).toBe(false);
    expect(plan.routes[0].stops.length).toBeLessThanOrEqual(7);
    expect(getState().dayCycle).toMatchObject({ progressKm: 0, nextStopIndex: 0 });
  });
  it("defers changes during service and excludes blocked work across replans", () => {
    const state = reset();
    const [first, second] = state.route.routes[0].stops;
    expect(() => actOnStop(second.id, "arrived")).toThrow();
    actOnStop(first.id, "arrived");
    createSignal({ type: "have_waste", category: "dry", amountBand: "small", location: second.location });
    expect(getState().route.version).toBe(state.route.version);
    actOnStop(first.id, "collected");
    expect(getState().dayCycle.completedStops).toBe(1);
    expect(getState().vehicles[0].loadLitres).toBe(state.vehicles[0].loadLitres + first.volumeLitres);
    const blocked = getState().route.routes[0].stops[0];
    actOnStop(blocked.id, "blocked");
    const plan = reoptimize();
    expect(plan.routes[0].stops.some((s) => s.id === blocked.id)).toBe(false);
    expect(plan.unassigned.filter((w) => w.id === blocked.workId)).toHaveLength(1);
  });
  it("keeps manual proof tied to the serviced report and returns to base", () => {
    const state = reset();
    for (const stop of state.route.routes[0].stops) {
      actOnStop(stop.id, "arrived");
      actOnStop(stop.id, "collected");
      if (stop.kind === "report") {
        expect(getState().proofs[0].stopId).toBe(stop.id);
        expect(toWorkStops(getState()).some((s) => s.id === stop.workId)).toBe(false);
      }
    }
    expect(tripStatusFor(getState())?.nextStopIndex).toBeNull();
    for (let i = 0; i < 10 && getState().dayCycle.phase !== "at_depot"; i++) tick(300);
    expect(getState().dayCycle.phase).toBe("at_depot");
    expect(getState().vehicles[0].location).toEqual(state.vehicles[0].location);
  });
  it("counts overflow loads and the return leg against hard limits", () => {
    const state = reset();
    const [stop] = toWorkStops(state);
    const truck = { ...state.vehicles[0], loadLitres: 0, capacityLitres: 1000 };
    const work = ["a", "b"].map((id) => ({ ...stop, id, volumeLitres: 600 }));
    const options = { forceFirstWorkIds: ["a", "b"] };
    const plan = optimizeRoutes([truck], work, "overflow", 4242, undefined, options);
    expect(plan.routes[0].stops.map((s) => s.workId)).toEqual(["a"]);
    expect(plan.routes[0].projectedLoadLitres).toBe(600);
    const far = optimizeRoutes([truck], work, "overflow", 4242, undefined, {
      ...options,
      roadDistanceMatrix: {
        fromVehicle: { [truck.id]: { a: 23, b: 23 } },
        betweenStops: {},
        toDepot: { a: 23, b: 23 },
      },
    });
    expect(far.unassigned).toHaveLength(2);
  });
});

it("keeps GPS requests outside the pilot off the driving path", () => {
  reset();
  const { signal, route } = createSignal({
    type: "have_waste",
    category: "dry",
    amountBand: "small",
    location: { lat: 12.94, lng: 77.51 },
  });
  expect(route.unassigned).toContainEqual({ id: signal.id, reason: "Outside the pilot road network." });
  expect(signal.etaMinutes).toBeUndefined();
  expect(pickupStatusFor(getState())).toMatchObject({ status: "outside_pilot", etaMinutes: null });
  expect(route.roadPath.every((p) => p.lng > 77.6)).toBe(true);
});
