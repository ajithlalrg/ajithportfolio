import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import GoogleAnalytics from "@/components/GoogleAnalytics";
import HistoryEntries from "@/components/HistoryEntries";
import Snow from "@/components/Snow";
import ServiceWorkerRegister from "@/components/sw-register";
import { homeTitle, profiles, siteDescription, siteName, siteUrl } from "@/lib/site";

// Shared by every page. A page adds its own address, description and share card: Next replaces these objects whole,
// it does not merge them, so nothing page-specific (such as a canonical address) may be set here.
export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: homeTitle, template: `%s | ${siteName}` },
  description: siteDescription,
  applicationName: siteName,
  authors: [{ name: siteName, url: siteUrl }],
  creator: siteName,
  formatDetection: { email: false, address: false, telephone: false },
  manifest: "/manifest.json",
  icons: {
    // Search results show a favicon only from a square picture file of 48 pixels or a multiple of it, so that comes first.
    icon: [
      { url: "/icon-96.png", type: "image/png", sizes: "96x96" },
      { url: "/icon-192.png", type: "image/png", sizes: "192x192" },
      { url: "/icon.svg", type: "image/svg+xml", sizes: "any" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-video-preview": -1, "max-image-preview": "large", "max-snippet": -1 },
  },
  appleWebApp: { title: siteName },
  verification: { google: "4Yg68Lm_iwGxrnIk9J4nGot2pEU7XVcJ408F4jyyDAo" },
};

export const viewport: Viewport = {
  themeColor: "#f7f5ff",
  width: "device-width",
  initialScale: 1,
  colorScheme: "light",
};

const person = {
  "@type": "Person",
  "@id": `${siteUrl}/#person`,
  name: siteName,
  alternateName: ["Ajith Lal", "Ajithlal R", "Ajith Lal Raghavan"],
  url: siteUrl,
  jobTitle: "Engineering Manager / Technical Delivery Manager",
  description: siteDescription,
  worksFor: { "@type": "Organization", name: "PwC India", url: "https://www.pwc.in" },
  address: { "@type": "PostalAddress", addressLocality: "Chennai", addressRegion: "Tamil Nadu", addressCountry: "IN" },
  alumniOf: {
    "@type": "CollegeOrUniversity",
    name: "St. Xavier's Catholic College of Engineering",
    sameAs: "https://www.sxcce.edu.in",
  },
  knowsAbout: [
    "Engineering Management",
    "Technical Delivery",
    "Frontend Architecture",
    "Next.js",
    "React",
    "React Native",
    "Cross-platform Mobile Development",
    "Adobe Experience Manager",
    "Magento",
    "Headless CMS",
    "Agile / Scrum",
    "Stakeholder Management",
    "Team Mentoring",
  ],
  hasCredential: [
    "Adobe Certified Expert — Commerce Frontend Developer",
    "Adobe Certified Professional — Commerce Business Practitioner",
  ].map((name) => ({
    "@type": "EducationalOccupationalCredential",
    name,
    credentialCategory: "certification",
    recognizedBy: { "@type": "Organization", name: "Adobe", url: "https://www.adobe.com" },
    dateCreated: "2023",
  })),
  sameAs: Object.values(profiles),
};

const website = {
  "@type": "WebSite",
  "@id": `${siteUrl}/#website`,
  url: siteUrl,
  name: siteName,
  alternateName: `${siteName} Portfolio`,
  description: siteDescription,
  inLanguage: "en",
  publisher: { "@id": `${siteUrl}/#person` },
};

// Who the site is about, and the site itself. Each page adds what it is (a profile, a case study).
const jsonLd = { "@context": "https://schema.org", "@graph": [person, website] };

// Vercel serves these two scripts only on its own deployments. Anywhere else they would be a failed request on every page.
const onVercel = process.env.VERCEL === "1";

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    // Next jumps to the top of a new page at once when it is told that the page's scrolling is otherwise smooth.
    <html lang="en" data-scroll-behavior="smooth">
      <head>
        <link rel="describedby" type="text/plain" href="/llms.txt" />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      </head>
      <body>
        {children}
        <HistoryEntries />
        <Snow />
        <ServiceWorkerRegister />
        {onVercel && <Analytics />}
        {onVercel && <SpeedInsights />}
        <GoogleAnalytics />
      </body>
    </html>
  );
}
