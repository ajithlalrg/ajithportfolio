import { shops, textOn } from "@/lib/street";

/** Struck onto the label when the scooter picks the parcel up. */
function Postmark({ id, kind }: { id: string; kind: [string, string] }) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" className="postmark">
      <path id={`ring-${id}`} d="M50 50m-36.5 0a36.5 36.5 0 1 1 73 0a36.5 36.5 0 1 1 -73 0" fill="none" />
      <circle cx="50" cy="50" r="47.5" />
      <circle cx="50" cy="50" r="31" />
      <text className="postmark-ring">
        <textPath href={`#ring-${id}`} textLength="222" lengthAdjust="spacing">
          Delivered by Ajith Lal R in India
        </textPath>
      </text>
      <text x="50" y="49" className="postmark-kind">
        {kind[0]}
      </text>
      <text x="50" y="62" className="postmark-kind">
        {kind[1]}
      </text>
    </svg>
  );
}

/** Each project is a parcel with a shipping label: who it went to, what was inside, my role, what it was built with. */
export default function Projects() {
  return (
    <section id="projects" aria-labelledby="projects-title">
      <h2 id="projects-title" className="sr-only">
        Projects
      </h2>
      {shops.map(({ id, project: p, contents, kind, color }, i) => (
        <div key={id} id={id} className="stop" style={{ "--c": color, "--on": textOn(color) } as React.CSSProperties}>
          <article className="label">
            <header>
              <div className="label-to">
                <span className="field">To</span>
                <h3 className="heading">{p.client}</h3>
              </div>
              <p className="label-tag">
                <b>{i + 1}</b> of {shops.length}
              </p>
            </header>
            <div className="cell label-contents">
              <div>
                <span className="field">Contents</span>
                <p className="label-what">{contents}</p>
              </div>
              <Postmark id={id} kind={kind} />
            </div>
            <div className="split">
              <div className="cell">
                <span className="field">My role</span>
                <p>{p.role.replace(" | ", ", ")}</p>
              </div>
              <div className="cell">
                <span className="field">Built with</span>
                <p>{p.technologies.slice(0, 5).join(", ")}</p>
              </div>
            </div>
            <details className="more">
              <summary>
                What I did <span aria-hidden="true" className="plus" />
              </summary>
              <ul>
                {p.contributions.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </details>
            {p.slug && (
              <a href={`/work/${p.slug}`} className="label-link">
                Read the {p.client} case study
              </a>
            )}
          </article>
        </div>
      ))}
    </section>
  );
}
