"use client";
import { useState } from "react";
import { ArrowRight, Building2, Truck, UsersRound } from "lucide-react";
import { clearTestData, transaction } from "../client/browser-data";
import { switchProfile, type profiles } from "../client/browser-session";

const roles = [
  ["citizen", UsersRound, "Resident", "Request a pickup or report waste", "ನಿವಾಸಿ", "ತ್ಯಾಜ್ಯ ಸಂಗ್ರಹಕ್ಕೆ ವಿನಂತಿಸಿ"],
  ["bbmp", Building2, "BBMP operations", "Review requests and publish routes", "ಬಿಬಿಎಂಪಿ", "ಮಾರ್ಗಗಳನ್ನು ಪ್ರಕಟಿಸಿ"],
  ["collector", Truck, "Collector", "Open the assigned route", "ಸಂಗ್ರಾಹಕ", "ನಿಯೋಜಿತ ಮಾರ್ಗ ನೋಡಿ"],
] as const;

export function BrowserAccess({ kn, onAccount }: { kn: boolean; onAccount: () => void }) {
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  async function enter(role: keyof typeof profiles) {
    setBusy(true);
    try {
      await transaction(false, async () => {});
      switchProfile(role);
    } catch {
      setBusy(false);
      setNotice("Allow site storage in this browser to continue.");
    }
  }
  async function clear() {
    if (!confirm("Delete all test requests, routes and photos in this browser?")) return;
    try {
      await clearTestData();
      setNotice("Browser test data cleared.");
    } catch {
      setNotice("Could not clear browser data.");
    }
  }
  return (
    <>
      <h1>{kn ? "ಪಾತ್ರ ಆಯ್ಕೆಮಾಡಿ" : "Choose a role"}</h1>
      <p>
        {kn
          ? "ಪರೀಕ್ಷೆಯ ಮಾಹಿತಿ ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಮಾತ್ರ ಉಳಿಯುತ್ತದೆ."
          : "Test with no password. Requests, routes and photos stay in this browser and are shared across roles."}
      </p>
      <div className="browser-roles">
        {roles.map(([role, Icon, title, detail, knTitle, knDetail]) => (
          <button key={role} type="button" disabled={busy} onClick={() => enter(role)}>
            <Icon size={22} />
            <span>
              <strong>{kn ? knTitle : title}</strong>
              <small>{kn ? knDetail : detail}</small>
            </span>
            <ArrowRight size={18} />
          </button>
        ))}
      </div>
      {notice && <p role="status">{notice}</p>}
      <div className="test-links">
        <button disabled={busy} onClick={onAccount}>
          {kn ? "ಖಾತೆಯೊಂದಿಗೆ ಲಾಗಿನ್ ಮಾಡಿ" : "Use account sign-in"}
        </button>
        <button disabled={busy} onClick={clear}>
          {kn ? "ಪರೀಕ್ಷೆಯ ಮಾಹಿತಿ ಅಳಿಸಿ" : "Clear test data"}
        </button>
      </div>
    </>
  );
}
