# Bengaluru Smart Waste interface

The shared header identifies the current workspace, account and language. The footer links to service coverage, privacy, sign-in or the current workspace, and OpenStreetMap attribution. Public pages contain no operational coordinates.

DM Sans and Noto Sans Kannada are self-hosted. Forest green indicates primary actions, blue shows the current leg, periwinkle shows upcoming streets, and dashed grey marks travel already completed. Numbered pins and the stop list share their visit order. The truck icon shows the last recorded position except during a labelled route preview. Use Fit map to recover the full extent. Dragging exits follow mode.

The homepage shows service localities below the banner. View map jumps to the map, and Fit map restores all localities. A first-party SVG keeps the street overview visible while the interactive map loads or when external tiles fail.

The routing map uses one Leaflet view, a local street canvas and an SVG route. Both layers use the same coordinates with simplification disabled. Keep the route on connected street segments, including the first and last metres. Show the submitted collection site separately. Do not draw connectors through buildings.

On narrow screens, the map and work panels stack. The stop list, location list, status text and form errors provide alternatives to map-only interaction. Test keyboard navigation, reduced motion, high pixel density and location denial when changing these views.
