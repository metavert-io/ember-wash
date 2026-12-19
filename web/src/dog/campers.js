// The campers' heads and hands at any time, for the dog's eyes (plain JavaScript, for the page and the checks alike): from
// their baked motion (the packs the page plays), each part's world point at the clip's own frames, by forward kinematics
// down the chain from the root to the part alone, and straight between frames. A function of the time only, so the dog can
// look back over the last moments (to follow a moving hand with a lag) at any time, in any order; frames already worked out
// are kept (a few seconds' worth), so playing on costs a frame's points now and then.
//   const C = camperPoints({ camperA: { rig, clip }, camperB: ... })   (rig: daedala/character/rig's, with its roles;
//     clip: daedala/character/clip's unpacked clip)
//   C.at(id, part, t) -> [x, y, z] | null   (part: 'head' | 'handL' | 'handR' | 'pelvis')
//   await loadCamperPoints(ids, base) -> the same from the page's data (base: the data folder's URL), or null
import { qmul, qrot } from 'daedala/character/math';
import { createRig, ROLES_MAKEHUMAN } from 'daedala/character/rig';
import { unpackClip } from 'daedala/character/clip';
import { loadPack } from '../people/pack.js';

const PARTS = ['head', 'handL', 'handR', 'pelvis'];
const KEEP = 1024;   // frames kept per camper (34 s at 30 fps)

export function camperPoints(campers) {
  const C = {};
  for (const [id, { rig, clip }] of Object.entries(campers)) {
    if (!rig?.roles || !clip) continue;
    const R = rig.roles, ends = { head: R.head, handL: R.sides.L.hand, handR: R.sides.R.hand, pelvis: R.pelvis };
    // the bones on the way from the root to each part (parents first), and their union
    const chainOf = i => { const c = []; for (let b = i; b >= 0; b = rig.bones[b].parent) c.unshift(b); return c; };
    const need = [...new Set(PARTS.flatMap(p => chainOf(ends[p])))].sort((a, b) => a - b);
    // (each needed bone's keys: the clip's own, sampled as its sampler does, nlerp between keys)
    C[id] = { rig, clip, ends, need, cache: new Map() };
  }
  const s = 1 / 32767;
  const quatAt = (K, f, out) => {
    const fr = K.frames, q = K.quats;
    let lo = 0, hi = fr.length - 1;
    if (f >= fr[hi]) lo = hi; else { while (hi - lo > 1) { const m = (lo + hi) >> 1; if (fr[m] <= f) lo = m; else hi = m; } }
    if (lo >= fr.length - 1) { const x = q[lo * 4], y = q[lo * 4 + 1], z = q[lo * 4 + 2], w = q[lo * 4 + 3], l = 1 / (Math.hypot(x, y, z, w) || 1); out[0] = x * l; out[1] = y * l; out[2] = z * l; out[3] = w * l; return out; }
    const u = (f - fr[lo]) / (fr[lo + 1] - fr[lo]);
    const ax = q[lo * 4] * s, ay = q[lo * 4 + 1] * s, az = q[lo * 4 + 2] * s, aw = q[lo * 4 + 3] * s;
    let bx = q[lo * 4 + 4] * s, by = q[lo * 4 + 5] * s, bz = q[lo * 4 + 6] * s, bw = q[lo * 4 + 7] * s;
    if (ax * bx + ay * by + az * bz + aw * bw < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; }
    const x = ax + (bx - ax) * u, y = ay + (by - ay) * u, z = az + (bz - az) * u, w = aw + (bw - aw) * u, l = 1 / (Math.hypot(x, y, z, w) || 1);
    out[0] = x * l; out[1] = y * l; out[2] = z * l; out[3] = w * l; return out;
  };
  const rootAt = (clip, f) => {
    const fr = clip.root.frames, P = clip.root.pos;
    let lo = 0, hi = fr.length - 1;
    if (f >= fr[hi]) lo = hi; else { while (hi - lo > 1) { const m = (lo + hi) >> 1; if (fr[m] <= f) lo = m; else hi = m; } }
    if (lo >= fr.length - 1) return [P[lo * 3], P[lo * 3 + 1], P[lo * 3 + 2]];
    const u = (f - fr[lo]) / (fr[lo + 1] - fr[lo]);
    return [0, 1, 2].map(k => P[lo * 3 + k] + (P[lo * 3 + 3 + k] - P[lo * 3 + k]) * u);
  };
  // a camper's parts at one of its clip's frames
  const frame = (c, f) => {
    let hit = c.cache.get(f);
    if (hit) return hit;
    const { rig, clip, need, ends } = c, n = rig.count, pos = new Array(n), rot = new Array(n), q = [0, 0, 0, 1];
    for (const i of need) {
      const b = rig.bones[i];
      quatAt(clip.keys[i], f, q);
      if (b.parent < 0) { pos[i] = rootAt(clip, f); rot[i] = q.slice(); continue; }
      const pr = rot[b.parent], o = qrot(pr, b.restLocalPos), pp = pos[b.parent];
      pos[i] = [pp[0] + o[0], pp[1] + o[1], pp[2] + o[2]]; rot[i] = qmul(pr, q);
    }
    hit = {}; for (const p of PARTS) hit[p] = pos[ends[p]];
    if (c.cache.size >= KEEP) c.cache.delete(c.cache.keys().next().value);
    c.cache.set(f, hit);
    return hit;
  };
  return {
    at(id, part, t) {
      const c = C[id]; if (!c || !PARTS.includes(part)) return null;
      const x = Math.max(0, Math.min(c.clip.frames - 1, (t - c.clip.t0) * c.clip.fps)), f0 = Math.floor(x), u = x - f0;
      const a = frame(c, f0)[part];
      if (u < 1e-9 || f0 >= c.clip.frames - 1) return a.slice();
      const b = frame(c, f0 + 1)[part];
      return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
    },
  };
}

// (in the page: each camper's skeleton from its header and its baked motion's pack, as the campers' layer loads them)
export async function loadCamperPoints(ids = ['camperA', 'camperB'], base = 'data/people/') {
  const out = {};
  await Promise.all(ids.map(async id => {
    try {
      const [H, A] = await Promise.all([fetch(`${base}${id}.json`).then(r => r.json()), loadPack(`${base}anim-${id}`)]);
      out[id] = { rig: createRig(H.skeleton, { roles: ROLES_MAKEHUMAN }), clip: unpackClip(A.header.clip, n => A.get(`clip.${n}`)) };
    } catch (e) { console.warn(`dog: no motion of ${id} to watch`, e); }
  }));
  return Object.keys(out).length ? camperPoints(out) : null;
}
