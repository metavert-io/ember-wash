// The scene's light for the time: the sun through the air (its colour, its strength and a shadow map that follows the
// camera), the sky's light on everything (a hemisphere from the sky's colour above and the ground's below), the fire's
// light (ctx.fireLight, from the fire layer: three points over the flames, the first casting moving shadows; its colour
// as an eye adapted to it sees it, at the bake's luminous intensity), the lantern once it is dusk, and the picture's
// exposure: the eye adapting to what lights the scene most, the sun, the sky or the fire. At night the picture's exposure
// is held for the sky and the stars; the eye's further adaptation to the firelit camp (strongest when the fire is down to
// its embers) raises the fire's light on things and its glowing coals instead (ctx.fireAdapt, set here each frame).
//   const light = createLight(ctx, sky) -> { update(t, camera), exposure }
import * as THREE from 'three/webgpu';
import { LUX } from './sky.js';

const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

// The colour of the fire's light as the eye takes it in: a blackbody's at the fire's colour temperature (Planck's law under the
// CIE 1931 observer, Wyman, Sloan and Shirley's fit), adapted part way toward white (CAT02, degree D: an eye by a fire at night
// sees its light as a warm orange, not the red of a camera balanced for daylight; adaptation to so warm a light is never
// complete), in linear sRGB scaled to a luminance of 1, so a light of intensity I candela at this colour gives I candela.
const lobe = (x, m, s1, s2) => { const t = (x - m) * (x < m ? s1 : s2); return Math.exp(-0.5 * t * t); };
const CAT02 = [[0.7328, 0.4296, -0.1624], [-0.7036, 1.6975, 0.0061], [0.003, 0.0136, 0.9834]];
const CAT02i = [[1.096124, -0.278869, 0.182745], [0.454369, 0.473533, 0.072098], [-0.009628, -0.005698, 1.015326]];
const XYZ2RGB = [[3.2406, -1.5372, -0.4986], [-0.9689, 1.8758, 0.0415], [0.0557, -0.204, 1.057]];
const mul3 = (A, v) => A.map(r => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
const LMS65 = mul3(CAT02, [0.95047, 1, 1.08883]);
const fireColours = new Map();
export function fireColour(T, D) {
  const key = Math.round(T / 10) * 1000 + Math.round(D * 100);
  let c = fireColours.get(key);
  if (!c) {
    let X = 0, Y = 0, Z = 0;
    for (let l = 380; l <= 780; l += 5) {
      const p = 1 / (Math.pow(l * 1e-9, 5) * (Math.exp(0.014387769 / (l * 1e-9 * T)) - 1));
      X += p * (1.056 * lobe(l, 599.8, 0.0264, 0.0323) + 0.362 * lobe(l, 442, 0.0624, 0.0374) - 0.065 * lobe(l, 501.1, 0.049, 0.0382));
      Y += p * (0.821 * lobe(l, 568.8, 0.0213, 0.0247) + 0.286 * lobe(l, 530.9, 0.0613, 0.0322));
      Z += p * (1.217 * lobe(l, 437, 0.0845, 0.0278) + 0.681 * lobe(l, 459, 0.0385, 0.0725));
    }
    const lms = mul3(CAT02, [X / Y, 1, Z / Y]).map((v, i) => v * (1 - D) + LMS65[i] * D);
    const rgb = mul3(XYZ2RGB, mul3(CAT02i, lms)).map(v => Math.max(0, v)), y = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    c = rgb.map(v => v / y); fireColours.set(key, c);
  }
  return c;
}

export function createLight(ctx, sky) {
  const { lights, app, camp } = ctx;
  const q = app.params;
  const sun = lights.sun;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.02;
  // the lantern on the cooler: a warm LED, on from dusk
  const L = camp.props.lantern, lantern = new THREE.PointLight(0xffc98a, 0, 12, 2);
  lantern.position.set(...L.lightAt); ctx.scene.add(lantern); lights.lantern = lantern;
  const tgt = new THREE.Vector3(), fwd = new THREE.Vector3();
  let exposure = 1, first = true, lastT = 0;
  const fireRgb = new THREE.Color();
  // (the eye's adaptation to the firelit camp: ?adapt=<k> how much of it (0 = none), ?adaptd=<D> how far the fire's colour is
  // taken as white)
  const adaptK = q.has('adapt') ? +q.get('adapt') : 0.75, adaptD = q.has('adaptd') ? +q.get('adaptd') : 0.35, adaptMax = 40;
  const adapt = { lit: 1, glow: 1 };
  return {
    lantern,
    get exposure() { return exposure; },
    get adapt() { return adapt.lit; },
    update(t, camera, dt = 0.016) {
      const S = sky.state;
      // ---- the sun: aimed from its direction at a spot ahead of the camera; the shadow box grows with the camera's height (this
      // is the wide map; close up, main.js adds finer maps near the camera over it)
      camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
      const hgt = Math.max(1, camera.position.y - (ctx.heightAt?.(camera.position.x, camera.position.z) ?? 0));
      // (in whole metres: a box that grew with every centimetre of height would rescale its texels each frame and its shadows
      // would shimmer; its place across the light is held on its texel grid by the sun's shadow node, daedala/nodes/sunshadow)
      const half = Math.min(140, Math.ceil(14 + hgt * 3));
      tgt.copy(camera.position).addScaledVector(fwd, half * 0.6); tgt.y = ctx.heightAt?.(tgt.x, tgt.z) ?? 0;
      sun.target.position.copy(tgt); sun.position.copy(tgt).addScaledVector(S.sunDir, 300); sun.target.updateMatrixWorld();
      const cam = sun.shadow.camera;
      if (cam.right !== half) { Object.assign(cam, { left: -half, right: half, top: half, bottom: -half, near: 10, far: 700 }); cam.updateProjectionMatrix(); }
      sun.color.copy(S.sunColor); sun.intensity = S.sunLux;
      // (the sun always casts: turning castShadow off at sunset changes every lit material's lights and rebuilds them all at
      // once, a stall of a second or more. Once the sun is down its map is simply no longer redrawn)
      const sunUp = S.sunLux > 0.002;
      if (sunUp && !sun.shadow.autoUpdate) sun.shadow.needsUpdate = true;
      sun.shadow.autoUpdate = sunUp;
      // ---- the sky: its light from above (the zenith's colour) and the ground's bounce from below
      const sk = lights.sky;
      sk.color.copy(S.zenith).normalize?.();
      const z = S.zenith, zm = Math.max(z.r, z.g, z.b, 1e-12);
      sk.color.setRGB(z.r / zm * 0.75 + 0.25, z.g / zm * 0.75 + 0.25, z.b / zm * 0.75 + 0.25);
      // (with the sun low, half the sky's light comes from its warm half near the sun)
      const warm = smooth(-2, 3, -S.dep) * (1 - smooth(6, 20, -S.dep)) * 0.45;
      sk.color.lerp(S.horizon, warm);
      sk.groundColor.setRGB(0.62, 0.5, 0.38);
      // (at night the eye sees the ground faintly by the sky: lit a little more than the true starlight, as the sky is)
      sk.intensity = S.skyLux + 0.35 * S.sunLux * Math.max(0, Math.sin(S.sunAlt)) * 0.2 + 2e-3 * LUX * Math.sqrt(S.boost) * smooth(2, 16, S.dep);
      // ---- the fire: the fire layer's light, or nothing before it is lit
      const F = ctx.fireLight;
      const cd = F ? (F.candela ?? (F.intensity ?? 0) * 0.02) : 0;
      // (what the eye adapts to goes by the fire's steady light, not its flicker, so the flicker shows)
      const cdSteady = F ? (F.steady ?? cd) : 0;
      // ---- what the eye adapts to where the people are: the sun on the ground, the sky, the fire at a couple of metres; it
      // adapts a little less than fully (darker scenes stay darker)
      const fireKey = cdSteady / (2.2 * 2.2), skyKey = S.sunLux * Math.max(0.12, Math.sin(Math.max(S.sunAlt, 0))) + S.skyLux;
      const key = skyKey + fireKey + 2e-6;
      const eye = Math.pow(3.2 / key, 0.9) * 0.85;
      // (but never so much that the sky near the horizon, a few times the zenith's light, burns out: the eye takes the sky in
      // with the land at dusk; and at night the sky, the stars and the far land keep the exposure they are drawn for)
      const skyExposure = Math.min(eye, 650, 1.7 / Math.max(1e-9, 3.2 * (S.Lz ?? 0)));
      // (the firelit camp, though, is what the eye is adapted to at night: by the time the fire is down to its embers the eye
      // has opened far past what the sky allows the picture, and the faces, hands, clothes and chairs a metre or two from the
      // fire, and the ground for a few metres, show in its warm light, as they do to someone sitting there. So the fire's light
      // on things is raised by the eye's adaptation past the picture's (most of it, less as the fire's share of the key falls),
      // and its glowing coals and wood by the square root of that; the sky, the stars, the far land, the lantern and the flames
      // themselves keep their exposure. Adaptation takes a second or so; a jump in the story's time lands at once)
      const share = fireKey / key;
      const adaptTarget = Math.min(adaptMax, Math.pow(Math.max(1, eye / skyExposure), adaptK * share));
      const jumpedA = Math.abs(t - lastT) > 20;
      adapt.lit = first || jumpedA ? adaptTarget : Math.exp(Math.log(adapt.lit) + (Math.log(adaptTarget) - Math.log(adapt.lit)) * (1 - Math.exp(-dt / 1.1)));
      adapt.glow = Math.sqrt(adapt.lit);
      if (ctx.fireAdapt) { ctx.fireAdapt.lit.value = adapt.lit; ctx.fireAdapt.glow.value = adapt.glow; }
      // (its colour: the eye takes it as white part way, the further the more of what it adapts to is the fire's)
      if (F?.colourTemp) fireRgb.setRGB(...fireColour(F.colourTemp, adaptD * share));
      else if (F?.rgb) fireRgb.setRGB(...(Array.isArray(F.rgb) ? F.rgb : [F.rgb.r, F.rgb.g, F.rgb.b])); else fireRgb.setRGB(1, 0.55, 0.22);
      lights.fire.forEach((l, i) => {
        const p = F?.points?.[i];
        if (p) l.position.set(p[0], p[1], p[2]);
        l.intensity = cd * (p ? p[3] : 1 / 3) * adapt.lit; l.adapt = adapt.lit; l.color.copy(fireRgb); l.distance = 0; l.decay = 2;
      });
      // (the fire's moving shadows drawn only while its light matters: its light at a seat's distance, 1.5 m, at least 2 % of
      // the sun's and the sky's, so not by day before it is lit, nor once it has died; its cube of six maps is otherwise left
      // as it was, unlit. A function of this frame's light alone, so a jump in the story lands right.)
      {
        const fs = lights.fireShadow?.shadow, on = cd > 0 && cd / 2.25 > 0.02 * (S.sunLux + S.skyLux);
        if (fs) { if (on && !fs.autoUpdate) fs.needsUpdate = true; fs.autoUpdate = on; }
      }
      // ---- the lantern, from dusk (sun 2 degrees down) to the end
      lantern.intensity = 0.0009 * smooth(1, 4, S.dep);
      // ---- exposure: the eye's, held for the sky (above)
      let target = skyExposure;
      // the frame's own meter, as a camera's: the brightest fiftieth of the picture let to clip a little, as a light in frame does (a close-up of
      // the flames exposes down, so they keep their yellow body and what is round them falls off), nor the picture's
      // middle tone past mid-grey; a wide view of the night, the fire small in it, keeps the eye's exposure
      const M = app.meter;
      if (M?.valid) target = Math.min(target, 3.0 / Math.max(M.p98, 1e-9), 0.22 / Math.max(M.avg, 1e-9));
      // (and when the brightest 0.3 % of the frame is fire (the coals or a last flame close up, in a dark frame), hold it to 8
      // times white, so the fire is exposed for itself as an eye staring at it is; stars and the lantern don't trigger it,
      // and wide views with the fire small keep the eye's exposure; ?expcap=<x> to try another)
      if (M?.valid && M.fire997 > 0) target = Math.min(target, (q.has('expcap') ? +q.get('expcap') : 8) / M.fire997);
      if (q.has('exp')) target = +q.get('exp');
      // (adaptation takes a moment; jumps in time land at once)
      // (the eye adapts down faster than up; a jump in the story's time lands at once)
      const jumped = Math.abs(t - lastT) > 20; lastT = t;
      const k = first || jumped ? 1 : 1 - Math.exp(-dt / (target < exposure ? 0.35 : 1.1));
      exposure = Math.exp(Math.log(exposure) + (Math.log(target) - Math.log(exposure)) * k); first = false;
      app.exposure.value = exposure;
      return exposure;
    },
  };
}
