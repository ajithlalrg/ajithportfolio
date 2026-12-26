import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site";

// Everything on the site is public and every crawler is welcome, search engines and AI assistants alike, so one rule
// covers them all. Naming crawlers one by one would change nothing: a crawler follows the group that names it, and
// otherwise this one.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/" }],
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
