"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Recycle } from "lucide-react";
import { useAuth } from "../../src/components/auth";
import { useOperations } from "../../src/components/operations-provider";
export default function Login() {
  const [register, toggle] = useState(false),
    [error, show] = useState(""),
    [busy, wait] = useState(false);
  const user = useAuth();
  const [available, setAvailable] = useState<boolean>();
  useEffect(() => {
    fetch("/api/health", { cache: "no-store" })
      .then((r) => setAvailable(r.ok))
      .catch(() => setAvailable(false));
  }, []);
  const kn = useOperations().locale === "kn";
  const login = kn ? "ಸೈನ್ ಇನ್" : "Sign in",
    signup = kn ? "ಖಾತೆ ತೆರೆಯಿರಿ" : "Create resident account";
  useEffect(() => {
    if (user) location.replace("/" + user.role);
  }, [user]);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    wait(true);
    show("");
    try {
      const r = await fetch(register ? "/api/auth/register" : "/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(new FormData(e.currentTarget))),
      });
      const result = await r.json();
      if (r.ok) {
        location.replace("/" + result.data.role);
        return;
      }
      show(result.error);
    } catch {
      show("Could not connect. Try again.");
    }
    wait(false);
  }
  return (
    <main className="login-shell">
      <div className="login-card">
        <Link href="/" className="app-brand">
          <span className="brand-mark">
            <Recycle />
          </span>
          Bengaluru Smart Waste
        </Link>
        <h1>{register ? signup : login}</h1>
        <p>
          {register
            ? "Request pickups and track your reports in Mahadevapura."
            : "Residents, collectors and operations staff can sign in here."}
        </p>
        {available === false ? (
          <div className="field-panel">
            <p role="alert" className="danger-text">
              Account services are unavailable. Please try again later.
            </p>
            <button className="secondary-button" onClick={() => location.reload()}>
              Retry
            </button>
          </div>
        ) : (
          <form onSubmit={submit}>
            <label>
              {kn ? "ಬಳಕೆದಾರರ ಹೆಸರು" : "Username"}
              <input
                name="username"
                autoComplete="username"
                required
                minLength={3}
                maxLength={40}
                pattern="[A-Za-z0-9._\-]{3,40}"
                title="3 to 40 letters, numbers, dots, hyphens or underscores"
              />
            </label>
            <label>
              {kn ? "ಗುಪ್ತಪದ" : "Password"}
              <input
                name="password"
                autoComplete={register ? "new-password" : "current-password"}
                required
                minLength={12}
                maxLength={128}
                type="password"
              />
            </label>
            {register && (
              <small>
                Use at least 12 characters. <Link href="/data-assumptions">Service & privacy</Link>
              </small>
            )}
            {error && (
              <p className="danger-text" role="alert">
                {error}
              </p>
            )}
            <button className="primary-button" disabled={busy}>
              {busy ? "…" : register ? signup : login}
              <ArrowRight size={18} />
            </button>
            <button
              className="quiet-button"
              type="button"
              disabled={busy}
              onClick={() => {
                toggle(!register);
                show("");
              }}
            >
              {register ? login : signup}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
