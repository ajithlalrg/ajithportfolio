/**
 * Ticket 18, "Release Night": the last one, in four movements.
 *  1. The run in: a storm, the server farm's yard, and bugs between the gate and the middle of it.
 *  2. The Monolith: three phases with the blaster and the thrusters, while the Team stands round the yard, cheers at
 *     every phase and throws Kit something when Charge runs low.
 *  3. The release: it falls, time slows, the storm clears, the clock runs to sunrise, fireworks, and the Team dances.
 *  4. The credits: a slow flight over the city while lines of thanks go by. Then the ticket ships.
 * Where the fights are a stand-in (its boss has no phases and cannot fall), three waves of bugs take its place.
 */
import { PALETTE, WORDS } from "../config";
import type { ActivitiesApi, Boss, Enemy, EnemyKind, MissionCtx, MissionDef, Pose, Shot } from "../types";
import { clamp } from "../util";
import { scenery } from "./lib";
import { createLobs, fireHint, gatherTeam, runHour } from "./kit-c";

const GIVER = WORDS.giver;
const BOSS = "The Monolith";
const ID = "release-night";
/** the hour of the fight and the hour it ends in: the story's own, so that the sky is where the story leaves it */
const STORM_HOUR = 4.4;
const SUNRISE = 6.4;
/** where a place in the yard is: metres to the east of its middle, and metres to the south (towards the gate) */
type Spot = [side: number, deep: number];

/** Round the edge of the floor, the ones by the gate first: as many as have joined stand here. */
const TEAM_SPOTS: Spot[] = [
  [-13, 18.6],
  [13, 18.6],
  [-27.5, 14],
  [27.5, 14],
  [-28.5, -2],
  [28.5, -2],
  [-26, -15.5],
  [26, -15.5],
];
/** The run in, in two groups: the second comes when the first is down. */
const YARD: [EnemyKind, Spot][][] = [
  [
    ["swarmer", [-9, 13]],
    ["swarmer", [9, 13]],
    ["swarmer", [0, 8]],
    ["swarmer", [-17, 6]],
    ["swarmer", [17, 6]],
    ["shooter", [0, -2]],
  ],
  [
    ["turret", [-20, -11]],
    ["turret", [20, -11]],
    ["swarmer", [-8, -6]],
    ["swarmer", [8, -6]],
    ["swarmer", [-14, 3]],
    ["swarmer", [14, 3]],
    ["shooter", [0, -13]],
  ],
];
/** The fight that stands in for the Monolith where there is none: one wave for each of its phases. */
const WAVES: [EnemyKind, number][][] = [
  [["swarmer", 8]],
  [
    ["swarmer", 6],
    ["shooter", 3],
  ],
  [
    ["bomber", 2],
    ["swarmer", 6],
  ],
];
const PHASE_LINES: [objective: string, said: string][] = [
  ["Shoot the open eye · step out of the lances", "Shoot the eye while it's open. Keep moving when the lances light."],
  ["Jump the rings · shoot the eye when it opens", "It slams. Jump the rings, then hit the eye while it's open."],
  ["Jump the low beams · the top eye is open", "Top eye. Jump the beams. Finish it."],
];
/** The credits: only the night's own story. */
const THANKS = [
  "Release Night: shipped before sunrise.",
  "Thank you to the Team, who turned up when it counted.",
  `Thank you to ${WORDS.police}, for looking the other way. Mostly.`,
  "Thank you to Creep. Nothing more was added.",
  "Thank you to every robot who was knocked over and stood up again.",
  "Thank you to the night itself: the cabs, the cones, the canal ramps.",
  `Thank you for riding with ${WORDS.hero} all night. ${WORDS.city} is open. Day Shift starts now.`,
];
const SHOT_SECONDS = 4.6;
const POPS = [PALETTE.sun, PALETTE.cyan, PALETTE.pink, PALETTE.green];

/**
 * How much of the Monolith was left when each phase began, as it was seen the last time: a second try that picks up
 * in a later phase brings it back to there. It lives as long as the page does, which is as long as a checkpoint does.
 */
const LEFT_AT: Record<number, number> = {};

/** How many of the Team have joined: the part that keeps them says so, or else the save does. */
function teamSize(m: MissionCtx) {
  const g = m.g;
  const said = (g.activities as ActivitiesApi & { team?: unknown }).team;
  const joined = typeof said === "number" ? said : Array.isArray(said) ? said.length : (g.save.data.collected.team?.length ?? 0);
  return clamp(Math.round(joined), 3, TEAM_SPOTS.length);
}

