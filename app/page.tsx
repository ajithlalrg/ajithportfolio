import type { Metadata } from "next";
import { flatKey } from "@/components/kit/flat";
import KitScene from "@/components/kit/KitScene";
import { Bar, Box, Career, End, Kits, Opening, Questions, Shelf, Tools } from "@/components/kit/sections";
import Shell from "@/components/kit/Shell";
import { faqs } from "@/lib/faq";
import { homeTitle, published, shareImage, siteDescription, siteName, siteUrl, updated } from "@/lib/site";
import { yearsOfExperience } from "@/lib/yoe";

const picture = shareImage(
  "home",
  "The name Ajith Lal R as painted plastic letters in a model-kit frame, with the line: I put the pieces together.",
);

export const metadata: Metadata = {
  alternates: { canonical: "/" },
  openGraph: {
    type: "profile",
    url: "/",
    title: homeTitle,
    description: siteDescription,
    siteName,
    locale: "en_US",
    firstName: "Ajith Lal",
    lastName: "R",
    images: [picture],
  },
  twitter: { card: "summary_large_image", title: homeTitle, description: siteDescription, images: [picture] },
};

/**
 * Runs from the page itself, before anything is painted.
 * - A device that showed pictures in place of the 3D models a moment ago (see `flatKey`) starts with them.
 * - If the page's own code has not started seven seconds in (it did not arrive, or the browser is too old for it), the
 *   3D models are not coming: the page closes up around its text and pictures, and the section being read stays where
 *   it is on the screen. That is noted in the same way, so the next page in this tab starts with the pictures.
 * - The same is done at once when the page is printed before its code has started, and the pictures are all fetched
 *   for the paper.
 */
const closeUp = `(function(){var m=document.querySelector(".mk");if(!m)return;try{if(sessionStorage.getItem("${flatKey}")==="1")m.setAttribute("data-flat","")}catch(e){}function c(){if(m.hasAttribute("data-kit")||m.hasAttribute("data-flat"))return;var s=[].slice.call(m.querySelectorAll("main>section")).filter(function(e){return e.getBoundingClientRect().bottom>1})[0],a=s&&s.getBoundingClientRect();m.setAttribute("data-flat","");try{sessionStorage.setItem("${flatKey}","1")}catch(e){}if(a&&scrollY>0){var b=s.getBoundingClientRect();scrollTo(0,scrollY+b.top+Math.min(1,Math.max(0,-a.top/(a.height||1)))*b.height)}}setTimeout(c,7000);addEventListener("beforeprint",function(){if(m.hasAttribute("data-kit"))return;c();[].forEach.call(m.querySelectorAll("img.mk-still"),function(i){i.loading="eager"})})})()`;

export default function Home() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "ProfilePage",
        "@id": `${siteUrl}/#webpage`,
        url: siteUrl,
        name: homeTitle,
        isPartOf: { "@id": `${siteUrl}/#website` },
        about: { "@id": `${siteUrl}/#person` },
        mainEntity: { "@id": `${siteUrl}/#person` },
        primaryImageOfPage: {
          "@type": "ImageObject",
          url: `${siteUrl}${picture.url}`,
          width: picture.width,
          height: picture.height,
        },
        dateCreated: published.home,
        dateModified: updated.home,
        inLanguage: "en",
      },
      {
        // The same questions and answers as the visible section, from the same list.
        "@type": "FAQPage",
        "@id": `${siteUrl}/#faq`,
        mainEntity: faqs(yearsOfExperience()).map((f) => ({
          "@type": "Question",
          name: f.question,
          acceptedAnswer: { "@type": "Answer", text: f.answer },
        })),
      },
    ],
  };

  return (
    <Shell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <script dangerouslySetInnerHTML={{ __html: closeUp }} />
      <Bar home />
      <KitScene />
      <main id="main">
        <Opening />
        <Box />
        <Kits />
        <Shelf />
        <Career />
        <Tools />
        <Questions />
        <End />
      </main>
    </Shell>
  );
}
