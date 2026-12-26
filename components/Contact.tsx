import CopyEmail from "./CopyEmail";

const email = "ajithlaldev@gmail.com";
const mailto = `mailto:${email}?subject=Opportunity%20Discussion`;

export default function Contact() {
  return (
    <section id="contact" className="stop">
      <div className="panel">
        <h2 className="heading heading-lg">Next delivery: yours</h2>
        <p className="mt-4">
          I&apos;m open to engineering leadership, technical consulting and enterprise work, in Chennai, remote, or with a
          visa-sponsored move. I reply within 24 hours.
        </p>
        <a href={mailto} className="link mt-4 block text-xl font-bold wrap-anywhere">
          {email}
        </a>
        <div className="mt-4 flex flex-wrap gap-2.5">
          <a href={mailto} className="btn btn-dark">
            Email me
          </a>
          <CopyEmail email={email} />
        </div>
        <ul className="panel-links">
          <li>
            <a className="link" href="tel:+918056544229">
              +91 80565 44229
            </a>
          </li>
          <li>
            <a className="link" href="https://www.linkedin.com/in/ajithlalrg/" target="_blank" rel="noopener noreferrer">
              LinkedIn
            </a>
          </li>
          <li>
            <a className="link" href="https://github.com/ajithlalrg" target="_blank" rel="noopener noreferrer">
              GitHub
            </a>
          </li>
          <li>
            <a className="link" href="/resume.pdf" download="Ajith_Lal_R_Resume.pdf">
              Résumé
            </a>
          </li>
        </ul>
      </div>
    </section>
  );
}
