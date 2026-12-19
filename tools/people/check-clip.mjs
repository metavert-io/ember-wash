// A camper's baked motion checked as the page plays it (any anim-<id>.json + .bin, e.g. an older bake for comparison):
// the body passing into itself (Daedala's capsules fitted to the camper, every frame and halfway between) and the fire's
// heat on the hands, wrists and forearms (the fire bake's heat field).
//   node --import ./tools/register.mjs tools/people/check-clip.mjs camperA [dir of the anim files] [t0] [t1]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRig, ROLES_MAKEHUMAN } from 'daedala/character/rig';
import { unpackClip, createSampler } from 'daedala/character/clip';
import { clipPenetration, worldFromLocal } from 'daedala/character/collide';
import { fitCapsules } from './capsules.mjs';
import { hazardGrid, exposure } from 'daedala/character/hazard';
import { lerp } from 'daedala/character/math';
import { campApi } from '../../web/src/shared/camp.js';

const ROOT = new URL('../../', import.meta.url).pathname, DATA = join(ROOT, 'web/public/data');
const [id = 'camperA', dir = join(DATA, 'people'), a0, a1] = process.argv.slice(2);
const camp = campApi(JSON.parse(readFileSync(join(DATA, 'camp.json'), 'utf8')));
const T = { f32: Float32Array, u8: Uint8Array, u16: Uint16Array, u32: Uint32Array, i16: Int16Array };
const pack = base => { const H = JSON.parse(readFileSync(base + '.json', 'utf8')), bin = readFileSync(base + '.bin'); return { H, get: o => new T[o.type](bin.buffer.slice(bin.byteOffset + o.offset, bin.byteOffset + o.offset + o.count * T[o.type].BYTES_PER_ELEMENT)) }; };
// (PEOPLE_PACK_DIR: the character pack the bake was made with, when checking an older bake)
const PACK = process.env.PEOPLE_PACK_DIR ?? join(DATA, 'people');
const C = pack(join(PACK, id)), rig = createRig(C.H.skeleton, { roles: ROLES_MAKEHUMAN });
// (the same capsules the motion bake keeps the body out of itself with: the clothed body, the hat's brim and crown, the
// cap's bill, the ponytail)
const caps = fitCapsules(id, rig, PACK);
const A = pack(join(dir, `anim-${id}`));
const pathOf = n => { let o = A.H; for (const k of n.split('.')) o = o?.[k]; return o; };
const clip = unpackClip(A.H.clip, n => A.get(pathOf(`clip.${n}`))), sm = createSampler(clip);
const t0 = a0 != null ? +a0 : clip.t0, t1 = a1 != null ? +a1 : clip.t0 + (clip.frames - 1) / clip.fps;
const SOFT = Object.fromEntries(['abdomenL', 'abdomenR', 'chestL', 'chestR'].flatMap(a => ['thighL', 'thighR'].map(b => [`${a}|${b}`, 0.03])));
const pen = clipPenetration(rig, caps, (t, q, r) => sm.sample(t, q, r), { t0, t1, step: 1 / clip.fps, limit: 0.005, allow: SOFT });
console.log(`${id}: ${pen.samples} samples, ${pen.overLimit} over the limit, the worst ${pen.maxOver} m past it`);
for (const w of pen.worst.slice(0, 10)) console.log('  ', JSON.stringify(w));
console.log('  by count:', pen.worst.filter(w => w.frames).sort((a, b) => b.frames - a.frames).slice(0, 10).map(w => `${w.pair} ${w.frames} (${w.depth} at ${w.t})`).join('; '));
// heat
const F = JSON.parse(readFileSync(join(DATA, 'fire/fire.json'), 'utf8')).heat, raw = readFileSync(join(DATA, 'fire', F.file)), n = F.nx * F.ny * F.nz, frames = Math.floor(raw.length / (2 * n)), values = new Float32Array(frames * n);
for (let i = 0; i < frames * n; i++) values[i] = (raw[i * 2] / 255) ** 2 * 100 + Math.max(0, 280 + raw[i * 2 + 1] / 255 * 1000 - 310) * 0.025;
const SR = JSON.parse(readFileSync(join(DATA, 'fire/fire.json'), 'utf8')).series, hrr = t => SR.hrr[Math.max(0, Math.min(SR.hrr.length - 1, Math.round((t - (SR.t?.[0] ?? 0)) / SR.every)))] ?? 0;
const heat = hazardGrid({ dims: [F.nx, F.ny, F.nz], min: F.min, max: F.max, every: F.every, values, order: 'xzy', centre: [0, 0.15, 0], ground: (x, z) => camp.groundAt(x, z), far: (p, t, d) => 0.35 * hrr(t) / (4 * Math.PI * d * d), farFrom: 0.6, farBy: 1.2 });
// (the other model, for comparison: the heat grid's edge value falling off as 1/d^2 all the way out)
const heatEdge = hazardGrid({ dims: [F.nx, F.ny, F.nz], min: F.min, max: F.max, every: F.every, values, order: 'xzy', centre: [0, 0.15, 0], ground: (x, z) => camp.groundAt(x, z) });
const ACT = JSON.parse(readFileSync(process.env.ACTIONS_IN ?? join(DATA, 'actions.json'), 'utf8')), ign = ACT.ignition?.t ?? 0;
const series = { handL: [], handR: [], wristL: [], wristR: [], forearmL: [], forearmR: [] }, q = new Float32Array(rig.count * 4), r = new Float32Array(3);
const seriesEdge = Object.fromEntries(Object.keys(series).map(k => [k, []]));
const body = { face: [], chest: [], faceEdge: [], chestEdge: [], handEdge: [] };
for (let t = Math.max(t0, ign); t <= t1; t += 1 / 30) {
  sm.sample(t, q, r); const w = worldFromLocal(rig, q, r);
  for (const s of ['L', 'R']) {
    const S = rig.roles.sides[s], mid = S.fingers.middle?.[0], at = { wrist: w.pos[S.hand], hand: w.pos[mid], forearm: lerp(w.pos[S.forearm], w.pos[S.hand], 0.5) };
    for (const [k, p] of Object.entries(at)) { series[k + s].push([t, heat(p, t)]); seriesEdge[k + s].push([t, heatEdge(p, t)]); }
  }
  const head = w.pos[rig.roles.head], chest = w.pos[rig.roles.spine[rig.roles.spine.length - 1]], hr = w.pos[rig.roles.sides.R.fingers.middle[0]];
  body.face.push([t, heat(head, t)]); body.chest.push([t, heat(chest, t)]); body.faceEdge.push([t, heatEdge(head, t)]); body.chestEdge.push([t, heatEdge(chest, t)]); body.handEdge.push([t, heatEdge(hr, t)]);
}
for (const [k, v] of Object.entries(series)) { const e = exposure(v, { peak: 10, peakFor: 1, sustained: 3, window: 5 }), f = exposure(seriesEdge[k], { peak: 10, peakFor: 1, sustained: 3, window: 5 }); console.log(`  ${k.padEnd(9)} peak ${e.peak.toFixed(1)} at ${e.peakAt?.toFixed(1)}; longest over 10: ${e.longestOverPeak.toFixed(2)} s at ${e.longestAt?.toFixed(1)}; 5 s average max ${e.sustainedMax.toFixed(2)} at ${e.sustainedAt?.toFixed(1)} | 1/d^2: peak ${f.peak.toFixed(1)}, over 10 ${f.longestOverPeak.toFixed(2)} s, 5 s avg ${f.sustainedMax.toFixed(2)}`); }
// per beat: each piece this camper puts on (from 6 s before its tPlace to 3 s after) and the roasting; under both models
// of the heat beyond the fire bake's heat grid (r 0.6 m): blended by 1.2 m into a point source of the fire's own heat
// release (the one
// the bake steers by), and the grid's edge value falling off as 1/d^2 all the way out
const beats = [];
for (const f of ACT.fuel.filter(f => f.by === id && f.tPlace >= ign)) beats.push({ name: `${f.phase} ${f.id}`, t0: f.tPlace - 6, t1: f.tPlace + 3 });
for (const r of ACT.roasting.filter(r => r.actor === id)) beats.push({ name: `roasting ${r.food}`, t0: r.tStart, t1: r.tEnd });
const worstOf = (S, b) => {
  let worst = null;
  for (const [k, v] of Object.entries(S)) {
    const w = v.filter(([t]) => t >= b.t0 && t <= b.t1); if (!w.length) continue;
    const e = exposure(w, { peak: 10, peakFor: 1, sustained: 3, window: 5 });
    if (!worst || e.sustainedMax > worst.sustainedMax || (e.sustainedMax === worst.sustainedMax && e.peak > worst.peak)) worst = { part: k, ...e };
  }
  return worst;
};
const merged = new Map();
for (const b of beats) {
  const key = b.name.replace(/\d+$/, '').replace(/(finger|pencil|wrist)\d*/, '$1');
  const A_ = worstOf(series, b), E_ = worstOf(seriesEdge, b); if (!A_) continue;
  const m = merged.get(key) ?? { n: 0 };
  m.n++; m.overB = (m.overB ?? 0) + (A_.ok ? 0 : 1); m.overE = (m.overE ?? 0) + (E_.ok ? 0 : 1);
  if (!m.blend || A_.sustainedMax > m.blend.sustainedMax || (!A_.ok && m.blend.ok)) m.blend = { ...A_, beat: b.name };
  if (!m.edge || E_.sustainedMax > m.edge.sustainedMax || (!E_.ok && m.edge.ok)) m.edge = { ...E_, beat: b.name };
  merged.set(key, m);
}
const fmt = e => `${e.part.padEnd(9)} peak ${e.peak.toFixed(1).padStart(5)}, over 10 for ${e.longestOverPeak.toFixed(2)} s, 5 s avg ${e.sustainedMax.toFixed(2).padStart(5)} ${e.ok ? 'ok  ' : 'OVER'}`;
console.log('  per beat (the worst part; beats of a kind merged: n), near-to-far blend | plain 1/d^2:');
for (const [k, m] of merged) console.log(`    ${k.padEnd(16)} n ${String(m.n).padStart(2)} over ${m.overB}|${m.overE}  ${m.blend.beat.padEnd(17)} ${fmt(m.blend)} | ${m.edge.beat.padEnd(17)} ${fmt(m.edge)}`);
if (process.env.HEAT_JSON) console.log('HEAT_JSON ' + JSON.stringify([...merged].map(([k, m]) => ({ kind: k, n: m.n, overBlend: m.overB, overEdge: m.overE, blend: { beat: m.blend.beat, part: m.blend.part, peak: +m.blend.peak.toFixed(2), over10: +m.blend.longestOverPeak.toFixed(2), avg5: +m.blend.sustainedMax.toFixed(2), ok: m.blend.ok }, edge: { beat: m.edge.beat, part: m.edge.part, peak: +m.edge.peak.toFixed(2), over10: +m.edge.longestOverPeak.toFixed(2), avg5: +m.edge.sustainedMax.toFixed(2), ok: m.edge.ok } }))));

