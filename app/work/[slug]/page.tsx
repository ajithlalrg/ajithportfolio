import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Bar, Colophon, Stop } from "@/components/kit/sections";
import Shell from "@/components/kit/Shell";
import { stills } from "@/components/kit/stills";
import { kitColors, kits } from "@/lib/kit";
import { caseStudies } from "@/lib/projects";
import { email, published, shareImage, siteName, siteUrl, updated } from "@/lib/site";

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return caseStudies.map((p) => ({ slug: p.slug }));
}

const findProject = (slug: string) => caseStudies.find((p) => p.slug === slug);
const picture = (p: (typeof caseStudies)[number]) =>
  shareImage(p.slug, `${p.name}: the case study's opening screen, with a plastic model that stands for the project`);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const project = findProject((await params).slug);
  if (!project) return {};

  const url = `/work/${project.slug}`;
  const title = `${project.name} case study`;
  const description = project.caseStudy.summary;
  const images = [picture(project)];

  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      type: "article",
      url,
      title,
      description,
      siteName,
      locale: "en_US",
      publishedTime: published.work,
      modifiedTime: updated.work,
      authors: [siteUrl],
      images,
    },
    twitter: { card: "summary_large_image", title, description, images },
  };
}

export default async function CaseStudyPage({ params }: Props) {
  const project = findProject((await params).slug);
  if (!project) notFound();

  const { caseStudy: cs } = project;
  const kit = kits.find((k) => k.project === project)!;
  const url = `${siteUrl}/work/${project.slug}`;
  const next = caseStudies[(caseStudies.indexOf(project) + 1) % caseStudies.length];
  const nextKit = kits.find((k) => k.project === next)!;
  const shot = picture(project);

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        "@id": `${url}#article`,
        headline: `${project.name} case study`,
        description: cs.summary,
        url,
        mainEntityOfPage: url,
        image: `${siteUrl}${shot.url}`,
        datePublished: published.work,
        dateModified: updated.work,
        author: { "@id": `${siteUrl}/#person` },
        publisher: { "@id": `${siteUrl}/#person` },
        isPartOf: { "@id": `${siteUrl}/#website` },
        about: { "@type": "Organization", name: project.client },
        keywords: project.technologies.join(", "),
        inLanguage: "en",
      },
      {
        // The same two steps as the trail at the top of the page.
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: siteUrl },
          { "@type": "ListItem", position: 2, name: project.name, item: url },
        ],
      },
    ],
  };

  return (
    <Shell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <Bar />
      <main id="main" className="mk-case" style={kitColors(kit)}>
        <article>
          <header className="mk-case-top">
            <nav aria-label="Breadcrumb" className="mk-crumbs">
              <ol>
                <li>
                  <Link href="/">Home</Link>
                </li>
                <li aria-current="page">{project.name}</li>
              </ol>
            </nav>
            <div className="mk-case-head">
              <div>
                <h1 className="mk-title">{project.name}</h1>
                <p className="mk-case-role">{project.role.replace(" | ", ", ")}</p>
                <p className="mk-case-lede">{cs.summary}</p>
              </div>
              <Image src={stills[kit.key]} alt="" priority unoptimized />
            </div>
          </header>

          <div className="mk-case-body">
            <div className="mk-case-main">
              <section>
                <h2>The challenge</h2>
                <p>{cs.challenge}</p>
              </section>
              {cs.sections.map((s) => (
                <section key={s.heading}>
                  <h2>{s.heading}</h2>
                  <ul role="list">
                    {s.points.map((point) => (
                      <li key={point}>{point}</li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>

            <aside className="mk-case-side">
              <h2>Built with</h2>
              <dl>
                {cs.stack.map((g) => (
                  <div key={g.group}>
                    <dt>{g.group}</dt>
                    <dd>{g.items.join(", ")}</dd>
                  </div>
                ))}
              </dl>
              <div className="mk-case-ask">
                <p>Planning something similar? I lead the teams that build shops and apps like this one.</p>{" "}
                <a
                  href={`mailto:${email}?subject=${encodeURIComponent(`About the ${project.name} case study`)}`}
                  className="mk-btn"
                >
                  Email me
                </a>
              </div>
            </aside>
          </div>
        </article>
        <Colophon date={updated.work} />

        {next.slug !== project.slug && (
          <nav aria-label="More projects" className="mk-case-next" style={kitColors(nextKit)}>
            <Link href={`/work/${next.slug}`}>
              Next case study
              <Stop mark=":" /> <span className="mk-say">{next.client}</span>
            </Link>{" "}
            <Link href="/#projects" className="mk-link">
              All {kits.length} projects
            </Link>
          </nav>
        )}
      </main>
    </Shell>
  );
}
