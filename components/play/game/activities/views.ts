/** The five viewpoints: a brass telescope each, and a slow look over the city from as high as the landmark goes. */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { PALETTE } from "../config";
import type { Game, Shot } from "../types";
import { clamp01 } from "../util";
import { DISTRICT_OF, paid, type Finder } from "./finder";
import { SIGN, type Glow } from "./glow";
import type { ViewSpot } from "./spots";

const PAY = 50;

export interface Views {
  update(): void;
  dispose(): void;
}

/** Brass, dark iron and glass in one geometry, told apart by the colours on it. */
function telescope() {
  const paint = (geo: THREE.BufferGeometry, hex: string) => {
    const flat = geo.index ? geo.toNonIndexed() : geo;
    const c = new THREE.Color(hex);
    const n = flat.getAttribute("position").count;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
    flat.setAttribute("color", new THREE.BufferAttribute(a, 3));
    flat.deleteAttribute("uv");
    return flat;
  };
  const brass = "#f2b23a";
  const pale = "#ffd98a";
  const iron = "#39415c";
  const tube = (r0: number, r1: number, z0: number, z1: number, hex: string, n = 18) => paint(new THREE.CylinderGeometry(r1, r0, z1 - z0, n).rotateX(Math.PI / 2).translate(0, 0, (z0 + z1) / 2), hex);
  const barrel = [
    tube(0.12, 0.145, -0.34, 0.42, brass),
    tube(0.165, 0.165, 0.4, 0.5, pale),
    tube(0.13, 0.13, 0.501, 0.505, "#9fe8ff"),
    tube(0.145, 0.145, -0.08, -0.01, pale),
    tube(0.145, 0.145, 0.16, 0.22, pale),
    tube(0.085, 0.1, -0.52, -0.33, iron),
    tube(0.115, 0.085, -0.58, -0.51, brass),
  ].map((b) => b.rotateX(-0.16).translate(0, 1.5, 0));
  const parts = [
    paint(new THREE.CylinderGeometry(0.34, 0.42, 0.14, 8).translate(0, 0.07, 0), iron),
    paint(new THREE.CylinderGeometry(0.25, 0.32, 0.1, 8).translate(0, 0.19, 0), brass),
    paint(new THREE.CylinderGeometry(0.07, 0.11, 1, 12).translate(0, 0.72, 0), iron),
    paint(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 12).translate(0, 1.18, 0), brass),
    paint(new THREE.BoxGeometry(0.38, 0.06, 0.12).translate(0, 1.25, 0), brass),
    paint(new THREE.BoxGeometry(0.05, 0.32, 0.12).translate(0.18, 1.4, 0), brass),
    paint(new THREE.BoxGeometry(0.05, 0.32, 0.12).translate(-0.18, 1.4, 0), brass),
    // the step in front of the eyepiece
    paint(new THREE.BoxGeometry(0.8, 0.12, 0.42).translate(0, 0.06, -0.72), iron),
    ...barrel,
  ];
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}