const release: MissionDef = {
  id: ID,
  title: "Release Night",
  kind: "boss",
  giver: GIVER,
  brief: "One ticket left. Something tall grew in the server farm. Bring it down before sunrise.",
  at: "serverfarm",
  needs: ["home-to-checkout"],
  reward: 1000,
  notes: ["team", "open"],
  async run(m) {
    const g = m.g;
    const stage = m.lastCheckpoint ?? "";
    const phaseFrom = /^boss-(\d)$/.exec(stage);
    /** the phase this try picks the fight up in: 0 before the fight, 4 after it */
    const from = stage === "out" || stage === "credits" ? 4 : phaseFrom ? Number(phaseFrom[1]) : stage === "yard" ? 1 : 0;
    const farm = g.world.poi("serverfarm");
    const lot = g.world.lots.find((l) => l.special === "serverfarm");
    const cx = lot ? (lot.x0 + lot.x1) / 2 : farm.x;
    const cz = lot ? (lot.z0 + lot.z1) / 2 : farm.z - 34.5;
    const spot = ([side, deep]: Spot) => ({ x: cx + side, z: cz + deep });
    const rim = (x: number, z: number, r: number) => {
      const d = Math.hypot(x - cx, z - cz) || 1;
      return d < r ? { x, z } : { x: cx + ((x - cx) / d) * r, z: cz + ((z - cz) / d) * r };
    };

    /* ------------------------------------------------------------ the sky */

    // played again after the story, the day is running: the fight gets its own night back, held where it belongs
    const again = g.save.data.missionsDone.includes(ID);
    const hourWas = g.env.hour;
    const weatherWas = g.env.weather;
    let shipped = false;
    let holdHour = again && from < 4;
    if (holdHour) g.env.setHour(STORM_HOUR);
    if (from < 4) g.env.setWeather("storm", 3);
    m.each(() => {
      if (holdHour) g.env.hour = STORM_HOUR;
    });

    /* -------------------------------------------------- what Kit is given */

    const heatWas = g.heat.enabled;
    const tensionWas = g.audio.tension;
    g.heat.clear();
    g.heat.enabled = false;
    g.combat.armed = true;
    g.player.grant("thrusters");
    g.peds.clear(cx, cz, 48);
    m.onEnd(() => {
      g.heat.enabled = heatWas;
      g.audio.tension = tensionWas;
      g.combat.armed = g.player.can("blaster");
      g.ui.set({ boss: null });
      if (again && !shipped) {
        g.env.setHour(hourWas);
        g.env.setWeather(weatherWas, 2);
      }
    });

    const lobs = createLobs(g);
    const cells: { remove(): void }[] = [];
    m.onEnd(() => {
      lobs.dispose();
      for (const c of cells.splice(0)) c.remove();
    });
    m.each((dt) => lobs.update(dt));

    const alive = (list: readonly Enemy[]) => list.reduce((n, e) => n + (e.dead ? 0 : 1), 0);

    /* ------------------------------------------------- 1. the run in */

    if (from === 0) {
      void m.say(GIVER, "Last ticket. Something grew in the server farm. Thrusters are on. Clear the yard.");
      const total = YARD.reduce((n, group) => n + group.length, 0);
      let down = 0;
      for (const group of YARD) {
        const bugs = group.map(([kind, at]) => {
          const p = spot(at);
          return m.enemy(kind, p.x, p.z, { leash: 46 });
        });
        m.objective("Clear the yard", fireHint(g));
        const before = down;
        const count = m.each(() => m.progress("Bugs cleared", before + bugs.length - alive(bugs), total));
        await m.until(() => alive(bugs) === 0);
        count();
        down += bugs.length;
        g.audio.sfx("checkpoint");
      }
      // the count has done its work: the bar over the tower is the one to watch from here
      g.ui.set({ progress: null });
      // something for the fight to come, by the gate
      const a = spot([-4, 15]);
      const b = spot([4, 15]);
      cells.push(g.combat.pickup("health", a.x, a.z), g.combat.pickup("armor", b.x, b.z));
      m.checkpoint("yard");
    }

    /* --------------------------------------------------- the Team arrives */

    const size = teamSize(m);
    const spots: Pose[] = TEAM_SPOTS.slice(0, size).map((s) => {
      const p = spot(s);
      return { x: p.x, z: p.z, heading: Math.atan2(cx - p.x, cz - p.z) };
    });
    const team = gatherTeam(g, spots);
    // they are still dancing when the tape comes across, and behind the last screen: they go when Kit has left
    scenery(
      m,
      () => team.remove(),
      (dt) => team.update(dt),
    );
    for (const r of team.robots) g.fx.burst(r.x, 1, r.z, PALETTE.cyan, 10);
    team.cheer();

    /* ------------------------------------------------ 2. the Monolith */

    const kit = g.player.pos;
    if (from < 4) {
      let real = false;
      let phase = 1;
      let fallen = false;
      /** the furthest phase reached on any try: checkpoints and cheers are for getting past it */
      let best = Math.max(1, from);
      const offPhase = g.events.on("boss:phase", (e) => {
        real = true;
        phase = e.phase;
        if (e.phase >= 2 && boss && LEFT_AT[e.phase] === undefined) LEFT_AT[e.phase] = boss.health;
        if (e.phase <= best) return;
        best = e.phase;
        arrive(e.phase);
      });
      const offDown = g.events.on("boss:down", () => {
        fallen = true;
      });
      m.onEnd(() => {
        offPhase();
        offDown();
      });

      /** A new phase: a place to come back to, a cheer from the edge, and a word on what to do now. */
      const arrive = (n: number) => {
        m.checkpoint(`boss-${n}`);
        team.cheer();
        g.audio.sfx("checkpoint");
        m.objective(`Bring down ${BOSS}`, PHASE_LINES[n - 1][0]);
        void m.say(GIVER, PHASE_LINES[n - 1][1], 3.6);
      };

      // it needs the middle of the floor to itself
      if (Math.hypot(kit.x - cx, kit.z - cz) < 12) {
        if (g.player.vehicle) g.player.exit(true);
        g.player.teleport(cx, cz + 15, Math.PI);
      }
      let boss: Boss | null = null;
      boss = g.combat.spawnBoss(cx, cz);
      const tower = boss;
      m.onEnd(() => tower.remove());
      g.audio.tension = 0.9;
      m.objective(`Bring down ${BOSS}`, PHASE_LINES[best - 1][0]);
      if (from <= 1) {
        void m.say(GIVER, size > 3 ? "You're not alone. Look who turned up." : "You're not alone. The Team's at the fence.", 3.2);
        g.audio.sfx("thunder");
        g.post.flash("#ffffff", 0.45, 0.35);
        await m.cutscene([
          { from: [cx + 15, 1.3, cz + 23], to: [cx + 9, 2.6, cz + 18], look: [cx, 3, cz], lookTo: [cx, 8, cz], seconds: 2.7, fov: 52 },
          { from: [cx - 24, 9, cz + 20], to: [cx - 18, 7, cz + 22], look: [cx, 6.5, cz], seconds: 1.9, fov: 44 },
        ]);
        if (from === 0) m.checkpoint("boss-1");
      }
      m.objective(`Bring down ${BOSS}`, PHASE_LINES[best - 1][0]);
      if (from <= 1) void m.say(GIVER, PHASE_LINES[0][1], 3.6);
      else void m.say(GIVER, `Phase ${best} again. You know what it does now.`, 3);

      // the Team looks after Kit: when Charge is low somebody throws a cell, and now and then a shield
      let throwIn = 4;
      let told = false;
      m.each((dt) => {
        throwIn -= dt;
        if (throwIn > 0 || fallen || g.cam.inCutscene) return;
        const low = g.player.health < 45;
        const bare = g.player.armor < 15 && g.player.health < 80;
        if (!low && !bare) return;
        const thrower = team.nearest(kit.x, kit.z);
        if (!thrower) return;
        throwIn = low ? 8 : 16;
        // it lands a few steps from Kit on the thrower's side, inside the floor
        const d = Math.hypot(thrower.x - kit.x, thrower.z - kit.z) || 1;
        const reach = Math.min(5, d * 0.5);
        const to = rim(kit.x + ((thrower.x - kit.x) / d) * reach, kit.z + ((thrower.z - kit.z) / d) * reach, 24);
        const kind = low ? "health" : "armor";
        thrower.emote?.("ThumbsUp");
        thrower.feel?.("heart", 1.6);
        g.audio.sfx("robot", { x: thrower.x, z: thrower.z });
        lobs.toss(thrower.x, 1.7, thrower.z, to.x, 0.6, to.z, 0.95, () => {
          cells.push(g.combat.pickup(kind, to.x, to.z));
          g.fx.burst(to.x, 0.6, to.z, low ? PALETTE.green : PALETTE.cyan, 12);
          // a stand-in for the fights lays nothing down: the help still has to arrive
          if (!real && low) g.player.heal(30);
        }, low ? PALETTE.green : PALETTE.cyan);
        if (low && !told) {
          told = true;
          void m.say(GIVER, "Charge is low. The Team's throwing you cells. Grab them.", 3.2);
        }
      });
      // wandering off does not end it, but the fight is in the yard
      let away = false;
      m.each(() => {
        const far = Math.hypot(kit.x - cx, kit.z - cz) > 62;
        if (far === away) return;
        away = far;
        if (far) m.objective("Get back to the server farm");
        else m.objective(`Bring down ${BOSS}`, PHASE_LINES[best - 1][0]);
      });

      if (real) {
        // a second try picks up in the phase it had reached: the tower is brought down to where that phase began, and
        // the first hit on its open eye tips it over
        const risenAt = g.time + 2.8;
        m.each(() => {
          if (fallen || tower.dead || phase >= best) return;
          const left = LEFT_AT[phase + 1];
          if (left === undefined) return;
          if (g.time < risenAt) {
            // while it rises, the bar already shows what it is about to be brought down to, not a full one
            const bar = g.ui.get().boss;
            if (bar && bar.health > left) g.ui.set({ boss: { ...bar, health: left } });
            return;
          }
          // once it has risen, the tower itself is brought down to there
          if (tower.health > left) tower.health = left;
        });
        await m.until(() => fallen);
      } else {
        // no tower to fight: three waves in its place, with the same bar over them
        const sizes = WAVES.map((w) => w.reduce((n, [, count]) => n + count, 0));
        const all = sizes.reduce((a, b) => a + b, 0);
        for (let n = best; n <= 3; n++) {
          const bugs: Enemy[] = [];
          let i = 0;
          for (const [kind, count] of WAVES[n - 1]) {
            for (let k = 0; k < count; k++, i++) {
              const a = (i / sizes[n - 1]) * Math.PI * 2 + n;
              const r = kind === "swarmer" ? 11 : 15;
              bugs.push(m.enemy(kind, cx + Math.sin(a) * r, cz + Math.cos(a) * r, { leash: 40 }));
            }
          }
          const later = sizes.slice(n).reduce((a, b) => a + b, 0);
          const bar = m.each(() => {
            const share = Math.round(((later + alive(bugs)) / all) * 50) / 50;
            if (g.ui.get().boss?.health !== share) g.ui.set({ boss: { name: BOSS, health: share } });
          });
          await m.until(() => alive(bugs) === 0);
          bar();
          if (n < 3) {
            best = n + 1;
            arrive(best);
          }
        }
        g.ui.set({ boss: null });
        fallen = true;
        g.fx.explosion(cx, 3, cz, 2);
        g.audio.sfx("explosion", { x: cx, z: cz });
      }
    }

    /* -------------------------------------------------- 3. the release */

    const fresh = from < 4;
    g.audio.tension = 0;
    holdHour = false;
    m.objective("Release Night is out");
    if (fresh) {
      g.fx.slowmo(0.3, 2.4);
      team.cheer();
    }
    g.env.setWeather("clear", 6);
    // the night runs out while everybody watches
    const dawn = runHour(g, SUNRISE, fresh ? 11 : 3);
    m.each(() => void dawn());
    if (fresh) {
      // the tower takes a moment to come down
      await m.wait(1.1);
      m.checkpoint("out");
      void m.say(GIVER, "It's out. Look up.", 3);
    }
    // in from the fence, to dance where the tower stood
    team.ring(cx, cz, 7.5);
    team.dance();

    // rockets: round the yard now, and later wherever the camera is looking
    const sky = { x: cx, z: cz, spread: 30, every: 0.4 };
    let rocket = 0.2;
    let flip = 0;
    m.each(() => {
      rocket -= Math.min(0.1, g.realDt);
      if (rocket > 0) return;
      rocket = sky.every;
      const a = flip++ * 2.4;
      const r = sky.spread * (0.45 + 0.55 * ((flip * 0.37) % 1));
      g.fx.fireworks(sky.x + Math.sin(a) * r, sky.z + Math.cos(a) * r, 1);
      // and a puff of colour over one of the dancers, for whoever is not looking up
      const dancer = team.robots[flip % Math.max(1, team.robots.length)];
      if (dancer && flip % 2 === 0) g.fx.burst(dancer.x, 2.4, dancer.z, POPS[flip % POPS.length], 12);
    });

    if (stage !== "credits") {
      await m.wait(fresh ? 1.6 : 0.6);
      g.player.emote("Dance");
      void m.say(GIVER, "Shipped before sunrise. Every one of you: thank you.", 3.6);
      // a while to stand in it; anybody in a hurry moves on
      await m.race(
        m.wait(7.5),
        m.until(() => g.input.pressed("skip")),
      );
      m.checkpoint("credits");
    }

    /* -------------------------------------------------- 4. the credits */

    m.objective("Sunrise");
    const at = (id: string) => g.world.poi(id);
    const hq = at("hq");
    const canal = at("canal-mid");
    const wheel = at("ferris");
    const crane = at("crane");
    const light = at("lighthouse");
    const sun = g.env.sunDir;
    const east = Math.hypot(sun.x, sun.z) > 0.2 ? { x: sun.x / Math.hypot(sun.x, sun.z), z: sun.z / Math.hypot(sun.x, sun.z) } : { x: 1, z: 0 };
    /** the middle of Downtown, which the last shot climbs over */
    const over = { x: hq.x - 30, z: hq.z + 70 };
    /** what each shot looks at: the rockets follow the camera round the city */
    const looks: [number, number][] = [
      [cx, cz],
      [hq.x, hq.z - 24],
      [canal.x + 40, canal.z],
      [wheel.x, wheel.z],
      [crane.x, crane.z],
      [light.x, light.z],
      [over.x + east.x * 150, over.z + east.z * 150],
    ];
    const shots: Shot[] = [
      { from: [cx + 19, 4.5, cz + 25], to: [cx + 10, 9, cz + 18], look: [cx, 1.6, cz], seconds: SHOT_SECONDS, fov: 50 },
      { from: [hq.x - 70, 26, hq.z + 64], to: [hq.x - 28, 40, hq.z + 58], look: [hq.x, 24, hq.z - 24], seconds: SHOT_SECONDS, fov: 48 },
      { from: [canal.x - 60, 20, canal.z + 7], to: [canal.x - 6, 13, canal.z + 4], look: [canal.x + 120, 3, canal.z], seconds: SHOT_SECONDS, fov: 52 },
      { from: [wheel.x - 84, 22, wheel.z - 52], to: [wheel.x - 46, 32, wheel.z - 24], look: [wheel.x, 18, wheel.z], seconds: SHOT_SECONDS, fov: 48 },
      { from: [crane.x - 96, 58, crane.z + 44], to: [crane.x - 60, 46, crane.z + 16], look: [crane.x, 18, crane.z], seconds: SHOT_SECONDS, fov: 48 },
      { from: [light.x + 74, 18, light.z - 64], to: [light.x + 42, 27, light.z - 30], look: [light.x, 18, light.z], seconds: SHOT_SECONDS, fov: 46 },
      // the last one climbs over the whole city and looks into the sun
      { from: [over.x - east.x * 60, 190, over.z - east.z * 60], to: [over.x + east.x * 20, 236, over.z + east.z * 20], look: [over.x + east.x * 700, 0, over.z + east.z * 700], seconds: SHOT_SECONDS + 1.4, fov: 56 },
    ];
    let rolled = 0;
    let line = -1;
    let rolling = true;
    sky.every = 0.8;
    sky.spread = 38;
    const roll = m.each(() => {
      if (!rolling) return;
      rolled += Math.min(0.1, g.realDt);
      const now = Math.min(THANKS.length - 1, Math.floor(rolled / SHOT_SECONDS));
      if (now === line) return;
      line = now;
      sky.x = looks[now][0];
      sky.z = looks[now][1];
      rocket = 0.3;
      // the last line stays for the whole of the last, longer shot
      void g.ui.subtitle("", THANKS[now], now === THANKS.length - 1 ? SHOT_SECONDS + 1.2 : SHOT_SECONDS - 0.5);
    });
    await m.cutscene(shots);
    rolling = false;
    roll();
    // cut short, or run out: the last line does not hang over what comes next
    if (THANKS.includes(g.ui.get().subtitle?.text ?? "")) g.ui.set({ subtitle: null });
    sky.x = cx;
    sky.z = cz;
    sky.every = 0.5;

    // everything Kit was lent for the night is Kit's to keep
    for (const tool of ["push", "cascade", "bouncer"] as const) g.player.grant(tool);
    shipped = true;
  },
};

export default release;
