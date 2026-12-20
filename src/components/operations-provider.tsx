"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { emptyOperations, type Operations } from "../domain/operations";
import type { GeoPoint } from "../domain/types";
import { isBrowserUser } from "../client/browser-session";
import { useAuth } from "./auth";

function useData() {
  const user = useAuth();
  const [state, set] = useState(() => emptyOperations(""));
  const [locale, language] = useState<"en" | "kn">("en");
  const [selectedReportId, selectReport] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [syncError, setSyncError] = useState("");
  const sequence = useRef(0);
  const posting = useRef(false);
  const refresh = useCallback(async () => {
    const id = ++sequence.current;
    try {
      if (user && isBrowserUser(user)) {
        const { browserSnapshot } = await import("../client/browser-data");
        const next = await browserSnapshot(user);
        if (id === sequence.current) {
          set(next);
          setSyncError("");
        }
        return;
      }
      const r = await fetch("/api/state", { cache: "no-store", signal: AbortSignal.timeout(20000) });
      if (r.status === 401) {
        location.replace("/login");
        return;
      }
      const body = await r.json();
      if (!r.ok) throw Error(body.error);
      if (id === sequence.current) {
        set(body.data as Operations);
        setSyncError("");
      }
    } catch {
      if (id === sequence.current)
        setSyncError("Unable to refresh. Displayed information may be out of date. Retrying…");
    }
  }, [user]);
  useEffect(() => {
    try {
      if (localStorage.getItem("vmh-language") === "kn") queueMicrotask(() => language("kn"));
    } catch {}
    if (!user) return;
    const initial = setTimeout(refresh, 0);
    const onFocus = () => {
      if (!posting.current && isBrowserUser(user)) void refresh();
    };
    window.addEventListener("focus", onFocus);
    const timer = setInterval(() => {
      if (!posting.current && !document.hidden) void refresh();
    }, 15000);
    return () => {
      window.removeEventListener("focus", onFocus);
      clearInterval(timer);
      clearTimeout(initial);
    };
  }, [refresh, user]);
  async function push(path: string, input: unknown) {
    if (posting.current) return false;
    posting.current = true;
    setBusy(true);
    setError("");
    try {
      if (user && isBrowserUser(user)) {
        const { browserWrite } = await import("../client/browser-workspace");
        const error = await browserWrite(user, path, input);
        if (error) setError(error);
        await refresh();
        return !error;
      }
      const r = await fetch("/api/" + path, {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
        body: JSON.stringify(input),
      });
      if (r.status === 401) {
        location.replace("/login");
        return false;
      }
      if (!r.ok) {
        setError((await r.json()).error);
        if (r.status === 409) await refresh();
        return false;
      }
      await refresh();
      return true;
    } catch {
      setError("Connection interrupted. Refresh and check the status before retrying.");
      return false;
    } finally {
      setBusy(false);
      posting.current = false;
    }
  }
  const routeId = state.route.id;
  return {
    state: { ...state, selectedReportId },
    locale,
    setLocale: (v: "en" | "kn") => {
      language(v);
      try {
        localStorage.setItem("vmh-language", v);
      } catch {}
    },
    busy,
    error,
    syncError,
    setError,
    push,
    selectReport,
    signal: (type: string, location: GeoPoint) =>
      push("signals", {
        type,
        location,
        category: "mixed",
        amountBand: type === "have_waste" ? "small" : "medium",
      }),
    report: (input: unknown) => push("reports", input),
    confirmCleanup: (outcome: string) =>
      push("reports/" + state.reports.find((r) => r.status === "cleaned")?.id + "/confirmation", { outcome }),
    reoptimize: () => push("routing/optimize", {}),
    publishRoute: () => push("routing/publish", { version: state.route.version }),
    stopAction: (action: string, location?: GeoPoint) =>
      push("collector/stops/" + state.route.routes[0].stops[state.dayCycle.nextStopIndex].id + "/action", {
        action,
        location,
        routeId,
      }),
    acceptProof: (input: { stopId: string; [k: string]: unknown }) =>
      push("collector/stops/" + input.stopId + "/proof", { ...input, routeId }),
  };
}
const Context = createContext<ReturnType<typeof useData> | null>(null);
export function OperationsProvider({ children }: { children: ReactNode }) {
  const data = useData();
  return (
    <Context.Provider value={data}>
      {(data.error || data.syncError) && (
        <div className="error-banner" role="alert">
          {data.error || data.syncError}
          {data.error && <button onClick={() => data.setError("")}>Dismiss</button>}
        </div>
      )}
      {children}
    </Context.Provider>
  );
}
export function useOperations() {
  return useContext(Context)!;
}
