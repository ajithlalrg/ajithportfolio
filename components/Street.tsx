"use client";

import { useEffect, useRef, useState } from "react";
import { stops, type StopKind } from "@/lib/street";

// Tiny buildings for the map. Everything stands on the same ground line.
const shapes: Record<Exclude<StopKind, "job">, React.ReactNode> = {
  start: (
    <>
      <path d="M4 17V2" />
      <path d="M4 2.5h10l-3 3.25 3 3.25H4z" fill="var(--c)" />
    </>
  ),
  shop: (
    <>
      <path d="M3 9v8h12V9" fill="var(--c)" />
      <path d="M3.5 4h11l2 5.5h-15z" fill="#fffdf8" />
      <path d="M7.5 17v-4h3v4" fill="#fffdf8" />
    </>
  ),
  team: (
    <>
      <path d="M2.5 17v-4a3 3 0 0 1 6 0v4M9.5 17v-4a3 3 0 0 1 6 0v4" fill="var(--c)" />
      <circle cx="5.5" cy="6.5" r="2" fill="#fffdf8" />
      <circle cx="12.5" cy="6.5" r="2" fill="#fffdf8" />
    </>
  ),
  skills: (
    <>
      <path d="M2 17V7l7-4 7 4v10z" fill="var(--c)" />
      <path d="M5.5 17v-6.5h7V17M5.5 13.5h7" fill="#fffdf8" />
    </>
  ),
  faq: (
    <>
      <path d="M2.5 3h13v9.5H9L5.5 16v-3.5h-3z" fill="var(--c)" />
      <path d="M6 7.75h6" stroke="#fffdf8" />
    </>
  ),
  home: (
    <>
      <path d="M3.5 9v8h11V9" fill="var(--c)" />
      <path d="M1.5 9.5 9 2.5l7.5 7z" fill="#fffdf8" />
      <path d="M7.5 17v-4h3v4" fill="#fffdf8" />
    </>
  ),
};
const firstJob = stops.findIndex((s) => s.kind === "job");

/** The 3D street behind the page, and the map along the bottom that shows where you are on it. */
export default function Street() {
  const host = useRef<HTMLDivElement>(null);
  const rider = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);
  const [ready, setReady] = useState(false);
  const ride = useRef<((on: boolean) => void) | null>(null);
  const [riding, setRiding] = useState(false);
  const [canRide, setCanRide] = useState(false);

  useEffect(() => {
    const stop = new AbortController();
    const start = async () => {
      try {
        const { startStreet } = await import("./street/scene");
        if (stop.signal.aborted || !host.current) return;
        const go = await startStreet({
          host: host.current,
          stops: stops.map((s) => document.getElementById(s.id)!),
          signal: stop.signal,
          onMove: (p) => rider.current?.style.setProperty("transform", `translateX(${p * 100}%)`),
          onStop: (i) => {
            setCurrent(i);
            document.getElementById(stops[i].id)?.setAttribute("data-visited", "");
          },
          onRide: setRiding,
        });
        if (stop.signal.aborted || !go) return;
        if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
          ride.current = go;
          setCanRide(true);
        }
        document.documentElement.setAttribute("data-live", "");
        setReady(true);
      } catch {
        // No WebGL on this device: the still picture of the street stays, and every label is readable without it.
      }
    };
    // Text first: the 3D code loads once the page itself has finished.
    const t = setTimeout(start, 60);
    // "Ride down the street" is a plain link to the first project until the scene can do the riding.
    const press = (e: MouseEvent) => {
      if (!ride.current || !(e.target as Element).closest("a[data-ride]")) return;
      e.preventDefault();
      ride.current(true);
    };
    document.addEventListener("click", press);
    return () => {
      document.removeEventListener("click", press);
      ride.current = null;
      clearTimeout(t);
      stop.abort();
      document.documentElement.removeAttribute("data-night");
      document.documentElement.removeAttribute("data-live");
    };
  }, []);

  return (
    <>
      <div ref={host} aria-hidden="true" className="street" data-ready={ready || undefined} />
      <nav aria-label="Stops on the street" className="dock">
        {canRide && (
          <button type="button" data-ride className="ride-button" onClick={() => ride.current?.(!riding)}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              {riding ? <path d="M3 3h10v10H3z" /> : <path d="M4 2.5v11l9.5-5.5z" />}
            </svg>
            <span>{riding ? "Stop" : "Ride"}</span>
          </button>
        )}
        <div className="map">
          <div ref={rider} aria-hidden="true" className="map-rider" hidden={!ready}>
            <svg viewBox="0 0 34 24">
              <rect x="2" y="3" width="10" height="8" rx="1.5" fill="#ffc21f" stroke="#1c1f4a" strokeWidth="2" />
              <path
                d="M4 13h9c2 0 3 4 6 4h4l3-12h4"
                fill="none"
                stroke="#ff4a3d"
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="8" cy="19" r="4" fill="#1c1f4a" />
              <circle cx="27" cy="19" r="4" fill="#1c1f4a" />
            </svg>
          </div>
          <ol>
            {stops.map((s, i) => (
              <li key={s.id}>
                <a href={`#${s.id}`} aria-label={s.label} aria-current={ready && i === current ? "true" : undefined}>
                  <svg viewBox="0 0 18 18" style={{ "--c": s.color } as React.CSSProperties}>
                    {s.kind === "job" ? (
                      <rect
                        x="3"
                        width="12"
                        y={12.5 - (i - firstJob) * 2.75}
                        height={4.5 + (i - firstJob) * 2.75}
                        fill="var(--c)"
                      />
                    ) : (
                      shapes[s.kind]
                    )}
                  </svg>
                  <span aria-hidden="true">{s.label}</span>
                </a>
              </li>
            ))}
          </ol>
        </div>
      </nav>
    </>
  );
}
