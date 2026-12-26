"use client";

import { useEffect, useRef } from "react";
import "./snow.css";

/**
 * Snow over every page at Christmas, each year: from 20 December to the end of the month, by the visitor's own
 * calendar. The flakes are moved by the stylesheet alone, so scrolling costs nothing. Not for a visitor who has asked
 * for less motion, and not on paper.
 */
export default function Snow() {
  const sky = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const today = new Date(),
      host = sky.current;
    if (!host || today.getMonth() !== 11 || today.getDate() < 20) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const flakes = innerWidth < 700 ? 28 : 56;
    for (let i = 0; i < flakes; i++) {
      const flake = document.createElement("i"),
        size = 4 + Math.random() * 7,
        time = 9 + Math.random() * 11;
      flake.style.cssText = `left:${(Math.random() * 100).toFixed(1)}vw;width:${size.toFixed(1)}px;height:${size.toFixed(1)}px;opacity:${(0.55 + Math.random() * 0.4).toFixed(2)};--drift:${(Math.random() * 16 - 8).toFixed(1)}vw;animation-duration:${time.toFixed(1)}s;animation-delay:-${(Math.random() * time).toFixed(1)}s`;
      host.append(flake);
    }
    return () => host.replaceChildren();
  }, []);

  return <div ref={sky} aria-hidden="true" className="snow" />;
}
