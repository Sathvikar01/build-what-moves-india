import { describe, expect, it } from "vitest";
import { bearingDegrees, pathLengthKm, pointAtDistance, slicePath } from "./road-graph";
describe("pointAtDistance + bearingDegrees", () => {
  it("interpolates along the path and reports direction of travel", () => {
    const path = [
      { lat: 12.97, lng: 77.74 },
      { lat: 12.98, lng: 77.74 },
    ];
    const total = pathLengthKm(path);
    const mid = pointAtDistance(path, total / 2);
    expect(mid).not.toBeNull();
    expect(mid!.location.lat).toBeCloseTo(12.975, 3);
    expect(mid!.bearing).toBeCloseTo(0, 0); // heading due north
    const east = pointAtDistance(
      [
        { lat: 12.97, lng: 77.74 },
        { lat: 12.97, lng: 77.75 },
      ],
      0.2,
    );
    expect(east!.bearing).toBeCloseTo(90, 0);
    expect(pointAtDistance(path, total * 5)!.location).toEqual(path.at(-1));
  });

  it("bearing covers the southern heading too", () => {
    expect(bearingDegrees({ lat: 12.98, lng: 77.74 }, { lat: 12.97, lng: 77.74 })).toBeCloseTo(180, 0);
  });
});

describe("slicePath", () => {
  const path = [
    { lat: 12.97, lng: 77.74 },
    { lat: 12.98, lng: 77.74 },
    { lat: 12.98, lng: 77.75 },
  ];
  it("returns the full path when the range covers it", () => {
    const total = pathLengthKm(path);
    const sliced = slicePath(path, 0, total);
    expect(sliced.length).toBe(3);
    expect(sliced[0]).toEqual(path[0]);
    expect(sliced.at(-1)).toEqual(path.at(-1));
  });
  it("interpolates cut points at exact distances", () => {
    const leg1 = pathLengthKm([path[0], path[1]]);
    const sliced = slicePath(path, leg1 / 2, leg1 + pathLengthKm([path[1], path[2]]) / 2);
    expect(sliced.length).toBe(3);
    expect(sliced[0].lat).toBeCloseTo(12.975, 3);
    expect(sliced[1]).toEqual(path[1]);
    expect(sliced.at(-1)!.lng).toBeCloseTo(77.745, 3);
  });
  it("returns empty for an inverted range", () => {
    expect(slicePath(path, 2, 1)).toEqual([]);
  });
});
