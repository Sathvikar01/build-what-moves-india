"use client";
import { isBrowserUser, switchProfile, type profiles } from "../client/browser-session";
import { BrandMark } from "./brand";
import Link from "next/link";
import { Languages, LogOut } from "lucide-react";
import { useOperations } from "./operations-provider";
import { useAuth } from "./auth";
import { uiCopy } from "../data/copy";
import type { Role } from "../domain/operations";
export function AppHeader({ role }: { role: Role }) {
  const { locale, setLocale, setError } = useOperations();
  const copy = uiCopy[locale],
    user = useAuth();
  async function logout() {
    try {
      if (isBrowserUser(user)) {
        switchProfile(null);
        return;
      }
      if ((await fetch("/api/auth/logout", { method: "POST" })).ok) {
        location.replace("/login");
        return;
      }
    } catch {}
    setError("Sign out failed. Please try again.");
  }
  return (
    <header className="app-header" lang={locale}>
      <Link href="/" className="app-brand">
        <BrandMark />
        <span>
          <strong>Bengaluru Smart Waste</strong>
          <small>{copy.header[role]}</small>
        </span>
      </Link>
      <span className="app-status">{user?.name}</span>
      <div className="app-actions">
        {isBrowserUser(user) && (
          <label className="test-switch">
            {locale === "kn" ? "ಪರೀಕ್ಷೆ" : "Browser test"}
            <select
              aria-label="Switch test role"
              value={user?.name === "relief" ? "relief" : role}
              onChange={(e) => switchProfile(e.target.value as keyof typeof profiles)}
            >
              <option value="citizen">Resident</option>
              <option value="bbmp">BBMP</option>
              <option value="collector">Collector</option>
              <option value="relief">Relief</option>
            </select>
          </label>
        )}
        <button className="quiet-button" onClick={() => setLocale(locale === "kn" ? "en" : "kn")}>
          <Languages size={18} />
          {locale === "kn" ? "English" : "ಕನ್ನಡ"}
        </button>
        <button aria-label={copy.signOut} className="quiet-button sign-out" onClick={logout}>
          <LogOut size={17} />
          <span>{copy.signOut}</span>
        </button>
      </div>
    </header>
  );
}
export function Footer() {
  const user = useAuth();
  const kn = useOperations().locale === "kn";
  return (
    <footer className="city-footer">
      <div className="wrap">
        <div className="foot-row">
          <Link href="/" className="app-brand">
            <BrandMark />
            <span>
              Bengaluru Smart Waste<small>ಮಹದೇವಪುರ · Bengaluru</small>
            </span>
          </Link>
          <nav aria-label="Footer">
            <Link href="/#collection">{kn ? "ಸೇವಾ ಪ್ರದೇಶ" : "Service area"}</Link>
            <Link href="/data-assumptions">{kn ? "ಗೌಪ್ಯತೆ ಮತ್ತು ಸೇವೆ" : "Service & privacy"}</Link>
            <Link href={user ? "/" + user.role : "/login"}>
              {user ? (kn ? "ನನ್ನ ಖಾತೆ" : "My workspace") : uiCopy[kn ? "kn" : "en"].signIn}
            </Link>
          </nav>
        </div>
        <div className="foot-row">
          <span>© {new Date().getFullYear()} Bengaluru Smart Waste</span>
          <a href="https://www.openstreetmap.org/copyright">Map data © OpenStreetMap contributors</a>
        </div>
      </div>
    </footer>
  );
}
