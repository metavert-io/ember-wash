// Sparks and smoke, with no state that builds up frame by frame: every particle's birth (story time, place, speed, its own
// numbers) is laid out once from the bake (the solver's pops where water and resin boil out of the wood, the showers when a
// piece is laid on or breaks, and a steady stream that grows with the heat), and where it is at any moment is a closed-form
// function of its age. So the page can jump anywhere and play at any speed: at a clock rate of N story seconds a real
// second a particle lives N times longer in story time and only one birth in N is shown, so on screen they move at real
// speed and as many as at 1x.
//   sparks: thrown out, carried up by the plume (drag toward the rising gas), drifting downwind, curling in eddies, cooling
//   from yellow-white to dull red as they rise (blackbody), drawn as short streaks along their path (a camera's exposure)
//   smoke: soft puffs from the top of the flames, rising and slowing, spreading and thinning, drifting downwind, coloured
//   by what made them (white and thick from the damp start, thin blue-grey from a hot fire) and lit from below by the fire
import * as THREE from 'three/webgpu';
import { Fn, float, vec2, vec3, vec4, attribute, uniform, mix, smoothstep, clamp, max, min, abs, pow, exp, normalize, cross, length, sin, cos, dot,
  mx_noise_float, mx_fractal_noise_float, positionLocal, positionWorld, cameraPosition, uv, hash, select, If, Discard, texture3D, time } from 'three/tsl';
import { glowOf } from './wood.js';

const quad = () => { const g = new THREE.PlaneGeometry(1, 1); return g; };
function instanced(base, attrs) {
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index; g.attributes.position = base.attributes.position; g.attributes.uv = base.attributes.uv;
  for (const [k, a] of Object.entries(attrs)) g.setAttribute(k, new THREE.InstancedBufferAttribute(a, 4));
  g.instanceCount = attrs[Object.keys(attrs)[0]].length / 4;
  return g;
}
// a tiny seeded random
const rng = seed => { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };

