// The fire, as the page draws it: every piece the campers lay (from the moment it is laid; before, they carry it), burning
// as Daedala's campfire solver burned it (tools/fire/bake-fire.mjs): char creeping over it, its cracks glowing, thinning,
// breaking and falling, whitening with ash; the tinder's fibres flaring and going to grey threads; the flames on every
// flaming piece; the bed of coals; sparks and smoke; the fire's light for the scene (ctx.fireLight). Everything comes from
// the bake at the story time t, so the clock can jump anywhere and run at any speed. Each piece feeds its own flames: the
// volume's sources are its flaming segments' tops, a sheet of flame hugs it (pieceflames.js), jets hiss from its ends; its
// ash builds as a layer and flakes off as it wastes (wood.js, particles.js).
//   mount(scene, ctx)   loads data/fire/*, builds the meshes
//   update(t, ctx)      each frame
// ?fire=off hides it; ?firegain=<k> scales its brightness; ?fire=noshimmer leaves out the heat shimmer, ?fire=nopf each
// piece's own flames (the sheath and the jets). For working on the look: ?firedebug=novol|nodepth|depth (the flame volume
// off, unclipped, or its depth), ?wooddebug=normal|up|ff|state|temp|black|splinter, ?fk=name:value,... (the flame march's constants,
// see flamevolume.js), ?pf=name:value,... (the pieces' flames', see pieceflames.js), ?fres=nx,ny,nz (the flame field's
// grid), ?shimmerpx=<px>.
import * as THREE from 'three/webgpu';
import { Fn, float, vec3, attribute, uniform, mix, smoothstep, clamp, textureLoad, ivec2, int, positionLocal, mx_noise_float, time, select, abs, sin, floor, min } from 'three/tsl';
import { loadFire } from './data.js';
import { createBurningWood, blackbodyNode, glowOf, MAXSEG, kindOf, LUX } from './wood.js';
import { createFlameVolume } from './flamevolume.js';
import { createPieceFlames } from './pieceflames.js';
import { createBed } from './bed.js';
import { DOWNWIND } from '../shared/camp.js';
import { createSparks, createSmoke, createAshFlakes } from './particles.js';
import { createTinder } from './tinder.js';
import { createShimmer } from './shimmer.js';

let F = null;

