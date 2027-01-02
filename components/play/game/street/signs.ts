/**
 * Everything that is written in the street, painted once into one sheet: street names, district banners, posters in the
 * bus shelters, kiosk boards, newspaper boxes and pavement boards. All of it is invented.
 */
import * as THREE from "three";
import { DISTRICTS } from "../city";
import { PALETTE } from "../config";
import { canvas2d } from "../draw";

const { ink, paper, tomato, cobalt, sun, green, pink, cyan, violet, lamp } = PALETTE;
const WIDE = 2048;
const HIGH = 1280;

/** The streets by the row or the column of the map they run along. */
export const STREETS_NS: Record<number, string> = {
  11: "WESTERN APPROACH",
  16: "COMMIT STREET",
  21: "CACHE STREET",
  26: "MARKET STREET",
  31: "SIGNAL STREET",
  36: "GREENFIELD AVENUE",
  42: "STUDIO STREET",
  47: "KEEPALIVE STREET",
  52: "HANDSHAKE STREET",
  57: "HARBOUR ROAD",
  61: "ISLAND ROAD",
};
export const STREETS_EW: Record<number, string> = {
  18: "NORTH CIRCULAR",
  23: "COMPILER ROAD",
  28: "RUNTIME ROAD",
  33: "PARKSIDE",
  38: "MIDDLEWARE WAY",
  43: "QUEUE LANE",
  48: "CANAL STREET",
  53: "OLD MONOLITH ROAD",
  58: "BOARDWALK WAY",
  64: "SHORE DRIVE",
};
const BANNERS: Record<string, string> = {
  oldtown: "SINCE v0.1",
  downtown: "RELEASE NIGHT",
  techpark: "ALWAYS BUILDING",
  heights: "QUIET HOURS",
  docks: "ALL HANDS ON DOCK",
  boardwalk: "STAY UP LATE",
  circuit: "FULL THROTTLE",
};
const POSTERS: [head: string[], sub: string, bg: string, fg: string, accent: string, art: "sun" | "waves" | "bolt" | "rings" | "stairs" | "moon"][] = [
  [["RELEASE", "NIGHT"], "ALL CITY. UNTIL SUNRISE.", ink, paper, pink, "moon"],
  [["MIND", "THE GAP"], "CANAL JUMPS ARE AT YOUR OWN RISK", cobalt, paper, sun, "waves"],
  [["SUNDAY", "SERVICE"], "THE SERVERS ALSO NEED A REST", sun, ink, tomato, "sun"],
  [["CHARGE", "UP"], "NEXT PATCH BAY: TWO BLOCKS", green, paper, sun, "bolt"],
  [["TAKE THE", "STAIRS"], "THE LIFT IS STILL LOADING", pink, paper, ink, "stairs"],
  [["RING THE", "BELL"], "HELP DESK BOTS ANSWER EVERYTHING", violet, paper, cyan, "rings"],
];
const KIOSKS: [string, string, string][] = [
  ["FRESH BYTES", tomato, paper],
  ["COLD DRINKS", cyan, ink],
  ["HOT CHIPS", sun, ink],
  ["THE LATE PAPER", ink, sun],
];
const PAPERS: [string, string, string, string][] = [
  ["THE DAILY DIFF", "NOTHING BROKE", tomato, paper],
  ["EVENING LOG", "MOON DELAYED", cobalt, paper],
  ["PORT TIMES", "FREE", sun, ink],
];
const BOARDS: [string[], string][] = [
  [["SOUP OF", "THE DAY:", "ALPHABET"], sun],
  [["COFFEE", "STRONG", "AND TYPED"], cyan],
  [["ROBOTS", "EAT FREE", "ON NEVER"], pink],
  [["OPEN", "LATE. VERY", "LATE."], "#8dffce"],
];

export interface SignSheet {
  texture: THREE.CanvasTexture;
  rects: THREE.Vector4[];
  ns: Record<number, number>;
  ew: Record<number, number>;
  banners: Record<string, number>;
  posters: number[];
  kiosks: number[];
  papers: number[];
  boards: number[];
  stop: number;
  dispose(): void;
}

