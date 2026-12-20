import type { Account, Role } from "../domain/operations";

export const allowBrowserTest = process.env.VMH_BROWSER_TEST === "1";
const key = "vmh.test.role.v1";
export const profiles = {
  citizen: { id: "browser:citizen", role: "citizen", name: "resident" },
  bbmp: { id: "browser:bbmp", role: "bbmp", name: "operations" },
  collector: { id: "browser:collector", role: "collector", name: "collector" },
  relief: { id: "browser:relief", role: "collector", name: "relief" },
} as const satisfies Record<string, Account>;

export function isBrowserUser(user?: Account | null) {
  return allowBrowserTest && !!user?.id.startsWith("browser:");
}
export function currentProfile(): Account | null {
  if (!allowBrowserTest) return null;
  try {
    const id = sessionStorage.getItem(key);
    return Object.values(profiles).find((p) => p.id === id) ?? null;
  } catch {
    return null;
  }
}
export function switchProfile(role: Role | "relief" | null) {
  if (!allowBrowserTest) return;
  if (role) sessionStorage.setItem(key, profiles[role].id);
  else sessionStorage.removeItem(key);
  location.replace(role ? "/" + profiles[role].role : "/login");
}