export function createSparks(data, { blackbody, gain, U }) {
  const births = [], r = rng(7);
  const add = (t, x, y, z, n, speed) => { for (let k = 0; k < n; k++) births.push([t + r() * 0.15, x + (r() - 0.5) * 0.03, y, z + (r() - 0.5) * 0.03, speed * (0.6 + 0.8 * r()), r()]); };
  for (const p of data.pops) add(p[0], p[1], p[2], p[3], p[4], p[5]);
  for (const b of data.bursts) add(b[0], b[1], b[2] + 0.05, b[3], Math.min(80, b[4]), b[5]);
  // the steady stream: sparks off the burning char, more as the fire grows (by the heat in the flames)
  for (let t = data.t0; t < data.T_END; t += 0.25) {
    const f = data.fireAt(t), want = 0.06 * Math.pow(Math.max(f.hrrFlame, 0), 0.75) * 0.25;
    if (r() < want) { const L = f.lights.flame; add(t, L[0] + (r() - 0.5) * f.D * 0.5, f.flameBase + 0.05 + r() * 0.1, L[2] + (r() - 0.5) * f.D * 0.5, 1, 1.0); }
  }
  births.sort((a, b) => a[0] - b[0]);
  const n = births.length, A0 = new Float32Array(n * 4), A1 = new Float32Array(n * 4);
  births.forEach((b, i) => { A0.set([b[1], b[2], b[3], b[0] - data.t0], i * 4); const a = b[5] * 6.283, up = 0.55 + 0.45 * r(); A1.set([Math.cos(a) * b[4] * (1 - up), b[4] * up * 1.3, Math.sin(a) * b[4] * (1 - up), b[5]], i * 4); });
  const geo = instanced(quad(), { s0: A0, s1: A1 });
  const s0 = attribute('s0', 'vec4'), s1 = attribute('s1', 'vec4');
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide });
  m.blending = THREE.AdditiveBlending;
  const seed = s1.w;
  const life = seed.mul(1.6).add(0.9);                      // s (real)
  const keep = hash(seed.mul(9173.1)).lessThan(float(1).div(U.rate));
  const ageS = U.t.sub(data.t0).sub(s0.w), tau = ageS.div(U.rate);   // story age, real age
  const alive = keep.and(ageS.greaterThanEqual(0)).and(tau.lessThan(life));
  // its path: drag toward the rising gas (time constant td), the gas rising and the breeze carrying it; an eddy's curl
  const td = float(0.35).add(seed.mul(0.4)), e = exp(tau.negate().div(td)).toVar();
  const rise = float(1.7).add(seed.mul(1.2));
  const W = vec3(U.wind.x.mul(0.8), rise, U.wind.y.mul(0.8));
  const at = s0.xyz.add(s1.xyz.mul(td).mul(float(1).sub(e))).add(W.mul(tau.sub(td.mul(float(1).sub(e))))).add(vec3(0, float(-2.0).mul(tau).mul(tau).mul(0.12), 0))
    .add(vec3(sin(tau.mul(seed.mul(5.0).add(3.0)).add(seed.mul(30.0))), 0, cos(tau.mul(seed.mul(4.0).add(2.5)).add(seed.mul(20.0)))).mul(tau.mul(0.09)));
  const vel = s1.xyz.mul(e).add(W.mul(float(1).sub(e)));
  // their temperature: burning char, orange-yellow as they leave (1200-1300 K), holding while they burn, then cooling to dull
  // red and out as they rise (a fleck of char a millimetre across cools in a second or two)
  const T0 = float(1190.0).add(seed.mul(130.0));
  const T = mix(T0, float(720.0), pow(smoothstep(0.12, 1.0, tau.div(life)), 0.8));
  m.positionNode = Fn(() => {
    const p = positionLocal, toEye = normalize(cameraPosition.sub(at));
    const dir = normalize(vel.add(vec3(0, 1e-3, 0))), side = normalize(cross(dir, toEye));
    const len = clamp(length(vel).mul(1 / 30), 0.01, 0.12), wid = float(0.0035).add(seed.mul(0.002));
    return select(alive, at.add(dir.mul(p.y.mul(len))).add(side.mul(p.x.mul(wid))), vec3(0, -1000, 0));
  })();
  m.colorNode = Fn(() => {
    const q = uv(), w = smoothstep(0.5, 0.15, abs(q.x.sub(0.5))).mul(smoothstep(0.0, 0.25, q.y)).mul(smoothstep(1.0, 0.6, q.y));
    const tw = mx_noise_float(vec3(seed.mul(77.0), tau.mul(9.0), 0.0)).mul(0.35).add(0.85);   // (they twinkle as they tumble)
    // (a fleck a millimetre or two across, its light smeared along the streak a camera's exposure draws: the faster, the
    // dimmer each bit of the streak; it fades out at the end of its life)
    const len = clamp(length(vel).mul(1 / 30), 0.01, 0.12), smear = clamp(float(0.018).div(len), 0.18, 1.0);
    const fade = smoothstep(life, life.mul(0.7), tau);
    return blackbody.emit(T, 0.9).mul(w).mul(tw).mul(smear).mul(fade).mul(gain);
  })();
  const mesh = new THREE.Mesh(geo, m); mesh.frustumCulled = false; mesh.renderOrder = 22;
  return { mesh, count: n };
}

