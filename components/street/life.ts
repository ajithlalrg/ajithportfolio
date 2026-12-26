import * as THREE from "three";
import { G, Kit, rnd } from "./kit";
import { person } from "./world";

const PI = Math.PI,
  white = "#fff8ee",
  ink = "#262a55";

const outline = (l: number, w: number) => {
  const s = new THREE.Shape();
  s.moveTo(-l / 2, 0);
  s.quadraticCurveTo(-l * 0.3, w / 2, 0, w / 2);
  s.quadraticCurveTo(l * 0.3, w / 2, l / 2, 0);
  s.quadraticCurveTo(l * 0.3, -w / 2, 0, -w / 2);
  s.quadraticCurveTo(-l * 0.3, -w / 2, -l / 2, 0);
  return s;
};
function hull(k: Kit, l: number, w: number, c: string) {
  k.add("gloss", G.ext(outline(l, w), 0.6, 0.08), c, 0, 0.18, 0, PI / 2);
  k.add("solid", G.ext(outline(l + 0.24, w + 0.2), 0.1, 0.03), white, 0, 0.52, 0, PI / 2);
  k.add("solid", G.ext(outline(l - 0.5, w - 0.32), 0.06, 0), "#c98a4f", 0, 0.6, 0, PI / 2);
}

export type Boat = { g: THREE.Group; x: number; z: number; v: number; half: number; tall: number; c: string };
/** Low boats, so they never hide the scooter: a houseboat and two rowing boats, all drifting towards -x. */
export function buildBoats(): Boat[] {
  const house = new Kit();
  hull(house, 10, 2.3, "#e8433a");
  house.box(5.4, 0.95, 1.5, "#2f62ff", 0.5, 1.05, 0);
  house.box(5.8, 0.14, 1.8, white, 0.5, 1.58, 0);
  for (let i = 0; i < 4; i++) house.add("glass", G.box(0.8, 0.5, 1.56, 0.04), "#8fd4f5", -1.4 + i * 1.27, 1.08, 0);
  for (let i = 0; i < 9; i++) {
    house.add("solid", G.sph(0.2, 10), i % 2 ? "#35ad5c" : "#55c873", -1.7 + i * 0.55, 1.76, 0.4);
    house.add("solid", G.sph(0.13, 8), ["#ffd21f", "#ff7ab6", "#fff", "#ff5a4e"][i % 4], -1.6 + i * 0.55, 1.93, 0.52);
  }
  person(house, 3.9, 0.55, 0, "#ffc21f", 0.95);
  house.box(1.1, 0.07, 0.07, "#8a5a3a", 4.5, 1.35, 0.2, 0, 0, -0.25);
  const row = (c: string, shirt: string) => {
    const k = new Kit();
    hull(k, 4.6, 1.7, c);
    for (const x of [-1, 0.9]) k.box(0.4, 0.1, 1.2, white, x, 0.68, 0);
    person(k, -0.05, 0.42, 0, shirt, 0.9);
    for (const s of [-1, 1]) k.box(0.08, 0.08, 1.9, "#ffd21f", 0.35, 0.72, s * 1.15, s * 0.32);
    return k.build();
  };
  return [
    { g: house.build(), x: 20, z: 16.6, v: 0.9, half: 4.9, tall: 2.1, c: "#d63c36" },
    { g: row("#ffc21f", "#ff5a4e"), x: 62, z: 14.4, v: 1.25, half: 2.2, tall: 0.9, c: "#f2b51c" },
    { g: row("#19b58a", "#ff7ab6"), x: 104, z: 22.5, v: 1.1, half: 2.2, tall: 0.9, c: "#189e7a" },
  ];
}

/** A duck and three ducklings. */
export function buildDucks() {
  const g = new THREE.Group();
  const birds = [1, 0.55, 0.55, 0.55].map((s, i) => {
    const k = new Kit(),
      c = i ? "#ffd84a" : "#ffffff";
    k.add("solid", G.sph(0.5, 16), c, 0, 0.2, 0, 0, 0, 0, [1.25, 0.72, 0.85]);
    k.add("solid", G.cone(0.26, 0.5, 12), c, 0.68, 0.36, 0, 0, 0, -1);
    k.add("solid", G.sph(0.29, 14), c, -0.46, 0.78, 0);
    k.add("solid", G.sph(0.14, 10), "#ff8a3d", -0.76, 0.74, 0, 0, 0, 0, [1.3, 0.5, 1]);
    for (const e of [-1, 1]) k.add("solid", G.sph(0.045, 8), ink, -0.64, 0.86, e * 0.17);
    const m = k.build();
    m.scale.setScalar(s);
    m.position.x = i ? 0.7 + i * 0.95 : 0;
    g.add(m);
    return m;
  });
  return { g, birds };
}

