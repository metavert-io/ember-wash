// Bake the land's loose rock (npm run bake -- rocks): cook scenes/rocks.ts (a dozen granite stones a unit across) and place
// them over the land field (web/public/data/desert/land.*): boulders and tors on the rocky ground, a few stones on the
// bench, cobbles in the wash's bed near the camp; none on the camp, the tent's pad or the paths. Writes
//   web/public/data/desert/rocks.json + .bin   the stones (position, normal + edge, per variant) and the placements
//                                              (variant, x, z, size, yaw, tilt, bury)
import { graph, cook, closeGpu, recordOutput, triangulate } from 'daedala';
import { readFileSync } from 'node:fs';
import { buildRocks, ROCKS } from './scenes/rocks.ts';
import { writePack } from './tools/packwrite.mjs';
import { MOUNDS } from './web/src/shared/camp.js';

const ROOT = new URL('.', import.meta.url).pathname, OUT = ROOT + 'web/public/data/desert/';
const t0 = performance.now();
const G = graph('rocks-bake', g => { const R = buildRocks(g); g.output(R.set, R.far); });
const { values } = await cook(G, { cacheDir: ROOT + '.daedala/cache/', log: m => process.env.VERBOSE && console.log(m) });
// ---- each stone's points about its own middle (x shifted back by its slot), its triangles renumbered; near and far sets
const nv = ROCKS.length, pos = [], nrm = [], idx = [];
const split = S => {
  const P = S.P, N = S.points.data('N'), E = S.points.data('edge'), who = S.points.data('stone'), { tri } = triangulate(S), ranges = [];
  const map = new Int32Array(S.pointCount).fill(-1);
  for (let k = 0; k < nv; k++) {
    const start = pos.length / 3;
    for (let i = 0; i < S.pointCount; i++) if (who[i] === k) { map[i] = pos.length / 3 - start; pos.push(P[i * 3] - k * 3, P[i * 3 + 1], P[i * 3 + 2]); nrm.push(Math.round(N[i * 3] * 127), Math.round(N[i * 3 + 1] * 127), Math.round(N[i * 3 + 2] * 127), Math.round((E ? E[i] : 0.5) * 127)); }
    const iStart = idx.length;
    for (let t = 0; t < tri.length; t += 3) { const a = S.vertPoint[tri[t]]; if (who[a] !== k) continue; for (let c = 0; c < 3; c++) idx.push(map[S.vertPoint[tri[t + c]]]); }
    ranges.push({ vertex: [start, pos.length / 3 - start], index: [iStart, idx.length - iStart] });
  }
  return ranges;
};
const ranges = split(values.get('rock_set')), farRanges = split(values.get('rock_set_far'));
// (each stone's lowest point, to set it into the ground)
const lows = ranges.map(r => { let lo = 0; for (let i = r.vertex[0]; i < r.vertex[0] + r.vertex[1]; i++) lo = Math.min(lo, pos[i * 3 + 1]); return lo; });

