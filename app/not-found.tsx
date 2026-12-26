import type { Metadata } from "next";
import Link from "next/link";
import { Bar } from "@/components/kit/sections";
import Shell from "@/components/kit/Shell";
import { kits } from "@/lib/kit";

export const metadata: Metadata = {
  title: "Page not found",
  description: "There is no page at this address. Everything on this site starts from the home page.",
  robots: { index: false, follow: true },
};

export default function NotFound() {
  return (
    <Shell>
      <Bar />
      <main id="main" className="mk-lost">
        <div className="mk-gap" aria-hidden="true" />
        <h1 className="mk-say">There&apos;s no page at this address</h1>
        <p>The link may be mistyped, or the page may have moved. Everything on this site starts from the home page.</p>
        <p className="mk-actions">
          <Link href="/" className="mk-btn">
            Go to the home page
          </Link>{" "}
          <Link href="/#projects" className="mk-link">
            See all {kits.length} projects
          </Link>{" "}
          <a href="/sitemap.html" className="mk-link">
            All pages
          </a>
        </p>
      </main>
    </Shell>
  );
}
