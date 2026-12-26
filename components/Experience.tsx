import { jobs as items } from "@/lib/career";
import { stops, textOn } from "@/lib/street";

// The tower is climbed from the ground up, so the oldest job comes first.
export default function Experience() {
  return (
    <section id="experience" aria-labelledby="experience-title">
      <h2 id="experience-title" className="sr-only">
        Career
      </h2>
      {items.toReversed().map((job) => {
        const color = stops.find((s) => s.id === job.id)!.color;
        return (
          <div
            key={job.id}
            id={job.id}
            className="stop stop-short"
            style={{ "--c": color, "--on": textOn(color) } as React.CSSProperties}
          >
            <article className="label">
              <header>
                <div className="label-to">
                  <span className="field">{job.years}</span>
                  <h3 className="heading">{job.company}</h3>
                </div>
                <p className="label-tag">{job.floor}</p>
              </header>
              <div className="cell">
                {job.roles.map((r) => (
                  <p key={r.title}>
                    <strong>{r.title}</strong>
                    {job.roles.length > 1 ? `, ${r.duration}` : `, ${job.location}`}
                  </p>
                ))}
              </div>
              <div className="cell">
                <p>{job.summary}</p>
              </div>
              <details className="more">
                <summary>
                  What I did <span aria-hidden="true" className="plus" />
                </summary>
                <ul>
                  {job.highlights.map((h) => (
                    <li key={h}>{h}</li>
                  ))}
                </ul>
              </details>
            </article>
          </div>
        );
      })}
    </section>
  );
}
