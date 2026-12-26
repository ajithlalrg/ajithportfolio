"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

declare global {
  interface Window {
    /** Pages seen before the analytics set-up script has run, oldest first. The script sends them and ends the list. */
    pageViews?: { page_location: string; page_title: string }[] | null;
  }
}

const view = () => ({ page_location: window.location.href, page_title: document.title });

// GA's history-based page views are off (so #section jumps don't inflate views), which means
// in-app route changes like "/" → "/work/…" must be sent here. The landing page is counted by the set-up script
// (GoogleAnalytics). That script runs only once the page has loaded, and a visitor may have gone on by then, so until
// it has run the pages are listed here, with the address and title each had, and the script sends the list.
export default function AnalyticsPageViews() {
  const pathname = usePathname();
  const landing = useRef(true);

  useEffect(() => {
    if (landing.current) {
      landing.current = false;
      if (!window.gtag) window.pageViews = [view()];
      return;
    }
    // Next swaps <title> just after the route commits; wait a beat so the event carries the new page's title.
    const t = setTimeout(() => {
      if (window.gtag) window.gtag("event", "page_view", view());
      else window.pageViews?.push(view());
    }, 150);
    return () => clearTimeout(t);
  }, [pathname]);

  return null;
}
