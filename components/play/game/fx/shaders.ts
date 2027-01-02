/** The programs that draw the effects. Positions are worked out here from a particle's age: see pool.ts. */
import * as THREE from "three";

/** Shared by every material, by reference: set once a frame. */
export interface Shared {
  uTime: THREE.IUniform<number>;
  uAtlas: THREE.IUniform<THREE.Texture>;
  /** light that reaches a white surface: from the sun or moon, from above, from below */
  uSun: THREE.IUniform<THREE.Color>;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uSky: THREE.IUniform<THREE.Color>;
  uGround: THREE.IUniform<THREE.Color>;
  /** the last explosion: where, and its light; w is how far that light reaches */
  uBlast: THREE.IUniform<THREE.Vector4>;
  uBlastColor: THREE.IUniform<THREE.Color>;
  uFogColor: THREE.IUniform<THREE.Color>;
  uFog: THREE.IUniform<THREE.Vector2>;
  uWind: THREE.IUniform<THREE.Vector2>;
  [key: string]: THREE.IUniform;
}

/** Where a thing is at age t: thrown, slowed by the air, pulled down, and (when bounce is above 0) bounced off the floor. */
const PATH = /* glsl */ `
vec3 path(float t, vec3 p, vec3 v, float g, float drag, float floorY, float bounce) {
  float k = max(drag, 0.1);
  float e = (1.0 - exp(-k * t)) / k;
  vec3 o;
  o.xz = p.xz + v.xz * e;
  if (bounce > 0.0) {
    float hit = sqrt(v.y * v.y + 2.0 * g * max(p.y - floorY, 0.0));
    float th = (v.y + hit) / g;
    if (t < th) o.y = p.y + v.y * t - 0.5 * g * t * t;
    else {
      float u = t - th;
      float up = hit * bounce;
      float second = 2.0 * up / g;
      if (u < second) o.y = floorY + up * u - 0.5 * g * u * u;
      else {
        float w = min(u - second, 2.0 * up * bounce / g);
        o.y = floorY + up * bounce * w - 0.5 * g * w * w;
      }
    }
  } else o.y = max(floorY, p.y + v.y * e + g / k * (e - t));
  return o;
}`;

const FOG = /* glsl */ `
uniform vec3 uFogColor;
uniform vec2 uFog;
varying float vDepth;
float fogAmount() { return smoothstep(uFog.x, uFog.y, vDepth); }`;

