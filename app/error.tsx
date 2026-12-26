"use client";

import { useEffect } from "react";
import Link from "next/link";
import Shell from "@/components/kit/Shell";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") {
      console.error(error);
    }
  }, [error]);

  return (
    <Shell>
      <main id="main" className="mk-lost" style={{ "--bg": "var(--pink)" } as React.CSSProperties}>
        <div className="mk-gap" aria-hidden="true" />
        <h1 className="mk-say">This page didn&apos;t load</h1>
        <p>Something failed while it was being put together. Trying again often fixes it.</p>
        <p className="mk-actions">
          <button type="button" onClick={() => reset()} className="mk-btn">
            Try again
          </button>{" "}
          <Link href="/" className="mk-link">
            Go to the home page
          </Link>
        </p>
      </main>
    </Shell>
  );
}
