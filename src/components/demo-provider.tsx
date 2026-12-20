"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { createDemoState } from "../data/demo";
import { MOCK_USER_LOCATION } from "./bengaluru-map";

import type { DemoState, WasteSignal } from "../domain/types";

type Locale = "en" | "kn";
type DemoContextValue = {
  state: DemoState;
  locale: Locale;
  setLocale: (locale: Locale) => void;
  reset: () => void;
  tick: () => void;
  lastError: string | null;
  clearError: () => void;
  busy: boolean;
  signal: (type: WasteSignal["type"], location?: { lat: number; lng: number }) => Promise<boolean>;
  report: (input: {
    title: string;
    category: string;
    hygiene: "low" | "moderate" | "high" | "severe";
    obstruction: "none" | "partial" | "significant" | "traffic_lane";
    location?: { lat: number; lng: number };
    photoUrl?: string;
  }) => Promise<boolean>;
  reoptimize: (trigger?: string) => void;
  publishRoute: () => void;
  selectReport: (id: string) => void;
  stopAction: (action: "arrived" | "collected" | "blocked") => Promise<boolean>;
  acceptProof: (input: {
    stopId?: string;
    beforeAssetId: string;
    afterAssetId: string;
    gps: { lat: number; lng: number };
    gpsMode: "captured" | "demo";
    checklist: Record<string, boolean>;
  }) => Promise<boolean>;
  confirmCleanup: (outcome: "cleaned" | "partial" | "still_present") => void;
};

const DemoContext = createContext<DemoContextValue | null>(null);

function preferredLocale(): Locale {
  if (typeof window === "undefined") return "en";
  return window.localStorage.getItem("bsw-locale") === "kn" ? "kn" : "en";
}

export function DemoProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DemoState>(() => createDemoState());
  const [locale, setLocaleState] = useState<Locale>("en");
  useEffect(() => {
    queueMicrotask(() => setLocaleState(preferredLocale()));
  }, []);
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  const setLocale = useCallback((next: Locale) => {
    localStorage.setItem("bsw-locale", next);
    setLocaleState(next);
  }, []);
  const [busy, setBusy] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const writing = useRef(false);
  const generation = useRef(0);
  const selection = useRef<string | undefined>(undefined);
  const role = () =>
    window.location.pathname.startsWith("/bbmp")
      ? "bbmp"
      : window.location.pathname.startsWith("/collector")
        ? "collector"
        : "citizen";

  const syncFromApi = useCallback(async () => {
    if (writing.current) return;
    const seq = ++generation.current;
    try {
      const response = await fetch("/api/state", { headers: { "x-demo-role": role() }, cache: "no-store" });
      if (!response.ok) throw new Error();
      const { data } = (await response.json()) as { data: DemoState };
      if (seq !== generation.current) return;
      setState({ ...data, selectedReportId: selection.current });
      setLastError((error) => (error?.startsWith("Live sync") ? null : error));
    } catch {
      if (seq === generation.current) setLastError("Live sync unavailable. Showing the last known route.");
    }
  }, []);

  // A mutation invalidates older polls. Only the server issues route geometry,
  // stop IDs and progress, so a grid preview can never replace a live plan.
  const push = useCallback(
    async (path: string, body: unknown, asRole: "citizen" | "bbmp" | "collector") => {
      if (writing.current) return false;
      writing.current = true;
      generation.current++;
      setBusy(true);
      setLastError(null);
      try {
        const response = await fetch(path, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-demo-role": asRole,
            "idempotency-key": crypto.randomUUID(),
          },
          body: JSON.stringify(body),
        });
        if (!response.ok) throw new Error();
        return true;
      } catch {
        setLastError("Action failed. Check the latest stop and try again.");
        return false;
      } finally {
        writing.current = false;
        await syncFromApi();
        setBusy(false);
      }
    },
    [syncFromApi],
  );

  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      await syncFromApi();
      if (!disposed) timer = setTimeout(poll, 1000);
    }
    void poll();
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [syncFromApi]);

  const reset = useCallback(() => {
    selection.current = undefined;
    void push("/api/demo/reset", {}, "bbmp");
  }, [push]);
  const reoptimize = useCallback(
    (trigger = "manual_reoptimization") => push("/api/routing/optimize", { trigger }, "bbmp"),
    [push],
  );
  const tick = useCallback(
    () => push("/api/demo/tick", { seconds: 30 }, role() === "collector" ? "collector" : "bbmp"),
    [push],
  );
  const signal = useCallback(
    (type: WasteSignal["type"], location?: { lat: number; lng: number }) =>
      push(
        "/api/signals",
        {
          type,
          category: "mixed",
          amountBand: type === "waste_outside" ? "medium" : "small",
          location: location ?? state.userLocation?.location ?? MOCK_USER_LOCATION,
        },
        "citizen",
      ),
    [push, state.userLocation],
  );
  const report = useCallback<DemoContextValue["report"]>(
    ({ photoUrl, ...input }) =>
      push(
        "/api/reports",
        { ...input, location: input.location ?? MOCK_USER_LOCATION, photoAssetId: photoUrl },
        "citizen",
      ),
    [push],
  );
  const publishRoute = useCallback(() => push("/api/routing/publish", {}, "bbmp"), [push]);
  const selectReport = useCallback((id: string) => {
    selection.current = id;
    setState((prev) => ({ ...prev, selectedReportId: id }));
  }, []);
  const stopAction = useCallback<DemoContextValue["stopAction"]>(
    async (action) => {
      const stop = state.route.routes[0]?.stops[state.dayCycle.nextStopIndex];
      return !!stop && push(`/api/collector/stops/${stop.id}/action`, { action }, "collector");
    },
    [push, state],
  );
  const acceptProof = useCallback<DemoContextValue["acceptProof"]>(
    async ({ stopId, ...input }) => !!stopId && push(`/api/collector/stops/${stopId}/proof`, input, "collector"),
    [push],
  );
  const confirmCleanup = useCallback<DemoContextValue["confirmCleanup"]>(
    (outcome) => {
      const target = state.reports.find((r) => r.status === "cleaned");
      if (target) void push(`/api/reports/${target.id}/confirmation`, { outcome }, "citizen");
    },
    [push, state.reports],
  );

  const value = useMemo(
    () => ({
      state,
      locale,
      setLocale,
      reset,
      tick,
      lastError,
      busy,
      clearError: () => setLastError(null),
      signal,
      report,
      reoptimize,
      publishRoute,
      selectReport,
      stopAction,
      acceptProof,
      confirmCleanup,
    }),
    [
      state,
      locale,
      setLocale,
      reset,
      tick,
      lastError,
      busy,
      signal,
      report,
      reoptimize,
      publishRoute,
      selectReport,
      stopAction,
      acceptProof,
      confirmCleanup,
    ],
  );
  return (
    <DemoContext.Provider value={value}>
      {lastError && (
        <div className="sync-error" role="alert">
          <span>{lastError}</span>
          <button type="button" className="quiet-button" onClick={() => setLastError(null)}>
            Dismiss
          </button>
        </div>
      )}
      {children}
    </DemoContext.Provider>
  );
}

export function useDemo() {
  const value = useContext(DemoContext);
  if (!value) throw new Error("useDemo must be used within DemoProvider");
  return value;
}
