"use client";

import { SERVICE_AREAS } from "../../src/data/locations";
import { Photo } from "../../src/components/photo";
import { isBrowserUser } from "../../src/client/browser-session";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDownUp,
  Check,
  ChevronRight,
  CircleGauge,
  Play,
  RadioTower,
  RotateCcwSquare,
  Route,
  Truck,
} from "lucide-react";
import { AtlasShell } from "../../src/components/atlas-shell";
import { BengaluruMap, type MapMarker } from "../../src/components/bengaluru-map";
import { PriorityAudit } from "../../src/components/priority-audit";
import { useOperations } from "../../src/components/operations-provider";
import { useRequireUser, useAuth } from "../../src/components/auth";
import { uiCopy } from "../../src/data/copy";
import { formatKm, tripStatusFor } from "../../src/components/trip-status";
import { EmptyState, SkeletonBlock } from "../../src/components/ui-bits";

type Tab = "overview" | "priority" | "routes" | "bins" | "placement";
const tabIds: Tab[] = ["overview", "priority", "routes", "bins", "placement"];

export default function BbmpPage() {
  const { ready } = useRequireUser("bbmp");
  const { state, locale, selectReport } = useOperations();
  const copy = uiCopy[locale].bbmp;
  const [tab, setTab] = useState<Tab>("overview");
  const tabNav = useRef<HTMLElement>(null);

  const ranked = [...state.reports]
    .filter((r) => r.status !== "confirmed")
    .sort((a, b) => b.priority.audit.effectiveScore - a.priority.audit.effectiveScore);
  const selected = state.reports.find((r) => r.id === state.selectedReportId) ?? ranked[0];
  const markers = useMemo<MapMarker[]>(
    () => [
      ...state.signals
        .filter((s) => s.status !== "collected")
        .map((s) => ({
          id: s.id,
          location: s.location,
          label: "Pickup",
          kind: "signal" as const,
          detail: s.status,
        })),
      ...state.vehicles.map((v) => ({
        id: v.id,
        label: v.label,
        location: v.location,
        kind: "vehicle" as const,
        detail: v.status.replaceAll("_", " "),
      })),
      ...state.bins.map((b) => ({
        id: b.id,
        label: b.label,
        location: b.location,
        kind: "bin" as const,
        detail: `${Math.round(b.fillPercent)}% full`,
        overflow: b.fillPercent >= 100,
      })),
      ...state.reports
        .filter((r) => r.status !== "confirmed")
        .map((r) => ({
          id: r.id,
          label: r.title,
          location: r.location,
          kind: "report" as const,
          detail: `${r.priority.audit.effectiveScore.toFixed(1)} · ${r.priority.audit.effectiveBand}`,
        })),
    ],
    [state],
  );
  const open = ranked.length,
    urgent = ranked.filter((r) => r.priority.audit.effectiveScore >= 75).length,
    full = state.bins.filter((b) => b.fillPercent >= 80).length;
  const tabs = useMemo(() => tabIds.map((id) => ({ id, label: copy.tabs[id] })), [copy]);

  function moveTab(delta: number) {
    const currentIndex = tabs.findIndex((t) => t.id === tab);
    const nextTab = tabs[(currentIndex + delta + tabs.length) % tabs.length];
    setTab(nextTab.id);
    const buttons = tabNav.current?.querySelectorAll("button");
    (buttons?.[tabs.findIndex((t) => t.id === nextTab.id)] as HTMLButtonElement | undefined)?.focus();
  }

  if (!ready)
    return (
      <AtlasShell role="bbmp">
        <div className="page-wrap">
          <SkeletonBlock rows={3} />
        </div>
      </AtlasShell>
    );

  return (
    <AtlasShell role="bbmp">
      <div lang={locale === "kn" ? "kn" : "en"}>
        <div className="ops-nav">
          <div>
            <strong>{copy.navTitle}</strong>
            <span>{copy.navSub}</span>
          </div>
          <nav
            aria-label="Operations sections"
            role="tablist"
            ref={tabNav}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") {
                e.preventDefault();
                moveTab(1);
              }
              if (e.key === "ArrowLeft") {
                e.preventDefault();
                moveTab(-1);
              }
            }}
          >
            {tabs.map((item) => (
              <button
                key={item.id}
                id={`tab-${item.id}`}
                role="tab"
                aria-selected={tab === item.id}
                aria-controls={`panel-${item.id}`}
                tabIndex={tab === item.id ? 0 : -1}
                className={tab === item.id ? "active" : ""}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </div>
        <div className="page-wrap ops-wrap" id="bbmp-main">
          {tab === "overview" && (
            <div className="live-banner">
              <RadioTower size={16} />
              <strong aria-live="polite">{state.lastAction}</strong>
              <span aria-hidden="true">
                {state.now &&
                  "Updated " +
                    new Date(state.now).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" }) +
                    " IST"}
              </span>
            </div>
          )}
          <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
            {tab === "overview" && (
              <>
                <section className="kpi-grid" aria-label="Live operations summary">
                  <Kpi
                    label={copy.kpis.open}
                    value={open}
                    detail={`${urgent} ${copy.kpis.urgent}`}
                    icon={<AlertTriangle />}
                    tone="red"
                  />
                  <Kpi
                    label={copy.kpis.demand}
                    value={state.signals.filter((s) => s.status !== "collected").length}
                    detail={copy.kpis.waiting}
                    icon={<RadioTower />}
                    tone="teal"
                  />
                  <Kpi
                    label={copy.kpis.vehicles}
                    value={
                      state.vehicles.filter((v) => v.status === "en_route" || v.status === "collecting")
                        .length
                    }
                    detail={state.vehicles[0]?.label ?? "No assignment"}
                    icon={<Truck />}
                  />
                  <Kpi
                    label={copy.kpis.bins}
                    value={full}
                    detail={copy.kpis.threshold}
                    icon={<CircleGauge />}
                    tone="amber"
                  />
                </section>
                <section className="ops-grid">
                  <article className="panel map-panel">
                    <div className="section-heading split-heading">
                      <div>
                        <p className="eyebrow">{copy.mapHeading}</p>
                        <h1 className="title">{copy.mapTitle}</h1>
                      </div>
                      <span className="source-chip">{copy.geography}</span>
                    </div>
                    <BengaluruMap
                      markers={markers}
                      route={state.route.roadPath}
                      vehiclePaths={state.route.roadPathByVehicle}
                      geometrySource={state.route.roadGeometrySource}
                      tripStatus={tripStatusFor(state)}

                      height="clamp(350px,46vh,550px)"
                    />
                  </article>
                  <PriorityQueue
                    ranked={ranked}
                    selectedId={selected?.id}
                    onSelect={(id) => {
                      selectReport(id);
                      setTab("priority");
                    }}
                  />
                </section>
                <section className="impact-strip" aria-label={copy.impact.title}>
                  <ImpactStat
                    label={`${copy.day.day} ${state.dayCycle.day} · ${state.dayCycle.phase === "en_route" ? copy.day.collecting : state.dayCycle.phase === "servicing" ? copy.day.servicing : copy.day.depot}`}
                    value={state.vehicles.length ? state.vehicles[0].label : "No assignment"}
                  />
                  <ImpactStat
                    label={copy.day.litresToday}
                    value={`${state.dayCycle.litresCollectedToday} L`}
                  />
                  <ImpactStat
                    label={copy.day.totalServiced}
                    value={String(state.dayCycle.binsServicedTotal)}
                  />
                  <ImpactStat
                    label="Bin pressure"
                    value={
                      state.dayCycle.phase === "at_depot"
                        ? "At depot"
                        : `${state.bins.filter((b) => b.fillPercent >= 80).length} bins ≥80%`
                    }
                  />
                </section>
              </>
            )}
            {tab === "priority" && (
              <section className="priority-layout">
                <PriorityQueue ranked={ranked} selectedId={selected?.id} onSelect={selectReport} />
                {selected && (
                  <div>
                    <Review key={selected.id} item={selected} />
                    <PriorityAudit result={selected.priority} />
                  </div>
                )}
              </section>
            )}
            {tab === "routes" && <RoutesLab />}
            {tab === "bins" && <BinsTable />}
            {tab === "placement" && <PlacementLab />}
          </div>
        </div>
      </div>
    </AtlasShell>
  );
}

function Kpi({
  label,
  value,
  detail,
  icon,
  tone,
}: {
  label: string;
  value: number;
  detail: string;
  icon: React.ReactNode;
  tone?: "red" | "amber" | "teal";
}) {
  return (
    <article className="kpi-card">
      <span className={tone ? `tone-${tone}` : undefined}>{icon}</span>
      <div>
        <p>{label}</p>
        <strong>{value}</strong>
        <small>{detail}</small>
      </div>
    </article>
  );
}

function ImpactStat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function PriorityQueue({
  ranked,
  selectedId,
  onSelect,
}: {
  ranked: ReturnType<typeof useOperations>["state"]["reports"];
  selectedId?: string;
  onSelect: (id: string) => void;
}) {
  const { locale } = useOperations();
  const copy = uiCopy[locale].bbmp;
  return (
    <aside className="panel queue-panel">
      <div className="section-heading split-heading">
        <div>
          <p className="eyebrow">{copy.queueEyebrow}</p>
          <h2 className="title">{copy.queueTitle}</h2>
        </div>
        <ArrowDownUp size={18} />
      </div>
      {ranked.length === 0 ? (
        <EmptyState>No reports in the queue.</EmptyState>
      ) : (
        <div className="queue-list">
          {ranked.map((report, index) => (
            <button
              key={report.id}
              className={selectedId === report.id ? "queue-row selected" : "queue-row"}
              onClick={() => onSelect(report.id)}
            >
              <span className="queue-rank">{String(index + 1).padStart(2, "0")}</span>
              <div>
                <strong>{report.title}</strong>
                <p>
                  {report.locality} · {report.status}
                </p>
                <small>
                  {[...report.priority.audit.factors]
                    .sort((a, b) => b.contribution - a.contribution)
                    .slice(0, 2)
                    .map((f) => f.key.replace(/([A-Z])/g, " $1").toLowerCase())
                    .join(" + ")}
                </small>
              </div>
              <span className={`score-chip band-${report.priority.audit.effectiveBand}`}>
                <b>{report.priority.audit.effectiveScore.toFixed(1)}</b>
                {report.priority.audit.effectiveBand}
              </span>
              <ChevronRight />
            </button>
          ))}
        </div>
      )}
    </aside>
  );
}

function RoutesLab() {
  const { state, reoptimize, publishRoute, busy } = useOperations();
  const { route, dayCycle } = state;
  const lead = route.roadPathByVehicle[0];
  const vehicle = state.vehicles[0];
  const stops = route.routes[0]?.stops ?? [];
  const [replay, setReplay] = useState<{ version: number; km: number; playing: boolean } | null>(null);
  const active = replay?.version === route.version ? replay : null;
  const trip = tripStatusFor(state, active?.km);
  const total = lead?.distanceKm ?? 0;
  const playing = active?.playing;
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let prev = performance.now();
    const advance = (time: number) => {
      const delta = ((time - prev) * total) / 20000;
      prev = time;
      setReplay((old) => {
        if (!old?.playing) return old;
        const km = Math.min(total, old.km + delta);
        return { ...old, km, playing: km < total };
      });
      frame = requestAnimationFrame(advance);
    };
    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
  }, [playing, total, route.version]);

  if (!vehicle)
    return (
      <section>
        <h1>Vehicle routes</h1>
        <Setup />
      </section>
    );
  const markers: MapMarker[] = [
    { id: vehicle.id, label: vehicle.label, kind: "vehicle", location: vehicle.location },
    ...stops.map((s) => ({
      id: s.id,
      label: s.sequence + ". " + s.label,
      kind: s.kind,
      location: s.location,
      detail: s.locality,
    })),
  ];
  return (
    <section>
      <div className="lab-heading">
        <div>
          <p className="eyebrow">
            Assignment {dayCycle.day} · {route.trigger.replaceAll("_", " ")}
          </p>
          <h1>Vehicle routes</h1>
        </div>
        <div className="actions">
          <button
            data-testid="route-reoptimize"
            className="secondary-button"
            disabled={busy || dayCycle.phase !== "at_depot" || !!active}
            onClick={() => reoptimize()}
          >
            {route.status === "proposed" ? "Recalculate" : "Calculate route"}
          </button>
          <button
            data-testid="route-publish"
            className="primary-button"
            disabled={busy || route.status !== "proposed" || !stops.length || !!active}
            onClick={publishRoute}
          >
            <Check size={18} />
            {route.status === "published" ? "Published" : "Publish route"}
          </button>
        </div>
      </div>
      {dayCycle.phase === "at_depot" && (
        <details className="panel factors">
          <summary>Change vehicle, depot or collector</summary>
          <Setup />
        </details>
      )}
      {!stops.length && (
        <p className="panel">
          {route.status === "proposed"
            ? "No feasible stops. Review the queue, capacity and unassigned jobs."
            : "Calculate a route from pickups, reviewed reports and bins at 80% or above."}
        </p>
      )}
      {route.status === "published" && <Transfer />}
      <div className="route-metrics">
        <div>
          <span>Plan</span>
          <strong>{route.id ? "v" + route.version + " · " + route.status : "Awaiting plan"}</strong>
        </div>
        <div>
          <span>Plan distance</span>
          <strong>{formatKm(total)}</strong>
        </div>
        <div>
          <span>Estimated time left</span>
          <strong>{trip ? trip.etaMinutes + " min" : "Pending"}</strong>
        </div>
        <div>
          <span>Unassigned</span>
          <strong>{route.unassigned.length}</strong>
        </div>
      </div>
      <section className="ops-grid">
        <article className="panel map-panel">
          <div className="section-heading split-heading">
            <div>
              <p className="eyebrow">
                <i className="status-light" />
                {active
                  ? "Route preview"
                  : route.status === "published"
                    ? "Last position · " + new Date(vehicle.lastSeenAt).toLocaleTimeString("en-IN")
                    : route.status === "proposed"
                      ? "Proposed route"
                      : "At depot"}
              </p>
              <h2 className="title">{vehicle.label}</h2>
            </div>
            {active ? (
              <button className="secondary-button" onClick={() => setReplay(null)}>
                <RotateCcwSquare size={17} />
                Exit preview
              </button>
            ) : (
              <button
                data-testid="route-replay"
                className="secondary-button"
                disabled={!total}
                onClick={() =>
                  setReplay({
                    version: route.version,
                    km: 0,
                    playing: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
                  })
                }
              >
                <Play size={17} />
                Preview route
              </button>
            )}
          </div>
          <BengaluruMap
            markers={markers}
            vehiclePaths={route.roadPathByVehicle}
            geometrySource={route.roadGeometrySource}
            tripStatus={trip}
            height="clamp(360px,50vh,600px)"
          />
          {active && (
            <div className="replay-controls">
              <button
                className="quiet-button"
                onClick={() =>
                  setReplay({ ...active, km: active.km >= total ? 0 : active.km, playing: !active.playing })
                }
              >
                {playing ? "Pause" : active.km >= total ? "Restart" : "Play"}
              </button>
              <input
                aria-label="Replay distance"
                type="range"
                min={0}
                max={total}
                value={active.km}
                step="any"
                onChange={(e) => setReplay({ ...active, playing: false, km: Number(e.target.value) })}
              />
              <span>{formatKm(active.km)}</span>
            </div>
          )}
          <div className="map-key">
            <span>Current leg</span>
            <span>Upcoming</span>
            <span>Travelled</span>
            <b>D · Depot</b>
          </div>
        </article>
        <aside className="panel route-card">
          <div className="section-heading split-heading">
            <div>
              <p className="eyebrow">{active ? "Preview" : "Current plan"}</p>
              <h2 className="title">Stop sequence</h2>
            </div>
            <Route size={20} />
          </div>
          <ol className="stop-list">
            {stops.map((stop, i) => {
              const current = i === trip?.nextStopIndex;
              const eta = trip?.arrivals[i];
              return (
                <li key={stop.id} className={current ? "current" : eta == null ? "done" : ""}>
                  <span className="stop-sequence">{i + 1}</span>
                  <details className="stop-main">
                    <summary>
                      <strong>{stop.label}</strong>
                      <small>
                        {stop.locality} · {Math.round(stop.volumeLitres)} L ·{" "}
                        {eta == null
                          ? active
                            ? "Passed"
                            : "Collected"
                          : current && trip?.servicing
                            ? "Collecting"
                            : "In " + eta + " min"}
                      </small>
                    </summary>
                    <p>{stop.explanation}</p>
                    <div className="contribution-row">
                      {stop.contributions.map((c) => (
                        <span key={c.signal}>
                          <b>{c.contribution}</b> {c.label}
                        </span>
                      ))}
                    </div>
                  </details>
                </li>
              );
            })}
            <li className={trip?.nextStopIndex === null ? "current" : ""}>
              <span className="stop-sequence">D</span>
              <strong>Collection depot</strong>
            </li>
          </ol>
        </aside>
      </section>
      <details className="panel factors">
        <summary>Routing weights</summary>
        <div className="weights-grid">
          {Object.entries(route.weights).map(([key, value]) => (
            <div key={key}>
              <span>{key.replace(/([A-Z])/g, " $1")}</span>
              <strong>{Math.round(value * 100)}%</strong>
            </div>
          ))}
        </div>
      </details>
      {route.unassigned.length > 0 && (
        <details className="panel factors">
          <summary>{route.unassigned.length} unassigned jobs</summary>
          {route.unassigned.map((x) => (
            <p key={x.id}>
              <b>{x.id}</b> · {x.reason}
            </p>
          ))}
        </details>
      )}
    </section>
  );
}