export function createSmoke(data, { U, noise }) {
  // A plume, not puffs: parcels of smoke leave the top of the flames every few hundredths of a story second, each with the
  // smoke of its moment (how thick it looks is the smoke's rate over the air the plume carries with it, a plume's volume
  // flow growing as Q^(1/3): thick and white when damp wood goes on, thin over a hot fire). Each parcel rises and slows as
  // the plume mixes in air, is bent downwind more the higher it climbs, and wanders off the plume's centre line by eddies as
  // wide as the plume, which spreads about a fifth of the height it has climbed and thins as it spreads. A parcel is drawn
  // as a soft card stretched along its own motion, long enough to reach the next one, so the stream is continuous; what
  // shows inside the cards is one field of smoke in the world (billows low down, drawn out into strands and wisps higher
  // up, carried up with the flow), so cards that overlap show the same wisps rather than a stack of blobs.
  // Lit by the fire from below (its light falling off as the square of the distance and shaded by the plume's own lower
  // layers: warm near the flames, greyer above), by the sun
  // (scattered forward, as smoke's fine particles do: bright looking toward the sun) and by the sky as the sky is drawn
  // (so high up, out of the fire's light, it is a faint grey veil against the sky, dimming the stars a little).
  //   createSmoke(data, { U, noise }) -> { mesh, count, update(t, rate) }; U: t, rate, wind, fireP, fireI, fireCol, sunDir, sunE,
  //   skyL, adapt
  // (?smokea=<k>: its opacity's scale, for looking into it)
  const r = rng(11), list = [], DT = 0.06, K = float(+(new URLSearchParams(location.search).get('smokea') ?? 0.3));
  for (let t = data.t0; t < data.T_END; t += DT) {
    const f = data.fireAt(t);
    if (f.smokeRate <= 0.005 && f.hrr < 0.3) continue;
    // (how thick: the bake's smoke opacity, from what the fire gives off over the air its plume carries)
    const L = f.lights.top, op = Math.min(1, 0.15 + 0.85 * (f.smokeOpacity ?? Math.min(1, f.smokeRate / Math.cbrt(Math.max(f.hrr, 5)))));
    // (the plume's width where it leaves the flames: about a third of the fire's)
    const b0 = Math.max(0.05, Math.min(0.2, (f.D ?? 0.3) * 0.3));
    list.push([t - data.t0, L[0] + (r() - 0.5) * 0.08, Math.max(f.flameBase + f.flameHeight * 0.8, 0.12), L[2] + (r() - 0.5) * 0.08, op, ...f.smokeRGB, r(), Math.min(2.5, 0.6 + 0.012 * f.hrr), b0, r()]);
  }
  const n = list.length, A0 = new Float32Array(n * 4), A1 = new Float32Array(n * 4), A2 = new Float32Array(n * 4);
  list.forEach((p, i) => { A0.set([p[1], p[2], p[3], p[0]], i * 4); A1.set([p[5], p[6], p[7], p[4]], i * 4); A2.set([p[8], p[9], p[10], p[11]], i * 4); });
  // (only the parcels alive now go to the GPU: the births are in time order, so they are one run of the list, copied into a
  // small buffer whenever the story's time moves; at a clock rate of N only one parcel in N is kept, chosen by its index)
  const LIFE = 11, CAP = 448, B0 = new Float32Array(CAP * 4), B1 = new Float32Array(CAP * 4), B2 = new Float32Array(CAP * 4);
  const geo = instanced(quad(), { m0: B0, m1: B1, m2: B2 });
  geo.instanceCount = 0;
  const keepOf = i => { const x = Math.sin(i * 12.9898 + 4.1) * 43758.5453; return x - Math.floor(x); };
  const born = i => A0[i * 4 + 3];
  const first = s => { let lo = 0, hi = n; while (lo < hi) { const md = (lo + hi) >> 1; if (born(md) < s) lo = md + 1; else hi = md; } return lo; };
  let lastKey = '';
  const update = (t, rate = 1) => {
    const s = t - data.t0, key = `${s.toFixed(3)}|${rate}`; if (key === lastKey) return; lastKey = key;
    let k = 0;
    for (let i = first(s - LIFE * rate), e = first(s + 1e-6); i < e && k < CAP; i++) {
      if (rate > 1 && keepOf(i) >= 1 / rate) continue;
      B0.set(A0.subarray(i * 4, i * 4 + 4), k * 4); B1.set(A1.subarray(i * 4, i * 4 + 4), k * 4); B2.set(A2.subarray(i * 4, i * 4 + 4), k * 4); k++;
    }
    geo.instanceCount = k;
    for (const a of ['m0', 'm1', 'm2']) { const at = geo.getAttribute(a); at.needsUpdate = true; at.clearUpdateRanges?.(); at.addUpdateRange?.(0, k * 4); }
  };
  const m0 = attribute('m0', 'vec4'), m1 = attribute('m1', 'vec4'), m2 = attribute('m2', 'vec4');
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide });
  m.blending = THREE.NormalBlending; m.premultipliedAlpha = true;
  const seed = m2.x, w0 = m2.y, b0 = m2.z, s2 = m2.w, life = float(7.0).add(seed.mul(4.0));
  const ageS = U.t.sub(data.t0).sub(m0.w), tau = ageS.div(U.rate);
  const alive = ageS.greaterThanEqual(0).and(tau.lessThan(life));
  // rising and slowing; bent downwind the more the higher it gets; spreading
  const ek = exp(tau.negate().div(2.2));
  const rise = w0.mul(2.2).mul(float(1).sub(ek)).add(tau.mul(0.15)), vUp = w0.mul(ek).add(0.15);
  const bend = tau.mul(0.45).add(tau.mul(tau).mul(0.03)), vBend = tau.mul(0.06).add(0.45);
  const wind = vec2(U.wind.x, U.wind.y);
  const width = b0.add(rise.mul(0.28));
  // (off the centre line by eddies as wide as the plume, each parcel its own, wandering slowly)
  const tri = (a, b) => hash(seed.mul(a)).add(hash(seed.mul(b))).sub(1.0);
  const off = vec3(tri(17.1, 29.3), tri(61.3, 71.9).mul(0.3), tri(41.7, 53.9)).mul(width.mul(0.5));
  const wander = vec3(mx_noise_float(vec3(seed.mul(13.0), tau.mul(0.25), 1.0)), 0, mx_noise_float(vec3(seed.mul(13.0), tau.mul(0.25), 7.0))).mul(width.mul(0.5));
  // (and the whole plume swaying: parcels that left together move together, so the column snakes)
  const bt = m0.w.mul(0.22);
  const sway = vec3(mx_noise_float(vec3(bt, 3.1, 0.5)).add(mx_noise_float(vec3(bt.mul(2.7), 5.3, 1.5)).mul(0.5)), 0, mx_noise_float(vec3(bt, 9.7, 2.5)).add(mx_noise_float(vec3(bt.mul(2.7), 1.9, 4.5)).mul(0.5))).mul(rise.mul(0.9));
  const at = m0.xyz.add(vec3(wind.x.mul(bend), rise, wind.y.mul(bend))).add(off).add(wander).add(sway);
  const vel = vec3(wind.x.mul(vBend), vUp, wind.y.mul(vBend));
  const size = width.mul(s2.mul(0.5).add(1.1));
  // (stretched along its motion to reach the next parcel's place, so the stream has no gaps)
  const stretch = size.add(length(vel).mul(DT * 2.2));
  m.positionNode = Fn(() => {
    const p = positionLocal, toEye = normalize(cameraPosition.sub(at));
    const v = vel.sub(toEye.mul(dot(vel, toEye))), along = normalize(v.add(vec3(0, 1e-4, 0))), across = normalize(cross(toEye, along));
    return select(alive, at.add(across.mul(p.x.mul(size))).add(along.mul(p.y.mul(stretch))), vec3(0, -1000, 0));
  })();
  // the shared field of smoke, in the world, carried up with the flow
  const shade = Fn(() => {
    const q = uv().sub(0.5), e = length(q).mul(2.0);
    const win = smoothstep(1.0, 0.1, e);
    const pw = positionWorld, hgt = pw.y.sub(U.fireTop).max(0);
    const nb = texture3D(noise, pw.mul(vec3(1.0, 0.55, 1.0)).add(vec3(0.13, time.mul(-0.25), 0.71)), float(0));
    const wq = texture3D(noise, pw.mul(vec3(2.6, 1.1, 2.6)).add(nb.rgb.sub(0.5).mul(1.2)).add(vec3(0.37, time.mul(-0.55), 0.21)), float(0)).w;
    const strands = float(1).sub(abs(wq.mul(2.0).sub(1.0))).pow(2.5);
    const billow = smoothstep(0.36, 0.78, nb.x);
    // (low down a soft, billowing column; drawn out into strands and wisps as it climbs)
    const wisp = smoothstep(0.15, 1.4, hgt);
    const dens = win.mul(mix(billow.mul(0.7).add(0.3), strands.mul(1.7).mul(billow.mul(0.6).add(0.4)), wisp));
    // (hot and clear just over the flames, it shows as it cools a few tens of centimetres up)
    // (and high up, mixed into the night air, only a faint veil)
    const fade = smoothstep(0.0, 0.35, tau).mul(smoothstep(life, life.mul(0.5), tau)).mul(smoothstep(0.05, 0.7, hgt).mul(0.85).add(0.15)).mul(smoothstep(4.5, 1.5, hgt).mul(0.6).add(0.4));
    // (spreading: the same smoke through more air)
    const thin = b0.div(width).pow(1.6);
    const a = clamp(dens.mul(fade).mul(thin).mul(m1.w).mul(K), 0, 0.6);
    // its light: the fire's from below (the eye's adaptation to the firelit camp fading out close to the flames, as the
    // scene's fire lights do), scattered forward when the fire is behind it; the sun's, forward (Henyey-Greenstein, g 0.55);
    // the sky's as the sky is drawn
    const view = normalize(pw.sub(cameraPosition));
    const toF = vec3(U.fireP).sub(pw), d2 = max(dot(toF, toF), 0.04), dF = d2.sqrt();
    const near = mix(float(1).div(U.adapt), float(1), smoothstep(0.25, 1.0, dF));
    const fwdF = dot(normalize(toF), view).mul(0.5).add(0.5);
    // (the fire's light reaches the plume's upper parts through its own lower layers: shaded by them, so high up it is greyer)
    const fireE = vec3(U.fireCol).mul(U.fireI).div(d2).mul(near).mul(fwdF.mul(1.3).add(0.5)).mul(exp(hgt.mul(-0.55))).mul(float(1 / Math.PI));
    const g = 0.55, cs = dot(view, normalize(U.sunDir)), hg = float((1 - g * g) / (4 * Math.PI)).div(float(1 + g * g).sub(cs.mul(2 * g)).pow(1.5));
    const sunE = vec3(U.sunE).mul(hg);
    const col = m1.xyz.mul(fireE.add(sunE).add(vec3(U.skyL)));
    return vec4(col.mul(a), a);
  });
  m.outputNode = shade();
  const mesh = new THREE.Mesh(geo, m); mesh.frustumCulled = false; mesh.renderOrder = 25;
  return { mesh, count: n, update };
}

