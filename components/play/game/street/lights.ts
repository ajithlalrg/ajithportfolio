/**
 * Light and water that the lit material cannot do: the pools of light under the lamps, drawn as soft discs added to the
 * ground, and the jets of the fountains and of broken hydrants, whose drops are moved by the graphics chip alone.
 */
import * as THREE from "three";
import type { Item } from "./field";

const MOST_POOLS = 360;

export interface Pools {
  readonly mesh: THREE.Mesh;
  fill(items: readonly Item[]): void;
  update(night: number, wet: number): void;
  dispose(): void;
}

export function createPools(): Pools {
  const quad = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute("position", quad.getAttribute("position"));
  const place = new THREE.InstancedBufferAttribute(new Float32Array(MOST_POOLS * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
  const tone = new THREE.InstancedBufferAttribute(new Float32Array(MOST_POOLS * 3), 3).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
  geo.setAttribute("iPlace", place);
  geo.setAttribute("iTone", tone);
  geo.instanceCount = 0;
  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uPower: { value: 0 } }]),
    vertexShader: /* glsl */ `
      attribute vec4 iPlace;
      attribute vec3 iTone;
      varying vec2 vAt;
      varying vec3 vTone;
      #include <fog_pars_vertex>
      void main() {
        vAt = position.xz;
        vTone = iTone;
        vec4 mvPosition = viewMatrix * vec4(iPlace.x + position.x * iPlace.w, iPlace.y + 0.045, iPlace.z + position.z * iPlace.w, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform float uPower;
      varying vec2 vAt;
      varying vec3 vTone;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        float r = length(vAt);
        float edge = clamp(1.0 - r, 0.0, 1.0);
        // bright under the lamp, a long soft skirt round it
        float light = edge * edge * (0.45 + 0.55 * edge * edge);
        gl_FragColor = vec4(vTone * light * uPower, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #ifdef USE_FOG
          // what is added must fade with distance, not take the colour of the fog
          #ifdef FOG_EXP2
            gl_FragColor.rgb *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
          #else
            gl_FragColor.rgb *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
          #endif
        #endif
      }`,
    fog: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -6,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = "street pools";
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 1;
  mesh.visible = false;
  const color = new THREE.Color();
  return {
    mesh,
    fill(items) {
      const n = Math.min(items.length, MOST_POOLS);
      for (let i = 0; i < n; i++) {
        const it = items[i];
        const pool = it.kind.spec.pool;
        if (!pool) continue;
        place.setXYZW(i, it.x + Math.sin(it.heading) * pool.z, it.matrix[13], it.z + Math.cos(it.heading) * pool.z, pool.r);
        color.set(pool.color).multiplyScalar(pool.power);
        tone.setXYZ(i, color.r, color.g, color.b);
      }
      geo.instanceCount = n;
      for (const a of [place, tone]) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, n * a.itemSize);
        a.needsUpdate = true;
      }
    },
    update(night, wet) {
      // a soaked street throws more of it back
      material.uniforms.uPower.value = night * (1 + 0.35 * wet);
      mesh.visible = night > 0.02 && geo.instanceCount > 0;
    },
    dispose() {
      geo.dispose();
      quad.dispose();
      material.dispose();
    },
  };
}

/* ----------------------------------------------------------------------- water */

const JETS = 10;
const DROPS = 150;

export interface Jets {
  readonly mesh: THREE.Mesh;
  /** Sets one of the jets going (height in metres), or stops it with 0. spread is how far it leans outwards. */
  set(i: number, x: number, y: number, z: number, height: number, spread: number, lit: number): void;
  readonly count: number;
  update(time: number, night: number): void;
  dispose(): void;
}

export function createJets(): Jets {
  const quad = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute("position", quad.getAttribute("position"));
  const seeds = new Float32Array(JETS * DROPS * 4);
  for (let j = 0; j < JETS; j++) {
    for (let i = 0; i < DROPS; i++) {
      const o = (j * DROPS + i) * 4;
      const h = (k: number) => {
        const v = Math.sin((i + 1) * 12.9898 * k + k * 4.1) * 43758.5453;
        return v - Math.floor(v);
      };
      seeds[o] = h(1);
      seeds[o + 1] = h(2) * Math.PI * 2;
      seeds[o + 2] = h(3);
      seeds[o + 3] = j;
    }
  }
  geo.setAttribute("iSeed", new THREE.InstancedBufferAttribute(seeds, 4));
  geo.instanceCount = JETS * DROPS;
  const at = Array.from({ length: JETS }, () => new THREE.Vector4());
  const how = Array.from({ length: JETS }, () => new THREE.Vector2());
  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uNight: { value: 0 }, uAt: { value: null }, uHow: { value: null } }]),
    vertexShader: /* glsl */ `
      attribute vec4 iSeed;
      uniform vec4 uAt[${JETS}];
      uniform vec2 uHow[${JETS}];
      uniform float uTime;
      uniform float uNight;
      varying vec2 vQuad;
      varying vec4 vInk;
      #include <fog_pars_vertex>
      void main() {
        vec4 at = uAt[int(iSeed.w + 0.5)];
        vec2 how = uHow[int(iSeed.w + 0.5)];
        vQuad = position.xy * 2.0;
        float high = at.w * (0.7 + 0.3 * iSeed.z);
        float up = sqrt(2.0 * 14.0 * max(high, 0.001));
        float life = 2.0 * up / 14.0 * 1.06;
        float t = fract(uTime / life + iSeed.x) * life;
        float out_ = how.x * (0.35 + 0.65 * iSeed.z);
        vec3 p = at.xyz + vec3(sin(iSeed.y) * out_ * t, up * t - 7.0 * t * t, cos(iSeed.y) * out_ * t);
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        // a drop is drawn long in the way it goes
        float speed = abs(up - 14.0 * t);
        float size = at.w > 0.0 ? 0.05 + 0.05 * iSeed.z + 0.06 * t : 0.0;
        mvPosition.xy += vec2(position.x * size, position.y * size * (1.0 + speed * 0.28));
        gl_Position = projectionMatrix * mvPosition;
        vec3 day = vec3(0.86, 0.95, 1.0);
        vec3 dark = mix(vec3(0.3, 0.42, 0.62), vec3(0.35, 1.5, 1.9), how.y);
        // the lights at the bottom reach only so far up
        dark = mix(dark, vec3(0.5, 0.45, 0.85), how.y * clamp((p.y - at.y) / max(at.w, 0.1), 0.0, 1.0) * 0.8);
        vInk = vec4(mix(day, dark, uNight), 0.62 * (1.0 - 0.5 * t / life));
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vQuad;
      varying vec4 vInk;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        float a = vInk.a * smoothstep(1.0, 0.25, length(vQuad));
        if (a < 0.01) discard;
        gl_FragColor = vec4(vInk.rgb, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    fog: true,
    transparent: true,
    depthWrite: false,
  });
  material.uniforms.uAt.value = at;
  material.uniforms.uHow.value = how;
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = "street water";
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 2;
  return {
    mesh,
    count: JETS,
    set(i, x, y, z, height, spread, lit) {
      at[i].set(x, y, z, height);
      how[i].set(spread, lit);
    },
    update(time, night) {
      material.uniforms.uTime.value = time;
      material.uniforms.uNight.value = night;
    },
    dispose() {
      geo.dispose();
      quad.dispose();
      material.dispose();
    },
  };
}
