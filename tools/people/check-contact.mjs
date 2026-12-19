// The two campers against each other and against the piles, as the page plays their baked motion (every frame and halfway
// between): web/public/data/people/contact.json, which scenes/people.ts checks.
//   node --import ./tools/register.mjs tools/people/check-contact.mjs [dir of the anim files] [t0] [t1]
// - campersApart: every capsule of one camper's body (the clothed body, the hat's brim and crown, the cap's bill, the
//   ponytail: the capsules each body is kept out of itself with, tools/people/capsules.mjs) against every capsule of the
//   other's. No allowance but the capsules' fit to the clothed mesh, CAPSULE_FIT.
// - piles: each camper's shins (the knees down to the ankles) and feet against every piece still lying on the woodpile or
//   the kindling heaps (until it is picked up): a stick or a log as a capsule along it, a split as the box of its wedge
//   (scenes/people/geom.ts's shapes, as the lay and the tosses are checked). The same fit.
// Written by the motion bake (tools/people/bake-motion.mjs, both campers) after both are baked; run alone on any pair of
// anims (an older bake: its dir; ACTIONS_IN: the actions.json it was baked from).
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRig, ROLES_MAKEHUMAN } from 'daedala/character/rig';
import { unpackClip, createSampler } from 'daedala/character/clip';
import { worldFromLocal, posed, pairDepth } from 'daedala/character/collide';
import { fitCapsules } from './capsules.mjs';
import { shapeOf, capsuleInto } from '../../scenes/people/geom.ts';

const ROOT = new URL('../../', import.meta.url).pathname, DATA = join(ROOT, 'web/public/data');
const [dir = join(DATA, 'people'), a0, a1] = process.argv.slice(2);
// (the capsules' fit to the clothed mesh: each fitted to its segment's cloth and skin vertices by a percentile)
export const CAPSULE_FIT = 0.002;
const PACK = process.env.PEOPLE_PACK_DIR ?? join(DATA, 'people');
const ACT = JSON.parse(readFileSync(process.env.ACTIONS_IN ?? join(DATA, 'actions.json'), 'utf8')), camp = JSON.parse(readFileSync(join(DATA, 'camp.json'), 'utf8'));
const T = { f32: Float32Array, u8: Uint8Array, u16: Uint16Array, u32: Uint32Array, i16: Int16Array };
const pack = base => { const H = JSON.parse(readFileSync(base + '.json', 'utf8')), bin = readFileSync(base + '.bin'); return { H, get: o => new T[o.type](bin.buffer.slice(bin.byteOffset + o.offset, bin.byteOffset + o.offset + o.count * T[o.type].BYTES_PER_ELEMENT)) }; };
const camper = id => {
  const C = pack(join(PACK, id)), rig = createRig(C.H.skeleton, { roles: ROLES_MAKEHUMAN }), caps = fitCapsules(id, rig, PACK);
  const A = pack(join(dir, `anim-${id}`)), pathOf = n => { let o = A.H; for (const k of n.split('.')) o = o?.[k]; return o; };
  const clip = unpackClip(A.H.clip, n => A.get(pathOf(`clip.${n}`))), sm = createSampler(clip);
  const q = new Float32Array(rig.count * 4), r = new Float32Array(3);
  const legs = caps.caps.map((c, i) => (/^(shin|foot)[LR]$/.test(c.name) ? i : -1)).filter(i => i >= 0);
  return { id, rig, caps, clip, legs, at: t => { sm.sample(t, q, r); return worldFromLocal(rig, q, r); } };
};
const A = camper('camperA'), B = camper('camperB');
const fps = A.clip.fps, t0 = a0 != null ? +a0 : Math.max(A.clip.t0, B.clip.t0), t1 = a1 != null ? +a1 : Math.min(A.clip.t0 + (A.clip.frames - 1) / fps, B.clip.t0 + (B.clip.frames - 1) / fps);

// the pieces lying on the piles, each until it is picked up
const picked = new Map(ACT.fuel.map(f => [f.from?.id ?? f.id, f.tPick]));
const pieces = [...camp.woodpile.pieces, ...camp.kindling.pieces, ...(camp.kindling.tinder ? [{ ...camp.kindling.tinder, type: 'tinder', length: camp.kindling.tinder.size?.[0] ?? 0.16, diameter: 0.092, quat: [0, 0, -Math.SQRT1_2, Math.SQRT1_2] }] : [])]
  .map(p => ({ id: p.id, until: picked.get(p.id) ?? Infinity, shape: shapeOf(p.type, p.length, p.diameter, { pos: p.pos, quat: p.quat }) }));
