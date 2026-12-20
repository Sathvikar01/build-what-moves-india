"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDownUp,
  Check,
  ChevronRight,
  CircleGauge,
  MapPinned,
  Play,
  RadioTower,
  RotateCcwSquare,
  Route,
  Truck,
} from "lucide-react";
import { AtlasShell } from "../../src/components/atlas-shell";
import { BengaluruMap, type MapMarker } from "../../src/components/bengaluru-map";
import { PriorityAudit } from "../../src/components/priority-audit";
import { useDemo } from "../../src/components/demo-provider";
import { useRequireUser } from "../../src/components/auth";
import { uiCopy } from "../../src/data/copy";
import { MOCK_USER_LOCATION } from "../../src/components/bengaluru-map";
import { formatKm, tripStatusFor } from "../../src/components/trip-status";
import { EmptyState, SkeletonBlock } from "../../src/components/ui-bits";

type Tab = "overview" | "priority" | "routes" | "bins" | "placement";
const tabIds: Tab[] = ["overview", "priority", "routes", "bins", "placement"];

export default function BbmpPage() {
  const { ready } = useRequireUser();
  const { state, locale, selectReport } = useDemo();
  const copy = uiCopy[locale].bbmp;
  const [tab, setTab] = useState<Tab>("overview");
  const tabNav = useRef<HTMLElement>(null);

  const ranked = [...state.reports]
    .filter((r) => r.status !== "confirmed")
    .sort((a, b) => b.priority.audit.effectiveScore - a.priority.audit.effectiveScore);
  const selected = state.reports.find((r) => r.id === state.selectedReportId) ?? ranked[0];
  const markers = useMemo<MapMarker[]>(
    () => [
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
                {copy.cursor} {state.events.at(-1)?.cursor} · {copy.seed} {state.seed}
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
                      state.vehicles.filter((v) => v.status === "en_route" || v.status === "collecting").length
                    }
                    detail={copy.kpis.ofTotal}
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
                      userLocation={state.userLocation?.location ?? MOCK_USER_LOCATION}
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
                    value={
                      state.dayCycle.phase === "at_depot"
                        ? `⏱ ${Math.floor(state.dayCycle.nextDepartureInMinutes / 60)}h ${state.dayCycle.nextDepartureInMinutes % 60}m`
                        : `${state.dayCycle.binsServicedToday} ${copy.day.stopsToday}`
                    }
                  />
                  <ImpactStat label={copy.day.litresToday} value={`${state.dayCycle.litresCollectedToday} L`} />
                  <ImpactStat label={copy.day.totalServiced} value={String(state.dayCycle.binsServicedTotal)} />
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
                {selected && <PriorityAudit result={selected.priority} />}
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
  ranked: ReturnType<typeof useDemo>["state"]["reports"];
  selectedId?: string;
  onSelect: (id: string) => void;
}) {
  const { locale } = useDemo();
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
        <EmptyState>{uiCopy[locale].bbmp.queueTitle}: 0 — every report has been citizen-confirmed.</EmptyState>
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
  const { state, reoptimize, publishRoute, busy } = useDemo();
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
            Day {dayCycle.day} ·{" "}
            {route.trigger === "seed_reset" ? "Initial dispatch" : route.trigger.replaceAll("_", " ")}
          </p>
          <h1>Vehicle routes</h1>
        </div>
        <div className="actions">
          <button
            data-testid="route-reoptimize"
            className="secondary-button"
            disabled={busy || dayCycle.phase !== "en_route" || !!active}
            onClick={() => reoptimize("manual_control_room")}
          >
            Recalculate
          </button>
          <button
            data-testid="route-publish"
            className="primary-button"
            disabled={busy || route.status === "published" || trip?.parked || !!active}
            onClick={publishRoute}
          >
            <Check size={18} />
            {route.status === "published" ? "Published" : "Publish revision"}
          </button>
        </div>
      </div>
      <div className="route-metrics">
        <div>
          <span>Plan</span>
          <strong>
            v{route.version} · {route.status}
          </strong>
        </div>
        <div>
          <span>Plan distance</span>
          <strong>{formatKm(total)}</strong>
        </div>
        <div>
          <span>To depot via stops</span>
          <strong>{trip?.etaMinutes ?? 0} min</strong>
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
                {active ? "Route replay" : "Live simulation"}
              </p>
              <h2 className="title">{vehicle.label}</h2>
            </div>
            {active ? (
              <button className="secondary-button" onClick={() => setReplay(null)}>
                <RotateCcwSquare size={17} />
                Stop replay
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
                Replay route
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
  const { state } = useDemo();
  return (
    <section className="panel">
      <div className="section-heading">
        <p className="eyebrow">Synthetic IoT telemetry</p>
        <h1 className="title">Smart-bin status</h1>
      </div>
      <div className="table-scroll">
        <table className="data-table">
          <caption>Ten demo smart bins with deterministic fill telemetry</caption>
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

function PlacementLab() {
  const { state } = useDemo();
  const [selected, setSelected] = useState(state.recommendations[0]?.id);
  const rec = state.recommendations.find((r) => r.id === selected) ?? state.recommendations[0];
  const markers = state.recommendations.map((r) => ({
    id: r.id,
    label: r.label,
    location: r.location,
    kind: "recommendation" as const,
    detail: `score ${r.score.toFixed(1)} · ${Math.round(r.confidence * 100)}% confidence`,
  }));
  return (
    <section>
      <div className="lab-heading">
        <div>
          <p className="eyebrow">EPSG:32643 · 120 m grid · 300 m suppression</p>
          <h1>Smart-bin placement lab</h1>
          <p>
            Recommendations combine real Bengaluru geography proxies with labelled demo demand. Unknown land
            ownership always requires field validation.
          </p>
        </div>
        <span className="source-chip">OSM + official wards</span>
      </div>
      <div className="placement-layout">
        <div className="panel">
          <BengaluruMap markers={markers} height={500} />
        </div>
        <aside className="panel placement-list">
          <div className="section-heading">
            <p className="eyebrow">Six diversified candidates</p>
            <h2 className="title">Recommended public edges</h2>
          </div>
          {state.recommendations.map((r) => (
            <button
              className={selected === r.id ? "placement-row selected" : "placement-row"}
              key={r.id}
              onClick={() => setSelected(r.id)}
            >
              <span>{r.rank}</span>
              <div>
                <strong>{r.label}</strong>
                <small>
                  {r.locality} · {Math.round(r.confidence * 100)}% confidence
                </small>
              </div>
              <b>{r.score.toFixed(1)}</b>
            </button>
          ))}
        </aside>
      </div>
      {rec && (
        <section className="panel recommendation-detail">
          <div className="section-heading split-heading">
            <div>
              <p className="eyebrow">Recommendation #{rec.rank}</p>
              <h2 className="title">{rec.label}</h2>
              <p>{rec.reasons.join(" · ")}</p>
            </div>
            <div className="score-orb">
              <strong>{rec.score.toFixed(1)}</strong>
              <span>placement</span>
            </div>
          </div>
          {rec.requiresFieldValidation && (
            <div className="alert warning">
              <MapPinned />
              <div>
                <strong>Field validation required</strong>
                <p>{rec.warnings.join(" ")}</p>
              </div>
            </div>
          )}
          <div className="table-scroll">
            <table className="data-table">
              <caption>Complete placement score factor breakdown</caption>
              <thead>
                <tr>
                  <th>Factor</th>
                  <th>Raw</th>
                  <th>Normalized</th>
                  <th>Weight</th>
                  <th>Contribution</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                {rec.features.map((f) => (
                  <tr key={f.key}>
                    <th scope="row">{f.label}</th>
                    <td>{f.raw ?? "Unknown"}</td>
                    <td>{f.value.toFixed(2)}</td>
                    <td>{Math.round(f.weight * 100)}%</td>
                    <td>
                      <strong>{f.contribution.toFixed(2)}</strong>
                    </td>
                    <td>{f.source.replaceAll("_", " ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </section>
  );
}
