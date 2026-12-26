import * as THREE from "three";
import { G, Kit, pick, rnd } from "./kit";

const PI = Math.PI,
  ink = "#262a55";

export type Look = {
  shirt: THREE.Color;
  legs: THREE.Color;
  skin: THREE.Color;
  hair: THREE.Color;
  bag: THREE.Color | null;
  skirt: boolean;
  bun: boolean;
  size: number;
};
export type Pose = {
  x: number;
  z: number;
  y?: number;
  /** 0 looks at the river, a quarter turn looks along the street. */
  face: number;
  /** How far they have walked, and how much they swing (0 standing, 1 walking). */
  step?: number;
  stride?: number;
  /** One arm up, or both, from 0 to 1. */
  wave?: number;
  cheer?: number;
};

const C = (h: string) => new THREE.Color(h);
const shirts = ["#ff5a4e", "#ffc21f", "#2f62ff", "#ff7ab6", "#19b58a", "#9c6bff", "#ff8a3d", "#1fb8c4", "#fff8ee"];
export const someone = (shirt = pick(shirts), size = 0.86 + rnd() * 0.12): Look => ({
  shirt: C(shirt),
  legs: C(pick(["#30335e", "#4a5fc4", "#7a4b34", "#3c6e71", "#e8dcc8"])),
  skin: C(pick(["#b9774a", "#8f5a34", "#d49a6a", "#c98a5c", "#e8b48c"])),
  hair: C(pick(["#2a1c18", "#1d1a2b", "#4a2f22", "#7a4526", "#c9c4d6"])),
  bag: rnd() < 0.45 ? C(pick(shirts)) : null,
  skirt: rnd() < 0.35,
  bun: rnd() < 0.4,
  size,
});

const part = (draw: (k: Kit) => void) => {
  const k = new Kit();
  draw(k);
  return (k.build().children[0] as THREE.Mesh).geometry;
};

/** Everyone on the street. All arms are one mesh, all legs another, and so on, so a busy street costs no more than a quiet one. */
export function buildPeople(max: number) {
  const g = new THREE.Group(),
    paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }),
    white = C("#ffffff");
  const make = (each: number, draw: (k: Kit) => void) => {
    const m = new THREE.InstancedMesh(part(draw), paint, max * each);
    m.setColorAt(0, white);
    m.castShadow = m.receiveShadow = true;
    m.frustumCulled = false;
    m.count = 0;
    g.add(m);
    return m;
  };
  const body = make(1, (k) => {
    k.add("solid", G.cap(0.36, 0.5), "#fff", 0, 1.42, 0, 0, 0, 0, [1, 1, 0.84]);
    for (const s of [-1, 1]) k.add("solid", G.sph(0.17, 12), "#fff", s * 0.37, 1.73, 0);
  });
  const skirt = make(1, (k) => k.add("solid", G.cyl(0.31, 0.62, 0.72, 20), "#fff", 0, 0.92, 0));
  const head = make(1, (k) => {
    k.add("solid", G.sph(0.39, 20), "#fff", 0, 2.36, 0);
    for (const s of [-1, 1]) {
      k.add("solid", G.sph(0.055, 8), "#1a1320", s * 0.14, 2.38, 0.355);
      k.add("solid", G.sph(0.08, 8), "#fff", s * 0.385, 2.34, 0);
    }
    k.add("solid", G.tor(0.11, 0.022, PI, 10), "#5a2323", 0, 2.27, 0.36, 0.25, 0, PI);
  });
  const hair = make(1, (k) => k.add("solid", G.sph(0.42, 18), "#fff", 0, 2.5, -0.1, 0, 0, 0, [1, 0.84, 0.98]));
  const bun = make(1, (k) => k.add("solid", G.sph(0.2, 12), "#fff", 0, 2.86, -0.22));
  const leg = make(2, (k) => {
    k.add("solid", G.cap(0.15, 0.46), "#fff", 0, -0.42, 0);
    k.add("solid", G.sph(0.18, 12), "#3b3b52", 0, -0.86, 0.07, 0, 0, 0, [0.9, 0.55, 1.35]);
  });
  const arm = make(2, (k) => {
    k.add("solid", G.cap(0.105, 0.46), "#fff", 0, -0.32, 0);
    k.add("solid", G.sph(0.13, 10), "#fff", 0, -0.64, 0);
  });
  const bag = make(1, (k) => {
    k.box(0.24, 0.52, 0.5, "#fff", 0, -1.12, 0, 0, 0, 0, 0.03);
    k.box(0.26, 0.16, 0.2, "#d8d2c4", 0, -1.1, 0, 0, 0, 0, 0.02);
    for (const s of [-1, 1]) k.box(0.03, 0.26, 0.03, "#8a5a3a", 0, -0.76, s * 0.13, s * 0.3);
  });
  const all = [body, skirt, head, hair, bun, leg, arm, bag];

  const root = new THREE.Matrix4(),
    local = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    e = new THREE.Euler(),
    v = new THREE.Vector3(),
    one = new THREE.Vector3(1, 1, 1),
    s3 = new THREE.Vector3();
  const add = (m: THREE.InstancedMesh, at: THREE.Matrix4, c: THREE.Color) => {
    m.setMatrixAt(m.count, at);
    m.setColorAt(m.count++, c);
  };
  const joint = (x: number, y: number, rx: number, rz: number) =>
    local.compose(v.set(x, y, 0), q.setFromEuler(e.set(rx, 0, rz)), one).premultiply(root);

  return {
    g,
    clear() {
      for (const m of all) m.count = 0;
    },
    put(who: Look, { x, z, y = 0, face, step = 0, stride = 0, wave = 0, cheer = 0 }: Pose, t: number) {
      if (body.count >= max) return;
      const swing = Math.sin(step) * stride,
        bob = Math.abs(Math.cos(step)) * 0.06 * stride;
      root.compose(
        v.set(x, y + bob * who.size, z),
        q.setFromEuler(e.set(0, face, Math.sin(step) * 0.05 * stride)),
        s3.setScalar(who.size),
      );
      add(body, root, who.shirt);
      add(head, root, who.skin);
      add(hair, root, who.hair);
      if (who.bun) add(bun, root, who.hair);
      if (who.skirt) add(skirt, root, who.shirt);
      for (const d of [-1, 1]) {
        add(leg, joint(d * 0.17, 0.95, -d * swing * 0.62, 0), who.skirt ? who.skin : who.legs);
        const up = Math.max(cheer, d > 0 ? wave : 0);
        add(arm, joint(d * 0.45, 1.76, d * swing * 0.6, d * (0.14 + up * (2.45 + Math.sin(t * 10 + x) * 0.28))), who.skin);
        if (d < 0 && who.bag && !cheer) add(bag, local, who.bag);
      }
    },
    done() {
      for (const m of all) {
        m.visible = m.count > 0;
        m.instanceMatrix.needsUpdate = true;
        m.instanceColor!.needsUpdate = true;
      }
    },
  };
}

