# Bengaluru Smart Waste

Mahadevapura collection requests, field dispatch and cleanup confirmation. The Next.js app starts empty. The public map shows the street network. Accounts, jobs, photos, sessions, write receipts and the current dispatch are stored in PostgreSQL.

## Try it in one browser

Run `npm ci` and `npm run dev`, or open a Vercel preview. Go to `/login` and pick Resident, BBMP operations or Collector. Use the role selector in the header to switch between them. For a pickup, tap the map as a resident. Under BBMP → Vehicle routes, pick a collector, enter a vehicle registration and capacity, choose depot coordinates, then calculate and publish. Switch to the assigned collector. Field actions still check GPS. The relief collector is available for testing transfers.

The selected role belongs to the tab. Requests, photos, GPS fixes and routes persist in IndexedDB for this browser and origin. Anyone with access to that browser profile can see test records. Use test photos and locations. Sign out and select **Clear test data** to erase them. The role picker issues no server session. **Use account sign-in** opens the PostgreSQL flow.

Vercel production and normal production builds disable browser testing. To run the preview test locally without a database, use `VMH_BROWSER_TEST=1 npm run build` followed by `VMH_BROWSER_TEST=1 npx playwright test e2e/browser.spec.ts`. Rebuild normally before running the database suite.

## Run locally with PostgreSQL

Use Node.js 22.13 or newer and PostgreSQL 16 or newer. Create a dedicated database and export its connection string in the shell. The database CLI reads the environment directly.

```sh
npm ci
createdb vmh
export DATABASE_URL="postgresql://localhost/vmh"
npm run db -- migrate
npm run dev
```

Open [localhost:3000](http://localhost:3000) and choose **Use account sign-in** to create an account. Every new account is a resident. There are no default passwords. Missing database configuration leaves the public pages accessible and returns HTTP 503 from the readiness check.

## Configure deployment

1. Use separate PostgreSQL databases for development, preview and production. Configure encrypted connections with certificate verification, connection pooling, backups and a restore test. Keep the private `vmh` schema out of public data APIs.
2. Set server-only `DATABASE_URL` for the target environment. Set `APP_ORIGIN` to the canonical HTTPS origin without a trailing slash if a proxy changes the request host or protocol. Set `NEXT_PUBLIC_SITE_URL` for social links. Leave the canonical production origin out of preview deployments with different hostnames.
3. Run `npm run db -- migrate` once against the target database using a migration account. The migration is transactional and safe to repeat. Use a restricted runtime account with schema usage, table read/write and sequence access. The browser never needs a database credential.
4. Deploy as a Next.js Node application. Use `npm run build` and `npm start` for self-hosting. Check `GET /api/health` for HTTP 200 and `data.ready` before enabling signups. Use HTTPS for location services and secure cookies. Configure upstream request-size and rate limits, including a 4.2 MB multipart body limit. Only trust forwarded client IPs set by your hosting platform.
5. Register separate staff accounts. Verify the staff member and their account ID independently before granting access. From an administrator shell run the commands below. Role changes revoke existing sessions. Staff must sign in again.

```sh
npm run db -- accounts
npm run db -- role <verified-account-uuid> bbmp
npm run db -- role <verified-account-uuid> collector
```

Use `citizen` to remove staff access or `disable` to block an account. The account list shows the latest 100 registrations. There is no email-based recovery. Provide a support process for lost accounts. Schedule `npm run db -- cleanup` daily to remove expired sessions and limits and unattached photos older than 24 hours. Set a retention policy for attached photos, location records, accounts, audit data and backups before collecting real submissions. Monitor database size, pool saturation, rejected GPS fixes and server errors.

## Start a collection round

- Residents choose GPS or tap the actual site on the map. Pickups enter the queue. Hotspot reports require an image. The status view shows the resident's own requests and the most recent pickup estimate.
- Operations staff review hotspots in **Priority queue**. Verify ordinary waste and enter volume in litres. Keep unsuitable jobs out of general collection. Arrange specialist handling separately. Enter field readings under **Bin readings**. The exact bin label identifies subsequent readings.
- Under **Vehicle routes**, enter the registration, collector username, truck capacity and depot coordinates. Calculate, inspect the stop order and any unassigned jobs, then publish. The preview controls affect only the browser. The assigned collector can be replaced during a round without losing progress.
- Collectors acknowledge the route, share GPS for the current leg or submit one position, and confirm arrival near the numbered street pin. The collection site may be set back from the street. Mark blocked stops to defer them. Record the collection and submit separate before and after photos, a location fix and checklist for reports. Return to the depot to finish.
- Residents confirm cleanup or reopen their report. Incoming jobs and blocked stops remain available for the next round.

## Routing and data limits

One active truck and depot are supported. The planner considers up to 16 eligible jobs per batch and selects up to 8 stops within load, 45 km round-trip and 480 minute limits. Field bin readings enter the queue at 80%. Full bins are prioritised. Household and kerbside requests use 70 L and 160 L estimates. Time estimates use 25 km/h plus service time. They do not account for traffic.

The public service map at `/#collection` renders a local SVG built from the street extract even when JavaScript is disabled. Leaflet adds locality selection and requests detailed tiles from OpenStreetMap. If tiles fail, the local map stays interactive. Neither the database nor the streets API is needed for the homepage map.

Both the private street canvas and route use [the same OpenStreetMap snapshot](src/data/osm-roads.ts), dated 22 August 2026. [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) provide the data under ODbL. Refresh with `node scripts/fetch-osm-roads.mjs` between rounds, test the updated snapshot and redeploy. The graph uses the road classes and one-way tags included in the extract. It omits live closures, full turn restrictions and vehicle-specific clearance. Check access in the field.

The server projects locations onto connected street segments within 250 m. Directed A* supplies both the cost matrix and the final polyline. GPS updates must match the active leg within 100 m. Arrival, proof and depot return require a fix within 250 m. Browser positions and photos are user-submitted evidence, with no hardware attestation. GPS sharing works in the foreground. Bin readings are manual. The placement view groups demand by locality for field review.

## Verify

```sh
npm run lint
npm test
npm run build
npx playwright install chromium
createdb vmh_e2e_local
export DATABASE_URL="postgresql://localhost/vmh_e2e_local"
npm run db -- migrate
npm run test:e2e
```

Use a new empty local database named `vmh_e2e_*` for each browser run. Unset production origins for this test. Playwright starts the production server on port 3140. It creates independent resident, operations and collector sessions and checks authorization, duplicate submissions, route publication and transfer, evidence, blocked access, bin updates and depot return. The map check compares visible SVG route samples with the street canvas at different zoom levels, after pan and wheel events and after refitting. Test fixtures stay under `src/fixtures` and have no runtime entry point.
