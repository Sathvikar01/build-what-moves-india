import { haversineKm } from "./geo";
import type { GeoPoint } from "./types";

export const ROAD_BOUNDS = { minLat: 12.91, maxLat: 13.0, minLng: 77.66, maxLng: 77.775 };

export function pathLengthKm(path: GeoPoint[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += haversineKm(path[i - 1], path[i]);
  return total;
}

// Position at a given travelled distance (km) along the path, plus the bearing
// of the segment being travelled — used by the map to move and rotate trucks.
export function pointAtDistance(
  path: GeoPoint[],
  distanceKm: number,
  roadFactor = 1,
): { location: GeoPoint; bearing: number } | null {
  if (path.length < 2) return null;
  let remaining = Math.max(0, distanceKm);
  for (let i = 1; i < path.length; i++) {
    const segKm = haversineKm(path[i - 1], path[i]) / roadFactor;
    if (remaining <= segKm) {
      const t = segKm === 0 ? 0 : remaining / segKm;
      const from = path[i - 1];
      const to = path[i];
      const bearing = bearingDegrees(from, to);
      return {
        location: { lat: from.lat + (to.lat - from.lat) * t, lng: from.lng + (to.lng - from.lng) * t },
        bearing,
      };
    }
    remaining -= segKm;
  }
  const last = path.at(-1)!;
  const prev = path.at(-2)!;
  return { location: last, bearing: bearingDegrees(prev, last) };
}

export function bearingDegrees(from: GeoPoint, to: GeoPoint): number {
  const rad = Math.PI / 180;
  const y = Math.sin((to.lng - from.lng) * rad) * Math.cos(to.lat * rad);
  const x =
    Math.cos(from.lat * rad) * Math.sin(to.lat * rad) -
    Math.sin(from.lat * rad) * Math.cos(to.lat * rad) * Math.cos((to.lng - from.lng) * rad);
  return (Math.atan2(y, x) * 180) / Math.PI;
}

// Sub-path between two travelled distances, in the same km metric that
// produced those distances. Interpolate both ends so adjacent slices join.
export function slicePath(points: GeoPoint[], fromKm: number, toKm: number, roadFactor = 1): GeoPoint[] {
  if (points.length < 2 || toKm <= fromKm) return [];
  const km = (a: GeoPoint, b: GeoPoint) => haversineKm(a, b) / roadFactor;
  const out: GeoPoint[] = [];
  let cum = 0;
  let started = false;
  for (let i = 1; i < points.length; i++) {
    const segKm = km(points[i - 1], points[i]);
    const segEnd = cum + segKm;
    if (!started && segEnd >= fromKm) {
      const t = segKm === 0 ? 0 : Math.max(0, fromKm - cum) / segKm;
      out.push({
        lat: points[i - 1].lat + (points[i].lat - points[i - 1].lat) * t,
        lng: points[i - 1].lng + (points[i].lng - points[i - 1].lng) * t,
      });
      started = true;
    }
    if (started) {
      if (segEnd >= toKm) {
        const t = segKm === 0 ? 1 : Math.min(1, (toKm - cum) / segKm);
        out.push({
          lat: points[i - 1].lat + (points[i].lat - points[i - 1].lat) * t,
          lng: points[i - 1].lng + (points[i].lng - points[i - 1].lng) * t,
        });
        return out;
      }
      out.push(points[i]);
    }
    cum = segEnd;
  }
  return out.length ? out : [];
}
