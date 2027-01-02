// Single source for the public URL. Moving to a custom domain = change this line
// (plus public/sitemap.html and scripts/indexnow.mjs, which can't import it).
export const siteUrl = "https://ajithlalr.vercel.app";

/** The site's one short name. Search engines look for the same name in the title, og:site_name and the WebSite data. */
export const siteName = "Ajith Lal R";
export const homeTitle = "Ajith Lal R — Engineering Manager & Technical Delivery Manager";
export const siteDescription =
  "Ajith Lal R is an engineering manager and technical delivery manager at PwC India in Chennai. He leads 20+ engineers and builds shopping apps, online stores and brand sites.";

/**
 * When the words on a page last changed, which is not when the site was last deployed. The date is shown on the page
 * and given to search engines, so change it only when the content changes.
 */
export const updated = { home: "2027-01-02", work: "2026-12-24", play: "2027-01-02", resume: "2026-05-31" };
export const published = { home: "2025-12-31", work: "2026-10-31" };

/**
 * Whether search engines and AI assistants are pointed to the résumé file: it is then in the sitemap and in llms.txt,
 * and the file is not marked "noindex" (next.config.ts). The links that people click stay either way: in the bar, in
 * the contact list and on the page that lists every page (public/sitemap.html). Off while the file is older than the
 * site and says more than the site does; turn it on once the file has been replaced.
 */
export const resumeListed: boolean = false;

export const email = "ajithlaldev@gmail.com";
export const mailto = `mailto:${email}?subject=Opportunity%20Discussion`;
export const phone = { href: "tel:+918056544229", text: "+91 80565 44229" };
/** The same addresses as the visible links, so the page and the data about it agree. */
export const profiles = {
  linkedin: "https://www.linkedin.com/in/ajithlalrg/",
  github: "https://github.com/ajithlalrg",
};

/** The roles and places the site says he is open to, in one place so that every mention agrees. */
export const openTo = {
  roles: "engineering manager, technical delivery manager and frontend architect roles",
  terms: "full-time, contract or consulting",
  places: "in Chennai, remote, or with a visa-sponsored move",
};

/** The picture a shared link shows. */
export const shareImage = (name: string, alt: string) => ({ url: `/og/${name}.jpg`, width: 1200, height: 630, alt });

/** 2026-12-24 becomes 24 December 2026. */
export const longDate = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(iso));
/** 2026-12-24 becomes December 2026. */
export const monthYear = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(iso));
