// Bake the campsite (npm run bake -- camp): cook scenes/camp.ts and write
//   web/public/data/camp.json          the layout every layer reads (see web/src/shared/camp.js for the frame and helpers)
//   web/public/data/desert/ring.*      the fire ring's stones as drawn, broken (position, normal, edge, fresh, stone)
// The stones are set into the sand by their measured height (about a third buried), and camp.json gets their measured
// sizes (of each stone before its breaks, which never reach its top or where fuel rests on it). Each file is recorded with the nodes that made it (`daedala outputs`).
import { graph, cook, closeGpu, recordOutput, triangulate } from 'daedala';
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { buildCamp } from './scenes/camp.ts';
import { buildWind, STORY, T_END } from './scenes/layout.ts';
import { writePack } from './tools/packwrite.mjs';
import { fractureStones } from './tools/fracture.mjs';
import { groundAt, benchAt, RING, SITES, MOUNDS, HOLLOWS, RILLS } from './web/src/shared/camp.js';

const ROOT = new URL('.', import.meta.url).pathname, DATA = ROOT + 'web/public/data/';
const t0 = performance.now();
let C = null;
const G = graph('camp-bake', g => { C = buildCamp(g); g.output(C.pieces, C.stones); });
const { values } = await cook(G, { cacheDir: ROOT + '.daedala/cache/', log: m => process.env.VERBOSE && console.log(m) });
const L = C.L;

// ---- the ring's stones: each one's measured extent, set a third of its height into the sand
const S = values.get('ring_stones'), P = Float32Array.from(S.P), N = S.points.data('N'), stoneOf = S.points.data('stone'), edge = S.points.data('edge');
const ns = L.ring.stones.length, lo = Array.from({ length: ns }, () => [Infinity, Infinity, Infinity]), hi = Array.from({ length: ns }, () => [-Infinity, -Infinity, -Infinity]);
for (let i = 0; i < S.pointCount; i++) { const k = stoneOf[i]; for (let a = 0; a < 3; a++) { lo[k][a] = Math.min(lo[k][a], P[i * 3 + a]); hi[k][a] = Math.max(hi[k][a], P[i * 3 + a]); } }
const shift = L.ring.stones.map((s, k) => { const h = hi[k][1] - lo[k][1], g = benchAt(s.pos[0], s.pos[2]); return g - 0.3 * h - lo[k][1]; });
for (let i = 0; i < S.pointCount; i++) P[i * 3 + 1] += shift[stoneOf[i]];
L.ring.stones.forEach((s, k) => {
  const r = v => Math.round(v * 1e4) / 1e4;
  s.pos = [r((lo[k][0] + hi[k][0]) / 2), r((lo[k][1] + hi[k][1]) / 2 + shift[k]), r((lo[k][2] + hi[k][2]) / 2)];
  s.extent = [r(hi[k][0] - lo[k][0]), r(hi[k][1] - lo[k][1]), r(hi[k][2] - lo[k][2])];
  s.top = r(hi[k][1] + shift[k]);
});
const { tri } = triangulate(S), idx = new Uint32Array(tri.length);
for (let i = 0; i < tri.length; i++) idx[i] = S.vertPoint[tri[i]];
// ---- as drawn: each stone a fifth wider along the ring about its own middle, so the ring reads closed, stone against
// stone (its place, its depth across the ring and its height as camp.json has them)
for (let i = 0; i < S.pointCount; i++) {
  const st = L.ring.stones[stoneOf[i]], cx = st.pos[0], cz = st.pos[2], r = Math.hypot(cx, cz) || 1, tx = -cz / r, tz = cx / r;
  const along = (P[i * 3] - cx) * tx + (P[i * 3 + 2] - cz) * tz; P[i * 3] += tx * along * 0.2; P[i * 3 + 2] += tz * along * 0.2;
}
// ---- broken for real (tools/fracture.mjs): old fractures and chips everywhere but where fuel rests on them over the
// evening (scenes/ring-rests.json, from tools/ring-contacts.mjs) and their tops, which stay to the millimetre
const rests = existsSync(ROOT + 'scenes/ring-rests.json') ? JSON.parse(readFileSync(ROOT + 'scenes/ring-rests.json', 'utf8')).rests : [];
const keep = L.ring.stones.map(s => rests.find(r => r.id === s.id)?.points ?? []);
const Fr = fractureStones({ pos: P, stone: stoneOf, edge, index: idx }, L.ring.stones, { keep, groundAt, seed: 11 });
const nI8 = new Int8Array(Fr.pos.length / 3 * 4), fresh = new Uint8Array(Fr.pos.length / 3);
for (let i = 0; i < Fr.pos.length / 3; i++) { for (let a = 0; a < 3; a++) nI8[i * 4 + a] = Math.round(Fr.normal[i * 3 + a] * 127); nI8[i * 4 + 3] = Math.round(Fr.edge[i] * 127); fresh[i] = Math.round(Fr.fresh[i] * 255); }
// (each stone's foot where it meets the sand: its outline about its middle as 36 radii, for the lip of sand banked round
// it in the camp's marks, desert/groundmaps.js)
const FEET = 36, feet = L.ring.stones.map(s => ({ c: [s.pos[0], s.pos[2]], r: new Array(FEET).fill(0) }));
for (const band of [0.006, 0.02]) for (let i = 0; i < Fr.stone.length; i++) {
  const k = Fr.stone[i], f = feet[k], x = Fr.pos[i * 3], y = Fr.pos[i * 3 + 1], z = Fr.pos[i * 3 + 2];
  if (Math.abs(y - groundAt(x, z)) > band) continue;
  const a = Math.atan2(z - f.c[1], x - f.c[0]), b = ((Math.round(a / (2 * Math.PI) * FEET) % FEET) + FEET) % FEET, r = Math.hypot(x - f.c[0], z - f.c[1]);
  if (band === 0.006 || !f.r[b]) f.r[b] = Math.max(f.r[b], r);
}
for (const f of feet) { for (let b = 0; b < FEET; b++) if (!f.r[b]) { let l = 1, h = 1; while (!f.r[(b - l + FEET) % FEET] && l < FEET) l++; while (!f.r[(b + h) % FEET] && h < FEET) h++; f.r[b] = (f.r[(b - l + FEET) % FEET] * h + f.r[(b + h) % FEET] * l) / (l + h); } f.r = f.r.map(v => Math.round(v * 1e4) / 1e4); }
const ring = writePack(DATA + 'desert/', 'ring', { what: 'the fire ring stones as drawn: position (m), normal + edge (i8x4: n.xyz, edge 0 crease, 0.5 smooth, 1 sharp outward), fresh (u8: 255 on a break\'s face), stone (u8), triangles (u32)', stones: ns, asDrawn: true, feet, breaks: Fr.report },
  [['position', Fr.pos], ['normalEdge', nI8], ['fresh', fresh], ['stone', Fr.stone], ['index', Fr.index]]);
