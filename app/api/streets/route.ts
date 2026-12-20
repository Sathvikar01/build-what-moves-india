import { osmRoads } from "../../../src/data/osm-roads";
import { MAHADEVAPURA_LOCATIONS } from "../../../src/data/locations";

// A local, tile-independent basemap for the pilot. The Leaflet image bounds
// and the baked snapshot share the same Web Mercator projection.
export const dynamic = "force-static";
export function GET() {
  const { south, north, west, east } = osmRoads.bbox;
  const mercator = (lat: number) => Math.asinh(Math.tan((lat * Math.PI) / 180));
  const x = (lng: number) => Math.round(((lng - west) / (east - west)) * 2400);
  const y = (lat: number) =>
    Math.round(((mercator(north) - mercator(lat)) / (mercator(north) - mercator(south))) * 1920);
  const paths = ["", ""];
  for (const [kind, , coords] of osmRoads.ways) {
    const major = ["primary", "secondary", "trunk", "tertiary"].includes(kind);
    let d = "";
    for (let i = 0; i < coords.length; i += 2) d += (i === 0 ? "M" : "L") + x(coords[i + 1]) + "," + y(coords[i]);
    paths[Number(major)] += d;
  }
  const labels = Object.values(MAHADEVAPURA_LOCATIONS)
    .slice(0, 8)
    .map(({ label, location }) => `<text x="${x(location.lng)}" y="${y(location.lat)}">${label}</text>`)
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1920" viewBox="0 0 2400 1920" preserveAspectRatio="none">
  <rect width="2400" height="1920" fill="#e6eee7"/>
  <g stroke-linejoin="round" fill="none"><path d="${paths[0]}" stroke="#fff" stroke-width="3"/>
  <path d="${paths[1]}" stroke="#d2dbd0" stroke-width="9"/><path d="${paths[1]}" stroke="#fffdf5" stroke-width="6"/></g>
  <g font-family="sans-serif" text-anchor="middle" font-size="29" font-weight="bold" stroke="#fff" stroke-width="6" paint-order="stroke" fill="#627069">${labels}</g></svg>`;
  return new Response(svg, {
    headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public,max-age=86400" },
  });
}
