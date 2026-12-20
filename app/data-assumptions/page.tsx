import Link from "next/link";
import { ArrowLeft, Database, Map, Route, ShieldCheck, Trash2 } from "lucide-react";
import { priorityConfig } from "../../src/domain/priority";

const sources = [
  {
    title: "Pilot boundary + population",
    body: "Current GBA 2025 Bengaluru East City Corporation, Mahadevapura Assembly wards 28–50. Official ward report total: 408,815 people across 23 wards.",
    href: "https://www.bbmp.gov.in/maps/",
    label: "Official corporation maps",
  },
  {
    title: "Roads, place names, POIs and exclusions",
    body: "OpenStreetMap supplies roads, localities, building-density proxies, water, rail and highway features. © OpenStreetMap contributors, ODbL 1.0.",
    href: "https://www.openstreetmap.org/copyright",
    label: "OpenStreetMap attribution",
  },
  {
    title: "Demographic context",
    body: "Historical context comes from Census of India PCA 2011. Current pilot counts use the official 2025 delimitation report.",
    href: "https://censusindia.gov.in/nada/index.php/catalog/6763/study-description",
    label: "Census India PCA",
  },
];
export default function AssumptionsPage() {
  return (
    <main className="assumptions-page">
      <header>
        <Link href="/">
          <ArrowLeft />
          Back to role switch
        </Link>
        <span className="demo-badge">Evidence + limits</span>
      </header>
      <div className="assumptions-hero">
        <p className="eyebrow">Mahadevapura pilot</p>
        <h1>How the demo works</h1>
        <p>
          This pilot keeps real Bengaluru geography separate from clearly labelled synthetic operations. No BBMP
          official live vehicle or smart-bin feed is connected to this demo.
        </p>
      </div>
      <div className="assumption-grid">
        {sources.map((s) => (
          <article className="assumption-card" key={s.title}>
            <Map />
            <h2>{s.title}</h2>
            <p>{s.body}</p>
            <a href={s.href} target="_blank" rel="noreferrer">
              {s.label} ↗
            </a>
          </article>
        ))}
      </div>
      <section className="method-section">
        <div className="method-intro">
          <Database />
          <div>
            <p className="eyebrow">Explainable priority-v1</p>
            <h2>Ten observations. One additive result.</h2>
            <p>
              Missing observations contribute zero, remain visible and reduce coverage. Coverage below 60% or
              missing safety fields requires manual review. Biomedical or chemical waste and traffic-lane blockage
              activate a separate floor of 90.
            </p>
          </div>
        </div>
        <div className="table-scroll">
          <table className="data-table">
            <caption>Complete priority factor configuration</caption>
            <thead>
              <tr>
                <th>Factor</th>
                <th>Weight</th>
                <th>Normalization</th>
              </tr>
            </thead>
            <tbody>
              {priorityConfig.factorDefinitions.map((f) => (
                <tr key={f.key}>
                  <th scope="row">{f.label}</th>
                  <td>{f.weight}</td>
                  <td>{f.normalization}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="method-section route-method">
        <div className="method-intro">
          <Route />
          <div>
            <p className="eyebrow">Route algorithm</p>
            <h2>How stops are assigned</h2>
          </div>
        </div>
        <div className="assumption-grid compact-grid">
          <article>
            <strong>Search</strong>
            <p>
              Up to 24 rounds of 10 ants use seed 4242 to combine bin fill, demand, severity, density and travel
              efficiency.
            </p>
          </article>
          <article>
            <strong>Adaptation</strong>
            <p>Base weights 24/22/24/15/15 respond to current urgency. Pheromone decays by 30% each round.</p>
          </article>
          <article>
            <strong>Travel</strong>
            <p>
              The demo uses a local OpenStreetMap snapshot, short connectors to street nodes and a simulated speed
              of 25 km/h. Arrival estimates include time at earlier stops.
            </p>
          </article>
          <article>
            <strong>Guardrails</strong>
            <p>Capacity and stop limits are enforced. Deferred jobs appear under Vehicle routes with a reason.</p>
          </article>
        </div>
      </section>
      <section className="method-section">
        <div className="method-intro">
          <Trash2 />
          <div>
            <p className="eyebrow">Bin placement</p>
            <h2>How the city chooses bin sites</h2>
            <p>
              A 120 m EPSG:32643 pilot grid is scored for population, buildings, coverage gap, demand, reports,
              POIs, road and pedestrian access, and verified public land. Hard exclusions remove buildings,
              water/drains, rail/airport, unsafe highways and points within 150 m of a bin. Selected cells are
              diversified at 300 m.
            </p>
          </div>
        </div>
      </section>
      <section className="privacy-card">
        <ShieldCheck />
        <div>
          <h2>Privacy and demo authorization</h2>
          <p>
            Vehicles and seeded jobs are simulated. The demo shares reports, route locations and uploaded photos
            across sessions on one server. Use sample locations and photos. Signing in only selects a demo role.
          </p>
        </div>
      </section>
    </main>
  );
}
