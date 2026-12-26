import { faqs } from "@/lib/faq";
import { yearsOfExperience } from "@/lib/yoe";

// Server-rendered on purpose: plain <details> needs no JS, and every answer stays in the HTML for crawlers.
export default function FAQ() {
  return (
    <section id="faq" className="stop">
      <div className="panel">
        <h2 className="heading heading-lg">Common questions</h2>
        <div className="mt-3">
          {faqs(yearsOfExperience()).map((f) => (
            <details key={f.question} name="faq" className="more question">
              <summary>
                <h3>{f.question}</h3>
                <span aria-hidden="true" className="plus" />
              </summary>
              <p>{f.answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
