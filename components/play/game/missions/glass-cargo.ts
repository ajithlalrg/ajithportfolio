/**
 * Ticket 7, "Glass Cargo": six sheets of glass on the van's roof rack, three buyers, and no addresses. There is no
 * line on the map and no marker: only the tracker, which knows warmer from colder (the bar, the word beside it, the
 * lamp on the roof and the pitch of its ping). The glass hates hard braking, fast corners, kerbs and anything that
 * is hit: every sheet that breaks is seen and heard going, and when the last one goes the ticket is rolled back.
 */
import * as THREE from "three";
import { money, PALETTE, WORDS } from "../config";
import type { MissionDef } from "../types";
import { clamp, clamp01, damp, lerp } from "../util";
import { board, glow, mark, offDuty, onTarmac, recall, roofOf, sideBar, stage, sturdy, trafficAt, won } from "./kit-a";
import { poseOf, rideObjective } from "./lib";

const GIVER = WORDS.giver;
/** The three buyers, in turn: a spot on a pavement each, and what it is called once it is found. */
const DROPS: readonly [x: number, z: number, label: string][] = [
  [194.5, -216, "The glasshouse"],
  [-141.5, -224, "The gallery"],
  [125.5, -140, "The showroom"],
];
const SHEETS = 6;
const FULL = 100;
/** the tracker only finds the place itself from this near */
const FOUND = 17;
const COLD = new THREE.Color("#2f6bff");
const HOT = new THREE.Color("#ff4a2e");

