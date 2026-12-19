// The sky over the camp, from afternoon to a moonless night: by day the clear sky of the Preetham model
// (daedala/nodes/sky) carried on through twilight by daedala/nodes/twilight (the glow over the set sun, the Earth's shadow rising in
// the east with the pink belt of Venus over it, the sky's light falling some seven orders of magnitude); at night the
// stars of the Bright Star Catalogue and the Milky Way (daedala/nodes/stars), turned for the time. The same model gives the
// light (the sun's colour and strength through the air, the sky's light on the ground), the haze over the ranges, and
// the picture's adaptation: the eye's exposure for the ground, and a separate one for the sky at night, as a photograph
// of the stars over a campfire takes it.
//   const sky = createSky(ctx) -> { group, update(t, camera, dt), fogNode, state: { sunAlt, sunDir, lux, ... }, stars }
// Units: the scene's (the sun at 3.2 is about 100,000 lux, so 1 lux or 1 cd/m2 is 3.2e-5).
import * as THREE from 'three/webgpu';
import { Fn, uniform, vec3, vec4, float, normalize, positionWorld, cameraPosition, max, min, mix, exp, pow, dot, clamp, smoothstep, asin, length, sqrt, fog, select } from 'three/tsl';
import { createTwilight, zenithLuminance } from 'daedala/nodes/twilight';
import { createStarSky } from 'daedala/nodes/stars';
import { sunAt, lstAt } from '../shared/astro.js';

export const LUX = 3.2e-5;
const D = Math.PI / 180;
const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
// air mass (Kasten and Young)
const airmass = alt => 1 / (Math.sin(Math.max(alt, -0.02)) + 0.50572 * Math.pow(Math.max(alt / D, -1) + 6.07995, -1.6364));

export function createSky(ctx, { magLimit = 6.5 } = {}) {
  const { camp } = ctx;
  const group = new THREE.Group(); group.name = 'sky';
  // ---- the sky's radiance along a direction (scene units, before the night's boost): daedala/nodes/twilight, from the
  // day model through twilight to the airglow; plus the sun's disc
  const TW = createTwilight({ units: LUX });
  const U = { sunDir: TW.U.sunDir, boost: uniform(1), sunDisc: uniform(0), sunCol: uniform(new THREE.Color(1, 0.9, 0.8)), haze: uniform(1 / 40000), hazeH: uniform(1500) };
  const skyAt = Fn(([dIn]) => {
    const d = normalize(dIn), s = normalize(U.sunDir), cs = dot(d, s), disc = smoothstep(0.999955, 0.999968, cs);
    return TW.skyAt(d).add(U.sunCol.mul(U.sunDisc).mul(disc));
  });
  // ---- the dome
  const dome = new THREE.Mesh(new THREE.SphereGeometry(40000, 64, 32), new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false }));
  dome.material.colorNode = Fn(() => {
    const d = normalize(positionWorld.sub(cameraPosition));
    return skyAt(vec3(d.x, max(d.y, -0.02), d.z)).mul(U.boost);
  })();
  dome.renderOrder = -20; dome.frustumCulled = false; group.add(dome);
  // ---- the haze over the land: the sky's own colour toward the horizon, thicker low down, at its true brightness (so at
  // night the ranges stand black against the boosted sky)
  const fogColor = Fn(() => {
    const v = normalize(positionWorld.sub(cameraPosition));
    return TW.skyAt(vec3(v.x, max(v.y, 0).mul(0.3).add(0.015), v.z));   // (no sun's disc in the haze: it would draw a column of light up the ground at its azimuth)
  })();
  const fogFactor = Fn(() => {
    const dist = length(positionWorld.sub(cameraPosition)), hAvg = positionWorld.y.add(cameraPosition.y).mul(0.5).max(0);
    return float(1).sub(exp(dist.mul(U.haze).mul(exp(hAvg.div(U.hazeH).negate())).negate())).mul(0.92);
  })();
  const fogNode = fog(fogColor, fogFactor);
  // ---- the stars and the Milky Way
  const stars = createStarSky({ lat: camp.story.lat, magLimit });
  group.add(stars.object);

  const state = { sunAlt: 0, sunAz: 0, sunDir: new THREE.Vector3(), sunColor: new THREE.Color(), sunLux: 0, skyLux: 0, zenith: new THREE.Color(), horizon: new THREE.Color(), boost: 1, lst: 0, dep: 0 };
  const tmp = new THREE.Color();
  return {
    group, fogNode, stars, state, U, skyAt,
    update(t, camera, dt) {
      const hours = camp.clockAt(t), s = sunAt(camp.story.lat, camp.story.dayOfYear, hours);
      const alt = s.alt, dep = -alt / D;
      state.sunAlt = alt; state.sunAz = s.az; state.sunDir.set(...s.dir); state.dep = dep;
      const TS = TW.update(s.dir);
      const zl = TS.Lz * LUX;
      // the sun through the air
      const m = airmass(alt), up = smooth(-0.9, 0.4, alt / D);
      const T = [Math.exp(-0.11 * m), Math.exp(-0.2 * m), Math.exp(-0.36 * m)], Tm = Math.max(...T, 1e-6);
      state.sunColor.setRGB(T[0] / Tm, T[1] / Tm, T[2] / Tm);
      state.sunLux = 3.2 * Tm * up * 1.05;
      U.sunCol.value.copy(state.sunColor); U.sunDisc.value = Math.min(40, 40000 * Tm) * up;
      // the sky's light on the ground (irradiance, units) and its colour
      state.Lz = zl;
      state.skyLux = Math.PI * (0.7 + 1.3 * smooth(5, 40, alt / D)) * zl + 2.2e-4 * LUX * Math.PI * 2;
      state.zenith.copy(TW.U.zenCol.value).multiplyScalar(zl);
      state.horizon.setRGB(0.75, 0.72, 0.7).lerp(tmp.setRGB(1, 0.68, 0.42), smooth(-20, -2, dep) * (1 - smooth(3, 9, dep)));
      // the eye's adaptation and the sky's own (night photographs boost the sky against a fire-lit ground)
      state.boost = Math.exp(Math.log(12000) * smooth(5, 17, dep));
      U.boost.value = state.boost;
      U.haze.value = 1 / 60000; U.hazeH.value = 1500;
      // the stars: in true units times the same boost; the sky's own light hides them while it is bright
      state.lst = lstAt(camp.story.dayOfYear, hours);
      stars.U.lst.value = state.lst;
      stars.U.gain.value = LUX * state.boost;
      stars.U.airglow.value = 0; stars.U.mw.value = 1.7;
      stars.update(camera, dt);
      tmp.set(0, 0, 0);
      return state;
    },
  };
}