const SPRITE_VERTEX = /* glsl */ `
attribute vec4 aPos;
attribute vec4 aVel;
attribute vec4 aSize;
attribute vec4 aCol;
attribute vec4 aMove;
attribute vec4 aLook;
uniform float uTime;
uniform vec2 uWind;
uniform vec4 uBlast;
uniform vec3 uBlastColor;
varying vec2 vUv;
varying vec4 vCol;
varying float vAge;
varying float vHeat;
varying float vDepth;
varying vec2 vTurn;
varying vec2 vSoft;
varying vec3 vBlast;
${PATH}
void main() {
  float t = uTime - aPos.w;
  float age = t / aVel.w;
  vec2 corner = position.xy;
  float cell = aLook.x;
  vUv = (vec2(mod(cell, 4.0), floor(cell / 4.0)) + 0.5 + corner * 0.488) * 0.25;
  vAge = age;
  vCol = aCol;
  vHeat = aLook.z;
  vTurn = vec2(1.0, 0.0);
  vBlast = vec3(0.0);
  vSoft = vec2(1.0, 1.0);
  vDepth = 0.0;
  if (t < 0.0 || age >= 1.0) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    return;
  }
  float grow = 1.0 - (1.0 - age) * (1.0 - age);
  float size = mix(aSize.x, aSize.y, grow);
  float tail = aMove.w;
  float floorY = aMove.z;
  vec3 world;
  if (tail != 0.0) {
    // a line of light or a drop: a ribbon from where it is to where it was, turned to the eye
    vec3 head;
    vec3 back;
    if (tail < 0.0) {
      vec3 move = vec3(aMove.x, 0.0, aMove.y) * t;
      head = aPos.xyz + move;
      back = head + aVel.xyz;
      vCol.a *= 1.0 - age * age * age;
    } else {
      float bounce = max(aLook.w, 0.0);
      head = path(t, aPos.xyz, aVel.xyz, aMove.x, aMove.y, floorY, bounce);
      back = path(max(0.0, t - tail), aPos.xyz, aVel.xyz, aMove.x, aMove.y, floorY, bounce);
      vCol.a *= pow(1.0 - age, 0.7);
    }
    vec3 axis = head - back;
    float len = length(axis);
    vec3 mid = (head + back) * 0.5;
    vec3 eye = cameraPosition - mid;
    float far = length(eye);
    // never thinner than a pixel or so, or it breaks up into dots
    size = max(size, far * 0.0024);
    if (len < 0.001) axis = vec3(0.0, 1.0, 0.0);
    else axis /= len;
    vec3 side = cross(axis, eye / max(far, 0.001));
    float sl = length(side);
    side = sl < 0.02 ? vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]) : side / sl;
    world = mid + axis * corner.y * (len * 0.5 + (tail < 0.0 ? 0.0 : size * 0.6)) + side * corner.x * size;
  } else {
    vec3 c = path(t, aPos.xyz, aVel.xyz, aMove.x, aMove.y, floorY, 0.0);
    // what rises is carried off by the wind
    c.xz += uWind * t * min(1.0, t * 0.4) * step(aMove.x, -0.001);
    float a = aSize.z + aSize.w * (1.0 - exp(-2.0 * t)) * 0.5;
    vTurn = vec2(cos(a), sin(a));
    vec2 r = vec2(corner.x * vTurn.x - corner.y * vTurn.y, corner.x * vTurn.y + corner.y * vTurn.x) * size;
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    world = c + right * r.x + up * r.y;
    vSoft = vec2(world.y - floorY + size * 0.06, size * 0.42);
    vec3 to = uBlast.xyz - c;
    vBlast = uBlastColor / (1.0 + dot(to, to) / (uBlast.w * uBlast.w) * 4.0);
  }
  vCol.a *= smoothstep(0.0, max(aLook.y, 0.0001), age);
  if (aLook.w < 0.0) vCol.a *= 0.35 + 0.65 * step(0.45, fract(sin(floor(t * 22.0) * 12.9 + aPos.w * 311.0 + aVel.x * 17.0) * 437.5));
  vec4 view = viewMatrix * vec4(world, 1.0);
  vDepth = -view.z;
  NEAR
  gl_Position = projectionMatrix * view;
}`;

const PUFF_FRAGMENT = /* glsl */ `
uniform sampler2D uAtlas;
uniform vec3 uSun;
uniform vec3 uSunDir;
uniform vec3 uSky;
uniform vec3 uGround;
varying vec2 vUv;
varying vec4 vCol;
varying float vAge;
varying float vHeat;
varying vec2 vTurn;
varying vec2 vSoft;
varying vec3 vBlast;
${FOG}
void main() {
  vec4 tex = texture2D(uAtlas, vUv);
  // it comes apart from its thin places inwards, rather than fading like a slide
  float wear = vAge * vAge * 0.78;
  // fire has crisp lobes, smoke has soft ones
  float thick = smoothstep(wear, wear + mix(0.85, 0.42, min(1.0, vHeat * 1.5)), tex.a * (0.72 + 0.28 * tex.b));
  float a = thick * vCol.a * (1.0 - vAge * vAge) * smoothstep(0.0, vSoft.y, vSoft.x);
  if (a < 0.004) discard;
  vec2 s = tex.xy * 2.0 - 1.0;
  vec3 n = vec3(s.x * vTurn.x - s.y * vTurn.y, s.x * vTurn.y + s.y * vTurn.x, 0.0);
  n.z = sqrt(max(0.05, 1.0 - dot(n.xy, n.xy)));
  vec3 up = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
  vec3 sun = (viewMatrix * vec4(uSunDir, 0.0)).xyz;
  float lit = clamp(dot(n, sun) * 0.72 + 0.28, 0.0, 1.0);
  vec3 col = vCol.rgb * (uSun * lit + mix(uGround, uSky, dot(n, up) * 0.5 + 0.5) + vBlast * (0.45 + 0.55 * n.z));
  if (vHeat > 0.0) {
    // fire: white-yellow inside, orange, then red at the thin edges, and it cools into its own smoke
    float hot = clamp(vHeat * (1.2 - vAge * (2.1 + 3.0 * (1.0 - min(vHeat, 1.0)))) * (0.35 + tex.a * 0.9) + (tex.b - 0.55) * 0.75 * vHeat, 0.0, 1.0);
    vec3 fire = mix(vec3(0.5, 0.03, 0.008), vec3(3.4, 0.72, 0.06), smoothstep(0.05, 0.42, hot));
    fire = mix(fire, vec3(5.2, 2.0, 0.24), smoothstep(0.42, 0.8, hot));
    fire = mix(fire, vec3(6.6, 4.4, 1.5), smoothstep(0.8, 1.0, hot));
    col = mix(col, fire, smoothstep(0.02, 0.2, hot));
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb = mix(gl_FragColor.rgb, uFogColor, fogAmount());
  gl_FragColor = vec4(gl_FragColor.rgb * a, a);
}`;

