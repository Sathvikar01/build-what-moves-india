import { osmRoads } from "../../src/data/osm-roads";
import { SERVICE_AREAS } from "../../src/data/locations";
import { ROAD_BOUNDS } from "../../src/domain/road-graph";

// Build once from the local OSM extract. The overview has no database,
// JavaScript or tile service dependency. Match Leaflet's Mercator projection.
export const dynamic = "force-static";
export function GET() {
  const { minLat, maxLat, minLng, maxLng } = ROAD_BOUNDS;
  const mercator = (lat: number) => (Math.asinh(Math.tan((lat * Math.PI) / 180)) * 180) / Math.PI;
  const top = mercator(maxLat),
    scale = 1200 / (maxLng - minLng);
  const height = Math.round((top - mercator(minLat)) * scale);
  const x = (lng: number) => Math.round((lng - minLng) * scale);
  const y = (lat: number) => Math.round((top - mercator(lat)) * scale);
  const arterial: string[] = [],
    local: string[] = [];
  for (const [kind, , coords] of osmRoads.ways) {
    let line = "",
      last = "";
    for (let i = 0; i < coords.length; i += 2) {
      const point = x(coords[i + 1]) + "," + y(coords[i]);
      if (point !== last) line += (line ? " " : "M") + point;
      last = point;
    }
    (["primary", "secondary", "trunk", "tertiary"].includes(kind) ? arterial : local).push(line);
  }
  const labels = SERVICE_AREAS.map(
    ({ label, location }) => `<text x="${x(location.lng)}" y="${y(location.lat)}">${label}</text>`,
  ).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 ${height}">
 <title>Mahadevapura streets, Bengaluru</title>
 <style>#labels{display:none}#labels:target{display:block}</style>
 <rect width="100%" height="100%" fill="#dae7de"/>
 <g fill="none" stroke-linecap="round" stroke-linejoin="round">
 <path stroke="#ffffff" stroke-width="2.6" d="${local.join("")}"/>
 <defs><path id="main" d="${arterial.join("")}"/></defs><use href="#main" stroke="#caa96e" stroke-width="7"/>
 <use href="#main" style="stroke:#ffebaf;stroke-width:5"/>
 </g>
 <g id="labels" font-family="sans-serif" font-weight="bold" font-size="32" text-anchor="middle" fill="#103c34" stroke="white" stroke-width="7" paint-order="stroke">${labels}</g>
 </svg>`;
  return new Response(svg, {
    headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=86400" },
  });
}
