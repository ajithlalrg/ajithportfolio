import { Anybody, Barlow } from "next/font/google";
import "./kit.css";

const anybody = Anybody({ subsets: ["latin"], display: "swap", axes: ["wdth"], variable: "--font-anybody" });
const barlow = Barlow({ subsets: ["latin"], display: "swap", weight: ["500", "600", "700"], variable: "--font-barlow" });

/** What every page of the model-kit design shares: its two typefaces, its stylesheet and the link that skips to the content. */
export default function Shell({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    // (The home page marks this element itself before React takes it over, which is no mismatch: see its closeUp line.)
    <div className={`mk ${anybody.variable} ${barlow.variable}`} suppressHydrationWarning>
      <a href="#main" className="mk-skip">
        Skip to content
      </a>
      {/* Only a browser with scripts switched off turns this into an element. The stylesheet looks for it and lays
          the page out without the room the 3D models need. */}
      <noscript>
        <i className="mk-nojs" />
      </noscript>
      {children}
    </div>
  );
}
