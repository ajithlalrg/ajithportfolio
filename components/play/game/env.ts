/**
 * The sky, the light, the weather and the final picture.
 *
 * The clock turns the sun and the moon, and a table of key hours (env/look.ts) says what colour everything is.
 * The weather then pulls those colours towards grey, thickens the fog and the clouds, and brings the rain.
 * Everything else here carries the result to where it is used: the sky shader, the lights, the fog, the exposure,
 * the reflection map, and the rain.
 */
import * as THREE from "three";
import { createLights } from "./env/light";
import { moonAt, moonGate, newLook, nightAt, phaseAt, sampleLook, sunAt, wrapHour, type Phase } from "./env/look";
import { createPost, drawsDirect, toneMap } from "./env/post";
import { createRain } from "./env/rain";
import { createSky } from "./env/sky";
import type { EnvApi, ModuleFactory, Weather } from "./types";
import { clamp, clamp01, lerp, range, seeded, smooth } from "./util";

/** What a kind of weather does: each value is 0..1 but the wind, which is a speed. */
type Mix = { cover: number; overcast: number; rain: number; mist: number; dark: number; wind: number; cirrus: number };
const MIX_KEYS = ["cover", "overcast", "rain", "mist", "dark", "wind", "cirrus"] as const;
const WEATHER: Record<Weather, Mix> = {
  clear: { cover: 0.34, overcast: 0, rain: 0, mist: 0, dark: 0, wind: 1, cirrus: 0.8 },
  rain: { cover: 0.86, overcast: 0.75, rain: 0.7, mist: 0.3, dark: 0.22, wind: 2.2, cirrus: 0.2 },
  fog: { cover: 0.55, overcast: 0.6, rain: 0, mist: 1, dark: 0.08, wind: 0.5, cirrus: 0.3 },
  storm: { cover: 1, overcast: 1, rain: 1, mist: 0.42, dark: 0.5, wind: 4.5, cirrus: 0 },
};
/** The way the wind blows, as a unit vector on the ground: out of the west, a little from the north. */
const WIND_X = 0.92;
const WIND_Z = 0.39;
const MOON_LIGHT = new THREE.Color("#b6c8ff");
const MOON_POWER = 1.25;

