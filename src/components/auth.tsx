"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { currentProfile, isBrowserUser } from "../client/browser-session";
import type { Account, Role } from "../domain/operations";

const Auth = createContext<Account | null | undefined>(undefined);
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Account | null>();
  useEffect(() => {
    const profile = currentProfile();
    if (profile) {
      queueMicrotask(() => setUser(profile));
      return;
    }
    const controller = new AbortController();
    fetch("/api/auth/session", { signal: controller.signal, cache: "no-store" })
      .then((r) => r.json())
      .then((r) => setUser(r.data ?? null))
      .catch(() => {
        if (!controller.signal.aborted) setUser(null);
      });
    return () => controller.abort();
  }, []);
  return <Auth.Provider value={user}>{children}</Auth.Provider>;
}
export function useAuth() {
  return useContext(Auth);
}
export function useRequireUser(role: Role) {
  const user = useAuth();
  useEffect(() => {
    if (user === null) location.replace("/login");
    else if (user && user.role !== role) location.replace("/" + user.role);
  }, [role, user]);
  return { ready: user?.role === role, local: isBrowserUser(user) };
}