export async function mount(scene, ctx) {
  const q = new URLSearchParams(location.search);
  if (q.get('fire') === 'off') return;
  let data;
  try { data = await loadFire(); }
  catch (e) { console.warn('the fire is not baked (npm run bake -- fire):', e.message); return; }
  const blackbody = blackbodyNode(data.blackbody);
  const gain = uniform(+(q.get('firegain') ?? 1));
  // (the eye's adaptation to the firelit camp, set each frame by the page's light (desert/light.js): `lit` raises what the
  // fire's light shows on things (the smoke here), `glow` the glowing coals, char and embers; the flames keep `gain`)
  ctx.fireAdapt = { lit: uniform(1), glow: uniform(1) };
  const glowGain = gain.mul(ctx.fireAdapt.glow);
  const fireCentre = uniform(new THREE.Vector3(0, 0.1, 0));
  const group = new THREE.Group(); group.name = 'fire';

  // the wood (all but the tinder)
  const coalLight = uniform(new THREE.Vector4(0, 0, 0, 0));   // (the coals' middle and how bright they light what faces them)
  // (the bed's mound for the wood that rests on it: x, ground y, z, radius; height, temperature, there; the draft's breath:
  // how much it swells the glow, and its pace)
  const bedA = uniform(new THREE.Vector4(0, 0, 0, 0.1)), bedB = uniform(new THREE.Vector4(0, 300, 0, 0)), gust = uniform(new THREE.Vector2(1, 0.5));
  // (each piece's shape from its seed, the same seed the woodpile, the kindling pile and the campers' hands use: camp.json's, by the piece's id)
  const seedOf = p => ctx.camp.piece?.(p.fuel)?.seed ?? ctx.camp.piece?.(p.id)?.seed ?? (p.i + 1);
  const wood = createBurningWood({ data, seedOf, blackbody, fireCentre, gain: glowGain, coalLight, bedA, bedB, gust });
  group.add(wood.mesh);
  // the tinder: fibres in a loose bundle
  const tinder = createTinder(data, wood, blackbody, glowGain);
  if (tinder) group.add(tinder.mesh);
  const fres = q.get('fres')?.split(',').map(Number);   // (?fres=nx,ny,nz: the flame field's grid, for measuring)
  const flames = createFlameVolume(ctx.renderer, { blackbody, gain, ...(fres?.length === 3 ? { res: fres } : {}) });
  // each piece's own flames where they meet it: the sheet round it, the jets from its ends and cracks
  const pf = q.get('fire') === 'nopf' ? null : createPieceFlames({ wood, blackbody, gain, noise: flames.noise, fireCentre });
  if (pf) group.add(pf.sheath, pf.jets);
  // (on the ground as the page draws it: the terrain's own height, its small relief included, where the page has it)
  const bed = createBed({ data, groundAt: (x, z) => (ctx.heightAt ? ctx.heightAt(x, z) : ctx.camp.groundAt(x, z)), stones: ctx.camp.ring?.stones ?? [], blackbody, gain: glowGain });
  // (the ground under it: the char and ash where the wood burned out, and the sand's scorch, for the ground's own material to
  // draw as the evening reaches them; the scorch by the share of the fire's heat given out, full once half of it is)
  let heatShare = null;
  if (ctx.groundBurn) {
    const GB = ctx.groundBurn; GB.set(bed.burnMap({ origin: GB.origin, size: GB.size, n: GB.n, downwind: DOWNWIND }));
    const st = data.doc.series.t, hr = data.doc.series.hrr, E = new Float32Array(st.length);
    for (let i = 1; i < st.length; i++) E[i] = E[i - 1] + 0.5 * (hr[i] + hr[i - 1]) * (st[i] - st[i - 1]);
    const half = Math.max(1e-6, E[E.length - 1] * 0.5);
    heatShare = t => { const s = t - data.t0; let lo = 0, hi = st.length - 1; if (s <= st[0]) return 0; if (s >= st[hi]) return Math.min(1, E[hi] / half); while (hi - lo > 1) { const m = (lo + hi) >> 1; if (st[m] <= s) lo = m; else hi = m; } return Math.min(1, (E[lo] + (E[hi] - E[lo]) * (s - st[lo]) / (st[hi] - st[lo])) / half); };
  }
  const U = { t: uniform(0), rate: uniform(1), wind: uniform(new THREE.Vector2()), fireTop: uniform(0.5), fireI: uniform(0), fireCol: uniform(new THREE.Color(1, 0.5, 0.2)), fireP: uniform(new THREE.Vector3(0, 0.4, 0)), ambient: uniform(new THREE.Color(0.05, 0.05, 0.06)),
    // (for the smoke: the sun's direction and its light (colour times irradiance), the sky's radiance as the sky is drawn, and
    // the eye's raise of the fire's light, desert/light.js)
    sunDir: uniform(new THREE.Vector3(0, 1, 0)), sunE: uniform(new THREE.Color(0, 0, 0)), skyL: uniform(new THREE.Color(0, 0, 0)), adapt: ctx.fireAdapt.lit };
  const sparks = createSparks(data, { blackbody, gain, U });
  const smoke = createSmoke(data, { U, noise: flames.noise });
  const flakes = createAshFlakes(data, { blackbody, gain: glowGain, U });
  const shimmer = q.get('fire') === 'noshimmer' ? null : createShimmer();
  group.add(bed.group, flames.mesh, sparks.mesh, smoke.mesh, flakes.mesh);
  if (shimmer) group.add(shimmer.mesh);
  scene.add(group);
  ctx.app?.addPart?.('fire', on => { group.visible = on; });
  if (q.get('firedebug') === 'novol') flames.mesh.visible = false;
  if (q.get('firedebug') === 'nobed') bed.group.visible = false;
  if (q.get('firedebug') === 'nowood') wood.mesh.visible = false;
  F = { data, wood, tinder, flames, pf, bed, heatShare, sparks, smoke, flakes, shimmer, U, gain, coalLight, bedA, bedB, gust, baseGain: gain.value, lightGain: +(q.get('firelight') ?? 1), glowLift: +(q.get('glowlift') ?? 0.28), fireCentre, group, v0: new THREE.Vector3(), v1: new THREE.Vector3(), v2: new THREE.Vector3(), pos: new THREE.Vector3(), quat: new THREE.Quaternion(), mat: new THREE.Matrix4(), scl: new THREE.Vector3(), lastT: null, gustMean: 1.5 };
  window.__fire = { data, gates: data.gates, F };
}

