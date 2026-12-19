// Bake the desert's plants (npm run bake -- plants): the foliage atlas of the desert sprays and where every plant grows.
//   web/public/data/desert/plants/sprays_a.png   R shade (with the spray's own shadowing), G leaf id, B wood (0 leaf, 1 wood), A coverage
//   web/public/data/desert/plants/sprays_b.png   R, G the normal across and up the picture (n * 0.5 + 0.5), B thickness (light through)
//   web/public/data/desert/plants.json           the variants (the builder's settings: the page builds the meshes itself, with
//                                                the same code as the desertplant op) and the plants: species, variant, x, y, z,
//                                                scale, yaw, nurse, by species
// Placements come from the land field (web/public/data/desert/land.*), read into a height field and scattered with
// desertscatter. Each file is recorded with the nodes that made it.
import { graph, cook, recordOutput, writeImage } from 'daedala';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { buildAtlas, VARIANTS, SPRAYS, ATLAS } from './scenes/plants.ts';
import { MOUNDS, groundAt } from './web/src/shared/camp.js';

const ROOT = new URL('.', import.meta.url).pathname, DATA = ROOT + 'web/public/data/desert/', OUT = DATA + 'plants/';
mkdirSync(OUT, { recursive: true });
const t0 = performance.now(), log = (...a) => console.log(`[${((performance.now() - t0) / 1000).toFixed(1).padStart(6)} s]`, ...a);

// ---- the land field, as a height field the graph can hold (cell centres at the land's grid nodes)
const head = JSON.parse(readFileSync(DATA + 'land.json', 'utf8')), bin = readFileSync(DATA + 'land.bin');
const TY = { f32: Float32Array, u8: Uint8Array };
const layer = k => { const s = head.layers[k]; return s ? Array.from(new TY[s.type](bin.buffer.slice(bin.byteOffset + s.offset, bin.byteOffset + s.offset + s.count * TY[s.type].BYTES_PER_ELEMENT))) : null; };
const { origin: [lx0, lz0], dx, nx, nz } = head.grid;
const layers = Object.fromEntries(['height', 'water', 'rock', 'wash', 'exclude'].map(k => [k, layer(k)]).filter(([, v]) => v).map(([k, v]) => [k, k === 'height' ? v.map(x => Math.round(x * 1000) / 1000) : v.map(x => x / 255)]));
const per = Object.fromEntries(Object.entries(VARIANTS).map(([k, v]) => [k, v.length]));

const G = graph('plants-bake', g => {
  const grid = g.heightfield('land_grid', { size: [nx * dx, nz * dx], dx, center: [lx0 - dx / 2 + nx * dx / 2, lz0 - dx / 2 + nz * dx / 2], name: 'land', layers: { height: 0 } });
  const land = g.fieldwrangle('land', grid, { params: { layers }, writes: Object.keys(layers), code: (a) => { for (const [k, d] of Object.entries(a.params.layers)) { const L = a[k]; for (let i = 0; i < a.n; i++) L[i] = d[i]; } } });
  const plants = g.desertscatter('plants', land, { seed: 7, variants: per });
  g.output(buildAtlas(g), plants);
});
const { values } = await cook(G, { cacheDir: ROOT + '.daedala/cache/', log: m => process.env.VERBOSE && console.log(m) });
log('cooked');

// ---- the atlas
const at = values.get('sprays_atlas');
const pa = OUT + 'sprays_a.png', pb = OUT + 'sprays_b.png';
writeImage(at, { r: a => a('shade') * (1 - 0.55 * Math.max(0, 1 - a('occlusion')) ** 1.2), g: 'leafid', b: 'wood', a: 'alpha' }, pa);
writeImage(at, { r: ['normal_x', -1, 1], g: ['normal_y', -1, 1], b: a => (1 - a('wood')) * Math.exp(-0.6 * Math.max(a('thickness') - 1, 0)) }, pb);
recordOutput(pa, { graph: G, nodes: ['sprays_atlas'] }); recordOutput(pb, { graph: G, nodes: ['sprays_atlas'] });
log(`atlas ${ATLAS.res.join(' x ')}, coverage ${at.detail.bake.coverage.map(c => c.toFixed(2)).join(' ')}`);

