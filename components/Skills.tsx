import { skillGroups as categories } from "@/lib/skills";

export default function Skills() {
  return (
    <section id="skills" className="stop">
      <div className="panel">
        <h2 className="heading heading-lg">What I build with</h2>
        <dl className="mt-4 space-y-3">
          <div>
            <dt>Web and mobile</dt>
            <dd>Next.js, React, React Native and TypeScript</dd>
          </div>
          <div>
            <dt>Shops and content</dt>
            <dd>Magento 2, Shopify and Adobe Experience Manager</dd>
          </div>
          <div>
            <dt>Leading delivery</dt>
            <dd>Sprint planning, architecture reviews, risk and mentoring</dd>
          </div>
        </dl>
        <details className="more more-panel">
          <summary>
            Everything I use <span aria-hidden="true" className="plus" />
          </summary>
          <dl className="space-y-3">
            {categories.map((c) => (
              <div key={c.title}>
                <dt>{c.title}</dt>
                <dd>{c.skills.join(", ")}</dd>
              </div>
            ))}
          </dl>
        </details>
      </div>
    </section>
  );
}
