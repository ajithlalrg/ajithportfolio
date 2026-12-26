import { Onest, Unbounded } from "next/font/google";
import "./street.css";

const unbounded = Unbounded({ subsets: ["latin"], display: "swap", variable: "--font-unbounded" });
const onest = Onest({ subsets: ["latin"], display: "swap", variable: "--font-onest" });

/** The street design keeps its own typefaces and stylesheet, so no other page loads them. */
export default function StreetLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <div className={`street-root ${unbounded.variable} ${onest.variable}`}>{children}</div>;
}
