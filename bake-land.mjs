// Bake the land (npm run bake -- land): cook scenes/land.ts and write web/public/data/desert/:
//   far.json + .bin    the ranges, 28.7 km at 32 m: height (m, relative to the camp), alluvium
//   land.json + .bin   the camp's land, 1.28 km at 2 m: height, water, rock, wash, exclude, gully (u8 0..255 but height)
//   near.json + .bin   the camp, 140 m at 0.35 m: height
// The camp's bench (web/src/shared/camp.js: benchAt) is set into the land exactly within 24 m of the fire and blended out
// to 40 m, so the ground the campers, the fire and the tent stand on is the ground drawn; the land's edges are blended
// into the ranges over their last 100 m. Each file is recorded with the nodes that made it.
import { graph, cook, closeGpu, recordOutput } from 'daedala';
import { buildRanges, buildLand, RANGES, LAND } from './scenes/land.ts';
import { writePack } from './tools/packwrite.mjs';
import { braidedBed } from 'daedala/ground/relief';
import { benchAt, gnoise } from './web/src/shared/camp.js';

const ROOT = new URL('.', import.meta.url).pathname, OUT = ROOT + 'web/public/data/desert/';
const t0 = performance.now();
const G = graph('land-bake', g => { g.output(buildRanges(g), buildLand(g)); });
const { values } = await cook(G, { cacheDir: ROOT + '.daedala/cache/', log: m => process.env.VERBOSE && console.log(m) });
const R = values.get('ranges').fields.get('terrain'), L = values.get('land_layers').fields.get('terrain');
const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const gridOf = f => ({ origin: [f.origin[0] + f.dx / 2, f.origin[2] + f.dx / 2], dx: f.dx, nx: f.dims[0], nz: f.dims[1] });
const sampler = (grid, a) => (x, z) => {
  const u = Math.max(0, Math.min(grid.nx - 1.001, (x - grid.origin[0]) / grid.dx)), v = Math.max(0, Math.min(grid.nz - 1.001, (z - grid.origin[1]) / grid.dx));
  const i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, k = j * grid.nx + i;
  return (a[k] * (1 - f) + a[k + 1] * f) * (1 - g) + (a[k + grid.nx] * (1 - f) + a[k + grid.nx + 1] * f) * g;
};

// ---- the ranges, relative to the camp
const rg = gridOf(R), rh = Float32Array.from(R.layer('height'));
const h0 = sampler(rg, rh)(0, 0);
for (let i = 0; i < rh.length; i++) rh[i] -= h0;
const farAt = sampler(rg, rh);

// ---- the land: its edges into the ranges, its middle into the camp's bench
const lg = gridOf(L), lh = Float32Array.from(L.layer('height')), half = LAND.size / 2;
// (the rain's erosion leaves cell-sized pits along the wash's steep banks: two passes of a 3 x 3 binomial filter take them
// out and keep the gullies)
for (let pass = 0; pass < 2; pass++) {
  const src = Float32Array.from(lh), W = [1, 2, 1];
  for (let j = 1; j < lg.nz - 1; j++) for (let i = 1; i < lg.nx - 1; i++) {
    let a = 0; for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) a += src[(j + b) * lg.nx + i + c] * W[b + 1] * W[c + 1];
    lh[j * lg.nx + i] = a / 16;
  }
}
for (let j = 0; j < lg.nz; j++) for (let i = 0; i < lg.nx; i++) {
  const k = j * lg.nx + i, x = lg.origin[0] + i * lg.dx, z = lg.origin[1] + j * lg.dx;
  const edge = Math.min(half - Math.abs(x), half - Math.abs(z)), e = smooth(0, 100, edge), r = Math.hypot(x, z), c = 1 - smooth(24, 40, r);
  lh[k] = (lh[k] * e + farAt(x, z) * (1 - e)) * (1 - c) + benchAt(x, z) * c;
}
const landAt = sampler(lg, lh);
const u8 = (a, s = 255) => Uint8Array.from(a, v => Math.round(Math.max(0, Math.min(1, v)) * s));
const land = writePack(OUT, 'land', { what: 'the camp land: height (m), water, rock, wash, exclude, gully (u8 0..255)', grid: lg },
  [['layers.height', lh], ['layers.water', u8(L.layer('water'))], ['layers.rock', u8(L.layer('rock'))], ['layers.wash', u8(L.layer('wash'))], ['layers.exclude', u8(L.layer('exclude'))], ['layers.gully', u8(L.layer('gully'))]]);