const piles = [camp.woodpile.pos, camp.kindling.pos].map(p => [p[0], p[2]]);
// how far a posed capsule goes into a piece (scenes/people/geom.ts's capsuleInto: a capsule exactly, a split's box by the
// capsule's axis sampled every 1.5 cm, a tapered one too)
const intoPiece = (c, s) => capsuleInto(c.a, c.b, c.r, s, c.rb ?? c.r);
const apart = { samples: 0, close: 0, overLimit: 0, maxOver: 0, worst: new Map() }, pile = Object.fromEntries([A, B].map(P => [P.id, { overLimit: 0, maxOver: 0, worst: new Map() }]));
// (the stretches of time with anything over: from, to, samples, the deepest pair)
const stretches = { apart: [], camperA: [], camperB: [] };
const stretch = (list, t, key, depth) => { const last = list[list.length - 1]; if (last && t - last.to < 0.25) { last.to = +t.toFixed(3); last.samples++; if (depth > last.depth) { last.depth = +depth.toFixed(4); last.pair = key; } } else list.push({ from: +t.toFixed(3), to: +t.toFixed(3), samples: 1, depth: +depth.toFixed(4), pair: key }); };
const note = (W, key, depth, t) => { const cur = W.get(key); if (!cur || depth > cur.depth) W.set(key, { pair: key, depth: +depth.toFixed(4), t: +t.toFixed(3), samples: (cur?.samples ?? 0) }); };
for (let i = 0; t0 + i / (2 * fps) <= t1 + 1e-9; i++) {
  const t = t0 + i / (2 * fps), wa = A.at(t), wb = B.at(t);
  apart.samples++;
  // the two bodies, when they are within reach of each other at all (pelvises under 2.6 m apart)
  const pa = wa.pos[0], pb = wb.pos[0];
  if (Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]) < 2.6) {
    apart.close++;
    const PA = posed(A.caps, wa), PB = posed(B.caps, wb);
    for (const ca of PA) for (const cb of PB) {
      const { depth } = pairDepth(ca, cb); if (depth <= 0) continue;
      const key = `A.${ca.name}|B.${cb.name}`; note(apart.worst, key, depth, t);
      if (depth > CAPSULE_FIT) { apart.overLimit++; apart.worst.get(key).samples++; apart.maxOver = Math.max(apart.maxOver, depth - CAPSULE_FIT); stretch(stretches.apart, t, key, depth); }
    }
  }
  // the legs and the piles, near a pile
  for (const [P, w] of [[A, wa], [B, wb]]) {
    const p = w.pos[0]; if (!piles.some(c => Math.hypot(p[0] - c[0], p[2] - c[1]) < 1.6)) continue;
    const PP = posed(P.caps, w);
    for (const i of P.legs) for (const pc of pieces) {
      if (t >= pc.until) continue;
      const depth = intoPiece(PP[i], pc.shape); if (depth <= 0) continue;
      const R = pile[P.id], key = `${PP[i].name}|${pc.id}`; note(R.worst, key, depth, t);
      if (depth > CAPSULE_FIT) { R.overLimit++; R.worst.get(key).samples++; R.maxOver = Math.max(R.maxOver, depth - CAPSULE_FIT); stretch(stretches[P.id], t, key, depth); }
    }
  }
}
const list = W => [...W.values()].sort((a, b) => b.depth - a.depth).slice(0, 12);
const out = {
  version: 1,
  what: 'the two campers against each other, and each camper\'s shins and feet against the pieces still on the piles, as the page plays the baked motion (every frame and halfway between); depths in metres past the capsules\' fit',
  t0, t1, fit: CAPSULE_FIT,
  campersApart: { samples: apart.samples, close: apart.close, overLimit: apart.overLimit, maxOver: +apart.maxOver.toFixed(4), worst: list(apart.worst), stretches: stretches.apart },
  piles: Object.fromEntries(Object.entries(pile).map(([id, R]) => [id, { overLimit: R.overLimit, maxOver: +R.maxOver.toFixed(4), worst: list(R.worst), stretches: stretches[id] }])),
};
const OUT = process.env.CONTACT_OUT ?? (a0 != null || a1 != null ? null : join(dir, 'contact.json'));
if (OUT) writeFileSync(OUT, JSON.stringify(out));
console.log(`contact: ${apart.samples} samples (${apart.close} with the two near); campers apart: ${out.campersApart.overLimit} over, ${out.campersApart.maxOver} m at most; piles: A ${out.piles.camperA.overLimit} over (${out.piles.camperA.maxOver}), B ${out.piles.camperB.overLimit} (${out.piles.camperB.maxOver})${OUT ? ' -> ' + OUT : ''}`);
for (const w of stretches.apart) console.log(`  apart ${w.from}-${w.to}: ${w.samples} samples, ${(w.depth * 100).toFixed(1)} cm (${w.pair})`);
for (const id of ['camperA', 'camperB']) for (const w of stretches[id]) console.log(`  pile ${id} ${w.from}-${w.to}: ${w.samples} samples, ${(w.depth * 100).toFixed(1)} cm (${w.pair})`);