// ---- the plants
const P = values.get('plants'), d = P.detail.desertscatter, n = P.pointCount, X = P.P;
const A = k => P.points.data(k), sp = A('species'), va = A('variant'), sc = A('scale'), yw = A('yaw'), nu = A('nurse');
const r2 = v => Math.round(v * 100) / 100;
const bySpecies = Object.fromEntries(d.species.map(s => [s, { variant: [], x: [], y: [], z: [], scale: [], yaw: [], nurse: [] }]));
// saguaros a little fewer near the camp (the bench round it is creosote flat): up to half thinned out within 30 m of the
// fire, none beyond 90 m, by a hash of the place (so it is the same every bake)
const keep = (i, x, z) => { if (d.species[sp[i]] !== 'saguaro') return true; const r = Math.hypot(x, z), t = Math.min(1, Math.max(0, (r - 30) / 60)), f = 0.5 * (1 - t * t * (3 - 2 * t)); const h = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1; return h >= f; };
let thinned = 0;
for (let i = 0; i < n; i++) {
  if (!keep(i, X[i * 3], X[i * 3 + 2])) { thinned++; d.counts.saguaro--; continue; }
  const b = bySpecies[d.species[sp[i]]];
  b.variant.push(va[i]); b.x.push(r2(X[i * 3])); b.y.push(Math.round(X[i * 3 + 1] * 1000) / 1000); b.z.push(r2(X[i * 3 + 2])); b.scale.push(r2(sc[i])); b.yaw.push(r2(yw[i])); b.nurse.push(nu[i]);
}
// the bench round the camp (within 23.5 m of the fire): its shrubs are the ones whose sand made the coppice mounds
// (web/src/shared/camp.js's MOUNDS), a creosote on the larger, a brittlebush on some of the smaller, a few mounds bare where
// the shrub died; the scatter's shrubs there make way for them (its cacti and trees stay)
{
  const SHRUBS = new Set(['creosote', 'brittlebush']);
  let dropped = 0;
  for (const [sp, b] of Object.entries(bySpecies)) {
    if (!SHRUBS.has(sp)) continue;
    for (let i = b.x.length - 1; i >= 0; i--) if (Math.hypot(b.x[i], b.z[i]) < 23.5) { for (const k of Object.keys(b)) b[k].splice(i, 1); d.counts[sp]--; dropped++; }
  }
  let h = 12345; const rnd = () => ((h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) + 0x6d2b79f5 >>> 0) / 4294967296);
  const up = [-Math.sin(160 * Math.PI / 180), Math.cos(160 * Math.PI / 180)];   // (upwind: the shrub stands at its mound's head)
  let put = 0;
  for (const m of MOUNDS) {
    if (m.bare) continue;
    const brittle = m.size < 0.42 && rnd() < 0.45, sp = brittle ? 'brittlebush' : 'creosote', nv = VARIANTS[sp].length;
    const v = Math.min(nv - 1, Math.max(0, Math.round(m.size * (nv - 1) + (rnd() - 0.5) * 1.2)));
    const x = m.x + up[0] * m.radius * 0.18, z = m.z + up[1] * m.radius * 0.18, b = bySpecies[sp];
    b.variant.push(v); b.x.push(r2(x)); b.y.push(Math.round(groundAt(x, z) * 1000) / 1000); b.z.push(r2(z)); b.scale.push(r2(0.82 + 0.3 * m.size + rnd() * 0.12)); b.yaw.push(r2(rnd() * 6.28)); b.nurse.push(-1); d.counts[sp]++; put++;
  }
  log(`the bench: ${put} shrubs on their mounds (${MOUNDS.length - put} bare), ${dropped} of the scatter's shrubs made way`);
}
const json = { what: 'the desert plants: variants (desertplant settings) and placements by species', sprays: SPRAYS, atlas: { ...ATLAS, a: 'plants/sprays_a.png', b: 'plants/sprays_b.png' }, variants: VARIANTS, counts: d.counts, clarkEvans: d.clarkEvans, area: d.area, plants: bySpecies };
writeFileSync(DATA + 'plants.json', JSON.stringify(json));
recordOutput(DATA + 'plants.json', { graph: G, nodes: ['plants'] });
log(`${n - thinned} plants (${thinned} saguaros thinned near the camp): ${Object.entries(d.counts).map(([k, c]) => `${k} ${c}`).join(', ')}; Clark-Evans R ${JSON.stringify(d.clarkEvans)}`);