if (process.env.VERBOSE) console.table(Fr.report);
recordOutput(ring.bin, { graph: G, nodes: ['ring_stones'] }); recordOutput(ring.json, { graph: G, nodes: ['ring_stones'] });

// ---- camp.json: the layout (without the checks' working), the ground as a grid too, the breeze and the clock
const clean = p => { const { box, a, b, ...rest } = p; return rest; };
const grid = { origin: [-24, -24], dx: 0.25, nx: 193, nz: 193, note: 'groundAt(x, z) sampled (m, rounded to mm): heights[iz * nx + ix] at x = origin[0] + ix * dx, z = origin[1] + iz * dx; groundAt in web/src/shared/camp.js is exact' , heights: [] };
for (let iz = 0; iz < grid.nz; iz++) for (let ix = 0; ix < grid.nx; ix++) grid.heights.push(Math.round(groundAt(grid.origin[0] + ix * grid.dx, grid.origin[1] + iz * grid.dx) * 1000) / 1000);
const camp = {
  version: 1,
  frame: { units: 'm', up: '+y', east: '+x', south: '+z', north: '-z', origin: 'the fire ring centre at ground level', handed: 'right', bearing: 'degrees clockwise from north; direction [sin b, 0, -cos b]' },
  T_END, story: STORY,
  ring: L.ring,
  woodpile: { ...L.woodpile, note: 'pieces in the wood frame (pos = middle, long axis local +Y; a split is a quarter round, pith edge on local Y, bark toward local +Z); take from the top: `under` lists the pieces resting on one', pieces: L.woodpile.pieces.map(clean) },
  kindling: { ...L.kindling, note: 'three heaps sorted by size (pencil-thick kindling, finger- and wrist-thick sticks) and the tinder bundle; pieces in the wood frame', pieces: L.kindling.pieces.map(clean) },
  tent: L.tent, seats: L.seats, dogSpot: L.dogSpot, props: L.props, walk: L.walk,
  ground: { what: 'the bench: the bajada falling about 1.2 % to the north, near level on the sites where the campers settled (sites); away from them swells of a few cm under the camp growing to 10-15 cm toward its edges, coppice mounds round the shrubs (trailing downwind), shallow hollows and rills, the bench rolling over toward the wash past 12 m south; the ring dished 5 cm deep inside r = 0.5 m and its sand banked round the stones (berm). groundAt in web/src/shared/camp.js is exact; grid samples it', grid, sites: SITES, berm: RING.berm, mounds: MOUNDS, hollows: HOLLOWS, rills: RILLS },
  wind: buildWind(),
};
mkdirSync(DATA, { recursive: true });
// (written only when it changes: the campers' and the fire's bakes are checked against its date)
const campText = JSON.stringify(camp);
if (!existsSync(DATA + 'camp.json') || readFileSync(DATA + 'camp.json', 'utf8') !== campText) writeFileSync(DATA + 'camp.json', campText);
recordOutput(DATA + 'camp.json', { graph: G, nodes: ['pieces', 'ring_stones'] });
console.log(`camp.json: ${camp.woodpile.pieces.length} wood pieces, ${camp.kindling.pieces.length} sticks, ${ns} ring stones (${Fr.report.reduce((a, r) => a + r.breaks, 0)} breaks, ${Fr.report.reduce((a, r) => a + r.chips, 0)} chips, ${Fr.index.length / 3} triangles); ring ${(ring.bytes / 1024).toFixed(0)} KB; ${((performance.now() - t0) / 1000).toFixed(1)} s`);
await closeGpu?.();
