"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, CheckCircle2, LocateFixed, Navigation, Radio, Trash2, Truck } from "lucide-react";
import { AtlasShell } from "../../src/components/atlas-shell";
import { BengaluruMap, type MapMarker } from "../../src/components/bengaluru-map";
import { useOperations } from "../../src/components/operations-provider";
import { useRequireUser } from "../../src/components/auth";
import { citizenCopy } from "../../src/data/copy";
import { sanitizeEvidence } from "../../src/client/image";
import { EvidencePair, ReportTracker, SkeletonBlock } from "../../src/components/ui-bits";

type Notice = { kind: "success" | "error"; message: string };
type Step = "signal" | "track" | "verify";

const STEP_INDEX: Record<string, number> = {
  submitted: 0,
  acknowledged: 1,
  assigned: 2,
  en_route: 2,
  cleaned: 3,
  reopened: 1,
  confirmed: 4,
};

export default function CitizenPage() {
  const { ready } = useRequireUser("citizen");
  const { state, locale, signal, report, confirmCleanup, busy } = useOperations();
  const copy = citizenCopy[locale];
  const [step, setStep] = useState<Step>("signal");
  const [notice, setNotice] = useState<Notice>();
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [location, setLocation] = useState<"idle" | "ready" | "locating" | "denied">("idle");
  const [coords, setCoords] = useState<{ lat: number; lng: number }>();
  const [photo, setPhoto] = useState<File>();

  useEffect(
    () => () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    },
    [],
  );

  const pickupLabel =
    state.pickup?.status === "collected"
      ? "Collected"
      : state.pickup?.etaMinutes != null
        ? "~" + state.pickup.etaMinutes + " min"
        : state.pickup
          ? "Awaiting route"
          : "No request yet";
  const markers = useMemo<MapMarker[]>(
    () => [
      ...state.reports
        .filter((r) => r.status !== "confirmed")
        .map((r) => ({ id: r.id, kind: "report" as const, location: r.location, label: r.title })),
      ...state.signals
        .filter((r) => r.status !== "collected")
        .map((r) => ({
          id: r.id,
          kind: "signal" as const,
          location: r.location,
          label: "Pickup · " + r.status,
        })),
      ...state.bins.slice(0, 5).map((b) => ({
        id: b.id,
        label: b.label,
        location: b.location,
        kind: "bin" as const,
        detail: `${Math.round(b.fillPercent)}% full`,
        overflow: b.fillPercent >= 100,
      })),
    ],
    [state.signals, state.reports, state.bins],
  );
  // Map/list parity: the sensor list shows the same bins the map plots.
  const listedBins = state.bins.slice(0, 5);
  const myReports = state.reports;
  const awaiting = state.reports.find((r) => r.status === "cleaned");

  const tabs: { id: Step; label: string }[] = [
    { id: "signal", label: copy.signalsTitle },
    { id: "track", label: copy.trackerTitle },
    { id: "verify", label: copy.activity },
  ];

  function showNotice(next: Notice) {
    setNotice(next);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    if (next.kind === "success") noticeTimer.current = setTimeout(() => setNotice(undefined), 6000);
  }
  async function sendSignal(kind: "have_waste" | "waste_outside") {
    if (busy) return;
    if (!coords) {
      showNotice({ kind: "error", message: "Capture your location first." });
      return;
    }
    if (!(await signal(kind, coords))) return;
    showNotice({ kind: "success", message: copy.signalDone });
    setStep("track");
  }
  function locate() {
    setCoords(undefined);
    setNotice(undefined);
    setLocation("locating");
    if (!navigator.geolocation) {
      setLocation("denied");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setCoords({ lat: position.coords.latitude, lng: position.coords.longitude });
        setLocation("ready");
      },
      () => setLocation("denied"),
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }

  async function submitReport(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!photo || !coords) {
      showNotice({ kind: "error", message: copy.errors.photoLocation });
      return;
    }
    setSubmitting(true);
    try {
      const form = new FormData(e.currentTarget);
      const upload = new FormData();
      upload.set("photo", photo);
      const response = await fetch("/api/uploads", {
        method: "POST",
        headers: { "idempotency-key": `citizen-upload-${crypto.randomUUID()}` },
        body: upload,
      });
      if (!response.ok) {
        showNotice({ kind: "error", message: copy.errors.photoStore });
        return;
      }
      const body = (await response.json()) as { data?: { assetId?: string } };
      if (!body.data?.assetId) {
        showNotice({ kind: "error", message: copy.errors.photoReceipt });
        return;
      }
      if (
        !(await report({
          title: String(form.get("title")),
          category: String(form.get("category")),
          hygiene: String(form.get("hygiene")) as "low" | "moderate" | "high" | "severe",
          obstruction: String(form.get("obstruction")) as "none" | "partial" | "significant" | "traffic_lane",
          location: coords,
          photoAssetId: body.data.assetId,
        }))
      )
        return;
      showNotice({ kind: "success", message: copy.reportDone });
      setPhoto(undefined);
      setStep("track");
    } catch {
      showNotice({ kind: "error", message: copy.errors.photoStore });
    } finally {
      setSubmitting(false);
    }
  }

  if (!ready)
    return (
      <AtlasShell role="citizen">
        <div className="page-wrap narrow-wrap">
          <SkeletonBlock rows={3} />
        </div>
      </AtlasShell>
    );

  return (
    <AtlasShell role="citizen">
      <div className="atlas-split" lang={locale === "kn" ? "kn" : "en"}>
        <section className="atlas-map">
          <BengaluruMap
            markers={markers}
            userLocation={coords}
            onSelectLocation={
              step === "signal"
                ? (point) => {
                    setCoords(point);
                    setLocation("ready");
                    setNotice(undefined);
                  }
                : undefined
            }
            height="100%"
          />
        </section>
        <aside className="atlas-rail">
          <section className="rail-hero">
            <p className="eyebrow">Mahadevapura · Bengaluru</p>
            <h1>{locale === "kn" ? copy.hero : "Waste collection"}</h1>
            <div className="hero-eta">
              <Truck size={28} />
              <span>{locale === "kn" ? copy.truck : "Your pickup"}</span>
              <strong>{pickupLabel}</strong>
            </div>
          </section>
          {notice && (
            <div
              className={notice.kind === "error" ? "toast-inline toast-error" : "toast-inline"}
              role={notice.kind === "error" ? "alert" : "status"}
            >
              <CheckCircle2 size={18} />
              {notice.message}
            </div>
          )}
          <div className="flow-tabs" role="tablist" aria-label="Citizen steps">
            {tabs.map((item) => (
              <button
                key={item.id}
                role="tab"
                aria-selected={step === item.id}
                className={step === item.id ? "flow-tab active" : "flow-tab"}
                onClick={() => setStep(item.id)}
              >
                {item.label}
                {item.id === "verify" && awaiting && <span className="dot" aria-hidden="true" />}
              </button>
            ))}
          </div>
          {/* key={step} remounts the panel so the entrance transition replays */}
          <div key={step} className="step-panel" role="tabpanel">
            {step === "signal" && (
              <>
                <section className="panel" aria-labelledby="quick-title">
                  <div className="section-heading">
                    <p className="eyebrow">{copy.signalsTitle}</p>
                    <h2 className="title" id="quick-title">
                      {locale === "kn" ? copy.signalsTitle : "Request a pickup"}
                    </h2>
                  </div>
                  <button type="button" className="location-button" onClick={locate}>
                    <LocateFixed size={18} />
                    {location === "locating"
                      ? "Finding your location…"
                      : location === "ready"
                        ? "Location captured"
                        : location === "denied"
                          ? "Enable location access and retry"
                          : "Capture my location"}
                  </button>
                  <p className="pin-hint">
                    {coords
                      ? "Selected site · " + coords.lat.toFixed(5) + ", " + coords.lng.toFixed(5)
                      : "Use GPS or tap the pickup site on the map. Reports use this location too."}
                  </p>
                  <div className="action-grid">
                    <button
                      data-testid="signal-have-waste"
                      className="signal-card"
                      disabled={busy || submitting || !coords}
                      onClick={() => sendSignal("have_waste")}
                    >
                      <span className="signal-icon">
                        <Trash2 />
                      </span>
                      <strong>{copy.haveWaste}</strong>
                      <small>{copy.haveWasteHint}</small>
                      <span>{copy.sendSignal}</span>
                    </button>
                    <button
                      data-testid="signal-outside"
                      className="signal-card amber-card"
                      disabled={busy || submitting || !coords}
                      onClick={() => sendSignal("waste_outside")}
                    >
                      <span className="signal-icon">
                        <Radio />
                      </span>
                      <strong>{copy.outside}</strong>
                      <small>{copy.outsideHint}</small>
                      <span>{copy.sendSignal}</span>
                    </button>
                  </div>
                </section>
                <section className="panel">
                  <div className="section-heading">
                    <p className="eyebrow">{copy.report}</p>
                    <h2 className="title">{locale === "kn" ? copy.report : "Report a waste hotspot"}</h2>
                  </div>
                  <form className="report-form" onSubmit={submitReport}>
                    <label className="upload-drop">
                      <Camera />
                      <strong>{photo ? copy.uploadReady : copy.uploadEmpty}</strong>
                      <span>
                        {photo ? `${Math.round(photo.size / 1024)} KB · ${copy.uploadMeta}` : copy.uploadHint}
                      </span>
                      <input
                        required
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            try {
                              setPhoto(await sanitizeEvidence(file));
                            } catch (error) {
                              showNotice({
                                kind: "error",
                                message: error instanceof Error ? error.message : copy.errors.imagePrepare,
                              });
                            }
                          }
                        }}
                      />
                    </label>
                    <label>
                      <span>{copy.title}</span>
                      <input
                        name="title"
                        minLength={3}
                        required
                        maxLength={120}
                        placeholder={copy.titlePlaceholder}
                      />
                    </label>
                    <label>
                      <span>{copy.category}</span>
                      <select name="category" defaultValue="mixed">
                        {Object.entries(copy.categories).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>{copy.hygiene}</span>
                      <select name="hygiene" defaultValue="high">
                        {Object.entries(copy.hygieneLevels).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>{copy.obstruction}</span>
                      <select name="obstruction" defaultValue="partial">
                        {Object.entries(copy.obstructionLevels).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button type="button" className="location-button" onClick={locate}>
                      <LocateFixed size={18} />
                      {location === "locating"
                        ? "Finding your location…"
                        : location === "ready"
                          ? "Location captured"
                          : location === "denied"
                            ? "Enable location access and retry"
                            : "Capture my location"}
                    </button>
                    <button
                      data-testid="report-submit"
                      className="primary-button wide-button"
                      type="submit"
                      disabled={submitting}
                    >
                      {submitting ? copy.submitPending : copy.submit}
                      {!submitting && <Navigation size={18} />}
                    </button>
                  </form>
                </section>
              </>
            )}
            {step === "track" && (
              <>
                <ReportTracker
                  reports={myReports}
                  stepIndexFor={(status) => STEP_INDEX[status] ?? 0}
                  reopenedLabel={copy.trackerReopened}
                  currentLabel={copy.stepCurrent}
                  emptyLabel={copy.trackerEmpty}
                  steps={copy.steps}
                />
                <section className="panel">
                  <div className="section-heading">
                    <p className="eyebrow">Live collection</p>
                    <h2 className="title">{copy.truck}</h2>
                  </div>
                  {state.signals.length ? (
                    state.signals.map((sig) => (
                      <p className="request-line" key={sig.id}>
                        {sig.locality} · {new Date(sig.createdAt).toLocaleDateString(copy.localeTag)}{" "}
                        <strong>{sig.status.replaceAll("_", " ")}</strong>
                      </p>
                    ))
                  ) : (
                    <p>{copy.noVehicle}</p>
                  )}
                </section>
                <section className="panel">
                  <div className="section-heading">
                    <p className="eyebrow">Field readings</p>
                    <h2 className="title">{copy.bins}</h2>
                  </div>
                  {listedBins.length === 0 && (
                    <div className="empty-state" role="status">
                      {copy.noBins}
                    </div>
                  )}
                  <div className="bin-list">
                    {listedBins.map((bin) => (
                      <div className="bin-row" key={bin.id}>
                        <span
                          className={`fill-ring fill-${bin.status}`}
                          style={
                            { "--fill": `${Math.round(bin.fillPercent * 3.6)}deg` } as React.CSSProperties
                          }
                        >
                          <b>{bin.fillPercent}%</b>
                        </span>
                        <div>
                          <strong>{bin.label}</strong>
                          <p>
                            {bin.locality} · {bin.accepted.join(" + ")}
                          </p>
                          <small>
                            {bin.status === "full"
                              ? copy.binFull
                              : bin.status === "offline"
                                ? copy.binOffline
                                : bin.status === "filling"
                                  ? `${copy.binSpace} · filling`
                                  : copy.binSpace}
                          </small>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              </>
            )}
            {step === "verify" && (
              <>
                {awaiting && (
                  <section className="panel confirmation-panel">
                    <div>
                      <p className="eyebrow">Cleanup confirmation</p>
                      <h2 className="title">Was {awaiting.locality} cleaned?</h2>
                      <p>Review the photos and confirm whether the site is clean.</p>
                    </div>
                    <EvidencePair
                      proof={state.proofs.find(
                        (p) => p.reportId === awaiting.id && (p.beforeAssetId || p.afterAssetId),
                      )}
                      eyebrow={copy.evidenceEyebrow}
                      beforeLabel={copy.evidenceBefore}
                      afterLabel={copy.evidenceAfter}
                      note={copy.evidenceNote}
                    />
                    <div className="confirmation-actions">
                      <button
                        data-testid="confirm-cleaned"
                        className="primary-button"
                        disabled={busy}
                        onClick={() => confirmCleanup("cleaned")}
                      >
                        {copy.cleaned}
                      </button>
                      <button
                        className="secondary-button"
                        disabled={busy}
                        onClick={() => confirmCleanup("partial")}
                      >
                        {copy.partial}
                      </button>
                      <button
                        className="secondary-button danger-text"
                        disabled={busy}
                        onClick={() => confirmCleanup("still_present")}
                      >
                        {copy.present}
                      </button>
                    </div>
                  </section>
                )}
                <section className="panel">
                  <div className="section-heading">
                    <p className="eyebrow">Transparent updates</p>
                    <h2 className="title">{copy.activity}</h2>
                  </div>
                  {state.events.length === 0 && (
                    <div className="empty-state" role="status">
                      {copy.noEvents}
                    </div>
                  )}
                  <ol className="timeline">
                    {state.events
                      .slice(-6)
                      .reverse()
                      .map((event) => (
                        <li key={event.id}>
                          <span />
                          <div>
                            <strong>{event.message}</strong>
                            <small>
                              {new Date(event.occurredAt).toLocaleString(copy.localeTag)} · audit cursor{" "}
                              {event.cursor}
                            </small>
                          </div>
                        </li>
                      ))}
                  </ol>
                </section>
              </>
            )}
          </div>
        </aside>
      </div>
    </AtlasShell>
  );
}