export function paintSigns(fonts: { display: string; text: string }, small: boolean): SignSheet {
  const k = small ? 0.5 : 1;
  const [canvas, c] = canvas2d(WIDE * k, HIGH * k);
  c.scale(k, k);
  c.fillStyle = ink;
  c.fillRect(0, 0, WIDE, HIGH);
  c.textAlign = "center";
  c.textBaseline = "middle";
  const rects: THREE.Vector4[] = [];
  let x = 0;
  let y = 0;
  let row = 0;
  /** The next free place in the sheet, as the origin of whatever draw paints. */
  const cell = (w: number, h: number, draw: () => void) => {
    if (x + w > WIDE || h !== row) {
      x = 0;
      y += row;
      row = h;
    }
    c.save();
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();
    c.translate(x, y);
    draw();
    c.restore();
    // a hair inside, so that a neighbour never bleeds in from far away
    rects.push(new THREE.Vector4((x + 2) / WIDE, 1 - (y + h - 2) / HIGH, (w - 4) / WIDE, (h - 4) / HIGH));
    x += w;
    return rects.length - 1;
  };
  const fill = (w: number, h: number, color: string) => {
    c.fillStyle = color;
    c.fillRect(0, 0, w, h);
  };
  /** A line of capitals made as large as fits the width. */
  const line = (text: string, cx: number, cy: number, width: number, size: number, color: string, face = fonts.display, weight = 800) => {
    c.font = `${weight} ${size}px ${face}`;
    const wide = c.measureText(text).width;
    if (wide > width) c.font = `${weight} ${Math.floor((size * width) / wide)}px ${face}`;
    c.fillStyle = color;
    c.fillText(text, cx, cy);
  };

  const street = (name: string) =>
    cell(320, 64, () => {
      fill(320, 64, paper);
      c.fillStyle = "#16307a";
      c.fillRect(5, 5, 310, 54);
      line(name, 160, 34, 286, 36, "#ffffff", fonts.text, 700);
    });
  const ns: Record<number, number> = {};
  const ew: Record<number, number> = {};
  for (const [i, name] of Object.entries(STREETS_NS)) ns[+i] = street(name);
  for (const [j, name] of Object.entries(STREETS_EW)) ew[+j] = street(name);

  const banners: Record<string, number> = {};
  for (const d of DISTRICTS) {
    banners[d.id] = cell(140, 340, () => {
      fill(140, 340, ink);
      // the colour comes up from below in a slant, with the name running up it
      c.fillStyle = d.color;
      c.beginPath();
      c.moveTo(0, 74);
      c.lineTo(140, 34);
      c.lineTo(140, 340);
      c.lineTo(0, 340);
      c.fill();
      c.fillStyle = paper;
      c.beginPath();
      c.arc(36, 32, 17, 0, Math.PI * 2);
      c.fill();
      c.save();
      c.translate(56, 205);
      c.rotate(-Math.PI / 2);
      line(d.name.toUpperCase(), 0, 0, 246, 64, ink);
      c.translate(0, 50);
      line(BANNERS[d.id] ?? "", 0, 0, 240, 26, ink, fonts.text, 700);
      c.restore();
    });
  }
  const stop = cell(140, 340, () => {
    fill(140, 340, cobalt);
    c.fillStyle = sun;
    c.fillRect(0, 0, 140, 140);
    line("BUS", 70, 72, 112, 60, ink);
    line("8", 70, 205, 80, 84, paper);
    line("16  32  64", 70, 272, 112, 30, paper, fonts.text, 700);
    line("NIGHT LINE", 70, 310, 112, 24, sun, fonts.text, 700);
  });

  const art: Record<(typeof POSTERS)[number][5], (accent: string, fg: string) => void> = {
    sun(accent) {
      c.fillStyle = accent;
      c.beginPath();
      c.arc(120, 250, 74, 0, Math.PI * 2);
      c.fill();
      c.lineWidth = 9;
      c.strokeStyle = accent;
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        c.beginPath();
        c.moveTo(120 + Math.cos(a) * 88, 250 + Math.sin(a) * 88);
        c.lineTo(120 + Math.cos(a) * 150, 250 + Math.sin(a) * 150);
        c.stroke();
      }
    },
    waves(accent, fg) {
      c.lineWidth = 12;
      for (let n = 0; n < 6; n++) {
        c.strokeStyle = n % 2 ? accent : fg;
        c.beginPath();
        for (let px = -10; px <= 250; px += 6) c.lineTo(px, 210 + n * 24 + Math.sin(px / 22 + n) * 9);
        c.stroke();
      }
    },
    bolt(accent) {
      c.fillStyle = accent;
      c.beginPath();
      for (const [px, py] of [
        [150, 150],
        [60, 262],
        [112, 262],
        [84, 340],
        [186, 222],
        [130, 222],
      ])
        c.lineTo(px, py);
      c.fill();
    },
    rings(accent, fg) {
      c.lineWidth = 13;
      for (let n = 0; n < 5; n++) {
        c.strokeStyle = n % 2 ? fg : accent;
        c.beginPath();
        c.arc(120, 250, 18 + n * 23, 0, Math.PI * 2);
        c.stroke();
      }
    },
    stairs(accent, fg) {
      for (let n = 0; n < 7; n++) {
        c.fillStyle = n % 2 ? fg : accent;
        c.fillRect(n * 36, 330 - n * 28, 38, 200);
      }
    },
    moon(accent) {
      c.fillStyle = accent;
      c.beginPath();
      c.arc(122, 236, 76, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = ink;
      c.beginPath();
      c.arc(154, 210, 64, 0, Math.PI * 2);
      c.fill();
      // a skyline under it
      c.fillStyle = violet;
      [70, 110, 54, 92, 130, 60, 100].forEach((h, i) => c.fillRect(i * 35, 350 - h * 0.6, 33, h));
    },
  };
  const posters = POSTERS.map(([head, sub, bg, fg, accent, what]) =>
    cell(240, 380, () => {
      fill(240, 380, bg);
      art[what](accent, fg);
      c.fillStyle = bg;
      c.fillRect(0, 336, 240, 44);
      line(head[0], 120, 46, 212, 62, fg);
      line(head[1], 120, 102, 212, 62, fg);
      line(sub, 120, 359, 216, 22, fg, fonts.text, 700);
    }),
  );
  const papers = PAPERS.map(([name, head, bg, fg]) =>
    cell(180, 180, () => {
      fill(180, 180, bg);
      line(name, 90, 28, 162, 32, fg);
      c.fillStyle = paper;
      c.fillRect(14, 50, 152, 116);
      line(head, 90, 74, 136, 30, ink);
      c.fillStyle = "#9aa0b4";
      for (let n = 0; n < 5; n++) c.fillRect(24, 98 + n * 12, n === 4 ? 60 : 64, 5);
      c.fillStyle = bg;
      c.fillRect(98, 96, 58, 56);
    }),
  );
  const boards = BOARDS.map(([lines, accent]) =>
    cell(180, 180, () => {
      fill(180, 180, "#b98352");
      c.fillStyle = "#1d2430";
      c.fillRect(9, 9, 162, 162);
      lines.forEach((text, i) => line(text, 90, 42 + i * 46, 146, 38, i === 1 ? accent : paper));
    }),
  );
  const kiosks = KIOSKS.map(([name, bg, fg]) =>
    cell(480, 90, () => {
      fill(480, 90, bg);
      c.fillStyle = fg;
      c.fillRect(0, 78, 480, 5);
      line(name, 240, 42, 440, 60, fg === lamp ? paper : fg);
    }),
  );

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return { texture, rects, ns, ew, banners, posters, papers, boards, kiosks, stop, dispose: () => texture.dispose() };
}
