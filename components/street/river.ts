import * as THREE from "three";

/** Water level, the edge of the quay, and how high up the town is still reflected. */
export const WATER = -1;
export const BANK = 11;
const TOP = 17;
const LIVE = 76; // metres of street covered by the moving reflections

const target = (w: number, h: number) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 0 });

const vertexShader = `varying vec3 w;
void main(){vec4 p=modelMatrix*vec4(position,1.);w=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}`;

const fragmentShader = `varying vec3 w;
uniform sampler2D day,dark,live;
uniform vec3 top,mid,low,deep,shade,warm;
uniform vec4 span; // street start, street length, middle of the live strip, depth of the things in it
uniform vec4 boat[3];
uniform vec3 hull[3];
uniform float night,lamps,time;
float h(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*4375.85);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
return mix(mix(h(i),h(i+vec2(1.,0.)),f.x),mix(h(i+vec2(0.,1.)),h(i+1.),f.x),f.y);}
vec3 film(vec3 c){
#ifdef TONE_MAPPING
c=toneMapping(c);
#endif
return c;}
void main(){
vec3 v=w-cameraPosition;float far=length(v);v/=far;
vec2 p=w.xz;
float a=n(p*vec2(.42,1.5)+vec2(time*.35,time*.5)),b=n(p*vec2(.95,3.4)-vec2(time*.5,-time*.3)),calm=1./(1.+far*.012);
vec2 rip=(vec2(a,b)-.5)*vec2(.05,.075)*calm+(b-.5)*vec2(.05,.03)*calm;
vec3 r=reflect(v,normalize(vec3(rip.x,1.,rip.y)));
r.y=max(r.y,.02);r.z=min(r.z,-.08);
vec3 c=mix(low,mid,smoothstep(.02,.3,r.y));c=mix(c,top,smoothstep(.25,.75,r.y));
// The street: follow the reflected ray back to the shop fronts and look up what stands there.
float k=w.z/-r.z;vec2 q=vec2(w.x+r.x*k,${WATER.toFixed(1)}+r.y*k);
vec2 uv=vec2((q.x-span.x)/span.y,q.y/${TOP.toFixed(1)});
vec4 t=mix(texture2D(day,uv)*vec4(warm,1.),texture2D(dark,uv),night);
c=mix(c,film(t.rgb),t.a*step(0.,uv.y)*step(uv.y,.995));
// The scooter, its parcels and the name move, so they come from a strip drawn every frame.
k=(w.z-span.w)/-r.z;q=vec2(w.x+r.x*k,${WATER.toFixed(1)}+r.y*k);
uv=vec2((q.x-span.z)/${LIVE.toFixed(1)}+.5,q.y/${TOP.toFixed(1)});
t=texture2D(live,uv);
c=mix(c,film(t.rgb/max(t.a,.001)),t.a*step(0.,uv.y)*step(uv.y,.99)*step(0.,uv.x)*step(uv.x,1.));
// The quay wall, then the boats.
float wall=${WATER.toFixed(1)}+r.y*(w.z-${BANK.toFixed(1)})/-r.z;
c=mix(mix(shade,deep,.55+.3*b),c,smoothstep(-.55,.05,wall));
for(int i=0;i<3;i++){float d=w.z-boat[i].y;
float e=(1.-smoothstep(boat[i].z*.86,boat[i].z,abs(w.x-boat[i].x+rip.x*18.)+d*.25))*step(0.,d)*(1.-smoothstep(boat[i].w*.6,boat[i].w,d+rip.y*14.));
c=mix(c,hull[i],e*.8);}
float edge=pow(1.-max(-v.y,0.),2.6);
c=mix(deep,c,clamp(.34+edge*.78,0.,1.));
// Quay lights leave long streaks at night; small crests catch the sky by day.
float s=abs(mod(w.x+rip.x*26.,6.8)-3.4);
c+=vec3(1.,.72,.34)*lamps*exp(-s*5.)*exp(-(w.z-${BANK.toFixed(1)})*.24)*(.45+b*.6);
c+=mix(vec3(1.),low,.3)*smoothstep(.7,.86,a*.55+b*.5)*calm*mix(.3,.1,night);
c=mix(c,vec3(1.),(1.-smoothstep(.05,.2,w.z-${BANK.toFixed(1)}+(a-.5)*.2))*mix(.6,.16,night));
gl_FragColor=vec4(c,1.);
#include <colorspace_fragment>
}`;

