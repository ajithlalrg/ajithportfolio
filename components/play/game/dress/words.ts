/**
 * What the signs of the city say. Every shop and advert is invented, in the humour of shipping software:
 * no real company, product or trade mark is named here.
 */
import { PALETTE } from "../config";

const { ink, paper, tomato, cobalt, sun, green, pink, cyan, violet, lamp } = PALETTE;

/** Shop fronts: the name, what it sells, the board's colour and the lettering's colour. */
export const SHOPS: [name: string, tag: string, bg: string, fg: string][] = [
  ["HOT RELOAD", "coffee, again and again", ink, sun],
  ["LOAD BALANCE", "gym", cobalt, paper],
  ["THE DAILY STANDUP", "espresso bar", "#3a1d12", lamp],
  ["COOKIE CACHE", "bakery", pink, paper],
  ["ROLLBACK RAMEN", "noodles", tomato, paper],
  ["SPAGHETTI CODE", "trattoria", "#14553f", "#ffe9b0"],
  ["NULL POINTER", "darts bar", ink, cyan],
  ["404 DINER", "table not found", paper, tomato],
  ["CACHE & CARRY", "grocer", green, paper],
  ["THE BACKLOG", "second-hand books", "#4a2f1b", "#ffd9a0"],
  ["PATCH NOTES", "tailor", violet, paper],
  ["HOTFIX", "repairs while you wait", sun, ink],
  ["PIXEL PERFECT", "optician", paper, cobalt],
  ["UPTIME", "watchmaker", ink, paper],
  ["THE SANDBOX", "toys", sun, tomato],
  ["SNAPSHOT", "photo lab", ink, pink],
  ["INFINITE LOOP", "laundrette", cyan, ink],
  ["BUFFER & FADE", "barber", paper, ink],
  ["COLD START", "ice cream", "#bff3ff", cobalt],
  ["LAZY LOAD", "beds", "#2a2350", "#d8ccff"],
  ["TECH DEBT", "loans", "#1a1a1a", sun],
  ["BUG BOUNTY", "pest control", green, ink],
  ["RELEASE CANDY", "sweets", pink, "#fff6a8"],
  ["THE PIPELINE", "plumbers", cobalt, cyan],
  ["DARK MODE", "sunglasses", "#0c0c12", violet],
  ["KERNEL POP", "popcorn", tomato, "#fff1c2"],
  ["CLEAN BUILD", "dry cleaners", paper, green],
  ["FEATURE FLAGS", "flags and banners", tomato, sun],
  ["SCOPE CREEP", "telescopes", "#10183a", cyan],
  ["BURNDOWN GRILL", "flame kitchen", "#2b0f0a", tomato],
  ["CODE FREEZE", "frozen yoghurt", "#e8fbff", violet],
  ["LEGACY CODE", "antiques", "#3b2a1a", "#e8c98a"],
  ["OFF BY ONE", "everything 1 cr, or 2", sun, cobalt],
  ["THREAD SAFE", "locksmith", ink, green],
  ["SHIP IT", "parcels", cobalt, sun],
  ["PING", "table tennis club", green, paper],
  ["CRASH REPORT", "body shop", ink, tomato],
  ["GREEN BUILD", "garden centre", "#0f3d2a", "#b8ffd6"],
  ["SMOKE TEST", "barbecue", "#241a16", lamp],
  ["CANARY", "pet shop", "#fff3a0", ink],
  ["ROLLING UPDATE", "skates", violet, sun],
  ["NIGHTLY BUILD", "club", "#0a0618", pink],
  ["MAIN BRANCH", "library", "#20304a", paper],
  ["MERGE CONFLICT", "boxing gym", tomato, ink],
  ["UNIT TEST", "driving school", paper, tomato],
  ["FULL STACK", "pancakes", "#ffd98a", "#5a2a0a"],
  ["PAIR", "shoes, sold in twos", paper, violet],
  ["STAGING", "theatre", "#3a0d24", "#ffc2dc"],
];

/** Adverts on hoardings and roofs: the headline, a second line, the colours. */
export const BOARDS: [head: string, sub: string, bg: string, fg: string, accent: string][] = [
  ["IT WORKS", "on my machine", cobalt, paper, sun],
  ["UPTIME", "the energy drink. 99.9% awake.", ink, cyan, pink],
  ["NEVER SHIP", "on a Friday. Fly on Monday.", tomato, paper, ink],
  ["LGTM", "looks good to me: opticians", paper, ink, green],
  ["TURN IT OFF", "and on again. Hotfix repairs.", sun, ink, tomato],
  ["ZERO DOWNTIME", "mattresses you never leave", violet, paper, cyan],
  ["REFACTOR", "your kitchen this spring", green, paper, sun],
  ["ROLL BACK", "the years. Legacy skincare.", pink, paper, ink],
  ["DEPLOY", "yourself to the beach", cyan, ink, tomato],
  ["TWO WEEKS", "every estimate, every time", ink, sun, paper],
  ["CTRL + EAT", "Rollback Ramen delivers", "#2b0f0a", "#ffe9b0", tomato],
  ["BREAKING", "changes? Breaking records.", paper, cobalt, pink],
];

/** Painted on shipping containers. */
export const FREIGHT: [name: string, fg: string][] = [
  ["PUSH & PULL", paper],
  ["MERGE FREIGHT", paper],
  ["PAYLOAD", ink],
  ["BATCH LINE", paper],
  ["DEEP COPY CARGO", ink],
  ["ROLLOUT", paper],
];

/** Odd boards that the landmarks and the circuit need. */
export const EXTRA: [id: string, text: string, bg: string, fg: string][] = [
  ["now-showing", "NOW SHOWING: THE LAST COMMIT", "#fff6d8", ink],
  ["also-showing", "LATE: DEPLOY HARD 2", "#fff6d8", tomato],
  ["pit", "PIT LANE", ink, sun],
  ["race", "RACE CONDITION KARTS", tomato, paper],
  ["control", "RACE CONTROL", paper, ink],
  ["open", "OPEN ALL NIGHT", ink, green],
  ["arcade", "RETRO ARCADE", "#180a30", cyan],
  ["rooms", "ROOMS WITH A VIEW", pink, paper],
  ["fresh", "FRESH PAINT", paper, pink],
  ["lift", "LIFTS & TYRES", sun, ink],
];
