"use client";

import { useState, useSyncExternalStore } from "react";
import { asksConsent, consentKey } from "@/lib/consent";

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
  }
}

const subscribe = () => () => {};

// The banner carries its own styles, so it looks the same on every page whatever stylesheet that page uses, and pages
// that never show it load nothing for it.
const banner: React.CSSProperties = {
  position: "fixed",
  zIndex: 60,
  left: "1rem",
  right: "1rem",
  bottom: "1rem",
  maxWidth: "24rem",
  padding: "1rem 1.125rem",
  borderRadius: "0.375rem",
  background: "#15123b",
  color: "#fff",
  font: "500 1rem/1.4 system-ui, sans-serif",
};
const button: React.CSSProperties = {
  padding: "0.6rem 1.1rem",
  border: "2px solid #fff",
  borderRadius: "0.375rem",
  background: "none",
  color: "inherit",
  font: "inherit",
  fontWeight: 700,
  cursor: "pointer",
};

// Asked only on the time zones of the countries where consent comes first (see lib/consent); elsewhere GA's regional
// default applies with no banner. The set-up script uses the same test, and keeps cookies off for whoever is asked.
function needsConsent() {
  try {
    return !localStorage.getItem(consentKey) && asksConsent(Intl.DateTimeFormat().resolvedOptions().timeZone || "");
  } catch {
    return false; // storage blocked: no banner, and no answer can be kept, so cookies stay as the default has them
  }
}

export default function ConsentBanner() {
  const needed = useSyncExternalStore(subscribe, needsConsent, () => false);
  const [answered, setAnswered] = useState(false);

  const choose = (value: "granted" | "denied") => {
    try {
      localStorage.setItem(consentKey, value);
    } catch {}
    // If gtag hasn't loaded yet, the init script applies the stored choice when it runs.
    window.gtag?.("consent", "update", { analytics_storage: value });
    setAnswered(true);
  };

  if (!needed || answered) return null;

  return (
    <section aria-label="Cookie consent" data-consent="" style={banner}>
      {/* not on paper: a fixed box is printed on every sheet, over the page */}
      <style>{"@media print{[data-consent]{display:none}}"}</style>
      <p style={{ margin: 0 }}>I use Google Analytics cookies to see which work gets read. No ads, no selling data.</p>
      <div style={{ display: "flex", gap: "0.75rem", marginTop: "0.875rem" }}>
        <button type="button" onClick={() => choose("granted")} style={{ ...button, background: "#fff", color: "#15123b" }}>
          Allow
        </button>
        <button type="button" onClick={() => choose("denied")} style={button}>
          No thanks
        </button>
      </div>
    </section>
  );
}
