import type { Metadata, Viewport } from "next";
import { Anybody, Barlow } from "next/font/google";
import Game from "@/components/play/Game";
import type { GameContent, Note } from "@/components/play/game/types";
import { jobs } from "@/lib/career";
import { faqs } from "@/lib/faq";
import { projectKeys, projectLines, projects } from "@/lib/projects";
import { email, mailto, openTo, phone, profiles, siteName, siteUrl } from "@/lib/site";
import { skillGroups } from "@/lib/skills";
import { yearsOfExperience } from "@/lib/yoe";

const anybody = Anybody({
  subsets: ["latin"],
  display: "swap",
  axes: ["wdth"],
  variable: "--font-anybody",
});
const barlow = Barlow({
  subsets: ["latin"],
  display: "swap",
  weight: ["500", "600", "700"],
  variable: "--font-barlow",
});

const title = "Deadline, an open-world game";
const description =
  "A 3D open-world game in your browser. Explore a city of robots on foot or by car, finish 18 missions, and unlock a real fact about Ajith Lal R with each one.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${siteUrl}/play` },
  // the picture of a shared link comes from opengraph-image.jpg and twitter-image.jpg beside this file
  openGraph: { type: "website", url: `${siteUrl}/play`, siteName, locale: "en_US", title, description },
  twitter: { card: "summary_large_image", title, description },
};

export const viewport: Viewport = { themeColor: "#070a18" };

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const bare = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

/**
 * Everything the game may say, taken from the site's own data so that the two always agree.
 * The ids are what the missions refer to: who, start, job1 (the first job) to job5 (the current one), climb, team,
 * p1 to p13 (the projects in the site's order), toolbox, certs, open.
 */
function content(): GameContent {
  const years = yearsOfExperience();
  const now = jobs[0];
  const first = jobs[jobs.length - 1];
  const career: Note[] = [...jobs].reverse().map((j, i) => ({
    id: `job${i + 1}`,
    group: "career",
    title: `${j.company}, ${j.years}`,
    text: `${j.roles[0].title}, ${j.location}. ${j.summary}`,
  }));
  const work: Note[] = projects.map((p, i) => ({
    id: `p${i + 1}`,
    group: "project",
    title: p.name,
    text: `${projectLines[projectKeys[i]]}. My role: ${p.role.replace(" | ", ", ")}. Built with ${p.technologies.slice(0, 4).join(", ")}.`,
    link: p.slug ? { href: `/work/${p.slug}`, label: "Read how it was built" } : undefined,
  }));
  const notes: Note[] = [
    {
      id: "who",
      group: "career",
      title: siteName,
      text: "Engineering manager and technical delivery manager, based in Chennai, India.",
      link: { href: "/", label: "Open the profile" },
    },
    {
      id: "start",
      group: "career",
      title: `${years} years in`,
      text: `Building for the web since October 2016. It began at ${first.company} in ${first.location}, with PHP, Laravel and JavaScript.`,
    },
    ...career,
    {
      id: "climb",
      group: "career",
      title: "The way up",
      text: `At ${now.company}: ${[...now.roles]
        .reverse()
        .map((r) => `${r.title}, ${r.duration}`)
        .join("; ")}.`,
      link: { href: "/#experience", label: "See the whole career" },
    },
    {
      id: "team",
      group: "career",
      title: "A team of 20+",
      text: now.highlights.find((h) => h.includes("20+")) ?? now.summary,
    },
    ...work,
    {
      id: "toolbox",
      group: "skills",
      title: "The toolbox",
      text: "Next.js, React, React Native and TypeScript, with AEM and Magento behind them.",
      link: { href: "/#skills", label: "See every skill" },
    },
    {
      id: "certs",
      group: "skills",
      title: "Certified",
      text: "Adobe Certified Expert, Commerce Frontend Developer. Adobe Certified Professional, Commerce Business Practitioner.",
    },
    {
      id: "open",
      group: "extra",
      title: "Open to offers",
      text: `${cap(openTo.roles)}: ${openTo.terms}, ${openTo.places}.`,
      link: { href: mailto, label: "Write to Ajith" },
    },
  ];
  return {
    owner: { name: siteName, role: "Engineering manager and technical delivery manager", place: "Chennai, India", years },
    notes,
    skills: skillGroups.map((g) => ({ group: g.title, items: g.skills })),
    faq: faqs(years),
    contact: [
      { label: "Email", text: email, href: mailto },
      { label: "Phone", text: phone.text, href: phone.href },
      { label: "LinkedIn", text: bare(profiles.linkedin), href: profiles.linkedin },
      { label: "GitHub", text: bare(profiles.github), href: profiles.github },
    ],
    links: { home: "/", projects: "/#projects", career: "/#experience", skills: "/#skills", contact: "/#contact" },
  };
}

export default function PlayPage() {
  return (
    <div className={`${anybody.variable} ${barlow.variable}`}>
      <Game content={content()} />
    </div>
  );
}
