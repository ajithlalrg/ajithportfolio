const email = "mailto:ajithlaldev@gmail.com?subject=Opportunity%20Discussion";

export default function Hero() {
  return (
    <section id="top" className="stop hero">
      <div className="hero-in">
        <h1 className="hero-title">I deliver the shops and apps people order from.</h1>
        <div>
          <p className="hero-text">
            I&apos;m Ajith Lal R, an engineering manager and technical delivery manager at PwC India. I lead 20+ engineers. Every
            shop on this street is a project I&apos;ve worked on.
          </p>
          <div className="mt-5 flex flex-wrap gap-2.5">
            <a href="#projects" data-ride className="btn btn-dark">
              Ride down the street
            </a>
            <a href={email} className="btn btn-light">
              Email me
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
