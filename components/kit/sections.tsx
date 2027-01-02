import Image from "next/image";
import Link from "next/link";
import { jobs } from "@/lib/career";
import { faqs } from "@/lib/faq";
import { kitColors, kits, paint } from "@/lib/kit";
import { skillGroups } from "@/lib/skills";
import { email, longDate, mailto, monthYear, openTo, phone, profiles, updated } from "@/lib/site";
import { yearsOfExperience } from "@/lib/yoe";
import CopyEmail from "../CopyEmail";
import RadioButton from "../radio/RadioButton";
import { stills } from "./stills";

const css = (vars: Record<`--${string}`, string | number>) => vars as React.CSSProperties;

/**
 * Punctuation between two pieces that the layout sets apart, for anyone who gets the words without the layout: a
 * screen reader, a search engine, an AI assistant. Follow it with a space.
 */
export function Stop({ mark = "," }: { mark?: string }) {
  return <span className="mk-hide">{mark}</span>;
}

/** The picture that stands in for a 3D model. It is only fetched where the stylesheet shows it. */
function Still({ of }: { of: keyof typeof stills }) {
  return <Image src={stills[of]} alt="" loading="lazy" unoptimized className="mk-still" />;
}

/** The bar at the top. On the home page its links stay on the page; on any other page they lead back to it. */
export function Bar({ home = false }: { home?: boolean }) {
  const to = (id: string) => (home ? `#${id}` : `/#${id}`);
  const A = home ? "a" : Link;
  return (
    <header className="mk-bar">
      <nav aria-label="Main">
        <A href={home ? "#top" : "/"} className="mk-bar-name">
          Ajith Lal R
        </A>{" "}
        <RadioButton /> <A href={to("projects")}>All projects</A> <A href={to("experience")}>Career</A>{" "}
        <A href={to("skills")} className="mk-wide">
          Skills
        </A>{" "}
        <A href={to("faq")} className="mk-wide">
          FAQ
        </A>{" "}
        <a href="/resume.pdf" download="Ajith_Lal_R_Resume.pdf" className="mk-wide">
          Résumé
        </a>{" "}
        <Link href="/play" className="mk-wide">
          Play
        </Link>{" "}
        <A href={to("contact")}>Contact</A>
      </nav>
    </header>
  );
}

export function Opening() {
  return (
    <section id="top" className="mk-open">
      <h1>
        <span>Ajith</span> <span>Lal R</span>
      </h1>
      <div className="spot" />
      <div className="mk-open-text">
        <p className="mk-say">I put the pieces together.</p>
        <div>
          <p>
            I&apos;m an engineering manager and technical delivery manager at PwC India. I lead 20+ engineers who build shopping
            apps, online stores and brand sites, and I still build them too.
          </p>
          <p className="mk-actions">
            <a href={`#${kits[0].id}`} className="mk-btn">
              Build the first one
              <span className="mk-hide">: the {kits[0].project.client} project</span>
            </a>{" "}
            <a href={mailto} className="mk-link">
              Email me
            </a>
          </p>
        </div>
      </div>
    </section>
  );
}

/** The side of the box: what a visitor in a hurry needs to know, each fact as it stands elsewhere on the page. */
export function Box() {
  const now = jobs[0],
    title = now.roles[0],
    asOf = monthYear(updated.home);
  return (
    <section className="mk-box" aria-labelledby="box-title">
      <h2 id="box-title" className="mk-hide">
        At a glance
      </h2>
      <dl>
        <div>
          <dt>Now</dt>
          <dd>
            <a href="#experience">
              {title.title}, {now.company}
            </a>
            <Stop /> <small>since {title.duration.replace(" to now", "")}</small>
          </dd>
        </div>
        <div>
          <dt>Leads</dt>
          <dd>
            20+ engineers <small>across web and mobile</small>
          </dd>
        </div>
        <div>
          <dt>Building since</dt>
          <dd>
            2016
            <Stop />{" "}
            <small>
              {yearsOfExperience()} years, {jobs.length} companies
            </small>
          </dd>
        </div>
        <div>
          <dt>On this page</dt>
          <dd>
            <a href="#projects">{kits.length} projects</a>
            <Stop mark=":" /> <small>apps, shops and brand sites</small>
          </dd>
        </div>
        <div>
          <dt>Based in</dt>
          <dd>
            Chennai, India
            <Stop mark="." /> <small>India time, UTC+5:30</small>
          </dd>
        </div>
        <div>
          <dt>Open to</dt>
          <dd>
            <a href="#contact">Manager and architect roles</a>
            <Stop mark=":" />{" "}
            <small>
              {openTo.terms}; {openTo.places.replace(/^in /, "")}
            </small>
          </dd>
        </div>
      </dl>
      <p className="mk-sticker">
        Open to roles
        <Stop /> <time dateTime={updated.home.slice(0, 7)}>{asOf}</time>
      </p>
    </section>
  );
}