// seated, at the hottest hour (the hour of the evening with the highest mean heat release), and the hot-dog hands: both
// models
const seatedSpans = ACT.actions.filter(a => a.actor === id && a.kind === 'sit' && !a.target?.at).map(a => [a.t0 + 2, a.t1 - 2]);
let best = 0, hour = [0, 3600]; for (let h0 = 0; h0 + 600 <= ACT.T_END; h0 += 60) { let m = 0, n = 0; for (let t = h0; t < h0 + 600; t += 5) { m += hrr(t); n++; } if (m / n > best) { best = m / n; hour = [h0, h0 + 600]; } }
const within = (v, spans) => v.filter(([t]) => spans.some(([a, b]) => t >= a && t <= b));
const hotSeated = seatedSpans.map(([a, b]) => [Math.max(a, hour[0]), Math.min(b, hour[1])]).filter(([a, b]) => b > a);
const ex5 = v => exposure(v, { peak: 10, peakFor: 1, sustained: 3, window: 5 });
console.log(`  seated at the hottest 10 minutes (${hour[0]}-${hour[1]} s, ${best.toFixed(0)} kW mean): face ${ex5(within(body.face, hotSeated)).sustainedMax.toFixed(2)} (1/d^2 from the edge: ${ex5(within(body.faceEdge, hotSeated)).sustainedMax.toFixed(2)}), chest ${ex5(within(body.chest, hotSeated)).sustainedMax.toFixed(2)} (${ex5(within(body.chestEdge, hotSeated)).sustainedMax.toFixed(2)}), right hand ${ex5(within(series.handR, hotSeated)).sustainedMax.toFixed(2)} (${ex5(within(body.handEdge, hotSeated)).sustainedMax.toFixed(2)}) kW/m2, 5 s average at most`);
const roast = ACT.roasting.filter(r => r.actor === id).map(r => [r.tStart, r.tEnd]);
if (roast.length) console.log(`  roasting: right hand 5 s average at most ${ex5(within(series.handR, roast)).sustainedMax.toFixed(2)} (1/d^2 from the edge: ${ex5(within(body.handEdge, roast)).sustainedMax.toFixed(2)}), face ${ex5(within(body.face, roast)).sustainedMax.toFixed(2)} (${ex5(within(body.faceEdge, roast)).sustainedMax.toFixed(2)}) kW/m2`);
