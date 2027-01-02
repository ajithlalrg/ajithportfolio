import type { MetadataRoute } from "next";
import { caseStudies } from "@/lib/projects";
import { resumeListed, siteUrl, updated } from "@/lib/site";

// Only real pages and files: search engines reject #section addresses. Each date is when that page's words last
// changed (see lib/site.ts), because a date that moves with every deploy teaches search engines to ignore it.
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: siteUrl, lastModified: updated.home },
    ...caseStudies.map((p) => ({ url: `${siteUrl}/work/${p.slug}`, lastModified: updated.work })),
    { url: `${siteUrl}/play`, lastModified: updated.play },
    ...(resumeListed ? [{ url: `${siteUrl}/resume.pdf`, lastModified: updated.resume }] : []),
  ];
}