const glassCargo: MissionDef = {
  id: "glass-cargo",
  title: "Glass Cargo",
  kind: "cargo",
  giver: GIVER,
  brief: "Glass for three buyers, no addresses: the tracker says warmer or colder. Drive gently.",
  at: "lab",
  needs: ["leap"],
  reward: 320,
  notes: ["p3"],
  async run(m) {
    const g = m.g;
    const from = recall(m);
    const first = from.stage === "drop" ? clamp(from.num("n", 0), 0, DROPS.length - 1) : 0;
    const st = stage(m);
    // a chase would break the glass for reasons that are not the driving: this one is between Kit and the road
    offDuty(m);
    // and thinner traffic, so that what breaks the glass is the driving and not somebody else's
    trafficAt(m, 0.6);
    const lab = g.world.poi("lab");
    // by the kerb outside the Lab, a few steps along from its door
    const van = m.vehicle("van", poseOf(lab.x + 13, lab.z - 2.6, -Math.PI / 2), { color: PALETTE.paper });
    sturdy(m, van);
    const name = van.spec.name;

    /* the rack: sheets leaning together on the roof, and the tracker's lamp at the front */
    const roof = roofOf(van);
    const paneGeo = st.keep(new THREE.BoxGeometry(0.05, 0.95, 2.5));
    const paneMat = st.keep(new THREE.MeshStandardMaterial({ color: "#bfefff", emissive: "#6fd8ff", emissiveIntensity: 0.9, transparent: true, opacity: 0.62, roughness: 0.08, metalness: 0.2 }));
    const frameMat = st.keep(new THREE.MeshStandardMaterial({ color: "#2b2f4a", roughness: 0.7 }));
    const rack = new THREE.Group();
    rack.position.set(0, roof, -0.35);
    const base = new THREE.Mesh(st.keep(new THREE.BoxGeometry(1.5, 0.08, 2.8)), frameMat);
    base.position.y = 0.04;
    rack.add(base);
    const panes: THREE.Mesh[] = [];
    for (let i = 0; i < SHEETS; i++) {
      const pane = new THREE.Mesh(paneGeo, paneMat);
      // an A-frame: three sheets lean in from each side
      const side = i % 2 ? 1 : -1;
      const row = Math.floor(i / 2);
      pane.position.set(side * (0.16 + row * 0.16), 0.55, 0);
      pane.rotation.z = side * 0.16;
      pane.castShadow = true;
      rack.add(pane);
      panes.push(pane);
    }
    const lampMat = st.keep(new THREE.MeshBasicMaterial({ color: glow("#2f6bff", 2) }));
    const lamp = new THREE.Mesh(st.keep(new THREE.SphereGeometry(0.2, 12, 8)), lampMat);
    lamp.position.set(0, roof + 0.2, 1.45);
    st.add(rack, van.root);
    st.add(lamp, van.root);

    /* the glass */
    let glass = from.stage === "drop" ? Math.max(from.num("glass", FULL), 55) : FULL;
    let shown = SHEETS;
    /** all three are delivered: what happens to the rack now is nobody's business */
    let home = false;
    const bar = sideBar(m, "Glass");
    /** when each kind of knock was last explained, so that the lesson is not repeated at every bump */
    const told: Record<string, number> = {};
    const world = new THREE.Vector3();
    const crack = (amount: number, why: string) => {
      if (amount <= 0 || glass <= 0 || home) return;
      glass = Math.max(0, glass - amount);
      bar(glass / FULL);
      const want = Math.ceil((glass / FULL) * SHEETS);
      while (shown > want) {
        shown--;
        const pane = panes[shown];
        pane.visible = false;
        pane.getWorldPosition(world);
        g.fx.burst(world.x, world.y, world.z, "#d8f6ff", 26);
        g.audio.sfx("glass", { x: van.x, z: van.z });
        g.cam.shake(0.25);
        g.post.flash("#d8f6ff", 0.14, 0.18);
        if (glass > 0 && (told[why] ?? -99) < g.time - 6) {
          told[why] = g.time;
          g.ui.toast(`A sheet gone: ${why}`, "shield", 3);
        }
      }
    };
    for (let i = Math.ceil((glass / FULL) * SHEETS); i < SHEETS; i++) panes[i].visible = false;
    shown = Math.ceil((glass / FULL) * SHEETS);
    bar(glass / FULL);

    if (first === 0 && from.stage !== "drop") {
      void m.say(GIVER, "Glass for three buyers. No addresses: the tracker only knows warmer and colder.");
      await board(m, van);
      void m.say(GIVER, "Brake early, turn wide, stay off the kerbs. It really is glass.");
      mark(m, "drop", { n: 0, glass });
    } else void m.say(GIVER, "New sheets on the rack. Gently, this time.");

    /* how the van is being driven, as the glass feels it */
    let speedWas = van.speed;
    let push = 0;
    let tarmac = onTarmac(g, van.x, van.z);
    let settle = 1;
    m.each((dt) => {
      // the van itself is tougher than what it carries: it is the glass that ends the ticket
      if (glass <= 0) m.fail("The glass is in pieces.");
      if (dt <= 0) return;
      const speed = van.speed;
      // braking and pulling away, smoothed: a tap on the brake is nothing, standing on it is
      push = damp(push, clamp((speed - speedWas) / dt, -22, 22), 5, dt);
      speedWas = speed;
      settle -= dt;
      const now = onTarmac(g, van.x, van.z);
      if (settle > 0) {
        tarmac = now;
        return;
      }
      if (Math.abs(push) > 8.5 && Math.abs(speed) > 1.5) crack((Math.abs(push) - 8.5) * 1.7 * dt, push < 0 ? "hard braking" : "a hard launch");
      const slip = Math.abs(van.slip);
      if (slip > 2.3) crack((slip - 2.3) * 2.6 * dt, "a fast corner");
      if (now !== tarmac) {
        tarmac = now;
        if (Math.abs(speed) > 4 && !van.airborne) crack(1.5 + Math.abs(speed) * 0.3, "the kerb");
      }
    });
    m.onEnd(
      g.events.on("vehicle:crash", (e) => {
        if (e.vehicle === van || e.with === van) crack(Math.max(1.5, e.force * 1.3), "a knock");
      }),
    );

    const ride = rideObjective(m, van, `Get back in the ${name}`);
    const flash = new THREE.Color();
    for (let n = first; n < DROPS.length; n++) {
      const [x, z, label] = DROPS[n];
      const span = Math.max(160, Math.hypot(x - van.x, z - van.z) * 1.12);
      ride.set(`Find buyer ${n + 1} of ${DROPS.length}`, "No map: follow the tracker, warmer or colder");
      let ping = 0.6;
      let sample = 0;
      let before = Math.hypot(x - van.x, z - van.z);
      let word = "Searching";
      let beat = 0;
      const track = m.each((dt) => {
        const d = Math.hypot(x - van.x, z - van.z);
        const warm = clamp01(1 - d / span);
        sample += dt;
        if (sample > 0.8) {
          sample = 0;
          const moved = d - before;
          before = d;
          word = d < 45 ? "Hot" : moved < -2 ? "Warmer" : moved > 2 ? "Colder" : word;
        }
        m.progress(word, Math.round(warm * 100), 100);
        beat = Math.max(0, beat - dt * 3);
        lampMat.color.copy(flash.copy(COLD).lerp(HOT, warm * warm)).multiplyScalar(1.4 + beat * 2.6);
        if (g.player.vehicle !== van) return;
        ping -= dt;
        if (ping > 0) return;
        // nearer: quicker and higher
        ping = lerp(1.7, 0.22, warm * warm);
        beat = 1;
        g.audio.sfx("checkpoint", { rate: lerp(0.55, 1.9, warm), volume: 0.5 });
      });
      await m.until(() => g.player.vehicle === van && Math.hypot(x - van.x, z - van.z) < FOUND);
      track();
      // found: now it shows, and a buyer steps out to wave the van in
      g.ui.banner("info", "Found it", label, 2);
      g.audio.sfx("chip");
      lampMat.color.copy(glow(PALETTE.green, 3, flash));
      m.progress("Hot", 100, 100);
      const buyer = m.ped(poseOf(x + (x > van.x ? 2 : -2), z, Math.atan2(van.x - x, van.z - z)), { color: PALETTE.cyan });
      buyer.emote?.("Wave");
      ride.set(`Stop at ${label.toLowerCase()}`, "Ease to a halt on the mark");
      const ring = m.marker(x, z, { radius: 7, color: PALETTE.green, label, icon: "drop" });
      g.nav.set(null);
      await m.reach(ring, { inVehicle: van, stop: true });
      ring.remove();
      g.audio.sfx("pickup");
      g.fx.burst(x, 1.4, z, PALETTE.green, 24);
      buyer.emote?.("ThumbsUp");
      buyer.feel?.("tick", 3);
      if (n < DROPS.length - 1) {
        mark(m, "drop", { n: n + 1, glass });
        g.ui.toast(`${label}: delivered, ${DROPS.length - n - 1} to go`, "check", 3);
        void m.say(GIVER, n === 0 ? "One buyer happy. The next is further out: listen for it." : "Two down. Last one. Don't rush it now.");
      }
    }

    home = true;
    won(m);
    m.objective("All three delivered");
    const whole = Math.ceil((glass / FULL) * SHEETS);
    const bonus = Math.round(glass) * 2;
    if (bonus > 0) {
      g.wallet.add(bonus, "bonus");
      g.ui.toast(`${whole} of ${SHEETS} sheets whole: +${money(bonus)}`, "cash", 5);
    }
    await m.say(GIVER, whole === SHEETS ? "Not a crack. I didn't know that van could be driven like that." : "Delivered. What broke on the way, we call a sample.", 3.4);
  },
};

export default glassCargo;
