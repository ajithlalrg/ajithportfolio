import { jobs } from "@/lib/career";
import { faqs } from "@/lib/faq";
import { kits } from "@/lib/kit";
import { caseStudies } from "@/lib/projects";
import { email, monthYear, openTo, profiles, resumeListed, siteDescription, siteUrl, updated } from "@/lib/site";
import { skillGroups } from "@/lib/skills";
import { yearsOfExperience } from "@/lib/yoe";

export const dynamic = "force-static";

// The whole site as plain text, for an assistant that is asked about it. The shape is the llms.txt proposal's: a title,
// a summary in a quote block, details under third-level headings, then second-level sections that are lists of links.
// Everything is written from the same data as the pages, so the two cannot disagree.
export function GET() {
  const yoe = yearsOfExperience(),
    now = jobs[0];
  const body = `# Ajith Lal R

> ${siteDescription} He has worked in software since 2016 (${yoe} years) and builds with Next.js, React, React Native, Adobe Experience Manager (AEM) and Magento.

Base URL: ${siteUrl}

### Facts

- Name: Ajith Lal R (also written Ajith Lal, Ajithlal R, Ajith Lal Raghavan)
- Role: ${now.roles[0].title} at ${now.company}, since ${now.roles[0].duration.replace(" to now", "")}. At ${now.company} since ${now.years.replace(" to now", "")}.
- Team: leads 20+ engineers across web and mobile
- Based in: Chennai, Tamil Nadu, India (India Standard Time, UTC+5:30)
- Working since: October 2016
- Open to, as of ${monthYear(updated.home)}: ${openTo.roles}; ${openTo.terms}; ${openTo.places}
- Email: ${email} (replies within 24 hours)
- LinkedIn: ${profiles.linkedin}
- GitHub: ${profiles.github}
- This file was last updated on ${updated.home}

### Projects

${kits.map((k) => `${k.no}. ${k.project.client}: ${k.kind.toLowerCase()}. ${k.contents}. Role: ${k.project.role.replace(" | ", ", ")}. Built with ${k.project.technologies.join(", ")}.`).join("\n")}

### Career

${jobs
  .map(
    (j) =>
      `- ${j.years}: ${j.company}, ${j.location}. ${[...j.roles]
        .reverse()
        .map((r) => (j.roles.length > 1 ? `${r.title} (${r.duration})` : r.title))
        .join(", then ")}.`,
  )
  .join("\n")}

### Skills

${skillGroups.map((g) => `- ${g.title}: ${g.skills.join(", ")}`).join("\n")}

### Certifications and education

- Adobe Certified Expert, Commerce Frontend Developer (2023)
- Adobe Certified Professional, Commerce Business Practitioner (2023)
- B.E. in Electronics and Communication Engineering, St. Xavier's Catholic College of Engineering (2015)

### Common questions

${faqs(yoe)
  .map((f) => `#### ${f.question}\n\n${f.answer}`)
  .join("\n\n")}

## Pages

- [Home](${siteUrl}/): profile, all ${kits.length} projects, career, skills, common questions and contact
${caseStudies.map((p) => `- [${p.name} case study](${siteUrl}/work/${p.slug}): ${p.caseStudy.summary}`).join("\n")}

## Files

${resumeListed ? `- [Résumé](${siteUrl}/resume.pdf): PDF\n` : ""}- [Sitemap](${siteUrl}/sitemap.xml): every page, with the date it last changed
`;

  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
    },
  });
}