// ---- where they lie, over the land field
const head = JSON.parse(readFileSync(OUT + 'land.json', 'utf8')), bin = readFileSync(OUT + 'land.bin');
const L = k => { const s = head.layers[k]; return new (s.type === 'f32' ? Float32Array : Uint8Array)(bin.buffer.slice(bin.byteOffset + s.offset, bin.byteOffset + s.offset + s.count * (s.type === 'f32' ? 4 : 1))); };
const { origin: [ox, oz], dx, nx, nz } = head.grid, rock = L('rock'), wash = L('wash'), excl = L('exclude');
const cell = (x, z) => { const i = Math.round((x - ox) / dx), j = Math.round((z - oz) / dx); return i < 0 || j < 0 || i >= nx || j >= nz ? -1 : j * nx + i; };
const camp = JSON.parse(readFileSync(ROOT + 'web/public/data/camp.json', 'utf8')), tent = camp.tent.centre;
let h = 9871; const rnd = () => ((h = (Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0) / 4294967296);
const place = [], near = [];
const blocked = (x, z, r) => { const c = cell(x, z); if (c < 0 || excl[c] > 100) return true; if (Math.hypot(x - tent[0], z - tent[2]) < 3.5 + r) return true; if (MOUNDS.some(m => Math.hypot(x - m.x, z - m.z) < m.radius * m.tail + r)) return true; return Math.hypot(x, z) < 9 + r; };
const tryPut = (x, z, size, variants, bury) => {
  if (blocked(x, z, size)) return false;
  for (const q of near) if (Math.hypot(q[0] - x, q[1] - z) < (q[2] + size) * 0.5) return false;
  const v = variants[Math.floor(rnd() * variants.length)];
  place.push([v, +x.toFixed(2), +z.toFixed(2), +size.toFixed(3), +(rnd() * 6.283).toFixed(3), +((rnd() - 0.5) * 0.3).toFixed(3), bury]);
  near.push([x, z, size]); return true;
};
const half = (nx - 1) * dx / 2;
// boulders and tors: on rocky ground, sizes by a power law, some in piles
for (let n = 0; n < 60000 && place.length < 700; n++) {
  const x = (rnd() * 2 - 1) * half, z = (rnd() * 2 - 1) * half, c = cell(x, z);
  if (c < 0 || rock[c] < 110 || rnd() > rock[c] / 255) continue;
  const size = 0.5 + 3.2 * Math.pow(rnd(), 2.6);
  if (tryPut(x, z, size, [0, 1, 2, 3, 4, 5, 8], 0.3) && size > 1.8) for (let k = 0; k < 3; k++) tryPut(x + (rnd() - 0.5) * size * 1.6, z + (rnd() - 0.5) * size * 1.6, size * (0.35 + rnd() * 0.4), [0, 2, 3, 6, 7], 0.25);
}
const nb = place.length;
// stones on the bench, within 260 m of the camp
for (let n = 0; n < 40000 && place.length < nb + 650; n++) {
  const a = rnd() * 6.283, r = 9 + Math.sqrt(rnd()) * 250, x = Math.cos(a) * r, z = Math.sin(a) * r, c = cell(x, z);
  if (c < 0 || wash[c] > 60 || rock[c] > 110) continue;
  tryPut(x, z, 0.14 + 0.4 * Math.pow(rnd(), 2), [0, 1, 4, 6, 7, 9, 10], 0.35);
}
const ns = place.length;
// cobbles in the wash's bed, within 160 m of the camp
for (let n = 0; n < 60000 && place.length < ns + 900; n++) {
  const x = (rnd() * 2 - 1) * 160, z = 10 + rnd() * 70, c = cell(x, z);
  if (c < 0 || wash[c] < 150) continue;
  tryPut(x, z, 0.07 + 0.22 * Math.pow(rnd(), 1.6), [9, 10, 11, 0, 6], 0.4);
}
const pl = new Float32Array(place.length * 7); place.forEach((p, i) => pl.set(p, i * 7));
const pack = writePack(OUT, 'rocks', { what: 'loose rock: a dozen granite stones a unit across (position, normal + edge as i8x4, triangles; ranges per variant, near and far, lowest point) and placements [variant, x, z, size (m), yaw, tilt, bury share] x count', variants: ranges.map((r, i) => ({ ...r, far: farRanges[i], low: lows[i] })), count: place.length, counts: { boulders: nb, bench: ns - nb, cobbles: place.length - ns } },
  [['position', Float32Array.from(pos)], ['normalEdge', Int8Array.from(nrm)], ['index', Uint32Array.from(idx)], ['placements', pl]]);
recordOutput(pack.bin, { graph: G, nodes: ['rock_set', 'rock_set_far'] }); recordOutput(pack.json, { graph: G, nodes: ['rock_set', 'rock_set_far'] });
console.log(`rocks: ${nb} boulders, ${ns - nb} stones on the bench, ${place.length - ns} cobbles; ${(pack.bytes / 1024).toFixed(0)} KB; ${((performance.now() - t0) / 1000).toFixed(1)} s`);
await closeGpu?.();
