/**
 * What the crowd wears and brings along: hats, so that no two robots look alike from across the street, stools to sit
 * on, and a speaker with its lights wherever there is a dance. Hats share one material and each kind one geometry.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { PALETTE } from "../config";
import type { Game, Pose, Rig, Rng } from "../types";
import { pick } from "../util";

export interface Wardrobe {
  /** Works out where a hat sits on the head. Needs a body that has not moved yet. */
  measure(rig: Rig): void;
  /** Gives a robot something to wear that suits the district. */
  dress(rig: Rig, district: string, color: string, rng: Rng): void;
  strip(rig: Rig): void;
  /** Puts a dance's speaker and lights down, or takes them away. */
  party(x: number, z: number, on: boolean): void;
  /** Stools, by a key of the group they belong to; an empty list takes them away. */
  seats(list: Pose[], key: number): void;
  update(dt: number): void;
  dispose(): void;
}

const MAX_SEATS = 24;
/** the head: a low dome this high, this wide at its upper band */
const TOP = 1.75;
const BAND = 1.57;
const HEAD = 0.42;

function painted(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, bright = 1) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  const c = new THREE.Color(color).multiplyScalar(bright);
  const n = g.attributes.position.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  g.deleteAttribute("uv");
  return g;
}
function merged(parts: THREE.BufferGeometry[]) {
  const all = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return all;
}
/** The upper half of a ball, pressed flat: what most hats begin with. */
const dome = (r: number, h: number, y: number) => new THREE.SphereGeometry(r, 12, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, h / r, 1).translate(0, y, 0);
const drum = (r0: number, r1: number, h: number, y: number, n = 12) => new THREE.CylinderGeometry(r0, r1, h, n).translate(0, y + h / 2, 0);

