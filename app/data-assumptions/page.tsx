import { allowBrowserTest } from "../../src/client/browser-session";
import Link from "next/link";
export default function Service() {
  return (
    <main className="wrap service-info">
      <Link className="secondary-button" href="/">
        ← Bengaluru Smart Waste
      </Link>
      <p className="eyebrow">Mahadevapura · Bengaluru</p>
      <h1>Service & privacy</h1>
      <h2>Requesting collection</h2>
      <p>
        Use your location at the pickup site. Requests must be within the supported area and 250 metres of a
        connected street. Household pickups enter the queue directly. Operations staff review photographed
        hotspots before assigning ordinary waste to a truck.
      </p>
      <h2>Following a request</h2>
      <p>
        Check your workspace for progress and review the collector’s photos after cleanup. Choose “Still
        present” or “Partly cleaned” to reopen a report. Pickup estimates use the last recorded position,
        planned service times and a travel speed of 25 km/h. Traffic and road closures can change them.
      </p>
      {allowBrowserTest && (
        <>
          <h2>Browser testing</h2>
          <p>
            Test roles share requests, photos and GPS records in this browser. Anyone using this browser
            profile can view them. Use test data only. Sign out and choose Clear test data to remove local
            records.
          </p>
        </>
      )}
      <h2>Photos and location</h2>
      <p>
        We store your username, a password hash, requests, coordinates, photos and action history. Uploads are
        re-encoded to remove metadata. Avoid including faces, vehicle plates and personal details. Staff can
        review service records. Collectors see assigned jobs while their route is active. The public map shows
        streets and localities. Your browser requests map tiles from OpenStreetMap, which receives your IP
        address and the area in view. Private pickup locations and vehicle positions stay off the public map.
      </p>
      <h2>Staff access</h2>
      <p>
        New accounts are for residents. The service administrator assigns staff access after checking
        identity. Collectors can submit a position, confirm a stop or opt into GPS sharing for the current leg
        while the route page is visible. Sign out on shared devices.
      </p>
      <h2>Street data</h2>
      <p>
        Routes use a local snapshot from{" "}
        <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>. Check local signs
        and access restrictions before driving. Bin levels reflect the latest recorded readings.
      </p>
    </main>
  );
}
