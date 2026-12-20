import { osmRoads } from "../../../src/data/osm-roads";

// Use the very same unsimplified edges as A*. Both layers are projected by
// Leaflet at the current zoom, so no image resizing or tile vintage can shift them.
export const dynamic = "force-static";
export function GET() {
  const major: number[][][] = [],
    minor: number[][][] = [];
  for (const [kind, , coords] of osmRoads.ways) {
    const points: number[][] = [];
    for (let i = 0; i < coords.length; i += 2) points.push([coords[i], coords[i + 1]]);
    (["primary", "secondary", "trunk", "tertiary"].includes(kind) ? major : minor).push(points);
  }
  return Response.json(
    { major, minor },
    { headers: { "Cache-Control": "public,max-age=3600, must-revalidate" } },
  );
}