const segWorld = (p, u, pos, quat, out) => {
  // a point on the piece's axis at u (0..1 along it), in the world
  const y = p.y0 + (p.y1 - p.y0) * u - (p.y0 + p.y1) / 2;
  return out.set(0, y, 0).applyQuaternion(quat).add(pos);
};
const fract = x => x - Math.floor(x);
const h1 = (a, b = 0) => fract(Math.sin(a * 12.9898 + b * 78.233) * 43758.5453);

export function update(t, ctx) {
  if (!F) return;
  const { data, wood, flames } = F;
  const segs = data.segmentsAt(t), fire = data.fireAt(t), CH = data.CH, ch = data.ch;
  // ---- a breath (fire.json blows: from the blower's mouth): its out-breath now, and the char's quick heating, which rises with
  // the breath and settles over a second or two after it (the bake's dTb, at the breath's height); the flames near where it
  // strikes flare and lengthen, and lean away from the mouth
  const br = breathNow(data.doc.blows, t);
  if (br.settled > 0 && ch.dTb != null) for (let s = 0; s < data.S; s++) segs[s * CH + ch.Ts] += segs[s * CH + ch.dTb] * br.settled;
  // brightness for the picture: the exposure the page sets for the time of day lifts everything at night; the fire's own light
  // is not lifted as much (a camera exposed for the firelit scene still sees flames near white)
    // (all of the fire's light is in the scene's units, LUX per lux: the exposure the director sets does the rest)
  F.fireCentre.value.set(fire.lights.flame[0], Math.max(fire.flameBase + 0.1, fire.bed.y + 0.08), fire.lights.flame[2]);

  // ---- the wood: each laid piece's state and pose into its row of the texture (a piece not laid, or gone, is hidden)
  const rows = wood.data, W2 = wood.width, PO = wood.POSE;
  const flameList = [];
  for (const p of data.pieces) {
    if (p.shape === 'bundle') {
      // (the tinder draws itself; its flames join the others)
      if (!data.alive(p, t)) continue;
      data.poseAt(p, t, F.pos, F.quat);
      p.segs.forEach((s, k) => { const fl = segs[s * CH + ch.flame]; if (fl > 0.015 && segs[s * CH + ch.mass] > 0.01) flameList.push({ s, p, k, u: p.segU[k], fl, r: p.diameter * 0.3, split: false }); });
      continue;
    }
    const o = p.i * W2 * 4, n = Math.min(p.segs.length, MAXSEG);
    let any = false, lit = false;
    if (data.alive(p, t)) for (let k = 0; k < n; k++) {
      const s = p.segs[k], b = s * CH, A = o + k * 4, B = o + (MAXSEG + k) * 4;
      rows[A] = segs[b + ch.Ts]; rows[A + 1] = segs[b + ch.char]; rows[A + 2] = segs[b + ch.mass]; rows[A + 3] = segs[b + ch.r];
      rows[B] = segs[b + ch.flame]; rows[B + 1] = segs[b + ch.ash]; rows[B + 2] = ch.Q != null ? segs[b + ch.Q] : 0; rows[B + 3] = ch.Tc != null ? segs[b + ch.Tc] : segs[b + ch.Ts] - 300;
      if (segs[b + ch.mass] > 0.004) { any = true; if (segs[b + ch.flame] > 0.015) lit = true; }
    }
    if (!any) { rows[o + PO * 4 + 3] = 0; continue; }
    data.poseAt(p, t, F.pos, F.quat);
    rows.set([F.pos.x, F.pos.y, F.pos.z, lit ? 2 : 1, F.quat.x, F.quat.y, F.quat.z, F.quat.w], o + PO * 4);
    // its flames
    const R = p.diameter / 2, isSplit = p.shape === 'split';
    for (let k = 0; k < n; k++) {
      const s = p.segs[k], fl = segs[s * CH + ch.flame];
      if (fl > 0.015 && segs[s * CH + ch.mass] > 0.01) flameList.push({ s, p, k, u: p.segU[k], fl, r: R * segs[s * CH + ch.r] * (isSplit ? 0.5 : 1), split: isSplit });
    }
  }
  wood.state.needsUpdate = true;
  if (F.tinder) F.tinder.update(t, segs);

  // ---- the flames: a source on each flaming segment (its flame as tall as the bake says), and small ones over hot coals
  const src = [], b = fire.bed;
  flameList.sort((x, y) => y.fl - x.fl);
  for (const f of flameList) {
    if (src.length >= 88) break;
    data.poseAt(f.p, t, F.pos, F.quat);
    if (f.p.shape === 'bundle') {
      const c = segWorld(f.p, f.u, F.pos, F.quat, F.v0);
      // the tinder: fine fuel all alight at once, a ball of flame as wide as the nest and wider, ragged, bright
      const R = f.p.diameter / 2;
      for (let j = 0; j < 3; j++) { const a = j * 2.094 + f.k * 1.1; src.push({ x: c.x + Math.cos(a) * R * 0.55, y: c.y - R * 0.2, z: c.z + Math.sin(a) * R * 0.55, H: f.fl * (0.85 + 0.25 * h1(j, f.k)), W: Math.min(0.2, 0.08 + 0.16 * f.fl), I: 1, kind: 0 }); }
      continue;
    }
    // (the flame rises from the whole of the segment's top: its root line is the segment's length, on the piece's upper side;
    // as wide as the piece and the sheet of flame round it, so each piece's flames stand on that piece)
    const u0 = Math.max(0, f.u - 0.5 / f.p.segs.length), u1 = Math.min(1, f.u + 0.5 / f.p.segs.length);
    const e0 = segWorld(f.p, u0, F.pos, F.quat, F.v0), e1 = segWorld(f.p, u1, F.pos, F.quat, F.v1);
    // (a split's wood lies off its pith edge, toward its bark)
    if (f.split) { F.v2.set(0, 0, f.p.diameter * 0.25).applyQuaternion(F.quat); e0.add(F.v2); e1.add(F.v2); }
    const lift = f.r * 0.75;
    src.push({ x: e0.x, y: e0.y + lift, z: e0.z, x1: e1.x, y1: e1.y + lift, z1: e1.z, H: f.fl, W: Math.min(0.24, 2 * f.r + 0.03 + 0.07 * f.fl), I: Math.min(1, 0.55 + f.fl * 1.5), kind: 0, r: f.r });
  }
  if (b.mass > 0.02 && b.T > 950) {
    const nb = Math.min(8, Math.round(2 + (b.T - 950) / 80));
    for (let j = 0; j < nb; j++) { const a = j * 2.39996, rr = b.R * 0.7 * Math.sqrt((j + 0.5) / nb); const x = b.x + Math.cos(a) * rr, z = b.z + Math.sin(a) * rr, yy = b.y + b.h * (1 - (rr / Math.max(b.R, 1e-3)) ** 2); src.push({ x, y: yy, z, H: 0.05 + 0.04 * h1(j, 2), W: 0.07, I: Math.min(0.6, (b.T - 950) / 500), kind: 1 }); }
  }
  F.src = src;   // (for looking into)
  let lean = fire.lean;
  if (br.b && br.now > 0) {
    // (the breath's momentum at the fire leans the flames away from the mouth; near where it strikes they flare)
    // (by the jet's horizontal share: a breath from straight above presses the flames down and out rather than over)
    const u = 2 / EBAR * br.now, k = 1.4 * u / (u + 1.2), d = br.b.from, a = br.b.at, dx = a[0] - d[0], dy = a[1] - d[1], dz = a[2] - d[2], dl = Math.hypot(dx, dy, dz) || 1, hs = Math.hypot(dx, dz) / dl;
    const l = [lean[0] + k * dx / dl, lean[1], lean[2] + k * dz / dl], ll = Math.hypot(...l); lean = l.map(v => v / ll);
    // (fanned, the fuel burns harder whatever the angle: the flames surge after each out-breath; a breath from above spreads
    // them out as well)
    for (const q of src) { const g = Math.exp(-(((q.x - a[0]) ** 2 + (q.z - a[2]) ** 2) / 0.15 ** 2)) * br.settled; q.H *= 1 + 0.45 * g; q.W = Math.min(0.3, q.W * (1 + (0.1 + 0.25 * (1 - hs)) * g)); q.I = Math.min(1, q.I * (1 + 0.6 * g)); }
  }
  flames.update(src, lean, Math.sin(fire.tilt) * 0.5, [b.x, ctx.camp.groundAt(b.x, b.z), b.z], ctx.camera);

  // ---- jets: the gas finding its way out of the ends of splits, logs and thick sticks (along the grain) and through the
  // cracks in their char, where the piece flames; a few each, from the piece's own seed
  if (F.pf) {
    const jets = [], P = F.v0, D = F.v1, wv = ctx.wind ? ctx.wind(t).vec : [0, 0, 1], wl = Math.hypot(wv[0], wv[2]) || 1;
    F.windDir = [wv[0] / wl, wv[2] / wl];
    for (const f of flameList) {
      const p = f.p, n = p.segs.length, Q = ch.Q != null ? segs[f.s * CH + ch.Q] : 0.3 * f.fl;
      if (p.shape === 'bundle' || !(p.type === 'split' || p.type === 'log' || (p.type === 'stick' && p.diameter >= 0.02)) || Q < 0.05) continue;
      data.poseAt(p, t, F.pos, F.quat);
      const mid = (p.y0 + p.y1) / 2, sq = Math.sqrt(Q), cz = f.split ? p.diameter * 0.25 : 0;
      for (const end of [0, 1]) {
        if (!((end === 0 && f.k === 0) || (end === 1 && f.k === n - 1))) continue;
        const nj = 1 + (Q > 0.6 ? 1 : 0) + (p.diameter > 0.08 ? 1 : 0);
        for (let j = 0; j < nj; j++) {
          const a = 6.2832 * h1(p.i + end * 0.37, j), rad = (f.split ? 0.35 : 0.55) * f.r * Math.sqrt(h1(p.i + end * 0.37, j + 7));
          P.set(Math.sin(a) * rad, (end ? p.y1 : p.y0) - mid, cz + Math.cos(a) * rad).applyQuaternion(F.quat).add(F.pos);
          D.set((h1(p.i, j + 3) - 0.5) * 0.5, end ? 1 : -1, (h1(p.i, j + 5) - 0.5) * 0.5).applyQuaternion(F.quat).normalize();
          jets.push({ p: [P.x, P.y, P.z], d: [D.x, D.y, D.z], len: (0.008 + 0.016 * sq) * (0.7 + 0.6 * h1(p.i, j + 11)), w: 0.006 + 0.005 * sq, seed: h1(p.i + end, j + 13) * 100, s: Math.min(1, 0.45 + Q) });
        }
      }
      // (a crack: on the upper side of a split's or a log's flaming segment)
      if ((p.type === 'split' || p.type === 'log') && Q > 0.35) {
        let best = null, by = -2;
        for (let j = 0; j < 4; j++) {
          const a = f.split ? (h1(f.s, j) - 0.5) * 1.4 : 6.2832 * h1(f.s, j);
          D.set(Math.sin(a), 0, Math.cos(a)).applyQuaternion(F.quat);
          // (on its upper side, and on the windward side, where the draft feeds the char and little flame hides it)
          const sc = D.y + 0.3 * h1(f.s, j + 9) - 0.5 * (D.x * F.windDir[0] + D.z * F.windDir[1]);
          if (sc > by) { by = sc; best = a; }
        }
        const yl = p.y0 + (p.y1 - p.y0) * (f.u + (h1(f.s, 21) - 0.5) / n * 0.8) - mid, rr = f.split ? p.diameter * 0.5 * 0.95 : f.r;
        D.set(Math.sin(best), 0, Math.cos(best));
        P.set(D.x * rr, yl, D.z * rr).applyQuaternion(F.quat).add(F.pos);
        D.applyQuaternion(F.quat);
        jets.push({ p: [P.x, P.y, P.z], d: [D.x, D.y, D.z], len: 0.007 + 0.012 * sq, w: 0.005 + 0.004 * sq, seed: h1(f.s, 23) * 100, s: Math.min(1, 0.35 + Q * 0.8) });
      }
    }
    F.pf.update(jets); F.jets = jets;
  }

  // ---- the bed of coals; it breathes more in the gusts
  const w = ctx.wind ? ctx.wind(t) : { speed: 1.5, vec: [0, 0, 1.5] };
  F.gustMean += (w.speed - F.gustMean) * 0.01;
  const gust = Math.min(2, Math.max(0.3, w.speed / Math.max(F.gustMean, 0.3)));
  { const rgb = cctToRGB(fire.colourTemp), E = fire.lumens / (4 * Math.PI) * LUX / 0.35 ** 2 / Math.PI;   // (the fire's light from 35 cm off)
    F.bed.set(b, 0.6 + gust * 0.6, 0.7 + gust * 0.5, rgb.map(c => c * E), w.vec); }
  F.bed.time(t);
  if (F.heatShare && ctx.groundBurn) ctx.groundBurn.heat.value = F.heatShare(t);
  // (the coals' light from where the glowing coals lie now)
  const gl = F.bed.glow(t);
  // (the wood on the coals takes their heat; the draft's breath in its glow, as in the bed's)
  F.bedA.value.set(b.x, ctx.camp.groundAt(b.x, b.z), b.z, Math.max(0.05, b.R) * 1.05);
  F.bedB.value.set(b.h, Math.min(b.T, 1320), b.mass > 0.01 ? 1 : 0, 0);
  // (its phase runs on real time, quicker in a gust, so the glow breathes at the same pace whatever the story's clock does)
  F.breath = (F.breath ?? 0) + Math.min(0.1, ctx.dt ?? 0.016) * 0.45 * (0.7 + gust * 0.5);
  F.gust.value.set(0.6 + gust * 0.5, F.breath);
  // (what the coals light from below: their glowing top, as a broad source)
  F.coalLight.value.set(gl[0], gl[1] + 0.02, gl[2], b.mass > 0.01 ? Math.min(1, ((Math.min(b.T, 1300) * 0.86 - 750) / 450) ** 3) * 0.004 : 0);

  // ---- the shimmer over the plume: as wide as the fire, from the flames' root to well over their tips, stronger the hotter
  if (F.shimmer) F.shimmer.set([fire.lights.flame[0], Math.max(fire.flameBase, b.y + b.h), fire.lights.flame[2]], Math.max(0.45, fire.D * 1.3), fire.flameHeight * 1.5 + 0.7, Math.min(1, Math.max(0, (fire.hrr - 1) / 40)));

  // ---- sparks and smoke: their clock
  const rate = ctx.clock?.playing ? Math.max(1, Math.abs(ctx.clock.rate ?? 1)) : 1;
  F.U.t.value = t; F.U.rate.value = rate; F.U.wind.value.set(w.vec[0], w.vec[2]);
  F.smoke.update?.(t, rate);
  F.U.fireTop.value = fire.flameBase + fire.flameHeight;
  const cct = fire.colourTemp;
  // (the fire's light for the smoke: its luminous intensity in the scene's units, from the flames' middle, at its colour)
  // (as the scene's fire lights have it, desert/light.js: the eye's raise in the intensity, the colour at a luminance of 1
  // as the eye takes it; before the page's light has run once, the blackbody's own colour)
  F.U.fireI.value = fire.lumens / (4 * Math.PI) * LUX * (ctx.fireAdapt?.lit.value ?? 1);
  F.U.fireP.value.set(fire.lights.flame[0], fire.lights.flame[1] + 0.2, fire.lights.flame[2]);
  const fl0 = ctx.lights?.fire?.[0];
  if (fl0 && fl0.intensity > 0) F.U.fireCol.value.copy(fl0.color);
  else { const c = cctToRGB(cct), Y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] || 1; F.U.fireCol.value.setRGB(c[0] / Y, c[1] / Y, c[2] / Y); }
  // (the sun and the sky as the smoke sees them)
  const st = ctx.sky?.state;
  if (st) {
    F.U.sunDir.value.copy(st.sunDir); F.U.sunE.value.copy(st.sunColor).multiplyScalar(st.sunLux ?? 0);
    F.U.skyL.value.copy(st.zenith).multiplyScalar(st.boost ?? 1);
  }
  // (the sky's light as a radiance: a hemisphere light's colour times its intensity, the sky's half)
  const sky = ctx.lights?.sky; if (sky) F.U.ambient.value.copy(sky.color).multiplyScalar(sky.intensity);

  // ---- the fire's light for the scene: its strength (radiant watts), colour and three points (the flames' middle, the
  // glow's, the flames' upper part), flickering at the flames' puffing rate
  const tr = performance.now() / 1000, fq = fire.flickerFreq;
  const flick = 1 + fire.flickerAmp * (0.55 * Math.sin(tr * fq * 6.283 + Math.sin(tr * 1.7) * 2) + 0.3 * Math.sin(tr * fq * 2.3 * 6.283 + 1.3) + 0.15 * Math.sin(tr * 13.1));
  const flameW = fire.watts - 0, glowShare = Math.min(1, fire.hrrGlow / Math.max(fire.hrr, 1e-3));
  const L = fire.lights;
  const candela = fire.lumens * flick / (4 * Math.PI) * F.lightGain;
  ctx.fireLight = {
    // (candela: the fire's luminous intensity, as a point light's intensity in the scene's units; intensity: the same, for a
    // reader that scales it by 0.02)
    candela: candela * LUX, intensity: candela * LUX / 0.02, lumens: fire.lumens * flick, cd: candela, colourTemp: cct,
    // (the same without the flicker: what an eye adapts to)
    steady: fire.lumens / (4 * Math.PI) * F.lightGain * LUX,
    rgb: cctToRGB(cct),
    // (a flame is a broad source: a point light inside the wood would light the wood next to it without limit, so the
    // points stand off above the flames' middle and the coals)
    // (the glow's point sits over the coals, about level with the logs: high enough that it lights the ring's stones from a
    // little above, not grazing their tops; the logs' undersides take the coals' glow in their own shading)
    points: [[L.flame[0], L.flame[1] + 0.35, L.flame[2], (1 - glowShare) * 0.55 + 0.1], [gl[0], gl[1] + F.glowLift, gl[2], glowShare * 0.6 + 0.15], [L.top[0], L.top[1] + 0.3, L.top[2], (1 - glowShare) * 0.3 + 0.05]],
  };
  F.lastT = t;
}

