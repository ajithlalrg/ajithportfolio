import { projectKeys, projectKinds, projectLines, projects, type ProjectKey } from "./projects";

export const paint = {
  tomato: "#ff4a2e",
  cobalt: "#2b3bff",
  sun: "#ffb800",
  green: "#00b67a",
  pink: "#ff9bd2",
  ink: "#15123b",
  white: "#f7f5ff",
} as const;
type Paint = keyof typeof paint;

/** One line of a giant name: the text, how far the letters stretch (%), and its width in ems at that stretch. */
type Line = [text: string, stretch: number, ems: number];
type Look = { bg: Paint; plastic: Paint; name: Paint; lines: Line[] };

// The stretch values are measured from the typeface, so every name fills the screen from edge to edge without any script.
const looks: Record<ProjectKey, Look> = {
  westside: { bg: "tomato", plastic: "white", name: "white", lines: [["Westside", 96.1, 5.42]] },
  starquik: { bg: "green", plastic: "sun", name: "ink", lines: [["Starquik", 103.9, 5.41]] },
  gkb: { bg: "sun", plastic: "tomato", name: "ink", lines: [["GKB Opticals", 73.5, 5.42]] },
  royal: { bg: "cobalt", plastic: "pink", name: "white", lines: [["Royal Enfield", 71.9, 5.43]] },
  abj: {
    bg: "pink",
    plastic: "cobalt",
    name: "cobalt",
    lines: [
      ["Aditya Birla", 110.1, 7.63],
      ["Jewellery", 128.8, 7.62],
    ],
  },
  vareli: { bg: "white", plastic: "green", name: "tomato", lines: [["Garden Vareli", 64.9, 5.42]] },
  firststop: { bg: "tomato", plastic: "sun", name: "white", lines: [["Bridgestone", 72.7, 5.46]] },
  bekaert: {
    bg: "cobalt",
    plastic: "white",
    name: "white",
    lines: [
      ["Bekaert Dramix", 80.5, 7.67],
      ["Constructions", 88.3, 7.66],
    ],
  },
  omaliving: { bg: "green", plastic: "white", name: "ink", lines: [["OMA Living", 87.5, 5.43]] },
  reddys: {
    bg: "pink",
    plastic: "tomato",
    name: "cobalt",
    lines: [
      ["Dr. Reddy’s", 118, 7.64],
      ["Laboratories", 96.1, 7.66],
    ],
  },
  casa: { bg: "sun", plastic: "cobalt", name: "ink", lines: [["CASA OMA", 93, 5.44]] },
  itc: { bg: "cobalt", plastic: "sun", name: "white", lines: [["ITC Limited", 85.9, 5.44]] },
  butterfly: {
    bg: "green",
    plastic: "pink",
    name: "ink",
    lines: [
      ["Butterfly", 138.3, 7.64],
      ["Marketing Ltd", 91.5, 7.66],
    ],
  },
};

export type KitKey = ProjectKey;
export const kits = projectKeys.map((key, i) => {
  const { bg, plastic, name, lines } = looks[key];
  return {
    key,
    id: `kit-${key}`,
    /** its place in the row of projects, counted from 1 */
    no: i + 1,
    project: projects[i],
    contents: projectLines[key],
    /** what it is in two words: "Mobile app", "Online shop" */
    kind: projectKinds[key].join(" "),
    lines,
    bg: paint[bg],
    plastic: paint[plastic],
    name: paint[name],
    text: bg === "cobalt" ? paint.white : paint.ink,
  };
});
export type Kit = (typeof kits)[number];

/** The colours of one project as CSS variables, for its section on the home page and for its case study. */
export const kitColors = (k: Kit) =>
  ({
    "--bg": k.bg,
    "--text": k.text,
    "--name": k.name,
    "--on": k.text === paint.ink ? "#fff" : paint.ink,
  }) as React.CSSProperties;
