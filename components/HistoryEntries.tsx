"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

/**
 * A link to a part of the page it is on ("#faq") makes a history entry that carries nothing from the router. Coming
 * Back to such an entry from another page, the router does nothing: the address changes and the other page stays on
 * the screen. So an entry that carries nothing is given what the router put on the entry it was made from, which is
 * for the same page.
 */
export default function HistoryEntries() {
  const pathname = usePathname();

  useEffect(() => {
    const here = () => location.pathname + location.search;
    let kept: unknown = history.state,
      of = here();
    const keep = () => {
      if (!history.state) return false;
      kept = history.state;
      of = here();
      return true;
    };
    // The browser reports the new entry as a step through the history, and as a change of the part after the "#".
    const mend = () => {
      if (!keep() && kept && of === here()) history.replaceState(kept, "", location.href);
    };
    const heard = new AbortController();
    for (const type of ["popstate", "hashchange"]) addEventListener(type, mend, { signal: heard.signal });
    // (the router may have written to the entry since: what it carries is read again just before a link is followed)
    addEventListener("click", keep, { capture: true, signal: heard.signal });
    return () => heard.abort();
  }, [pathname]);

  return null;
}