type Hat = "hard" | "beanie" | "cap" | "party" | "bowler" | "phones" | "propeller" | "straw" | "cone" | "flower" | "chef" | "aerial";
const HATS: Record<Hat, () => THREE.BufferGeometry> = {
  hard: () =>
    merged([
      painted(dome(HEAD + 0.03, 0.34, BAND - 0.03), "#ffd23c"),
      painted(drum(HEAD + 0.1, HEAD + 0.12, 0.035, BAND - 0.05), "#ffd23c"),
      painted(new THREE.BoxGeometry(0.1, 0.07, 0.72).translate(0, TOP + 0.13, 0), "#ffe68a"),
      painted(new THREE.BoxGeometry(0.16, 0.1, 0.06).translate(0, BAND + 0.12, HEAD - 0.02), "#dff6ff", 1.1),
    ]),
  beanie: () =>
    merged([
      painted(dome(HEAD + 0.02, 0.36, BAND), PALETTE.cobalt),
      painted(drum(HEAD + 0.05, HEAD + 0.05, 0.12, BAND - 0.05), PALETTE.paper),
      painted(new THREE.IcosahedronGeometry(0.11, 1).translate(0, TOP + 0.24, 0), PALETTE.paper),
    ]),
  cap: () =>
    merged([
      painted(dome(HEAD + 0.02, 0.3, BAND - 0.01), PALETTE.tomato),
      painted(
        new THREE.CylinderGeometry(0.34, 0.34, 0.035, 12, 1, false, -Math.PI / 2, Math.PI)
          .scale(1, 1, 1.15)
          .rotateX(0.12)
          .translate(0, BAND + 0.02, HEAD - 0.1),
        "#9c1f14",
      ),
      painted(new THREE.BoxGeometry(0.2, 0.12, 0.03).rotateX(-0.45).translate(0, BAND + 0.15, HEAD - 0.07), PALETTE.paper),
    ]),
  party: () =>
    merged([
      painted(drum(0.13, 0.2, 0.17, TOP - 0.03, 10), PALETTE.pink),
      painted(drum(0.07, 0.13, 0.16, TOP + 0.14, 10), PALETTE.sun),
      painted(drum(0.005, 0.07, 0.17, TOP + 0.3, 10), PALETTE.cyan),
      painted(new THREE.IcosahedronGeometry(0.06, 0).translate(0, TOP + 0.49, 0), PALETTE.paper),
    ]),
  bowler: () =>
    merged([
      painted(dome(0.3, 0.26, TOP - 0.01), "#2a2f4d"),
      painted(drum(0.305, 0.31, 0.07, TOP - 0.06), PALETTE.violet),
      painted(drum(0.43, 0.43, 0.03, TOP - 0.08), "#2a2f4d"),
    ]),
  phones: () =>
    merged([
      painted(new THREE.TorusGeometry(HEAD + 0.05, 0.035, 6, 16, Math.PI).translate(0, 1.4, 0), "#e9ecff"),
      painted(new THREE.CylinderGeometry(0.15, 0.15, 0.12, 12).rotateZ(Math.PI / 2).translate(HEAD + 0.07, 1.4, 0), PALETTE.pink),
      painted(new THREE.CylinderGeometry(0.15, 0.15, 0.12, 12).rotateZ(Math.PI / 2).translate(-HEAD - 0.07, 1.4, 0), PALETTE.pink),
    ]),
  propeller: () =>
    merged([
      painted(dome(0.34, 0.2, BAND + 0.07), PALETTE.green),
      painted(new THREE.SphereGeometry(0.345, 12, 4, 0, Math.PI / 2, 0, Math.PI / 2).scale(1, 0.6, 1).translate(0, BAND + 0.07, 0), PALETTE.sun),
      painted(new THREE.SphereGeometry(0.345, 12, 4, Math.PI, Math.PI / 2, 0, Math.PI / 2).scale(1, 0.6, 1).translate(0, BAND + 0.07, 0), PALETTE.sun),
      painted(drum(0.02, 0.02, 0.12, TOP + 0.08, 6), "#cfd5ee"),
      painted(new THREE.BoxGeometry(0.5, 0.02, 0.09).rotateX(0.35).rotateY(0.6).translate(0, TOP + 0.2, 0), PALETTE.tomato),
    ]),
  straw: () => merged([painted(dome(0.3, 0.24, TOP - 0.05), "#ecc877"), painted(drum(0.31, 0.32, 0.08, TOP - 0.07), PALETTE.pink), painted(drum(0.52, 0.58, 0.035, TOP - 0.1, 14), "#ecc877")]),
  cone: () =>
    merged([
      painted(new THREE.BoxGeometry(0.44, 0.04, 0.44).translate(0, TOP - 0.03, 0), "#ff7a2e"),
      painted(drum(0.12, 0.17, 0.16, TOP, 10), "#ff7a2e"),
      painted(drum(0.085, 0.12, 0.11, TOP + 0.16, 10), PALETTE.paper),
      painted(drum(0.03, 0.085, 0.2, TOP + 0.27, 10), "#ff7a2e"),
    ]),
  flower: () =>
    merged([
      painted(drum(0.018, 0.018, 0.24, TOP - 0.02, 6), "#1fae6a"),
      ...[0, 1, 2, 3, 4].map((k) =>
        painted(
          new THREE.IcosahedronGeometry(0.085, 0)
            .scale(1, 1, 0.45)
            .translate(0, 0.1, 0)
            .rotateZ((k / 5) * Math.PI * 2)
            .translate(0, TOP + 0.32, 0),
          PALETTE.pink,
        ),
      ),
      painted(new THREE.IcosahedronGeometry(0.065, 0).translate(0, TOP + 0.32, 0.01), PALETTE.sun),
    ]),
  chef: () =>
    merged([
      painted(drum(0.27, 0.26, 0.2, TOP - 0.07), "#f4f2ff"),
      ...[0, 1, 2, 3, 4].map((k) => painted(new THREE.IcosahedronGeometry(0.17, 1).translate(Math.sin(k * 1.257) * 0.17, TOP + 0.23, Math.cos(k * 1.257) * 0.17), "#ffffff")),
      painted(new THREE.IcosahedronGeometry(0.19, 1).translate(0, TOP + 0.3, 0), "#ffffff"),
    ]),
  aerial: () =>
    merged([
      painted(drum(0.06, 0.08, 0.05, TOP - 0.02, 8), "#cfd5ee"),
      painted(drum(0.014, 0.014, 0.3, TOP, 6), "#cfd5ee"),
      painted(new THREE.TorusGeometry(0.09, 0.014, 5, 12).translate(0, TOP + 0.24, 0), "#cfd5ee"),
      painted(new THREE.IcosahedronGeometry(0.055, 1).translate(0, TOP + 0.33, 0), PALETTE.tomato),
    ]),
};
/** what is worn where; anything may turn up anywhere, now and then */
const STYLE: Record<string, Hat[]> = {
  docks: ["hard", "hard", "hard", "beanie", "cone"],
  techpark: ["phones", "phones", "propeller", "aerial", "cap"],
  downtown: ["bowler", "bowler", "phones", "cap", "aerial"],
  oldtown: ["chef", "bowler", "beanie", "flower", "straw"],
  heights: ["straw", "flower", "bowler", "cap"],
  boardwalk: ["straw", "party", "propeller", "flower", "cap"],
  circuit: ["cap", "cap", "phones", "party"],
};
const ALL = Object.keys(HATS) as Hat[];

