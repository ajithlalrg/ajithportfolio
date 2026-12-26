import ProjectList from "./ProjectList";

export default function Nav() {
  return (
    <header className="top">
      <nav aria-label="Main">
        <a href="#top" className="chip chip-name">
          Ajith Lal R<span className="sr-only">, home</span>
        </a>
        <ProjectList />
        <a href="#experience" className="chip max-lg:hidden">
          Career
        </a>
        <a href="#skills" className="chip max-lg:hidden">
          Skills
        </a>
        <a href="#faq" className="chip max-lg:hidden">
          FAQ
        </a>
        <a href="/resume.pdf" download="Ajith_Lal_R_Resume.pdf" className="chip">
          Résumé
        </a>
        <a href="#contact" className="chip chip-go">
          Contact
        </a>
      </nav>
    </header>
  );
}
