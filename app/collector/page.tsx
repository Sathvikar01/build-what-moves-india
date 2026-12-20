"use client";

import { useMemo, useState, useEffect, useEffectEvent } from "react";
import {
  AlertOctagon,
  Camera,
  CheckCircle2,
  MapPin,
  Navigation,
  PackageCheck,
  Route,
  UploadCloud,
} from "lucide-react";
import { AtlasShell } from "../../src/components/atlas-shell";
import { BengaluruMap, type MapMarker } from "../../src/components/bengaluru-map";
import { useOperations } from "../../src/components/operations-provider";
import { useRequireUser } from "../../src/components/auth";
import { sanitizeEvidence } from "../../src/client/image";
import { uiCopy } from "../../src/data/copy";
import { tripStatusFor } from "../../src/components/trip-status";
import { SkeletonBlock, Toast, type ToastNotice } from "../../src/components/ui-bits";

export default function CollectorPage() {
  const { ready } = useRequireUser("collector");
  const { state, locale, stopAction, acceptProof, push, busy } = useOperations();
  const copy = uiCopy[locale].collector;
  const proof = state.proofs.find((p) => p.status === "pending_sync");
  const report = state.reports.find((r) => r.id === proof?.reportId);
  const [before, setBefore] = useState<File>();
  const [after, setAfter] = useState<File>();
  const [gps, setGps] = useState<{ coords: { lat: number; lng: number }; mode: "captured" }>();
  const [checked, setChecked] = useState(false);
  const [proofStatus, setProofStatus] = useState<"" | "uploading" | "error">("");
  const acknowledged = state.acknowledged;
  const [notice, setNotice] = useState<ToastNotice>();

  const route = state.route.routes.find((r) => r.stops.length) ?? state.route.routes[0];
  const next = route?.stops[state.dayCycle.nextStopIndex];
  const vehicle = state.vehicles.find((v) => v.id === route?.vehicleId) ?? state.vehicles[0];
  const site = [...state.reports, ...state.signals, ...state.bins].find(
    (j) => j.id === (proof?.reportId ?? next?.workId),
  )?.location;
  const collected = state.dayCycle.completedStops ?? 0;
  const remaining = (route?.stops.length ?? 0) - state.dayCycle.nextStopIndex;
  // Live ETA/distance for the stop the truck is actually heading to.
  const trip = tripStatusFor(state);
  const etaMinutes = trip?.etaToNextMinutes ?? "-";
  const kmLeft = trip?.legKm.toFixed(2) ?? "-";
  const markers = useMemo<MapMarker[]>(
    () =>
      !vehicle
        ? []
        : [
            {
              id: vehicle.id,
              label: vehicle.label,
              location: vehicle.location,
              kind: "vehicle",
              detail: "assigned collector vehicle",
            },
            ...(site
              ? [{ id: "site", label: "Collection site", location: site, kind: "report" as const }]
              : []),
            ...(route?.stops.map((s) => ({
              id: s.id,
              label: `Stop ${s.sequence}: ${s.label}`,
              location: s.location,
              kind: s.kind,
              detail: s.status,
            })) ?? []),
          ],
    [route, vehicle, site],
  );

  async function choose(file: File | undefined, set: (value: File) => void) {
    if (!file) return;
    try {
      set(await sanitizeEvidence(file));
    } catch {
      setNotice({ kind: "error", message: "Image could not be prepared. Choose a JPEG, PNG or WebP." });
    }
  }
  async function locate() {
    try {
      const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: 10000,
        }),
      );
      return { lat: pos.coords.latitude, lng: pos.coords.longitude };
    } catch {
      setNotice({ kind: "error", message: "Unable to get a GPS fix. Allow location access and retry." });
    }
  }
  async function position(action: "location" | "finish") {
    const location = await locate();
    if (location && (await push("collector/" + action, { routeId: state.route.id, location })))
      setNotice({ kind: "success", message: "Position recorded." });
  }
  async function act(action: "arrived" | "collected" | "blocked") {
    if (busy) return;
    if (!next) return;
    const fix = action === "arrived" ? await locate() : undefined;
    if (action === "arrived" && !fix) return;
    if (!(await stopAction(action, fix))) return;
    setNotice({
      kind: "success",
      message:
        action === "arrived"
          ? `Arrived at ${next.label}.`
          : action === "collected"
            ? `Collection recorded at ${next.label}.`
            : `${next.label} reported blocked and removed from the route suffix.`,
    });
    if (navigator.vibrate) navigator.vibrate(30);
  }
  async function uploadEvidence(file: File) {
    const form = new FormData();
    form.set("photo", file);
    const response = await fetch("/api/uploads", {
      method: "POST",
      headers: { "idempotency-key": `collector-upload-${crypto.randomUUID()}` },
      body: form,
    });
    if (!response.ok) throw new Error("Evidence upload failed");
    const body = (await response.json()) as { data?: { assetId?: string } };
    if (!body.data?.assetId) throw new Error("Evidence asset was not stored");
    return body.data.assetId;
  }
  async function submitProof() {
    if (!before || !after || !gps || !checked || !proof || !report) return;
    setProofStatus("uploading");
    try {
      const [beforeAssetId, afterAssetId] = await Promise.all([
        uploadEvidence(before),
        uploadEvidence(after),
      ]);
      const accepted = await acceptProof({
        stopId: proof.stopId,
        beforeAssetId,
        afterAssetId,
        gps: gps.coords,
        gpsMode: gps.mode,
        checklist: { segregated: true, areaSwept: true, accessClear: true },
      });
      if (!accepted) throw new Error("Proof was not accepted");
      setNotice({
        kind: "success",
        message: `Evidence accepted for ${report.title}. The report is now cleaned.`,
      });
      setBefore(undefined);
      setAfter(undefined);
      setGps(undefined);
      setChecked(false);
      setProofStatus("");
    } catch {
      setProofStatus("error");
    }
  }

  if (ready && !vehicle)
    return (
      <AtlasShell role="collector">
        <section className="wrap service-info">
          <p className="eyebrow">Collection shift</p>
          <h1>No assigned route</h1>
          <p>
            Your stops will appear here when operations publishes your assignment. This page refreshes
            automatically.
          </p>
        </section>
      </AtlasShell>
    );
  if (!ready)
    return (
      <AtlasShell role="collector">
        <div className="page-wrap">
          <SkeletonBlock rows={3} />
        </div>
      </AtlasShell>
    );

  return (
    <AtlasShell role="collector">
      <div className="atlas-split" lang={locale === "kn" ? "kn" : "en"}>
        <section className="atlas-map">
          <BengaluruMap
            markers={markers}
            route={
              state.route.roadPathByVehicle.find((v) => v.vehicleId === route?.vehicleId)?.path ??
              state.route.roadPath
            }
            vehiclePaths={state.route.roadPathByVehicle.filter((v) => v.vehicleId === route?.vehicleId)}
            geometrySource={state.route.roadGeometrySource}
            tripStatus={trip}

            height="100%"
          />
        </section>
        <aside className="atlas-rail">
          <section className="collector-summary">
            <div>
              <p className="eyebrow">
                {copy.shift} · {vehicle.label}
              </p>
              <h1>
                {proof
                  ? "Complete cleanup evidence"
                  : next
                    ? `${copy.next} ${next.locality}`
                    : trip?.parked
                      ? copy.complete
                      : "Returning to depot"}
              </h1>
              <p>{proof ? report?.title : (next?.label ?? copy.allDone)}</p>
            </div>
            <div className="progress-orb">
              <strong>
                {collected}/{collected + remaining}
              </strong>
              <span>{copy.collected}</span>
            </div>
          </section>
          <div className="revision-banner">
            <Route size={20} />
            <div>
              <strong>
                {copy.route} v{state.route.version} · {state.route.status}
              </strong>
              <p>
                {state.route.trigger.replaceAll("_", " ")}. {copy.revisionNote}
              </p>
            </div>
            <button
              data-testid="collector-acknowledge"
              type="button"
              onClick={() => push("collector/acknowledge", { routeId: state.route.id })}
              aria-pressed={acknowledged}
              disabled={acknowledged || busy}
            >
              {acknowledged ? copy.acknowledged : copy.acknowledge}
            </button>
          </div>
          <Toast notice={notice} onDone={() => setNotice(undefined)} />
          {next && next.status === "en_route" && !proof && (
            <SharePosition key={state.route.id} routeId={state.route.id} />
          )}
          {!proof && next?.status !== "arrived" && (
            <button
              disabled={busy}
              className="secondary-button"
              onClick={() => position(next ? "location" : "finish")}
            >
              <MapPin />
              {next ? "Update truck GPS" : "Confirm return to depot"}
            </button>
          )}
          {!proof && next && (
            <section className="panel next-stop-card">
              <div className="section-heading">
                <p className="eyebrow">
                  {copy.stop} {next.sequence ?? "—"} · {copy.eta} {etaMinutes} {copy.minutes}
                </p>
                <h2 className="title">{next.label}</h2>
              </div>
              {site && (
                <p>
                  Collection site · {site.lat.toFixed(5)}, {site.lng.toFixed(5)}
                  <br />
                  The numbered pin marks the roadside stop.
                </p>
              )}
              <div className="stop-facts">
                <span>
                  <MapPin /> {next.locality}
                </span>
                <span>
                  <PackageCheck /> {next.volumeLitres.toFixed(0)} {copy.expected}
                </span>
                <span>
                  <Navigation /> {kmLeft} {copy.estimated}
                </span>
              </div>
              <details className="why-box">
                <summary>{copy.why}</summary>
                <p>{next.explanation}</p>
                <div className="contribution-row">
                  {next.contributions.map((c) => (
                    <span key={c.signal}>
                      <b>{c.contribution}</b>
                      {c.label}
                    </span>
                  ))}
                </div>
              </details>
              <div className="collector-actions">
                {next.status !== "arrived" && (
                  <button
                    data-testid="collector-arrive"
                    className="primary-button"
                    disabled={busy}
                    onClick={() => act("arrived")}
                  >
                    <Navigation />
                    {copy.arrive}
                  </button>
                )}
                {next.status === "arrived" && (
                  <button
                    data-testid="collector-collect"
                    className="primary-button"
                    disabled={busy || !!proof}
                    onClick={() => act("collected")}
                  >
                    <CheckCircle2 />
                    {copy.collect}
                  </button>
                )}
                <button
                  className="secondary-button danger-text"
                  disabled={busy}
                  onClick={() => act("blocked")}
                >
                  <AlertOctagon />
                  {copy.blocked}
                </button>
              </div>
            </section>
          )}
          {proof && report && (
            <section key={proof.id} className="panel proof-panel">
              <div>
                <p className="eyebrow">{copy.proofEyebrow}</p>
                <h2 className="title">{report.title}</h2>
                <p className="muted">
                  Before/after evidence is re-encoded in the browser and persisted privately. Recorded
                  coordinates and every checklist item are required before the report can become cleaned.
                </p>
                {proofStatus === "error" && (
                  <p className="danger-text" role="alert">
                    Proof could not be stored. Evidence remains on this device; retry to continue.
                  </p>
                )}
              </div>
              <div>
                <div className="proof-grid">
                  <label className={before ? "proof-captured" : ""}>
                    <Camera />
                    <strong>{copy.before}</strong>
                    <span>{before ? "Prepared · metadata removed" : copy.choose}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => void choose(e.target.files?.[0], setBefore)}
                    />
                  </label>
                  <label className={after ? "proof-captured" : ""}>
                    <Camera />
                    <strong>{copy.after}</strong>
                    <span>{after ? "Prepared · metadata removed" : copy.choose}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => void choose(e.target.files?.[0], setAfter)}
                    />
                  </label>
                  <button
                    type="button"
                    className={gps ? "proof-captured" : ""}
                    onClick={async () => {
                      const coords = await locate();
                      setGps(coords ? { coords, mode: "captured" } : undefined);
                    }}
                  >
                    <MapPin />
                    <strong>{copy.gps}</strong>
                    <span>
                      {gps?.mode === "captured"
                        ? `Captured · ${gps.coords.lat.toFixed(4)}, ${gps.coords.lng.toFixed(4)}`
                        : copy.capture}
                    </span>
                  </button>
                </div>
                <label className="proof-check">
                  <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
                  {copy.checklist}
                </label>
                <button
                  data-testid="proof-submit"
                  className="primary-button wide-button"
                  style={{ marginTop: "var(--space-4)" }}
                  disabled={!before || !after || !gps || !checked || proofStatus === "uploading"}
                  onClick={() => void submitProof()}
                >
                  <UploadCloud />
                  {proofStatus === "uploading" ? copy.storing : copy.submitProof}
                </button>
              </div>
            </section>
          )}
          <section className="panel">
            <div className="section-heading">
              <p className="eyebrow">{copy.stopsEyebrow}</p>
              <h2 className="title">{copy.stopsTitle}</h2>
            </div>
            <ol className="stop-list">
              {route?.stops.map((stop) => (
                <li
                  key={stop.id}
                  className={next?.id === stop.id ? "current" : stop.status === "collected" ? "done" : ""}
                >
                  <span className="stop-sequence">{stop.sequence}</span>
                  <div className="stop-main">
                    <strong>{stop.label}</strong>
                    <small>
                      {stop.locality} ·{" "}
                      {trip?.arrivals[stop.sequence - 1] == null
                        ? "Done"
                        : trip.arrivals[stop.sequence - 1] + " " + copy.minutes}
                    </small>
                    <span className={`status-chip status-${stop.status}`}>
                      {stop.status.replaceAll("_", " ")}
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </AtlasShell>
  );
}

// Sharing is opt-in and ends when the route changes or this view closes.
function SharePosition({ routeId }: { routeId: string }) {
  const [enabled, toggle] = useState(false);
  const { push, setError } = useOperations();
  const sample = useEffectEvent(async (pos: GeolocationPosition) => {
    if (!enabled || document.hidden) return;
    const { latitude: lat, longitude: lng, accuracy } = pos.coords;
    if (accuracy > 100) {
      setError("GPS accuracy is low. Waiting for a clearer fix.");
      return;
    }
    await push("collector/location", { routeId, location: { lat, lng }, sampledAt: pos.timestamp });
  });
  useEffect(() => {
    if (!enabled) return;
    let last = 0,
      active = true;
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        if (!active || document.hidden || Date.now() - last < 15000) return;
        last = Date.now();
        void sample(pos);
      },
      () => {
        if (active) {
          toggle(false);
          setError("Location sharing stopped. Check GPS and permission.");
        }
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 },
    );
    return () => {
      active = false;
      navigator.geolocation.clearWatch(id);
    };
  }, [enabled, setError]);
  return (
    <div className="panel">
      <button
        type="button"
        className="quiet-button"
        aria-pressed={enabled}
        onClick={() => {
          if (!navigator.geolocation) {
            setError("GPS is unavailable on this device.");
            return;
          }
          toggle(!enabled);
        }}
      >
        <Navigation size={17} />
        {enabled ? "Stop sharing GPS" : "Share GPS until arrival"}
      </button>
      <p>
        While this page is visible, share your truck’s position with operations up to once every 15 seconds.
      </p>
    </div>
  );
}