/** The light a dance throws on the ground: spots of colour that wander, on the beat. */
function lightPool() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: { uTime: { value: 0 }, uPower: { value: 0 } },
    vertexShader: `varying vec2 vAt;
      void main() { vAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
    fragmentShader: `uniform float uTime;
      uniform float uPower;
      varying vec2 vAt;
      vec3 hue( float h ) { return clamp( abs( fract( h + vec3( 0.0, 0.667, 0.333 ) ) * 6.0 - 3.0 ) - 1.0, 0.06, 1.0 ); }
      void main() {
        float r = length( vAt ) / 4.6;
        vec3 light = vec3( 0.0 );
        for ( int k = 0; k < 6; k ++ ) {
          float f = float( k );
          float a = uTime * ( mod( f, 2.0 ) < 0.5 ? 0.55 : -0.4 ) + f * 1.0472;
          vec2 at = vec2( sin( a ), cos( a ) ) * ( 2.3 + 0.9 * sin( uTime * 0.7 + f * 2.0 ) );
          float d = length( vAt - at );
          light += hue( f / 6.0 + uTime * 0.05 ) * smoothstep( 1.05, 0.55, d ) * 0.85;
        }
        light += hue( uTime * 0.06 ) * 0.22 * exp( - 3.0 * r * r );
        float beat = 0.72 + 0.28 * pow( 1.0 - fract( uTime * 2.0 ), 2.0 );
        gl_FragColor = vec4( light * beat * uPower * smoothstep( 1.0, 0.7, r ), 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

export function createWardrobe(g: Game): Wardrobe {
  const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.05, flatShading: true });
  const glow = new THREE.MeshBasicMaterial({ vertexColors: true });
  // all made while the game loads, so that nobody's hat costs a frame later
  const hats = new Map(ALL.map((kind) => [kind, HATS[kind]()] as const));
  const worn = new Map<Rig, THREE.Mesh>();
  /** from metres round a standing robot to the frame of its head bone */
  let fit: THREE.Matrix4 | null = null;
  const head = (rig: Rig) => {
    let found: THREE.Object3D | null = null;
    rig.root.traverse((o) => {
      if (!found && (o as THREE.Bone).isBone && /^Head(_\d+)?$/.test(o.name)) found = o;
    });
    return found as THREE.Object3D | null;
  };

  /* ------------------------------------------------------------- stools */

  const stool = merged([
    painted(new THREE.CylinderGeometry(0.3, 0.27, 0.2, 10).translate(0, 0.1, 0), "#3d4672"),
    painted(new THREE.CylinderGeometry(0.33, 0.33, 0.07, 10).translate(0, 0.235, 0), PALETTE.sun),
  ]);
  const stools = new THREE.InstancedMesh(stool, cloth, MAX_SEATS);
  stools.name = "ped stools";
  stools.count = 0;
  stools.castShadow = stools.receiveShadow = true;
  stools.frustumCulled = false;
  stools.visible = false;
  g.scene.add(stools);
  const sets = new Map<number, Pose[]>();
  const m = new THREE.Matrix4();

  /* ------------------------------------------------------------- dances */

  const light = lightPool();
  const disc = new THREE.CircleGeometry(4.6, 32).rotateX(-Math.PI / 2);
  const speaker = merged([
    painted(new THREE.BoxGeometry(0.72, 1.15, 0.5).translate(0, 0.62, 0), "#39406b"),
    painted(new THREE.BoxGeometry(0.78, 0.07, 0.56).translate(0, 0.04, 0), "#1c2140"),
    painted(new THREE.CylinderGeometry(0.25, 0.25, 0.04, 14).rotateX(Math.PI / 2).translate(0, 0.42, 0.26), "#12152a"),
    painted(new THREE.CylinderGeometry(0.15, 0.15, 0.04, 12).rotateX(Math.PI / 2).translate(0, 0.9, 0.26), "#12152a"),
  ]);
  const lamps = merged([
    painted(new THREE.TorusGeometry(0.25, 0.028, 6, 18).translate(0, 0.42, 0.285), PALETTE.pink, 2.4),
    painted(new THREE.TorusGeometry(0.15, 0.024, 6, 16).translate(0, 0.9, 0.285), PALETTE.cyan, 2.2),
    painted(new THREE.BoxGeometry(0.72, 0.04, 0.04).translate(0, 1.2, 0.25), PALETTE.sun, 2.2),
  ]);
  interface Party {
    x: number;
    z: number;
    on: boolean;
    group: THREE.Group;
    cone: THREE.Mesh;
  }
  const parties: Party[] = [];

  return {
    measure(rig) {
      if (fit) return;
      const bone = head(rig);
      if (!bone) return;
      rig.root.updateWorldMatrix(true, true);
      fit = bone.matrixWorld.clone().invert().multiply(rig.root.matrixWorld);
    },
    dress(rig, district, color, rng) {
      if (worn.has(rig)) return;
      const bone = head(rig);
      if (!bone || !fit) return;
      const kind = rng() < 0.75 ? pick(rng, STYLE[district] ?? ALL) : pick(rng, ALL);
      // a red cap on a red robot is no hat at all
      if ((kind === "cap" && color === PALETTE.tomato) || (kind === "chef" && color === "#f1ecfa")) return;
      const mesh = new THREE.Mesh(hats.get(kind), cloth);
      mesh.name = `hat ${kind}`;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(fit);
      bone.add(mesh);
      worn.set(rig, mesh);
    },
    strip(rig) {
      worn.get(rig)?.removeFromParent();
      worn.delete(rig);
    },
    party(x, z, on) {
      let p = parties.find((q) => q.x === x && q.z === z);
      if (!on) {
        if (p) p.on = false;
        if (p) p.group.visible = false;
        return;
      }
      p ??= parties.find((q) => !q.on);
      if (!p) {
        const group = new THREE.Group();
        const pool = new THREE.Mesh(disc, light);
        pool.position.y = 0.035;
        pool.renderOrder = 2;
        const cone = new THREE.Mesh(speaker, cloth);
        cone.castShadow = cone.receiveShadow = true;
        const lit = new THREE.Mesh(lamps, glow);
        cone.add(lit);
        group.add(pool, cone);
        g.scene.add(group);
        p = { x, z, on: true, group, cone };
        parties.push(p);
      }
      p.x = x;
      p.z = z;
      p.on = true;
      p.group.visible = true;
      p.group.position.set(x, g.world.ground(x, z), z);
      // behind the ring of dancers, turned to them
      p.cone.position.set(-2.7, 0, -2.7);
      p.cone.rotation.y = Math.PI / 4;
    },
    seats(list, key) {
      if (list.length) sets.set(key, list);
      else sets.delete(key);
      let n = 0;
      for (const set of sets.values()) {
        for (const s of set) {
          if (n >= MAX_SEATS) break;
          m.makeRotationY(s.heading).setPosition(s.x, g.world.ground(s.x, s.z), s.z);
          stools.setMatrixAt(n++, m);
        }
      }
      stools.count = n;
      stools.visible = n > 0;
      stools.instanceMatrix.needsUpdate = true;
    },
    update() {
      const night = g.env.night;
      light.uniforms.uTime.value = g.time % 1000;
      light.uniforms.uPower.value = night * 0.9;
      const beat = 1 + 0.045 * (1 - ((g.time * 2) % 1)) ** 2 * night;
      for (const p of parties) if (p.on) p.cone.scale.setScalar(beat);
    },
    dispose() {
      for (const mesh of worn.values()) mesh.removeFromParent();
      worn.clear();
      for (const p of parties) g.scene.remove(p.group);
      g.scene.remove(stools);
      stools.dispose();
      for (const h of hats.values()) h.dispose();
      for (const d of [stool, disc, speaker, lamps]) d.dispose();
      for (const d of [cloth, glow, light]) d.dispose();
    },
  };
}