export function buildBalloon(cols: string[]) {
  const k = new Kit(),
    n = 12;
  for (let i = 0; i < n; i++)
    k.add(
      "solid",
      new THREE.SphereGeometry(3.4, 3, 16, (i / n) * PI * 2, (PI * 2) / n, 0, PI * 0.8),
      cols[i % cols.length],
      0,
      6,
      0,
      0,
      0,
      0,
      [1, 1.12, 1],
    );
  k.add("solid", G.cyl(2.02, 0.75, 1.5, 24, true), cols[0], 0, 2.2, 0);
  for (const [x, z] of [
    [-0.6, -0.6],
    [0.6, -0.6],
    [-0.6, 0.6],
    [0.6, 0.6],
  ])
    k.add("solid", G.cyl(0.03, 0.03, 1.5, 6), ink, x, 0.9, z);
  k.box(1.4, 0.95, 1.4, "#c98a4f", 0, -0.1, 0, 0, 0, 0, 0.2);
  k.box(1.52, 0.16, 1.52, "#8a5a3a", 0, 0.38, 0);
  k.add("lit", G.sph(0.24, 10), "#ffd97a", 0, 1.3, 0);
  return k.build(false);
}

/** One flock drawn in one go; the wings beat on the graphics card. */
export function buildBirds() {
  const pos: number[] = [],
    tip: number[] = [],
    phase: number[] = [];
  for (let i = 0; i < 9; i++) {
    const row = Math.ceil(i / 2),
      x = -row * 2.1 + rnd() * 0.5,
      y = (i % 2 ? 1 : -1) * row * 0.75 + rnd() * 0.4,
      ph = rnd() * 6;
    for (const s of [-1, 1]) {
      pos.push(x + 0.3, y, 0, x - 0.3, y, 0, x - 0.25 + s * 0.08, y, s * 1.25);
      tip.push(0, 0, 1);
      phase.push(ph, ph, ph);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("tip", new THREE.Float32BufferAttribute(tip, 1));
  geo.setAttribute("phase", new THREE.Float32BufferAttribute(phase, 1));
  const u = { time: { value: 0 }, fade: { value: 1 } };
  const m = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms: u,
      side: THREE.DoubleSide,
      transparent: true,
      vertexShader: `attribute float tip,phase;uniform float time;
void main(){vec3 p=position;float f=sin(time*7.+phase);p.y+=tip*(f*.62+.2);p.x+=tip*position.z*.34;p.z*=.55;
gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}`,
      fragmentShader: "uniform float fade;void main(){gl_FragColor=vec4(1.,.995,.97,fade);\n#include <colorspace_fragment>\n}",
    }),
  );
  m.frustumCulled = false;
  return { m, u };
}

/** Fireworks over the last house. Every spark is a point with a short tail; all the motion runs on the graphics card. */
export function buildFireworks(x: number) {
  const dir: number[] = [],
    home: number[] = [],
    data: number[] = [],
    tint: number[] = [];
  const bursts: [number, number, string][] = [
    [-9, 19, "#ffc21f"],
    [15, 21, "#ff7ab6"],
    [2, 23, "#6fd6ff"],
    [24, 18, "#ff6a4e"],
    [-17, 22, "#b79bff"],
  ];
  const c = new THREE.Color();
  bursts.forEach(([bx, by, col], b) => {
    for (let i = 0; i < 84; i++) {
      const y = 1 - (2 * (i + 0.5)) / 84,
        r = Math.sqrt(1 - y * y),
        a = i * 2.39996,
        s = 0.86 + rnd() * 0.2;
      c.set(i % 7 ? col : "#ffffff");
      for (let j = 0; j < 7; j++) {
        dir.push(Math.cos(a) * r * s, y * s, Math.sin(a) * r * s);
        home.push(x + bx, by, -34);
        data.push(b / bursts.length, j);
        tint.push(c.r, c.g, c.b);
      }
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(dir, 3));
  geo.setAttribute("home", new THREE.Float32BufferAttribute(home, 3));
  geo.setAttribute("data", new THREE.Float32BufferAttribute(data, 2));
  geo.setAttribute("tint", new THREE.Float32BufferAttribute(tint, 3));
  const u = { time: { value: 0 }, on: { value: 0 }, size: { value: 1 }, lift: { value: 0 } };
  const m = new THREE.Points(
    geo,
    new THREE.ShaderMaterial({
      uniforms: u,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec3 home,tint;attribute vec2 data;uniform float time,on,size,lift;varying vec4 c;
void main(){float k=time/4.2+data.x,n=floor(k),life=max(0.,fract(k)-data.y*.013);
vec3 p=home+vec3(sin(n*12.9+data.x*50.)*5.,cos(n*7.7+data.x*20.)*1.5+lift,0.)+position*6.6*(1.-exp(-4.*life));p.y-=life*life*6.;
c=vec4(tint,on*smoothstep(0.,.015,life)*(1.-smoothstep(.34,.8,life))*(1.-data.y*.13));
vec4 v=modelViewMatrix*vec4(p,1.);gl_PointSize=size*(1.-data.y*.09)/-v.z;gl_Position=projectionMatrix*v;}`,
      fragmentShader: `varying vec4 c;void main(){float d=length(gl_PointCoord-.5);
gl_FragColor=vec4(mix(c.rgb,vec3(1.),smoothstep(.16,.0,d)*.3),c.a*.5*smoothstep(.5,.12,d));
#include <colorspace_fragment>
}`,
    }),
  );
  m.frustumCulled = false;
  return { m, u };
}
