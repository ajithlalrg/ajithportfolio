import type { Metadata, Viewport } from "next";
import About from "@/components/About";
import Contact from "@/components/Contact";
import Experience from "@/components/Experience";
import FAQ from "@/components/FAQ";
import Hero from "@/components/Hero";
import Nav from "@/components/Nav";
import Projects from "@/components/Projects";
import Skills from "@/components/Skills";
import Street from "@/components/Street";

// An earlier design of the home page, kept to compare. Search engines should only know the home page itself.
export const metadata: Metadata = {
  title: "The street",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#2f9df4" };

export default function StreetPage() {
  return (
    <>
      <a href="#main" className="skip">
        Skip to content
      </a>
      <Nav />
      <Street />
      <main id="main" className="ride">
        <Hero />
        <Projects />
        <Experience />
        <About />
        <Skills />
        <FAQ />
        <Contact />
      </main>
    </>
  );
}