const LIGHT_FRAGMENT = /* glsl */ `
uniform sampler2D uAtlas;
varying vec2 vUv;
varying vec4 vCol;
varying float vAge;
varying float vHeat;
varying vec2 vSoft;
${FOG}
void main() {
  vec4 tex = texture2D(uAtlas, vUv);
  float a = tex.a * vCol.a * (1.0 - vAge * vAge) * smoothstep(0.0, vSoft.y, vSoft.x);
  if (a < 0.002) discard;
  vec3 col = vCol.rgb;
  float peak = max(col.r, max(col.g, col.b));
  // metal cools as it flies: from near white through its own colour to a dull red
  col = mix(col, vec3(1.25, 1.0, 0.62) * peak, vHeat * (1.0 - smoothstep(0.0, 0.45, vAge)));
  col *= mix(vec3(1.0), vec3(1.0, 1.0 - vAge * 0.75, 1.0 - vAge * 0.9), vHeat);
  col = mix(col, vec3(peak * 1.1), tex.r * tex.r * 0.8 * smoothstep(1.4, 3.2, peak));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // light carries further through the haze than things do
  gl_FragColor = vec4(gl_FragColor.rgb * min(a, 1.0) * (1.0 - 0.6 * fogAmount()), 0.0);
}`;

const CHIP_VERTEX = /* glsl */ `
attribute vec4 aPos;
attribute vec4 aVel;
attribute vec4 aSize;
attribute vec4 aCol;
attribute vec4 aMove;
attribute vec4 aLook;
uniform float uTime;
varying vec3 vNormalW;
varying vec3 vColor;
varying float vGlow;
varying float vDepth;
${PATH}
vec3 turnBy(vec3 v, vec3 k, float a) {
  float c = cos(a);
  float s = sin(a);
  return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c);
}
void main() {
  float t = uTime - aPos.w;
  float age = t / aVel.w;
  vNormalW = normal;
  vColor = aCol.rgb;
  vGlow = 0.0;
  vDepth = 0.0;
  if (t < 0.0 || age >= 1.0) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    return;
  }
  float paper = step(aMove.w, 0.0);
  float half_ = max(aSize.x, aSize.y) * 0.3;
  vec3 c = path(t, aPos.xyz, aVel.xyz, aMove.x, aMove.y, aMove.z + half_ * (1.0 - paper), aMove.w);
  // paper sways as it falls
  c.xz += paper * vec2(sin(t * 5.0 + aLook.w), cos(t * 4.3 + aLook.w)) * 0.16 * min(t, 1.0);
  // what lies on the ground stops turning
  float spun = paper > 0.5 ? t : (1.0 - exp(-1.6 * t)) / 1.6;
  float a = aLook.w + aSize.w * spun;
  vec3 k = normalize(aLook.xyz);
  vec3 p = turnBy(position * aSize.xyz * (1.0 - smoothstep(0.78, 1.0, age)), k, a);
  vNormalW = turnBy(normal, k, a);
  // above 0: how hot it still is. Below: how much of its own colour it keeps in the dark
  vGlow = aCol.a > 0.0 ? aCol.a * max(0.0, 1.0 - t * 1.1) : aCol.a;
  vec4 view = viewMatrix * vec4(c + p, 1.0);
  vDepth = -view.z;
  gl_Position = projectionMatrix * view;
}`;
const CHIP_FRAGMENT = /* glsl */ `
uniform vec3 uSun;
uniform vec3 uSunDir;
uniform vec3 uSky;
uniform vec3 uGround;
varying vec3 vNormalW;
varying vec3 vColor;
varying float vGlow;
${FOG}
void main() {
  vec3 n = normalize(vNormalW);
  vec3 col = vColor * (uSun * max(0.0, dot(n, uSunDir)) + mix(uGround, uSky, n.y * 0.5 + 0.5));
  if (vGlow < 0.0) col += vColor * -vGlow * (0.55 + 0.45 * abs(n.y));
  else col += mix(vec3(0.5, 0.04, 0.0), vec3(3.0, 0.7, 0.08), vGlow) * vGlow * vGlow * 0.7;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb = mix(gl_FragColor.rgb, uFogColor, fogAmount());
}`;

