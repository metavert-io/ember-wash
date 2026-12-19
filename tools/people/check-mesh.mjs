// Stray triangles on a camper (fins, spikes): every part's triangles in the rest pose (an edge far longer than its
// neighbours') and skinned through the evening as the page plays it (an edge stretched far past its rest length means a
// vertex weighted to the wrong bone). Prints the offenders with where and when; exits 1 if there are any.
//   node --import ./tools/register.mjs tools/people/check-mesh.mjs camperA [every s]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRig, ROLES_MAKEHUMAN, skinMatrices } from 'daedala/character/rig';
import { unpackClip, createSampler } from 'daedala/character/clip';
import { worldFromLocal } from 'daedala/character/collide';

const ROOT = new URL('../../', import.meta.url).pathname, DATA = join(ROOT, 'web/public/data');
const [id = 'camperA', every = '2'] = process.argv.slice(2);
const T = { f32: Float32Array, u8: Uint8Array, u16: Uint16Array, u32: Uint32Array, i16: Int16Array };
const pack = base => { const H = JSON.parse(readFileSync(base + '.json', 'utf8')), bin = readFileSync(base + '.bin'); return { H, get: o => new T[o.type](bin.buffer.slice(bin.byteOffset + o.offset, bin.byteOffset + o.offset + o.count * T[o.type].BYTES_PER_ELEMENT)) }; };
// (PEOPLE_PACK_DIR: a character pack built elsewhere, to compare)
const C = pack(join(process.env.PEOPLE_PACK_DIR ?? join(DATA, 'people'), id)), rig = createRig(C.H.skeleton, { roles: ROLES_MAKEHUMAN });
const A = pack(join(process.env.ANIM_DIR ?? join(DATA, 'people'), `anim-${id}`)), pathOf = n => { let o = A.H; for (const k of n.split('.')) o = o?.[k]; return o; };
const clip = unpackClip(A.H.clip, n => A.get(pathOf(`clip.${n}`))), sm = createSampler(clip);
const parts = C.H.parts.map(p => ({ name: p.name, P: C.get(p.position), SI: C.get(p.skinIndex), SW: C.get(p.skinWeight), I: C.get(p.index) }));
let bad = 0;
// rest pose: edges against the part's own typical edge
for (const p of parts) {
  const L = [];
  for (let i = 0; i < p.I.length; i += 3) for (let e = 0; e < 3; e++) { const a = p.I[i + e], b = p.I[i + (e + 1) % 3]; L.push(Math.hypot(p.P[a * 3] - p.P[b * 3], p.P[a * 3 + 1] - p.P[b * 3 + 1], p.P[a * 3 + 2] - p.P[b * 3 + 2])); }
  const s = L.slice().sort((x, y) => x - y), med = s[s.length >> 1], max = s[s.length - 1];
  const long = L.filter(l => l > Math.max(0.08, med * 12)).length;
  if (long) { bad++; console.log(`  rest: ${p.name}: ${long} edges over ${(Math.max(0.08, med * 12) * 100).toFixed(1)} cm (the longest ${(max * 100).toFixed(1)} cm, typical ${(med * 100).toFixed(2)} cm)`); }
}
// skinned: an edge stretched past 2.5x its rest length (and over 4 cm)
const q = new Float32Array(rig.count * 4), r = new Float32Array(3), M = new Float32Array(rig.count * 16);
const skin = (p, v, out) => {
  const x = p.P[v * 3], y = p.P[v * 3 + 1], z = p.P[v * 3 + 2]; out[0] = out[1] = out[2] = 0;
  for (let k = 0; k < 4; k++) { const w = p.SW[v * 4 + k] / 255; if (!w) continue; const m = p.SI[v * 4 + k] * 16; out[0] += w * (M[m] * x + M[m + 4] * y + M[m + 8] * z + M[m + 12]); out[1] += w * (M[m + 1] * x + M[m + 5] * y + M[m + 9] * z + M[m + 13]); out[2] += w * (M[m + 2] * x + M[m + 6] * y + M[m + 10] * z + M[m + 14]); }
};
const worst = new Map(), pa = [0, 0, 0], pb = [0, 0, 0];
const tEnd = clip.t0 + (clip.frames - 1) / clip.fps;
for (let t = Math.max(0, clip.t0); t <= tEnd; t += +every) {
  sm.sample(t, q, r); skinMatrices(rig, worldFromLocal(rig, q, r), M);
  for (const p of parts) {
    for (let i = 0; i < p.I.length; i += 3) for (let e = 0; e < 3; e++) {
      const a = p.I[i + e], b = p.I[i + (e + 1) % 3];
      const l0 = Math.hypot(p.P[a * 3] - p.P[b * 3], p.P[a * 3 + 1] - p.P[b * 3 + 1], p.P[a * 3 + 2] - p.P[b * 3 + 2]);
      skin(p, a, pa); skin(p, b, pb);
      const l = Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]);
      if (l > 0.04 && l > l0 * 2.5) { const k = `${p.name}:${Math.min(a, b)}-${Math.max(a, b)}`, w = worst.get(k); if (!w || l / l0 > w.ratio) worst.set(k, { part: p.name, a, b, ratio: +(l / l0).toFixed(1), length: +l.toFixed(3), t: +t.toFixed(1) }); }
    }
  }
}
const list = [...worst.values()].sort((x, y) => y.ratio - x.ratio);
if (list.length) { bad++; console.log(`  skinned: ${list.length} edges stretched past 2.5x (and 4 cm); the worst:`); for (const w of list.slice(0, 15)) console.log('   ', JSON.stringify(w)); }
console.log(`${id}: ${bad ? 'stray triangles found' : 'no stray triangles'}`);
process.exit(bad ? 1 : 0);