export function Kits() {
  return kits.map((k, i) => (
    <section
      key={k.key}
      id={k.id}
      className="mk-kit"
      aria-labelledby={`${k.id}-name`}
      style={{ ...kitColors(k), ...css({ "--ems": k.lines[0][2], "--rows": k.lines.length }) }}
    >
      <h2 id={`${k.id}-name`} className="mk-name">
        {k.lines.map(([text, stretch]) => (
          <span key={text} style={css({ "--stretch": `${stretch}%` })}>
            {text}{" "}
          </span>
        ))}
      </h2>
      <div className="mk-front" data-pin data-hint={i === 0 ? "Done. Drag the model to turn it." : undefined}>
        <div className="spot">
          <Still of={k.key} />
        </div>
        <div className="mk-about">
          <p className="mk-no">
            <span className="mk-hide">Project </span>
            <b>{k.no}</b> of {kits.length}
          </p>
          <p className="mk-what">{k.contents}</p>
          <dl>
            <div>
              <dt>
                My role
                <Stop mark=":" />{" "}
              </dt>
              <dd>{k.project.role.replace(" | ", ", ")}</dd>
            </div>
            <div className="mk-tools">
              <dt>
                Built with
                <Stop mark=":" />{" "}
              </dt>
              <dd>{k.project.technologies.join(", ")}</dd>
            </div>
          </dl>
          {k.project.slug && (
            <Link href={`/work/${k.project.slug}`} className="mk-btn">
              Read the {k.project.client} case study
            </Link>
          )}
        </div>
        <ol role="list" className="mk-steps" aria-label={`What I did for ${k.project.client}`}>
          {k.project.contributions.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ol>
      </div>
    </section>
  ));
}

export function Shelf() {
  return (
    <section id="projects" className="mk-shelf">
      <h2 className="mk-title">All {kits.length}, built</h2>
      <p className="mk-shelf-note">Every project on this page, in the order it appears. Pick one to go back to it.</p>
      <ol role="list">
        {kits.map((k) => (
          <li key={k.key}>
            <a href={`#${k.id}`}>
              <span className="mk-model" data-model={k.key}>
                <Still of={k.key} />
              </span>
              <span className="mk-plate" style={css({ "--bg": k.bg === paint.white ? k.name : k.bg, "--text": k.text })}>
                {k.project.client}
              </span>
              <Stop mark=":" />{" "}
              <span className="mk-line">
                {k.kind}. {k.contents}.
              </span>
            </a>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function Career() {
  return (
    <section id="experience" className="mk-career">
      <div className="mk-stage" data-pin>
        <div className="spot">
          <Still of="team" />
        </div>
      </div>
      <div className="mk-jobs">
        <h2 className="mk-title">From my first job to a team of 20+</h2>
        <ol role="list">
          {[...jobs].reverse().map((j) => (
            <li key={j.id}>
              <p className="mk-years">{j.years}</p>
              <h3>{j.company}</h3>
              <ul role="list" className="mk-roles">
                {[...j.roles].reverse().map((r) => (
                  <li key={r.title}>
                    {r.title}
                    {j.roles.length > 1 && (
                      <>
                        <Stop /> <span className="mk-when">{r.duration}</span>
                      </>
                    )}
                  </li>
                ))}
              </ul>
              <p>{j.summary}</p>
              <details className="mk-more">
                <summary>
                  What I did at {j.company} <i aria-hidden="true" />
                </summary>
                <ul role="list">
                  {j.highlights.map((h) => (
                    <li key={h}>{h}</li>
                  ))}
                </ul>
              </details>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

const potColors = [paint.tomato, paint.cobalt, paint.sun, paint.green, "#ff6fbd", "#8b5cf6", paint.ink];
export function Tools() {
  return (
    <section id="skills" className="mk-skills">
      <h2 className="mk-title">What I build with</h2>
      <ul role="list" className="mk-pots">
        {skillGroups.map((c, i) => (
          <li key={c.title}>
            <span
              className="mk-pot"
              data-pot={potColors[i % potColors.length]}
              style={css({ "--pot": potColors[i % potColors.length] })}
            />
            <div>
              <h3>{c.title}</h3>
              <p>{c.skills.join(", ")}</p>
            </div>
          </li>
        ))}
        <li className="mk-proof">
          <div>
            <h3>Certified and schooled</h3>
            <p>
              Adobe Certified Expert, Commerce Frontend Developer, 2023. Adobe Certified Professional, Commerce Business
              Practitioner, 2023. B.E. in Electronics and Communication Engineering, St. Xavier&apos;s Catholic College of
              Engineering, 2015.
            </p>
          </div>
        </li>
      </ul>
    </section>
  );
}

export function Questions() {
  return (
    <section id="faq" className="mk-faq">
      <h2 className="mk-title">Common questions</h2>
      <div>
        {faqs(yearsOfExperience()).map((f) => (
          <details key={f.question} name="faq" className="mk-more">
            <summary>
              <h3>{f.question}</h3> <i aria-hidden="true" />
            </summary>
            <p>{f.answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

export function End() {
  return (
    <section id="contact" className="mk-end">
      <h2 className="mk-say">The next one is yours</h2>
      <div className="spot" />
      <div className="mk-end-text">
        <p>
          I&apos;m open to {openTo.roles}: {openTo.terms}, {openTo.places}. I reply within 24 hours, on India time (UTC+5:30).
        </p>
        <div>
          <p>
            <a href={mailto} className="mk-mail">
              {email}
            </a>
          </p>
          <div className="mk-actions">
            <a href={mailto} className="mk-btn">
              Email me
            </a>{" "}
            <CopyEmail email={email} />
          </div>
          <ul role="list" className="mk-links">
            <li>
              <a className="mk-link" href={phone.href}>
                {phone.text}
              </a>
            </li>
            <li>
              <a className="mk-link" href={profiles.linkedin} target="_blank" rel="me noopener noreferrer">
                LinkedIn
              </a>
            </li>
            <li>
              <a className="mk-link" href={profiles.github} target="_blank" rel="me noopener noreferrer">
                GitHub
              </a>
            </li>
            <li>
              <a className="mk-link" href="/resume.pdf" download="Ajith_Lal_R_Resume.pdf">
                Résumé
              </a>
            </li>
            <li>
              <a className="mk-link" href="/ajith-lal-r.vcf" download>
                Save my contact
              </a>
            </li>
          </ul>
        </div>
      </div>
      <Colophon date={updated.home} />
    </section>
  );
}

/** The small print at the foot of a page: when its words last changed, and how the page is made. */
export function Colophon({ date }: { date: string }) {
  return (
    <footer className="mk-colophon">
      <p>
        Last updated <time dateTime={date}>{longDate(date)}</time>.
      </p>
      <p>
        Set in Anybody and Barlow. Every model is drawn in code.{" "}
        <Link href="/play" className="mk-link">
          Play: the open-world game
        </Link>{" "}
        <a href="/sitemap.html" className="mk-link">
          All pages
        </a>
      </p>
    </footer>
  );
}