const DISC_VERTEX = /* glsl */ `
attribute vec4 aPos;
attribute vec4 aShape;
attribute vec4 aCol;
uniform float uTime;
varying vec2 vAt;
varying vec4 vCol;
varying float vAge;
varying float vKind;
varying float vSeed;
varying float vDepth;
void main() {
  float age = (uTime - aPos.w) / aShape.z;
  vAt = position.xy;
  vCol = aCol;
  vAge = age;
  vKind = aShape.w;
  vSeed = fract(aPos.x * 0.37 + aPos.z * 0.71);
  vDepth = 0.0;
  if (age < 0.0 || age >= 1.0) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    return;
  }
  float r = mix(aShape.x, aShape.y, 1.0 - pow(1.0 - age, 2.6));
  vec4 view = viewMatrix * vec4(aPos.x + position.x * r, aPos.y, aPos.z - position.y * r, 1.0);
  vDepth = -view.z;
  gl_Position = projectionMatrix * view;
}`;
/** Kinds: 0 a ring of light, 1 a pool of light, 2 a scorch, 3 rings of foam on water. */
const DISC_FRAGMENT = /* glsl */ `
uniform sampler2D uAtlas;
uniform vec3 uSun;
uniform vec3 uSunDir;
uniform vec3 uSky;
varying vec2 vAt;
varying vec4 vCol;
varying float vAge;
varying float vKind;
varying float vSeed;
${FOG}
void main() {
  float r = length(vAt);
  if (r > 1.0) discard;
  float spin = vSeed * 6.283;
  vec2 q = vec2(vAt.x * cos(spin) - vAt.y * sin(spin), vAt.x * sin(spin) + vAt.y * cos(spin));
  float rough = texture2D(uAtlas, (q * 0.3 + 0.5) * 0.25 + vec2(0.25 * floor(vSeed * 3.99), 0.0)).b;
  vec3 col = vCol.rgb;
  float a;
  float solid = 0.0;
  if (vKind < 0.5) {
    float w = mix(0.22, 0.05, sqrt(vAge));
    a = smoothstep(w, 0.0, abs(r - 0.86 + w * 0.3)) * (1.0 - vAge) * (0.6 + 0.4 * rough) + smoothstep(0.9, 0.0, r) * 0.15 * (1.0 - vAge) * (1.0 - vAge);
  } else if (vKind < 1.5) {
    a = exp(-r * r * 4.0) * smoothstep(1.0, 0.7, r) * (1.0 - vAge) * (1.0 - vAge);
  } else if (vKind < 2.5) {
    a = smoothstep(0.98, 0.1, r + (rough - 0.5) * 0.55) * (1.0 - smoothstep(0.6, 1.0, vAge));
    col *= uSky + uSun * max(uSunDir.y, 0.0);
    solid = 1.0;
  } else {
    float w = 0.035 + 0.05 * vAge;
    float rings = smoothstep(w, 0.0, abs(r - 0.88)) + 0.6 * smoothstep(w, 0.0, abs(r - 0.6)) + 0.35 * smoothstep(w, 0.0, abs(r - 0.36));
    a = (rings * (0.15 + rough * 1.1) + smoothstep(0.8, 0.0, r) * smoothstep(0.2, 1.0, rough) * max(0.0, 0.9 - vAge * 1.6)) * (1.0 - vAge);
    col *= uSky + uSun * (0.35 + 0.65 * max(uSunDir.y, 0.0));
    solid = 1.0;
  }
  a = clamp(a * vCol.a, 0.0, 1.0);
  if (a < 0.003) discard;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb = mix(gl_FragColor.rgb, uFogColor * solid, fogAmount());
  gl_FragColor = vec4(gl_FragColor.rgb * a, a * solid);
}`;