// the colour of light at a colour temperature (linear sRGB, max 1), from the bake's blackbody table
let BB = null;
function cctToRGB(T) {
  if (!F) return [1, 0.5, 0.2];
  BB ??= F.data.blackbody;
  const u = Math.max(0, Math.min(BB.n - 1.001, (T - BB.T0) / (BB.T1 - BB.T0) * (BB.n - 1))), i = Math.floor(u), f = u - i;
  return [0, 1, 2].map(c => BB.rgb[i * 3 + c] * (1 - f) + BB.rgb[(i + 1) * 3 + c] * f);
}

// a breath's out-breath as the solver has it (campfire.js): nothing in the first 38 % of [t0, t1] (the in-breath), then rising at
// once and tailing off; `now` is it now, `settled` the char's response, following it up and easing back over about 0.8 s
const breathOf = (b, t) => { const u = (t - b.t0) / Math.max(b.t1 - b.t0, 1e-3); if (u < 0.38 || u > 1) return 0; const v = (u - 0.38) / 0.62; return Math.min(1, v / 0.12) * (1 - 0.55 * v); };
let EBAR = 0; for (let k = 0; k < 2000; k++) EBAR += breathOf({ t0: 0, t1: 1 }, (k + 0.5) / 2000) / 2000;
function breathNow(blows, t) {
  if (!blows?.length) return { b: null, now: 0, settled: 0 };
  let b = null; for (const q of blows) if (t >= q.t0 && t <= q.t1 + 3) b = q;
  if (!b || !b.from) return { b: null, now: 0, settled: 0 };
  let now = 0, settled = 0;
  for (const q of blows) if (t >= q.t0 && t <= q.t1 + 3) { now = Math.max(now, breathOf(q, t)); for (let k = 0; k <= 12; k++) settled = Math.max(settled, breathOf(q, t - k * 0.2) * Math.exp(-k * 0.2 / 0.8)); }
  return { b, now, settled };
}
