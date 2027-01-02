/** What the robots feel, over their heads: small badges with a sign on them. All of them together are one draw call. */
import * as THREE from "three";
import { PALETTE } from "../config";
import { canvas2d } from "../draw";
import type { Game } from "../types";

export const ICONS = ["bang", "note", "dots", "heart", "angry", "tick", "ask", "hello"] as const;
export type Icon = (typeof ICONS)[number];
export interface Bubble {
  icon: number;
  /** seconds shown so far, and in all */
  t: number;
  life: number;
}
export interface Icons {
  /** Call between begin and end for every badge that shows this frame. */
  put(x: number, y: number, z: number, b: Bubble): void;
  begin(): void;
  end(): void;
  dispose(): void;
}
const CELL = 128;
const MAX = 40;

function sheet() {
  const [canvas, c] = canvas2d(CELL * 4, CELL * 2);
  const inks: Record<Icon, string> = { bang: PALETTE.pink, note: PALETTE.cyan, dots: PALETTE.paper, heart: "#ff6bb5", angry: PALETTE.tomato, tick: "#35e8a6", ask: PALETTE.sun, hello: PALETTE.sun };
  ICONS.forEach((icon, i) => {
    c.save();
    c.translate((i % 4) * CELL + CELL / 2, Math.floor(i / 4) * CELL + CELL / 2);
    const ink = inks[icon];
    // a chamfered plate with a tail that points at whoever feels this
    c.beginPath();
    for (const [x, y] of [
      [-34, -50],
      [50, -50],
      [50, 20],
      [36, 34],
      [12, 34],
      [0, 52],
      [-12, 34],
      [-50, 34],
      [-50, -34],
    ])
      c.lineTo(x, y);
    c.closePath();
    c.lineJoin = "round";
    c.fillStyle = PALETTE.ink;
    c.fill();
    c.strokeStyle = ink;
    c.lineWidth = 6;
    c.stroke();
    c.translate(0, -8);
    c.fillStyle = c.strokeStyle = ink;
    c.lineCap = "round";
    c.lineWidth = 9;
    c.beginPath();
    if (icon === "bang") {
      c.moveTo(-8, -28);
      c.lineTo(8, -28);
      c.lineTo(4, 8);
      c.lineTo(-4, 8);
      c.fill();
      c.beginPath();
      c.arc(0, 21, 6.5, 0, 7);
      c.fill();
    } else if (icon === "note") {
      c.moveTo(-12, 18);
      c.lineTo(-12, -22);
      c.lineTo(18, -28);
      c.lineTo(18, 10);
      c.stroke();
      c.beginPath();
      c.ellipse(-19, 18, 10, 8, -0.3, 0, 7);
      c.ellipse(11, 11, 10, 8, -0.3, 0, 7);
      c.fill();
    } else if (icon === "dots") {
      for (const x of [-22, 0, 22]) {
        c.moveTo(x + 7, 0);
        c.arc(x, 0, 7, 0, 7);
      }
      c.fill();
    } else if (icon === "heart") {
      c.moveTo(0, 24);
      c.bezierCurveTo(-46, -8, -20, -40, 0, -16);
      c.bezierCurveTo(20, -40, 46, -8, 0, 24);
      c.fill();
    } else if (icon === "angry") {
      // a scowl
      c.lineWidth = 11;
      c.moveTo(-30, -22);
      c.lineTo(-7, -8);
      c.moveTo(30, -22);
      c.lineTo(7, -8);
      c.stroke();
      c.lineWidth = 8;
      c.beginPath();
      c.moveTo(-22, 20);
      c.lineTo(-11, 10);
      c.lineTo(0, 20);
      c.lineTo(11, 10);
      c.lineTo(22, 20);
      c.stroke();
    } else if (icon === "tick") {
      c.lineWidth = 12;
      c.moveTo(-22, 0);
      c.lineTo(-6, 16);
      c.lineTo(23, -18);
      c.stroke();
    } else if (icon === "ask") {
      c.arc(0, -13, 14, Math.PI, Math.PI * 2.4);
      c.lineTo(0, 9);
      c.stroke();
      c.beginPath();
      c.arc(0, 24, 6, 0, 7);
      c.fill();
    } else {
      // an open hand
      c.lineWidth = 8;
      for (const [x, y, tx, ty] of [
        [-12, 4, -20, -18],
        [-4, 0, -6, -27],
        [5, 0, 8, -26],
        [13, 4, 20, -18],
        [-12, 12, -26, 4],
      ]) {
        c.moveTo(x, y);
        c.lineTo(tx, ty);
      }
      c.stroke();
      c.beginPath();
      c.ellipse(0, 11, 16, 14, 0, 0, 7);
      c.fill();
    }
    c.restore();
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 2;
  return texture;
}

export function createIcons(g: Game): Icons {
  const texture = sheet();
  const geometry = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  geometry.index = quad.index;
  geometry.setAttribute("position", quad.attributes.position);
  geometry.setAttribute("uv", quad.attributes.uv);
  const place = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const what = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2), 2).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("place", place);
  geometry.setAttribute("what", what);
  geometry.instanceCount = 0;
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { sheet: { value: null } }]),
    vertexShader: `attribute vec4 place;
      attribute vec2 what;
      varying vec2 vUv;
      varying float vAlpha;
      #include <fog_pars_vertex>
      void main() {
        vUv = ( vec2( mod( what.x, 4.0 ), 1.0 - floor( what.x / 4.0 ) ) + uv ) / vec2( 4.0, 2.0 );
        vAlpha = what.y;
        vec4 mvPosition = viewMatrix * vec4( place.xyz, 1.0 );
        mvPosition.xy += ( position.xy + vec2( 0.0, 0.5 ) ) * place.w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform sampler2D sheet;
      varying vec2 vUv;
      varying float vAlpha;
      #include <fog_pars_fragment>
      void main() {
        gl_FragColor = texture2D( sheet, vUv );
        gl_FragColor.a *= vAlpha;
        if ( gl_FragColor.a < 0.02 ) discard;
        gl_FragColor.rgb *= 1.15;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  material.uniforms.sheet.value = texture;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "ped icons";
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  mesh.visible = false;
  g.scene.add(mesh);
  let n = 0;
  return {
    begin() {
      n = 0;
    },
    put(x, y, z, b) {
      if (n >= MAX) return;
      // it pops up past its size, settles, and sinks away at the end
      const k = Math.min(1, b.t / 0.22);
      const pop = k < 1 ? k * (2.4 - 1.4 * k) : 1;
      const end = Math.min(1, (b.life - b.t) / 0.18);
      place.setXYZW(n, x, y + Math.sin(b.t * 5) * 0.03, z, 0.56 * pop * (0.4 + 0.6 * end));
      what.setXY(n, b.icon, Math.max(0, end));
      n++;
    },
    end() {
      mesh.visible = n > 0;
      geometry.instanceCount = n;
      if (!n) return;
      place.needsUpdate = true;
      what.needsUpdate = true;
    },
    dispose() {
      g.scene.remove(mesh);
      geometry.dispose();
      quad.dispose();
      material.dispose();
      texture.dispose();
    },
  };
}