const factory: ModuleFactory = (g) => {
  // its own stream of chance, so the weather of a visit does not depend on what else drew numbers
  const rng = seeded(77410);
  const sky = createSky();
  g.scene.add(sky.mesh);
  g.scene.background = null;
  const lights = createLights(g, sky);
  const fog = new THREE.Fog("#8090b0", 60, 600);
  g.scene.fog = fog;
  const rain = createRain(g, rng);
  rain.setBudget(g.quality.particles);

  const look = newLook();
  const sunPos = new THREE.Vector3();
  const moonPos = new THREE.Vector3();
  const lightDir = new THREE.Vector3();
  const fogColor = new THREE.Color();
  const rainColor = new THREE.Color();
  const tmp = new THREE.Color();
  const turn = new THREE.Matrix4();
  const STAR_AXIS = new THREE.Vector3(0.25, 0.55, -0.8).normalize();

  const now: Mix = { ...WEATHER.clear };
  const from: Mix = { ...WEATHER.clear };
  let to: Mix = WEATHER.clear;
  let weather: Weather = "clear";
  let fadeT = 1;
  let fadeLen = 1;
  // the first minutes are always fair: the opening light is the point
  let nextChange = range(rng, 240, 380);
  let wet = 0;
  let night = 0;
  let phase: Phase | null = null;
  let lastHour = -1;
  let skyTime = 0;
  let flashSky = 0;
  let strikeIn = 6;
  let flickerIn = -1;
  let thunderIn = -1;
  let thunderLoud = 1;
  let mirrorDirty = true;
  let mirrorHour = -99;
  let mirrorCover = -99;
  let mirrorAge = 0;

  /** Pulls a colour towards a cool grey, and darkens it: what cloud does to light. */
  const grey = (c: THREE.Color, overcast: number, dark: number) => {
    const l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    const k = overcast * 0.82;
    c.r += (l * 0.9 - c.r) * k;
    c.g += (l * 0.98 - c.g) * k;
    c.b += (l * 1.12 - c.b) * k;
    return c.multiplyScalar(1 - dark * 0.72);
  };

  /** Works out the light for the hour and the weather as they are now, and hands it to everything that shows it. */
  function refresh(jumped: boolean) {
    const hour = wrapHour(api.hour);
    sampleLook(hour, look);
    sunAt(hour, sunPos);
    moonAt(hour, moonPos);
    const ov = now.overcast;
    const dk = now.dark;
    const u = sky.u;

    // an overcast sky is one flat sheet: the top comes down to meet the middle
    look.zenith.lerp(look.mid, ov * 0.6);
    grey(look.zenith, ov, dk);
    grey(look.mid, ov, dk);
    grey(look.horizon, ov, dk);
    look.cloudLit.lerp(look.cloudDark, ov * 0.45);
    grey(look.cloudLit, ov * 0.8, dk);
    grey(look.cloudDark, ov * 0.6, dk * 0.8);
    grey(look.hemiSky, ov * 0.7, 0);
    const glowAmt = look.glowAmt * (1 - ov * 0.85);

    // the sun lights the scene while any of it shows; after that the moon takes over, and in between only the sky does
    const sunUp = smooth(clamp01((sunPos.y + 0.035) / 0.135));
    const useMoon = sunPos.y < -0.035;
    const moonUp = moonGate(hour) * smooth(clamp01(moonPos.y / 0.2));
    if (useMoon) {
      // lifted well above the real moon: low moonlight would leave every street in shadow
      lightDir.set(moonPos.x, Math.max(moonPos.y, 0) + 0.5, moonPos.z).normalize();
      lights.sun.color.copy(MOON_LIGHT);
      lights.sun.intensity = MOON_POWER * moonUp * (1 - ov * 0.65);
    } else {
      // never quite level: shadows a block long cost a lot and show little
      lightDir.copy(sunPos);
      if (lightDir.y < 0.16) lightDir.y = 0.16;
      lightDir.normalize();
      lights.sun.color.copy(look.sun);
      lights.sun.intensity = look.sunI * sunUp * (1 - ov * 0.8) * (1 - dk * 0.3);
    }
    lights.aim(lightDir, jumped);
    api.sunDir.copy(lightDir);

    lights.hemi.color.copy(look.hemiSky);
    lights.hemi.groundColor.copy(look.hemiGround);
    lights.hemi.intensity = look.hemiI * (1 - dk * 0.5) * (1 + flashSky * 1.6);

    // the fog is the colour of the sky's own horizon, so that the far city melts into it
    fogColor.copy(look.horizon).lerp(look.glow, 0.16 * glowAmt);
    // mist is lit from inside: it is as bright as the cloud above it, or the horizon would show as a dark line
    fogColor.lerp(tmp.copy(look.cloudLit).lerp(look.horizon, 0.3).multiplyScalar(0.8), now.mist * 0.7);
    fog.color.copy(fogColor);
    if (drawsDirect(g)) toneMap(fog.color, look.exposure);
    // fair weather ends where the world stops being drawn, so that nothing is seen to appear
    const clearFar = clamp(g.quality.drawDistance * 1.12, 300, 900);
    const mist = Math.pow(now.mist, 0.75);
    fog.far = lerp(clearFar, 190, mist);
    fog.near = lerp(clearFar * 0.22, 6, mist);

    u.uZenith.value.copy(look.zenith);
    u.uMid.value.copy(look.mid);
    u.uHorizon.value.copy(look.horizon);
    u.uGlow.value.copy(look.glow);
    u.uGlowAmt.value = glowAmt;
    u.uFog.value.copy(fogColor);
    u.uGround.value.copy(look.hemiGround).multiplyScalar(0.8);
    u.uSunDir.value.copy(sunPos);
    // a deep ball at the horizon, a white blaze overhead
    const high = smooth(clamp01((sunPos.y - 0.08) / 0.45));
    u.uSunDisc.value.copy(look.sun).multiplyScalar(lerp(7, 34, high) * (1 - ov) * (1 - ov));
    u.uMoonDir.value.copy(moonPos);
    const moonShows = hour >= 12 ? smooth(clamp01((hour - 18.7) / 0.8)) : 1 - smooth(clamp01((hour - 5.3) / 0.9));
    u.uMoon.value = moonShows * (1 - ov * 0.92);
    u.uCloudLit.value.copy(look.cloudLit);
    u.uCloudDark.value.copy(look.cloudDark);
    if (useMoon) u.uRim.value.copy(MOON_LIGHT).multiplyScalar(0.3 * moonUp * (1 - ov));
    else u.uRim.value.copy(look.sun).multiplyScalar(1.25 * sunUp * (1 - ov));
    u.uLightDir.value.copy(useMoon ? moonPos : sunPos);
    u.uCover.value = now.cover;
    u.uCirrus.value = now.cirrus;
    u.uHaze.value = Math.pow(now.mist, 0.8);
    u.uHazeFall.value = lerp(7, 1.5, now.mist);
    u.uFlash.value = flashSky;
    u.uStars.value = look.stars * (1 - ov);
    u.uTime.value = skyTime;
    // the stars wheel once a day
    u.uStarTurn.value.setFromMatrix4(turn.makeRotationAxis(STAR_AXIS, (hour / 24) * Math.PI * 2));

    g.renderer.toneMappingExposure = look.exposure;
    g.scene.environmentIntensity = 0.6;

    // rain shows by catching the light round it: a little brighter than the haze behind, and never quite dark
    tmp.setRGB(0.1, 0.13, 0.2);
    rainColor.copy(fogColor).multiplyScalar(1.5).add(tmp);

    night = nightAt(hour);
    if (jumped || Math.abs(hour - mirrorHour) > 0.12 || Math.abs(now.cover + ov - mirrorCover) > 0.06) {
      if (jumped || mirrorAge > 1.5) mirrorDirty = true;
    }
  }

  /** Runs just before each frame is drawn, paused or not: the shadow map follows the camera, and the reflections are renewed when due. */
  function beforeDraw() {
    lights.follow();
    if (!mirrorDirty) return;
    mirrorDirty = false;
    mirrorAge = 0;
    mirrorHour = wrapHour(api.hour);
    mirrorCover = now.cover + now.overcast;
    lights.reflect();
  }
  const post = createPost(g, beforeDraw);

  function setWeather(w: Weather, fadeSeconds = 10, byItself = false) {
    if (!WEATHER[w]) return;
    for (const k of MIX_KEYS) from[k] = now[k];
    to = WEATHER[w];
    fadeT = 0;
    fadeLen = Math.max(0.05, fadeSeconds);
    // weather that was asked for stays a good while before the sky has ideas of its own again
    if (!byItself) nextChange = range(rng, 240, 420);
    if (w === weather) return;
    weather = w;
    strikeIn = range(rng, 3, 7);
    g.events.emit("weather:change", { weather: w });
  }

  /** The weather's own mind: fair most of the time, with spells of rain, mist or storm that pass. */
  function drift() {
    const r = rng();
    if (weather === "clear") {
      setWeather(r < 0.45 ? "rain" : r < 0.7 ? "fog" : "storm", 25, true);
      nextChange = range(rng, 70, 140);
    } else if (weather === "storm") {
      const easing = r < 0.5;
      setWeather(easing ? "rain" : "clear", 25, true);
      nextChange = easing ? range(rng, 50, 90) : range(rng, 240, 420);
    } else if (weather === "rain" && r < 0.25) {
      setWeather("storm", 20, true);
      nextChange = range(rng, 60, 110);
    } else {
      setWeather("clear", 30, true);
      nextChange = range(rng, 240, 420);
    }
  }

  function strike() {
    const far = rain.strike();
    flashSky = 1;
    post.flash("#dfe8ff", 0.2, 0.22);
    flickerIn = 0.1 + rng() * 0.1;
    // sound is slow: the thunder comes after the light, later and softer from further off
    thunderIn = 0.2 + far / 340;
    thunderLoud = clamp(1.4 - far / 500, 0.45, 1);
  }

  const offQuality = g.events.on("quality:change", ({ quality }) => {
    lights.setQuality(quality);
    rain.setBudget(quality.particles);
    refresh(true);
  });

  const api: EnvApi = {
    hour: g.save.data.hour ?? 18.6,
    rate: 1 / 60,
    sunDir: new THREE.Vector3(0, 1, 0),
    get weather() {
      return weather;
    },
    set weather(w: Weather) {
      setWeather(w);
    },
    get night() {
      return night;
    },
    get wet() {
      return wet;
    },
    setHour(h: number) {
      if (!Number.isFinite(h)) return;
      api.hour = wrapHour(h);
      lastHour = api.hour;
      refresh(true);
    },
    setWeather(w: Weather, fadeSeconds?: number) {
      setWeather(w, fadeSeconds);
    },
    start() {
      refresh(true);
    },
    update(dt: number) {
      // someone may have written the hour directly: a jump is a jump either way
      if (!Number.isFinite(api.hour)) api.hour = lastHour >= 0 ? lastHour : 18.6;
      const jumped = lastHour >= 0 && Math.abs(api.hour - lastHour) > 0.02;
      api.hour = wrapHour(api.hour + api.rate * dt);
      lastHour = api.hour;
      skyTime += dt;
      mirrorAge += dt;

      if (fadeT < 1) {
        fadeT = Math.min(1, fadeT + dt / fadeLen);
        const k = smooth(fadeT);
        for (const key of MIX_KEYS) now[key] = lerp(from[key], to[key], k);
      }
      nextChange -= dt;
      if (nextChange <= 0) drift();

      if (now.rain > 0.25) wet = Math.min(1, wet + (dt * now.rain) / 14);
      else wet = Math.max(0, wet - dt / 75);

      flashSky *= Math.exp(-dt * 9);
      if (flashSky < 0.003) flashSky = 0;
      if (weather === "storm" && now.dark > 0.38) {
        strikeIn -= dt;
        if (strikeIn <= 0) {
          strikeIn = range(rng, 5, 15);
          strike();
        }
      }
      if (flickerIn > 0) {
        flickerIn -= dt;
        if (flickerIn <= 0) {
          flashSky = 0.75;
          post.flash("#dfe8ff", 0.14, 0.3);
        }
      }
      if (thunderIn > 0) {
        thunderIn -= dt;
        if (thunderIn <= 0) g.audio.sfx("thunder", { volume: thunderLoud });
      }

      // the clouds ride the wind
      const d = sky.u.uDrift.value;
      d.x -= WIND_X * now.wind * dt * 0.0022;
      d.y -= WIND_Z * now.wind * dt * 0.0022;

      refresh(jumped);
      const blow = now.wind * 1.6;
      rain.update(dt, now.rain, WIND_X * blow, WIND_Z * blow, rainColor);

      const p = phaseAt(api.hour);
      if (p !== phase) {
        phase = p;
        g.events.emit("time:phase", { phase: p });
      }
    },
    dispose() {
      offQuality();
      g.scene.remove(sky.mesh);
      if (g.scene.fog === fog) g.scene.fog = null;
      rain.dispose();
      lights.dispose();
      sky.dispose();
    },
  };

  return { env: api, post };
};

export default factory;
