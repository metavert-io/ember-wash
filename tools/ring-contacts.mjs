// Where the fuel touches the fire ring's stones over the whole evening (Node): every piece of the fire's bake
// (web/public/data/fire/fire.json: each piece's own shape from its root's seed, at every pose it takes and half-way
// between) against the stones as the page draws them (web/public/data/desert/ring.*, grown by web/src/shared/ring.js),
// through Daedala's collider.
//   node --import ./tools/register.mjs tools/ring-contacts.mjs [--write scenes/ring-rests.json] [--json out.json]
// Prints each piece-stone contact (which piece, which stone, the nearest point, when), and the two limits:
//   penetration  a piece more than 2 mm inside a stone                      (exit 1)
//   gap          a piece that rests on a stone (it is nearer than 15 mm, the stone below it) standing more than 5 mm
//                off it                                                      (reported; exit 1 with --strict)
//   kept         the stones' breaks moved a rest patch (scenes/ring-rests.json) or a top (camp.json, the stones as baked)
//                more than 3 mm (exit 1)
// --write keeps the contact patches (each stone's points where fuel comes within 8 mm, merged) for the camp's bake, which
// breaks the stones everywhere but there (bake.mjs).
import { readFileSync, writeFileSync } from 'node:fs';
import { createCollider } from 'daedala/collide';
import { woodGeometry } from '../web/src/fire/wood.js';
import { campApi } from '../web/src/shared/camp.js';
import { growStones } from '../web/src/shared/ring.js';

const ROOT = new URL('..', import.meta.url).pathname, DATA = ROOT + 'web/public/data/';
const args = process.argv.slice(2), opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const camp = campApi(JSON.parse(readFileSync(DATA + 'camp.json', 'utf8')));
const fire = JSON.parse(readFileSync(DATA + 'fire/fire.json', 'utf8'));

// ---- the stones as drawn
export function ringAsDrawn(camp) {
  const head = JSON.parse(readFileSync(DATA + 'desert/ring.json', 'utf8')), bin = readFileSync(DATA + 'desert/ring.bin');
  const T = { f32: Float32Array, u8: Uint8Array, i8: Int8Array, u32: Uint32Array };
  const get = k => { const o = head[k]; return new T[o.type](bin.buffer.slice(bin.byteOffset + o.offset, bin.byteOffset + o.offset + o.count * T[o.type].BYTES_PER_ELEMENT)); };
  const pos = Float32Array.from(get('position')), who = get('stone'), index = get('index');
  // (an older ring pack, not yet stretched along the ring: drawn a fifth wider along the ring about each stone's middle)
  if (!head.asDrawn) for (let i = 0; i < pos.length / 3; i++) {
    const st = camp.ring.stones[who[i]]; if (!st) continue;
    const cx = st.pos[0], cz = st.pos[2], r = Math.hypot(cx, cz) || 1, tx = -cz / r, tz = cx / r, along = (pos[i * 3] - cx) * tx + (pos[i * 3 + 2] - cz) * tz;
    pos[i * 3] += tx * along * 0.2; pos[i * 3 + 2] += tz * along * 0.2;
  }
  // (the tops as baked, for the kept check below; then grown as the page draws them, about each stone's inner foot)
  const baked = Float32Array.from(pos);
  growStones(pos, null, who, camp.ring.stones, camp.groundAt);
  return { pos, who, index, baked };
}
const ring = ringAsDrawn(camp), ns = camp.ring.stones.length;
const C = createCollider();
for (let k = 0; k < ns; k++) {
  const tri = []; for (let t = 0; t < ring.index.length; t += 3) if (ring.who[ring.index[t]] === k) tri.push(ring.index[t], ring.index[t + 1], ring.index[t + 2]);
  C.add(camp.ring.stones[k].id, ring.pos, Uint32Array.from(tri));
}
C.buildNow();
const triN = k => { const T = C.tree.tris, o = 9 * k, e1 = [T[o + 3] - T[o], T[o + 4] - T[o + 1], T[o + 5] - T[o + 2]], e2 = [T[o + 6] - T[o], T[o + 7] - T[o + 1], T[o + 8] - T[o + 2]];
  const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], l = Math.hypot(...n) || 1; return [n[0] / l, n[1] / l, n[2] / l]; };