function BinsTable() {
  const { state } = useOperations();
  return (
    <section className="panel">
      <div className="section-heading">
        <p className="eyebrow">Field readings</p>
        <h1 className="title">Smart-bin status</h1>
      </div>
      <Setup bin />
      <div className="table-scroll">
        <table className="data-table">
          <caption>Latest readings by bin</caption>
          <thead>
            <tr>
              <th>Bin</th>
              <th>Locality</th>
              <th>Fill</th>
              <th>Status</th>
              <th>Streams</th>
              <th>Freshness</th>
            </tr>
          </thead>
          <tbody>
            {state.bins.map((bin) => (
              <tr key={bin.id}>
                <th scope="row">{bin.label}</th>
                <td>{bin.locality}</td>
                <td>
                  <strong>{bin.fillPercent}%</strong>
                </td>
                <td>
                  <span className={`status-chip status-${bin.status}`}>{bin.status}</span>
                </td>
                <td>{bin.accepted.join(", ")}</td>
                <td>{new Date(bin.lastUpdatedAt).toLocaleTimeString("en-IN")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Transfer() {
  const { state, push, busy } = useOperations();
  return (
    <details className="panel factors">
      <summary>
        Collector · {state.collectorName}{" "}
        {state.acknowledged ? "(acknowledged)" : "(awaiting acknowledgement)"}
      </summary>
      <form
        className="field-panel"
        onSubmit={(e) => {
          e.preventDefault();
          const collector = String(new FormData(e.currentTarget).get("collector"));
          if (
            window.confirm(
              "Transfer this active route to " + collector + "? The current collector will lose access.",
            )
          )
            void push("dispatch/transfer", { collector, routeId: state.route.id });
        }}
      >
        <label>
          Replacement collector username
          <input name="collector" autoComplete="off" required />
        </label>
        <button className="secondary-button" disabled={busy}>
          Transfer route
        </button>
      </form>
    </details>
  );
}
function Setup({ bin = false }: { bin?: boolean }) {
  const { busy, push } = useOperations();
  const testing = isBrowserUser(useAuth());
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget,
      data = Object.fromEntries(new FormData(form));
    const location = { lat: Number(data.lat), lng: Number(data.lng) };
    const ok = await push(bin ? "dispatch/bin" : "dispatch/assign", {
      label: data.label,
      capacity: Number(data.capacity),
      ...(bin ? { fill: Number(data.fill), location } : { collector: data.collector, depot: location }),
    });
    if (ok) form.reset();
  }
  return (
    <form className="panel field-panel" onSubmit={save}>
      <h2 className="title">{bin ? "Record a bin reading" : "Assign a collection vehicle"}</h2>
      <p>
        {bin
          ? "Use the same label to update a bin."
          : testing
            ? "Choose a collector and enter the depot coordinates in Mahadevapura."
            : "Enter the depot coordinates and a verified collector’s username. Changing the assignment clears any draft route."}
      </p>
      <div className="field-grid">
        <label>
          {bin ? "Bin label" : "Vehicle registration"}
          <input name="label" required minLength={3} maxLength={bin ? 70 : 32} />
        </label>
        {bin ? (
          <label>
            Fill (%)
            <input name="fill" required type="number" min="0" max="100" />
          </label>
        ) : (
          <label>
            Collector username
            {testing ? (
              <select name="collector" required>
                <option value="collector">collector</option>
                <option value="relief">relief</option>
              </select>
            ) : (
              <input name="collector" required />
            )}
          </label>
        )}
        <label>
          Capacity (L)
          <input name="capacity" type="number" required min={bin ? 1 : 50} max="50000" />
        </label>
        {testing && (
          <label>
            Use locality coordinates
            <select
              defaultValue=""
              onChange={(e) => {
                const place = SERVICE_AREAS.find((p) => p.label === e.target.value);
                const form = e.target.form;
                if (!place || !form) return;
                for (const key of ["lat", "lng"] as const) {
                  const input = form.elements.namedItem(key);
                  if (input instanceof HTMLInputElement) input.value = String(place.location[key]);
                }
              }}
            >
              <option value="">Choose a locality</option>
              {SERVICE_AREAS.map((p) => (
                <option key={p.label}>{p.label}</option>
              ))}
            </select>
          </label>
        )}
        <label>
          Latitude
          <input name="lat" type="number" step="any" required />
        </label>
        <label>
          Longitude
          <input name="lng" type="number" step="any" required />
        </label>
      </div>
      <button className="primary-button" disabled={busy}>
        {bin ? "Save reading" : "Assign vehicle"}
      </button>
    </form>
  );
}
function Review({ item }: { item: ReturnType<typeof useOperations>["state"]["reports"][number] }) {
  const { push, busy } = useOperations();
  return (
    <div className="panel field-panel">
      <h2 className="title">{item.title}</h2>
      <p>
        {item.category} · {item.locality} · {item.status}
      </p>
      {item.photoUrl && (
        <Photo
          width={450}
          height={250}
          style={{ width: "100%", objectFit: "contain" }}
          asset={item.photoUrl}
          alt="Resident submission"
        />
      )}
      {["submitted", "reopened"].includes(item.status) && (
        <form
          className="step-panel"
          onSubmit={(e) => {
            e.preventDefault();
            void push("reports/" + item.id + "/review", {
              ordinaryWaste: true,
              volume: Number(new FormData(e.currentTarget).get("volume")),
            });
          }}
        >
          <label>
            Estimated volume (L)
            <input type="number" name="volume" min="1" max="50000" required />
          </label>
          <label className="check-line">
            <input type="checkbox" required /> I verified this is ordinary waste suitable for the truck.
          </label>
          <button className="primary-button" disabled={busy}>
            Approve for routing
          </button>
        </form>
      )}
    </div>
  );
}
function PlacementLab() {
  const { state } = useOperations();
  const markers = state.recommendations.map((r) => ({
    id: r.id,
    label: r.label,
    location: r.location,
    kind: "recommendation" as const,
  }));
  return (
    <section>
      <div className="lab-heading">
        <div>
          <p className="eyebrow">Field survey</p>
          <h1>Bin placement</h1>
          <p>
            Open requests grouped by locality, ranked by demand. Check street access and land ownership on
            site.
          </p>
        </div>
      </div>
      <div className="placement-layout">
        <BengaluruMap markers={markers} height={480} />
        <div className="panel">
          <h2 className="title">Areas to inspect</h2>
          {!markers.length && <EmptyState>Areas will appear when requests arrive.</EmptyState>}
          {state.recommendations.map((r) => (
            <p key={r.id} className="request-line">
              <strong>
                {r.rank}. {r.label}
              </strong>{" "}
              {r.reasons[0]}
            </p>
          ))}
        </div>
      </div>
    </section>
  );
}
