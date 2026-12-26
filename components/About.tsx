import { yearsOfExperience } from "@/lib/yoe";

export default function About() {
  return (
    <section id="about" className="stop">
      <div className="panel">
        <h2 className="heading heading-lg">On the roof: a team of 20+</h2>
        <div className="mt-4 space-y-3">
          <p>
            I plan the work, own the frontend architecture, and keep product, design, backend, QA and regional teams moving
            together. I also still build.
          </p>
          <p>
            In {yearsOfExperience()}+ years I&apos;ve delivered 20+ projects for 10+ global clients, from storefronts to
            multi-country rollouts.
          </p>
        </div>
        <details className="more more-panel">
          <summary>
            Certifications and education <span aria-hidden="true" className="plus" />
          </summary>
          <dl className="space-y-3">
            <div>
              <dt>Adobe Certified Expert</dt>
              <dd>Commerce Frontend Developer, 2023</dd>
            </div>
            <div>
              <dt>Adobe Certified Professional</dt>
              <dd>Commerce Business Practitioner, 2023</dd>
            </div>
            <div>
              <dt>B.E. in Electronics and Communication Engineering</dt>
              <dd>St. Xavier&apos;s Catholic College of Engineering, 2015</dd>
            </div>
          </dl>
        </details>
      </div>
    </section>
  );
}