// (inside a stone: a ray up from the point crosses its surface an odd number of times)
const inside = p => { let o = p.slice(), k = 0; for (let g = 0; g < 64; g++) { const h = C.raycast(o, [0.0003, 1, 0.0007], 2); if (!h) break; k++; o = [h.point[0], h.point[1] + 1e-5, h.point[2]]; } return k % 2 === 1; };
// (each stone's box, to skip what is nowhere near)
const box = Array.from({ length: ns }, () => [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
for (let i = 0; i < ring.pos.length / 3; i++) { const b = box[ring.who[i]]; for (let a = 0; a < 3; a++) { b[a] = Math.min(b[a], ring.pos[i * 3 + a]); b[a + 3] = Math.max(b[a + 3], ring.pos[i * 3 + a]); } }

// ---- each piece's surface in its own frame, over its stretch of its root
const rootGeo = new Map();
const seedOf = p => camp.piece(p.fuel)?.seed ?? camp.piece(p.id)?.seed ?? (p.i + 1);
function surface(p) {
  const root = fire.pieces[p.root] ?? p, key = root.i;
  if (!rootGeo.has(key)) {
    const g = woodGeometry(root.type, root.y1 - root.y0, root.diameter, seedOf(root)), P = g.attributes.position;
    rootGeo.set(key, Float32Array.from(P.array));
  }
  // (a broken piece is drawn about its own middle, as fire/wood.js's buildPiece makes it)
  const A = rootGeo.get(key), mid = (root.y0 + root.y1) / 2, own = (p.y0 + p.y1) / 2, out = [];
  for (let i = 0; i < A.length; i += 3) { const y = A[i + 1] + mid; if (y >= p.y0 - 1e-4 && y <= p.y1 + 1e-4) out.push(A[i], y - own, A[i + 2]); }
  return out;
}
const rot = (q, v) => { const [x, y, z, w] = q, ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2], iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2];
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x]; };
const slerp = (a, b, t) => { let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]; const s = d < 0 ? -1 : 1; d *= s; if (d > 0.9995) { const r = a.map((v, i) => v + (s * b[i] - v) * t), l = Math.hypot(...r); return r.map(v => v / l); }
  const th = Math.acos(d), sa = Math.sin(th), wa = Math.sin((1 - t) * th) / sa, wb = Math.sin(t * th) / sa; return a.map((v, i) => wa * v + wb * s * b[i]); };

