import { projectKinds as kinds, projectLines as contents, projects } from "./projects";

// One shop per project, in the same order as lib/projects.ts. Each colour is used for the 3D shop, its label and its stop on the map.
export const shopColor = {
  westside: "#ff5a4e",
  starquik: "#ffc21f",
  gkb: "#22a6b8",
  royal: "#2c3f8f",
  abj: "#ffd9e6",
  vareli: "#ff8a3d",
  firststop: "#ff4a3d",
  bekaert: "#8f9bbd",
  omaliving: "#6bcf8e",
  reddys: "#ffffff",
  casa: "#f06a84",
  itc: "#7b4be6",
  butterfly: "#2f6bf5",
} as const;

export type ShopKey = keyof typeof shopColor;

const luminance = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((v) =>
    v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** Dark or white text, whichever has more contrast with the colour. */
export function textOn(hex: string) {
  const l = luminance(hex);
  return 1.05 / (l + 0.05) > (l + 0.05) / (luminance("#1c1f4a") + 0.05) ? "#ffffff" : "#1c1f4a";
}

export const shops = (Object.keys(shopColor) as ShopKey[]).map((key, i) => ({
  key,
  id: `project-${key}`,
  project: projects[i],
  contents: contents[key],
  kind: kinds[key],
  // The Dr. Reddy's shop is white, so its label borrows the purple of its sign.
  color: key === "reddys" ? "#7b4be6" : shopColor[key],
}));

/** What a stop looks like on the map. */
export type StopKind = "start" | "shop" | "job" | "team" | "skills" | "faq" | "home";
/** Every stop of the ride, in page order. The 3D scene has one camera position for each. */
export const stops: { id: string; label: string; color: string; kind: StopKind }[] = [
  { id: "top", label: "Start", color: "#ffc21f", kind: "start" },
  ...shops.map((s) => ({ id: s.id, label: s.project.client, color: s.color, kind: "shop" as const })),
  { id: "job-codeafterbuild", label: "CodeAfterBuild, 2016", color: "#ff8a3d", kind: "job" },
  { id: "job-vedang", label: "Vedang Consultancy, 2018", color: "#19a99a", kind: "job" },
  { id: "job-springbord", label: "Springbord Systems, 2019", color: "#8a45e6", kind: "job" },
  { id: "job-truetech", label: "Truetech Solutions, 2019", color: "#ff4f94", kind: "job" },
  { id: "job-pwc", label: "PwC India, 2020 to now", color: "#2f62ff", kind: "job" },
  { id: "about", label: "My team", color: "#ff5a4e", kind: "team" },
  { id: "skills", label: "Skills", color: "#ff8a3d", kind: "skills" },
  { id: "faq", label: "Common questions", color: "#19b58a", kind: "faq" },
  { id: "contact", label: "Contact", color: "#ff7ab6", kind: "home" },
];