// Ash flakes. The ash on the burning wood is a layer (wood.js); where it is thick and the piece under it is wasting, it
// cracks and flakes off, and a piece that falls or breaks shakes its ash loose. Each flake's birth is laid out once from the
// bake (a segment's ash cover times how fast its radius is falling, and the falls and breaks of pieces with ash on them),
// with no state that builds up frame by frame, like the sparks. A flake is a few millimetres across, pale grey (darker where
// it is char), tumbling; over the flames the rising gas takes it up and the breeze carries it off, away from them it
// flutters down onto the bed and lies there a moment. A flake off a hot face glows for a second as it leaves.
export function createAshFlakes(data, { blackbody, gain, U, target = 2400 }) {
  const r = rng(23), { S, NF, frame, ch, segAt } = data, births = [];
  // (which piece holds each segment at a time: a broken piece's segments pass to its parts)
  const owners = Array.from({ length: S }, () => []);
  for (const p of data.pieces) if (p.shape !== 'bundle') p.segs.forEach((s, k) => owners[s].push([p, k]));
  const ownerAt = (s, t) => owners[s].find(([p]) => t >= p.born && t < p.died);
  const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), qi = new THREE.Quaternion(), v = new THREE.Vector3(), up = new THREE.Vector3();
  const add = (t, p, k, n, Ts) => {
    data.poseAt(p, t, pos, quat);
    const f = data.fireAt(t), L = p.y1 - p.y0, split = p.shape === 'split', R = p.diameter / 2 * (split ? 0.55 : 1);
    // (round the piece's upper side: its local up)
    qi.copy(quat).invert(); up.set(0, 1, 0).applyQuaternion(qi); const a0 = Math.atan2(up.x, up.z);
    for (let j = 0; j < n; j++) {
      const a = a0 + (r() - 0.5) * Math.PI * 1.4, y = L * ((p.segU[k] ?? 0.5) + (r() - 0.5) / p.segs.length) - L / 2;
      v.set(Math.sin(a) * R, y, (split ? p.diameter * 0.25 : 0) + Math.cos(a) * R).applyQuaternion(quat).add(pos);
      // (the rising gas where it leaves: strongest over the flames' middle, nothing out past their edge)
      const L0 = f.lights.flame, dh = Math.hypot(v.x - L0[0], v.z - L0[2]), Dw = Math.max(f.D, 0.2) * 0.6;
      const w = Math.min(2.6, 0.5 * Math.cbrt(Math.max(f.hrrFlame, 0))) * Math.exp(-((dh / Dw) ** 2)) * (0.6 + 0.6 * r());
      const vt = 0.45 + 0.45 * r();   // (a flake's settling speed in still air)
      births.push([t + r() * frame, v.x, v.y, v.z, r(), w - vt, f.bed.y + Math.max(f.bed.h * 0.5, 0) + 0.005, Ts > 900 ? Math.min(1, (Ts - 900) / 300) : 0]);
    }
  };
  // (from the wasting of thick ash: weights first, then as many as the target spread by them)
  const wts = [];
  let sum = 0;
  for (let s = 0; s < S; s++) for (let fr = 1; fr < NF; fr++) {
    const m = segAt(fr, s, ch.mass); if (m < 0.01) continue;
    const a = segAt(fr, s, ch.ash), dr = segAt(fr - 1, s, ch.r) - segAt(fr, s, ch.r);
    if (a < 0.2 || dr <= 0) continue;
    const t = data.t0 + fr * frame, o = ownerAt(s, t); if (!o) continue;
    const wgt = dr * a * a * o[0].diameter; wts.push([t, o[0], o[1], wgt, segAt(fr, s, ch.Ts)]); sum += wgt;
  }
  const per = sum > 0 ? target * 0.7 / sum : 0;
  for (const [t, p, k, wgt, Ts] of wts) { const n = Math.floor(wgt * per + r()); if (n) add(t, p, k, n, Ts); }
  // (shaken loose when a piece falls or breaks: as it lands)
  const fr = t => Math.max(0, Math.min(NF - 1, Math.round((t - data.t0) / frame)));
  for (const e of data.doc.events) {
    if (e.kind !== 'fall' && e.kind !== 'break') continue;
    const list = e.kind === 'fall' ? [e.piece] : (e.children ?? []);
    for (const i of list) {
      const p = data.pieces[i]; if (!p || p.shape === 'bundle') continue;
      const pq = p.poses.find(q => q.t >= e.t - 0.01), tl = e.t + (pq?.fall ?? 0.3);
      p.segs.forEach((s, k) => { const a = segAt(fr(tl), s, ch.ash); if (a < 0.15 || segAt(fr(tl), s, ch.mass) < 0.01) return; const n = Math.floor(a * a * p.diameter * 60 + r()); if (n) add(tl, p, k, Math.min(n, 8), segAt(fr(tl), s, ch.Ts)); });
    }
  }
  // (blown loose by each out-breath: from what glows or flames where the breath strikes, lifted at once)
  for (const b of data.doc.blows ?? []) {
    if (!b.from) continue;
    const t = b.t0 + 0.42 * (b.t1 - b.t0), f0 = fr(t), near = [];
    for (let s = 0; s < S; s++) {
      if (segAt(f0, s, ch.mass) < 0.01 || segAt(f0, s, ch.Ts) < 650) continue;
      const o = ownerAt(s, t); if (!o) continue;
      data.poseAt(o[0], t, pos, quat); if (Math.hypot(pos.x - b.at[0], pos.z - b.at[2]) > 0.16) continue;
      near.push([o[0], o[1], segAt(f0, s, ch.Ts)]);
    }
    near.sort((x, y) => y[2] - x[2]);
    for (const [p, k, Ts] of near.slice(0, 5)) add(t, p, k, 3, Ts);
  }
  births.sort((a, b) => a[0] - b[0]);
  const n = births.length, A0 = new Float32Array(Math.max(n, 1) * 4), A1 = new Float32Array(Math.max(n, 1) * 4);
  births.forEach((b, i) => { A0.set([b[1], b[2], b[3], b[0] - data.t0], i * 4); A1.set([b[4], b[5], b[6], b[7]], i * 4); });
  const geo = instanced(quad(), { a0: A0, a1: A1 });
  geo.instanceCount = n;
  const a0 = attribute('a0', 'vec4'), a1 = attribute('a1', 'vec4');
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide });
  m.blending = THREE.NormalBlending; m.premultipliedAlpha = true;
  const seed = a1.x, vInf = a1.y, yFloor = a1.z, glow0 = a1.w;
  const life = seed.mul(3.0).add(2.5);   // s (real)
  const keep = hash(seed.mul(7717.3)).lessThan(float(1).div(U.rate));
  const ageS = U.t.sub(data.t0).sub(a0.w), tau = ageS.div(U.rate);
  const alive = keep.and(ageS.greaterThanEqual(0)).and(tau.lessThan(life));
  // its path: from a small kick off the wood toward its net speed (the gas's rise less its settling), with time constant td;
  // the breeze carries it, more as it rises out of the ring's shelter; it flutters as it falls; it stops on the bed
  const td = float(0.25).add(seed.mul(0.2)), e = exp(tau.negate().div(td));
  const vy0 = float(0.15).add(hash(seed.mul(31.7)).mul(0.25));
  const yRaw = a0.y.add(vInf.mul(tau)).add(vy0.sub(vInf).mul(td).mul(float(1).sub(e)));
  const y = max(yRaw, yFloor);
  const landed = smoothstep(0.0, 0.01, yFloor.sub(yRaw));
  const shelter = clamp(y.sub(a0.y).mul(0.8).add(0.35), 0.35, 1.0);
  const flut = vec3(sin(tau.mul(seed.mul(4.0).add(5.0)).add(seed.mul(40.0))), 0, cos(tau.mul(seed.mul(3.0).add(4.0)).add(seed.mul(17.0)))).mul(0.03).mul(float(1).sub(landed));
  const drift = vec3(U.wind.x, 0, U.wind.y).mul(tau.mul(0.45)).mul(shelter).mul(float(1).sub(landed.mul(0.9)));
  const at = vec3(a0.x, y, a0.z).add(drift).add(flut);
  m.positionNode = Fn(() => {
    const p = positionLocal, toEye = normalize(cameraPosition.sub(at)), side = normalize(cross(vec3(0, 1, 0), toEye)), upv = normalize(cross(toEye, side));
    // (tumbling: turning in its plane and flipping edge-on and back; it lies flat once it has landed)
    const spin = tau.mul(seed.mul(5.0).add(3.0)).add(seed.mul(9.0)), flip = mix(abs(cos(tau.mul(seed.mul(7.0).add(4.0)))).mul(0.85).add(0.15), float(0.6), landed);
    const c = cos(spin), s = sin(spin), sz = float(0.003).add(hash(seed.mul(57.1)).mul(0.004));
    const x = p.x.mul(c).sub(p.y.mul(s)).mul(sz), yy = p.x.mul(s).add(p.y.mul(c)).mul(sz).mul(flip);
    return select(alive, at.add(side.mul(x)).add(upv.mul(yy)), vec3(0, -1000, 0));
  })();
  m.outputNode = Fn(() => {
    const q = uv().sub(0.5);
    // (a ragged flake: its outline pushed about by a noise of its own)
    const edge = mx_noise_float(vec3(q.mul(6.0), seed.mul(13.0))).mul(0.18);
    const shape = smoothstep(0.5, 0.36, length(q).add(edge));
    const fade = smoothstep(0.0, 0.08, tau).mul(smoothstep(life, life.mul(0.75), tau)).mul(smoothstep(3.0, 1.5, at.y.sub(U.fireTop)));
    const a = shape.mul(fade).mul(0.9);
    // lit by the fire and the sky (as the smoke is), pale grey, some darker with char; a fresh one off a hot face glows a
    // moment as it leaves
    const alb = mix(float(0.12), float(0.62), hash(seed.mul(91.3)).pow(0.6));
    const toF = vec3(U.fireP).sub(at), d2 = max(dot(toF, toF), 0.02);
    const lit = vec3(U.fireCol).mul(U.fireI).div(d2).mul(mix(float(1).div(U.adapt), float(1), smoothstep(0.25, 1.0, d2.sqrt()))).mul(float(1 / Math.PI)).add(vec3(U.ambient).mul(0.8));
    const T = mix(float(980.0), float(500.0), smoothstep(0.0, 0.9, tau));
    const glow = blackbody.emit(T, 0.8).mul(glow0).mul(smoothstep(0.9, 0.2, tau)).mul(gain);
    return vec4(lit.mul(alb).add(glow).mul(a), a);
  })();
  const mesh = new THREE.Mesh(geo, m); mesh.frustumCulled = false; mesh.renderOrder = 23; mesh.visible = n > 0;
  // (for looking into: each flake's birth, story time and place)
  return { mesh, count: n, births: () => births.map(b => [b[0], b[1], b[2], b[3]]) };
}