// ---- the near ground: the land at 0.35 m with the bench in its middle and fine relief round it
const ng = { origin: [-70, -70], dx: 0.35, nx: 401, nz: 401 }, nh = new Float32Array(ng.nx * ng.nz);   // (its edge clear of the wash's banks)
const fine = (x, z) => 0.05 * Math.sin(0.83 * x + 1.7 * Math.sin(0.31 * z)) * Math.sin(0.61 * z - 0.4 * x) + 0.025 * Math.sin(2.3 * x + 1.1 * z) * Math.sin(1.9 * z - 0.7 * x + 1.3);
// (the wash's bed is not flat: low bars of sand and gravel drawn out along the flow (east-west), the threads of the last
// flood's low water between them, a few centimetres to a quarter of a metre: Daedala's braidedBed)
const washAt = sampler(lg, Float32Array.from(L.layer('wash')));
const bed = braidedBed({ noise: gnoise, flow: 0, bars: [[9, 3.6, 0.6], [3.8, 1.7, 0.4]], barHeight: 0.2, thread: [16, 4.2], threadDepth: 0.11, threadSharpness: 3.2, rough: [0.9, 0.7], roughHeight: 0.03 });
for (let j = 0; j < ng.nz; j++) for (let i = 0; i < ng.nx; i++) {
  const x = ng.origin[0] + i * ng.dx, z = ng.origin[1] + j * ng.dx, r = Math.hypot(x, z), c = 1 - smooth(24, 34, r);
  const edge = Math.min(70 - Math.abs(x), 70 - Math.abs(z)), e = smooth(0, 4, edge), w = smooth(0.15, 0.9, washAt(x, z));
  nh[j * ng.nx + i] = c * benchAt(x, z) + (1 - c) * (landAt(x, z) + (fine(x, z) * (1 - w) + bed(x, z) * w) * e);
}
const near = writePack(OUT, 'near', { what: 'the ground round the camp: height (m)', grid: ng }, [['layers.height', nh]]);
// the ranges' horizon, for their own shadows at a low sun: from every other cell (64 m), the highest angle of the ground
// toward eight azimuths (from north, clockwise) out to 7 km, in quarter degrees (u8)
const hz = { step: 2, dirs: 8, reach: 7000 }, hnx = Math.ceil(rg.nx / hz.step), hnz = Math.ceil(rg.nz / hz.step), horizon = new Uint8Array(hnx * hnz * 8);
{
  const at = (x, z) => farAt(x, z);
  for (let j = 0; j < hnz; j++) for (let i = 0; i < hnx; i++) {
    const x = rg.origin[0] + i * hz.step * rg.dx, z = rg.origin[1] + j * hz.step * rg.dx, h = at(x, z);
    for (let d = 0; d < 8; d++) {
      const b = d * Math.PI / 4, dx = Math.sin(b), dz = -Math.cos(b);
      let best = 0;
      for (let s = rg.dx * 1.5; s < hz.reach; s *= 1.06) { const a = (at(x + dx * s, z + dz * s) - h) / s; if (a > best) best = a; }
      horizon[(j * hnx + i) * 8 + d] = Math.min(255, Math.round(Math.atan(best) * 180 / Math.PI * 4));
    }
  }
}
const far = writePack(OUT, 'far', { what: 'the ranges: height (m, relative to the camp), alluvium (u8), horizon (u8 x 8: quarter degrees toward N, NE, E, ... on a grid of every other cell)', grid: rg, h0, horizon: { nx: hnx, nz: hnz, dx: rg.dx * hz.step, origin: rg.origin } },
  [['layers.height', rh], ['layers.alluvium', u8(R.layer('alluvium').map(v => v / 30))], ['layers.horizon', horizon]]);
for (const f of [land, near, far]) { recordOutput(f.bin, { graph: G, nodes: ['ranges', 'land_layers'] }); recordOutput(f.json, { graph: G, nodes: ['ranges', 'land_layers'] }); }
console.log(`land: ranges ${rg.nx}x${rg.nz} (relief ${Math.round(rh.reduce((a, b) => Math.max(a, b), -1e9) - rh.reduce((a, b) => Math.min(a, b), 1e9))} m), land ${lg.nx}x${lg.nz}, near ${ng.nx}x${ng.nz}; ${((land.bytes + near.bytes + far.bytes) / 1048576).toFixed(1)} MB; ${((performance.now() - t0) / 1000).toFixed(1)} s`);
await closeGpu?.();
