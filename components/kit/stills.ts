import type { StaticImageData } from "next/image";
import type { KitKey } from "@/lib/kit";
import abj from "./stills/abj.webp";
import bekaert from "./stills/bekaert.webp";
import butterfly from "./stills/butterfly.webp";
import casa from "./stills/casa.webp";
import firststop from "./stills/firststop.webp";
import gkb from "./stills/gkb.webp";
import itc from "./stills/itc.webp";
import omaliving from "./stills/omaliving.webp";
import reddys from "./stills/reddys.webp";
import royal from "./stills/royal.webp";
import starquik from "./stills/starquik.webp";
import team from "./stills/team.webp";
import vareli from "./stills/vareli.webp";
import westside from "./stills/westside.webp";

/**
 * A picture of each finished model, taken from the 3D scene, for a browser that cannot draw the scene itself.
 * The build names each file after its contents, so a browser can keep its copy for good.
 */
export const stills: Record<KitKey | "team", StaticImageData> = {
  abj,
  bekaert,
  butterfly,
  casa,
  firststop,
  gkb,
  itc,
  omaliving,
  reddys,
  royal,
  starquik,
  team,
  vareli,
  westside,
};