/** The dog that runs ahead of the scooter. It faces +x. */
export function buildDog() {
  const coat = "#fffaf0",
    cream = "#ffffff",
    patch = "#6b3f2a",
    g = new THREE.Group();
  const piece = (x: number, y: number, draw: (k: Kit) => void) => {
    const k = new Kit();
    draw(k);
    const m = k.build();
    m.position.set(x, y, 0);
    g.add(m);
    return m;
  };
  const trunk = piece(0, 0, (k) => {
    k.add("solid", G.cap(0.33, 0.62), coat, 0, 0.82, 0, 0, 0, PI / 2);
    k.add("solid", G.sph(0.3, 16), cream, 0.36, 0.76, 0, 0, 0, 0, [0.9, 1, 0.92]);
    k.add("solid", G.sph(0.3, 16), patch, -0.16, 0.92, 0, 0, 0, 0, [1.25, 0.86, 1.12]);
    k.add("solid", G.tor(0.27, 0.07, PI * 2, 20), "#ff4a3d", 0.52, 1.02, 0, 0, PI / 2, -0.5);
    k.add("solid", G.sph(0.09, 10), "#ffc21f", 0.72, 0.84, 0);
  });
  const head = piece(0.62, 1.22, (k) => {
    k.add("solid", G.sph(0.36, 18), coat, 0.08, 0.1, 0);
    k.add("solid", G.sph(0.2, 14), patch, 0.2, 0.24, 0.17);
    k.add("solid", G.cap(0.17, 0.16), cream, 0.42, 0, 0, 0, 0, PI / 2);
    k.add("solid", G.sph(0.09, 10), ink, 0.66, 0.07, 0);
    k.add("solid", G.sph(0.1, 10), "#ff7a8a", 0.5, -0.17, 0, 0, 0, 0, [1.3, 0.45, 0.9]);
    for (const s of [-1, 1]) {
      k.add("solid", G.sph(0.05, 8), ink, 0.38, 0.2, s * 0.15);
      k.add("solid", G.cap(0.12, 0.26), patch, -0.04, 0.16, s * 0.35, s * -0.35, 0, 0.2, [1, 1, 0.6]);
    }
  });
  const legs = [0, 1].map((i) =>
    [0.36, -0.36].map((x, j) =>
      piece(x, 0.7, (k) => {
        k.add("solid", G.cap(0.11, 0.36), coat, 0, -0.32, (i + j) % 2 ? 0.19 : -0.19);
        k.add("solid", G.sph(0.13, 10), cream, 0.04, -0.6, (i + j) % 2 ? 0.19 : -0.19, 0, 0, 0, [1.25, 0.75, 1]);
      }),
    ),
  );
  const tail = piece(-0.6, 0.98, (k) => {
    k.add("solid", G.cap(0.09, 0.42), coat, -0.14, 0.24, 0, 0, 0, 0.55);
    k.add("solid", G.sph(0.12, 10), patch, -0.28, 0.48, 0);
  });
  return {
    g,
    trunk,
    /** `run` is 0 standing to 1 at full speed, `step` counts the stride, `t` is time. */
    pose(run: number, step: number, t: number) {
      legs.forEach((pair, i) => pair.forEach((l) => (l.rotation.z = Math.sin(step + i * PI) * 0.85 * run)));
      head.position.y = 1.22 + Math.sin(step * 2) * 0.05 * run;
      head.rotation.set(
        (1 - run) * Math.sin(t * 0.9) * 0.16,
        (1 - run) * (0.5 + Math.sin(t * 0.7) * 0.35),
        Math.sin(step * 2) * 0.06 * run,
      );
      tail.rotation.set(Math.sin(t * (13 - run * 4)) * (0.7 - run * 0.35), 0, run * 0.5);
      trunk.rotation.z = Math.sin(step * 2) * 0.05 * run;
    },
  };
}