export function createViews(g: Game, spots: ViewSpot[], find: Finder, glow: Glow): Views {
  const geometry = telescope();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.35, roughness: 0.34, emissive: "#6b4a18", emissiveIntensity: 0.35 });
  const mesh = new THREE.InstancedMesh(geometry, material, spots.length);
  mesh.name = "telescopes";
  mesh.castShadow = mesh.receiveShadow = true;
  const m = new THREE.Matrix4();
  spots.forEach((s, i) => mesh.setMatrixAt(i, m.makeRotationY(s.heading).setPosition(s.x, g.world.ground(s.x, s.z) + 0.02, s.z).scale(new THREE.Vector3(1.05, 1.05, 1.05))));
  mesh.computeBoundingSphere();
  g.scene.add(mesh);
  const solids = spots.map((s) => g.physics.addCircle(s.x, s.z, 0.34, 1.5, "post"));
  const amber = new THREE.Color(PALETTE.sun);
  const teal = new THREE.Color(PALETTE.green).lerp(new THREE.Color("#ffffff"), 0.1);
  let gone = false;

  /** The height that clears every roof on the way from a to b. */
  const over = (ax: number, az: number, bx: number, bz: number, least: number) => {
    let top = 0;
    for (let k = 0; k <= 24; k++) {
      const x = ax + ((bx - ax) * k) / 24;
      const z = az + ((bz - az) * k) / 24;
      for (const [dx, dz] of [
        [0, 0],
        [9, 0],
        [-9, 0],
        [0, 9],
        [0, -9],
      ])
        top = Math.max(top, g.physics.support(x + dx, z + dz, 400, 0));
    }
    return Math.max(least, top + 9);
  };
  const shotsFor = (s: ViewSpot): Shot[] => {
    const home = g.world.poi(s.from);
    // the middle of the land this district stands on, and the middle of the city
    let cx = 0;
    let cz = 0;
    let n = 0;
    for (const lot of g.world.lots) {
      if (lot.district !== s.district) continue;
      cx += (lot.x0 + lot.x1) / 2;
      cz += (lot.z0 + lot.z1) / 2;
      n++;
    }
    cx = n ? cx / n : 0;
    cz = n ? cz / n : 0;
    const back = Math.atan2(home.x - cx, home.z - cz);
    const sin = Math.sin(back);
    const cos = Math.cos(back);
    // 1: up and out of the telescope's own corner. 2: along the district. 3: over the rooftops to the heart of the city
    const a = { x: home.x + sin * 46, z: home.z + cos * 46 };
    const b = { x: home.x + sin * 20 + cos * 50, z: home.z + cos * 20 - sin * 50 };
    const ya = over(a.x, a.z, b.x, b.z, 30);
    const c = { x: cx + sin * 120 - cos * 90, z: cz + cos * 120 + sin * 90 };
    const d = { x: cx + sin * 110 + cos * 90, z: cz + cos * 110 - sin * 90 };
    const yc = over(c.x, c.z, d.x, d.z, 62);
    const e = { x: home.x * 0.72, z: home.z * 0.72 };
    const f = { x: home.x * 0.5, z: home.z * 0.5 };
    // over the towers, not between them
    const ye = over(e.x, e.z, f.x, f.z, 132);
    return [
      { from: [a.x, ya, a.z], to: [b.x, ya + 6, b.z], look: [home.x, 14, home.z], lookTo: [home.x - sin * 50, 12, home.z - cos * 50], seconds: 4.6, fov: 54 },
      { from: [c.x, yc, c.z], to: [d.x, yc + 4, d.z], look: [cx - cos * 20, 4, cz + sin * 20], lookTo: [cx + cos * 30, 4, cz - sin * 30], seconds: 5, fov: 52 },
      { from: [e.x, ye, e.z], to: [f.x, ye + 8, f.z], look: [0, 20, -40], lookTo: [home.x * -0.25, 24, home.z * -0.25 - 30], seconds: 4.4, fov: 56 },
    ];
  };
  const offs = spots.map((s) => {
    DISTRICT_OF.set(s.id, s.district);
    find.mark({ x: s.x, z: s.z, district: s.district, icon: "view", label: "Viewpoint", near: 170, known: true, done: () => find.has("viewpoints", s.id) });
    return g.interact.add({
      x: s.x,
      z: s.z,
      radius: 2.2,
      label: "Look",
      mode: "foot",
      priority: 2,
      when: () => !find.busy() && !g.ui.get().card,
      onUse() {
        g.player.aim(s.x, s.z);
        g.audio.sfx("click", { rate: 0.7 });
        void g.cam.cutscene(shotsFor(s)).then(() => {
          if (gone) return;
          const name = g.world.districts.find((d) => d.id === s.district)?.name ?? "";
          const n = find.take("viewpoints", s.id, PAY);
          if (!n) return;
          g.fx.burst(s.x, 1.7, s.z, PALETTE.sun, 20);
          g.ui.banner("unlock", name, `Everything to find here is on the map · ${paid(PAY)}`, 4);
        });
      },
    });
  });

  return {
    update() {
      const p = g.camera.position;
      const night = clamp01(g.env.night);
      for (const s of spots) {
        const d = Math.hypot(s.x - p.x, s.z - p.z);
        if (d > 170) continue;
        const done = find.has("viewpoints", s.id);
        glow.ring(s.x, 0.235, s.z, 1.5, done ? teal : amber, 0.6 + night * 0.4);
        glow.halo(s.x, 1.55, s.z, 0.9, amber, 0.1 + night * 0.16);
        if (d < 100) glow.sign(s.x, 2.1 + Math.sin(g.time * 2 + s.x) * 0.05, s.z, 0.66, done ? SIGN.eyeDone : SIGN.eye);
        if (!done && d > 10) glow.beam(s.x, 0.25, s.z, 0.3, 11, amber, 0.24 + night * 0.28);
      }
    },
    dispose() {
      gone = true;
      for (const off of offs) off();
      for (const id of solids) g.physics.remove(id);
      g.scene.remove(mesh);
      mesh.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