type Sky = { top: { value: THREE.Color }; mid: { value: THREE.Color }; low: { value: THREE.Color } };

/**
 * The river in front of the street. Mirroring the whole town every frame would be slow, so the town is photographed once by day and
 * once by night while loading, and only the few things that move are drawn again each frame, small.
 */
export function buildRiver(renderer: THREE.WebGLRenderer, scene: THREE.Scene, sky: Sky, x0: number, x1: number, small: boolean) {
  const W = Math.min(small ? 2048 : 4096, renderer.capabilities.maxTextureSize),
    H = small ? 128 : 256;
  const day = target(W, H),
    dark = target(W, H),
    live = target(small ? 512 : 1024, small ? 128 : 256);
  const u = {
    day: { value: day.texture },
    dark: { value: dark.texture },
    live: { value: live.texture },
    top: sky.top,
    mid: sky.mid,
    low: sky.low,
    deep: { value: new THREE.Color() },
    shade: { value: new THREE.Color() },
    warm: { value: new THREE.Color("#fff") },
    span: { value: new THREE.Vector4(x0, x1 - x0, 0, 7) },
    boat: { value: [0, 1, 2].map(() => new THREE.Vector4(-999, 0, 1, 1)) },
    hull: { value: [0, 1, 2].map(() => new THREE.Color()) },
    night: { value: 0 },
    lamps: { value: 0 },
    time: { value: 0 },
  };
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(x1 - x0 + 300, 90),
    new THREE.ShaderMaterial({ uniforms: u, vertexShader, fragmentShader }),
  );
  m.rotation.x = -Math.PI / 2;
  m.position.set((x0 + x1) / 2, WATER, BANK + 45);
  m.frustumCulled = false;

  const lens = new THREE.OrthographicCamera(-1, 1, TOP, 0, 0, 44);
  const clear = new THREE.Color();
  function shoot(to: THREE.WebGLRenderTarget, x: number, half: number, z: number) {
    lens.left = -half;
    lens.right = half;
    lens.position.set(x, 0, z);
    lens.updateProjectionMatrix();
    renderer.getClearColor(clear);
    const alpha = renderer.getClearAlpha();
    renderer.setClearColor(0, 0);
    renderer.setRenderTarget(to);
    renderer.render(scene, lens);
    renderer.setRenderTarget(null);
    renderer.setClearColor(clear, alpha);
  }

  return {
    m,
    u,
    day,
    /** Photographs the street, one piece at a time. `light` sets the time of day around a point. */
    async photograph(light: (time: "day" | "dark", x: number) => void, rest: () => Promise<void>) {
      const n = 7,
        step = (x1 - x0) / n;
      for (const [name, to] of Object.entries({ day, dark }) as ["day" | "dark", THREE.WebGLRenderTarget][]) {
        to.scissorTest = true;
        for (let i = 0; i < n; i++) {
          const a = Math.round((i * W) / n),
            b = Math.round(((i + 1) * W) / n),
            x = x0 + (i + 0.5) * step;
          to.viewport.set(a, 0, b - a, H);
          to.scissor.set(a, 0, b - a, H);
          light(name, x);
          shoot(to, x, step / 2, 4.9);
          await rest();
        }
      }
    },
    /** Redraws the moving things (everything on layer 1) around `x`. */
    follow(x: number, depth: number) {
      u.span.value.z = x;
      u.span.value.w = depth;
      const shadows = renderer.shadowMap.autoUpdate;
      renderer.shadowMap.autoUpdate = false; // the shadows from the last frame will do
      lens.layers.set(1);
      shoot(live, x, LIVE / 2, 12);
      lens.layers.set(0);
      renderer.shadowMap.autoUpdate = shadows;
    },
    dispose() {
      for (const t of [day, dark, live]) t.dispose();
    },
  };
}