const SKID_VERTEX = /* glsl */ `
attribute vec4 aFrom;
attribute vec4 aTo;
attribute vec4 aInfo;
attribute vec4 aEnds;
uniform float uTime;
varying vec2 vAt;
varying float vDark;
varying float vRun;
varying float vDepth;
void main() {
  float age = uTime - aInfo.z;
  // x -1 is the left edge, 1 the right; y -1 the start, 1 the end
  vec4 e = position.y < 0.0 ? aFrom : aTo;
  vec2 at = position.x < 0.0 ? e.xy : e.zw;
  float y = position.y < 0.0 ? aInfo.x : aInfo.y;
  vDark = (position.y < 0.0 ? aEnds.x : aEnds.y) * aInfo.w * (1.0 - smoothstep(13.0, 20.0, age));
  vAt = position.xy;
  vRun = aEnds.z + (position.y < 0.0 ? 0.0 : aEnds.w);
  vec4 view = viewMatrix * vec4(at.x, y + 0.02, at.y, 1.0);
  vDepth = -view.z;
  gl_Position = vDark <= 0.0 && age > 1.0 ? vec4(0.0, 0.0, 2.0, 1.0) : projectionMatrix * view;
}`;
const SKID_FRAGMENT = /* glsl */ `
uniform sampler2D uAtlas;
varying vec2 vAt;
varying float vDark;
varying float vRun;
${FOG}
void main() {
  float x = abs(vAt.x);
  float edge = smoothstep(1.0, 0.72, x);
  // the shoulders of a tyre press harder than its middle
  float press = 0.62 + 0.38 * smoothstep(0.1, 0.75, x);
  float grain = texture2D(uAtlas, vec2(0.125 + vAt.x * 0.03, 0.125 + 0.08 * sin(vRun * 0.9))).b;
  float a = edge * press * vDark * (0.72 + 0.4 * grain) * (1.0 - fogAmount());
  if (a < 0.004) discard;
  gl_FragColor = vec4(vec3(0.006, 0.006, 0.009) * a, a);
}`;

/** What is drawn is already multiplied by its own alpha, so one material can lay down both smoke and light. */
const LAID: Partial<THREE.ShaderMaterialParameters> = {
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.OneFactor,
  blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
};
const ON_ROAD: Partial<THREE.ShaderMaterialParameters> = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };

export function makeMaterials(uniforms: Shared) {
  const make = (name: string, vertexShader: string, fragmentShader: string, more: Partial<THREE.ShaderMaterialParameters>) => {
    const m = new THREE.ShaderMaterial({ name, vertexShader, fragmentShader, ...more });
    // the same objects in every material, so that one write reaches them all
    m.uniforms = uniforms;
    return m;
  };
  return {
    // a puff right in front of the lens thins out, so that driving through smoke never blinds
    puffs: make("fx-puffs", SPRITE_VERTEX.replace("NEAR", "vCol.a *= smoothstep(0.5, 1.2 + size * 1.1, vDepth);"), PUFF_FRAGMENT, LAID),
    lights: make("fx-lights", SPRITE_VERTEX.replace("NEAR", "vCol.a *= smoothstep(0.3, 1.2, vDepth);"), LIGHT_FRAGMENT, LAID),
    chips: make("fx-chips", CHIP_VERTEX, CHIP_FRAGMENT, {}),
    discs: make("fx-discs", DISC_VERTEX, DISC_FRAGMENT, { ...LAID, ...ON_ROAD }),
    skids: make("fx-skids", SKID_VERTEX, SKID_FRAGMENT, { ...LAID, ...ON_ROAD }),
  };
}