// ---- every pose, and half-way between poses
const hits = new Map();   // `${piece}|${stone}` -> { piece, fuel, stone, d (signed, m: < 0 inside), at (on the stone), from (on the piece), t, normalY, n }
const patches = Array.from({ length: ns }, () => []);
let poses = 0, queries = 0; const closest = { d: Infinity };
const MAXD = 0.02;
for (const p of fire.pieces) {
  const S = surface(p); if (!S.length) continue;
  const keys = [];
  p.poses.forEach((ps, i) => { keys.push(ps); const nx = p.poses[i + 1]; if (nx) keys.push({ t: (ps.t + nx.t) / 2, pos: ps.pos.map((v, a) => (v + nx.pos[a]) / 2), quat: slerp(ps.quat, nx.quat, 0.5) }); });
  for (const ps of keys) {
    poses++;
    const W = []; let cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < S.length; i += 3) { const r = rot(ps.quat, [S[i], S[i + 1], S[i + 2]]); W.push(r[0] + ps.pos[0], r[1] + ps.pos[1], r[2] + ps.pos[2]); }
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < W.length; i += 3) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], W[i + a]); hi[a] = Math.max(hi[a], W[i + a]); }
    const near = box.some(b => lo[0] < b[3] + 0.02 && hi[0] > b[0] - 0.02 && lo[1] < b[4] + 0.02 && hi[1] > b[1] - 0.02 && lo[2] < b[5] + 0.02 && hi[2] > b[2] - 0.02);
    // (how close any piece's box comes to a stone's box, for the report)
    for (const [k, b] of box.entries()) { const g = Math.hypot(Math.max(0, b[0] - hi[0], lo[0] - b[3]), Math.max(0, b[1] - hi[1], lo[1] - b[4]), Math.max(0, b[2] - hi[2], lo[2] - b[5])); if (g < closest.d) Object.assign(closest, { d: g, piece: p.id, stone: camp.ring.stones[k].id, t: ps.t }); }
    if (!near) continue;
    for (let i = 0; i < W.length; i += 3) {
      queries++;
      const x = W[i], y = W[i + 1], z = W[i + 2];
      // (what lies under the sand or the ash floor, which follows the ring's dish, is not seen)
      if (y < camp.groundAt(x, z) - 0.002) continue;
      const q = C.nearest([x, y, z], 0.1); if (!q) continue;
      const d = (inside([x, y, z]) ? -1 : 1) * q.distance, n = triN(q.tri);
      if (d > MAXD) continue;
      const key = `${p.id}|${q.name}`, h = hits.get(key);
      if (!h || d < h.d) hits.set(key, { piece: p.id, fuel: p.fuel, type: p.type, stone: q.name, d, at: q.point.map(v => +v.toFixed(4)), from: [x, y, z].map(v => +v.toFixed(4)), t: ps.t, normalY: +n[1].toFixed(2), n: (h?.n ?? 0) + 1 });
      else h.n++;
      if (d < 0.008) patches[camp.ring.stones.findIndex(s => s.id === q.name)].push(q.point);
    }
  }
}
const list = [...hits.values()].sort((a, b) => a.stone.localeCompare(b.stone) || a.d - b.d);
const pen = list.filter(h => h.d < -0.002), touching = list.filter(h => h.d >= -0.002 && h.d <= 0.005);
// (a piece rests on a stone where it comes within 15 mm of it from above; a gap is such a piece more than 5 mm off)
const gap = list.filter(h => h.d > 0.005 && h.d <= 0.015 && h.normalY > 0.35);
const mm = v => (v * 1000).toFixed(1);
console.log(`ring contacts: ${fire.pieces.length} pieces at ${poses} poses, ${queries} points near a stone; ${list.length} piece-stone pairs within 20 mm; the nearest any piece's box comes to a stone's: ${(closest.d * 1000).toFixed(0)} mm (${closest.piece}, ${closest.stone}, t ${closest.t?.toFixed(1)})`);
for (const h of list) console.log(`  ${h.stone}  ${h.piece.padEnd(16)} ${h.type.padEnd(8)} ${mm(h.d).padStart(6)} mm at [${h.at.join(', ')}] t=${h.t.toFixed(1)} up=${h.normalY}${h.d < -0.002 ? '  PENETRATES' : h.d <= 0.005 ? '  touches' : h.normalY > 0.35 && h.d <= 0.015 ? '  GAP' : ''}`);
console.log(`penetrating (> 2 mm in): ${pen.length}; touching (within 2 mm in to 5 mm off): ${touching.length}; resting with a gap over 5 mm: ${gap.length}`);
if (opt('--json')) writeFileSync(opt('--json'), JSON.stringify({ list, pen, touching, gap }, null, 1));
if (opt('--write')) {
  // (merge each stone's patch points within 1 cm, keeping their reach)
  const rests = camp.ring.stones.map((s, k) => {
    const pts = []; for (const p of patches[k]) { const c = pts.find(c => Math.hypot(c[0] - p[0], c[1] - p[1], c[2] - p[2]) < 0.01); if (!c) pts.push(p.map(v => +v.toFixed(4))); }
    return { id: s.id, points: pts };
  });
  writeFileSync(ROOT + opt('--write'), JSON.stringify({ what: 'where fuel comes within 8 mm of each ring stone over the evening (tools/ring-contacts.mjs, from fire.json against the stones as drawn); the camp bake breaks the stones everywhere but within 3 cm of these', made: new Date().toISOString().slice(0, 10), rests }, null, 1) + '\n');
  console.log(`wrote ${opt('--write')}: ${rests.map(r => r.points.length).join(' ')} patch points`);
}
// ---- what the stones' breaks must leave alone: where fuel rests (scenes/ring-rests.json) within 3 mm, and each top
let restWorst = 0, topWorst = 0;
try {
  const R = JSON.parse(readFileSync(ROOT + 'scenes/ring-rests.json', 'utf8')).rests;
  for (const r of R) for (const p of r.points) { if (opt('--write')) break; const q = C.nearest(p, 0.05); restWorst = Math.max(restWorst, q ? q.distance : 0.05); }
} catch { /* (no rests yet) */ }
const hiY = camp.ring.stones.map(() => -Infinity); for (let i = 0; i < ring.who.length; i++) hiY[ring.who[i]] = Math.max(hiY[ring.who[i]], ring.baked[i * 3 + 1]);
camp.ring.stones.forEach((s, k) => { topWorst = Math.max(topWorst, Math.abs(hiY[k] - s.top)); });
console.log(`kept: the rest patches within ${mm(restWorst)} mm of the stones as drawn, the tops within ${mm(topWorst)} mm of camp.json's (limit 3 mm)`);
process.exitCode = pen.length || restWorst > 0.003 || topWorst > 0.003 || (args.includes('--strict') && gap.length) ? 1 : 0;
