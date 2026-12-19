// The land round the camp, in two height fields:
//   ranges  about 29 km square at 32 m: the basin and its fault-block ranges, raised by uplift and cut by rivers over
//           four million years (streampower: incision by the stream-power law, sediment laid down as bajadas, creep, talus)
//   land    1.28 km square at 2 m round the camp: the bajada the camp stands on, the dry wash south of it (a meandering
//           sand bed between cut banks), a granite knoll to the west and a smaller outcrop to the north-east, gullied by
//           rain (erode); layers for the plants (water, rock, wash, exclude)
// bake-land.mjs sets the camp's own bench (web/src/shared/camp.js) into the land exactly and writes the packs.
//   daedala test scenes/land.ts
import { graph } from 'daedala';

export const RANGES = { size: 28672, dx: 32 };
export const LAND = { size: 1280, dx: 2 };
// the ranges as fault blocks: segments [x0, z0, x1, z1] (m; +x east, +z south), half-width (m), uplift (m/yr)
export const BLOCKS = [
  [-15000, 8200, 10000, 13600, 2600, 0.0011],   // the south range: the Milky Way's core stands over it
  [6200, -9500, 9200, 5200, 1900, 0.0009],       // the east range: alpenglow at sunset
  [-10000, -11500, 6000, -13800, 2600, 0.001],   // the north range, behind the tent
  [-15500, -7000, -14500, 7000, 2100, 0.0006],   // the west range, low and far: the sun sets over it
  [-2900, -900, -2000, 1700, 650, 0.00035],      // low hills two or three kilometres west
  [3800, 4200, 5600, 6800, 900, 0.0005],         // a spur south-east
];

export function buildRanges(g: any) {
  return g.once('ranges', () => {
    const base = g.heightfield('basin', { size: [RANGES.size, RANGES.size], dx: RANGES.dx, layers: { height: '0', uplift: '0', kfac: '1' } });
    const raised = g.fieldwrangle('fault_blocks', base, {
      writes: ['height', 'uplift', 'kfac'], seed: 31, params: { blocks: BLOCKS },
      code: ({ n, x, z, height, uplift, kfac, fbm, noise, params }: any) => {
        // peaks along each block: a string of uplift centres, each its own height and width (seeded), so the crest rises
        // and falls in summits and saddles instead of running level
        const peaks: number[][] = [];
        let seed = 7;
        const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
        for (const [x0, z0, x1, z1, w, rate] of params.blocks) {
          const L = Math.hypot(x1 - x0, z1 - z0), k = Math.max(3, Math.round(L / 1400));
          for (let j = 0; j < k; j++) {
            const t = (j + 0.2 + 0.6 * rnd()) / k, off = (rnd() - 0.5) * w * 0.7;
            const nx = -(z1 - z0) / L, nz = (x1 - x0) / L;
            peaks.push([x0 + (x1 - x0) * t + nx * off, z0 + (z1 - z0) * t + nz * off, w * (0.35 + 0.5 * rnd()), rate * (0.55 + 0.9 * rnd())]);
          }
        }
        for (let i = 0; i < n; i++) {
          let u = 0;
          for (const [x0, z0, x1, z1, w, rate] of params.blocks) {
            const dx = x1 - x0, dz = z1 - z0, t = Math.max(0, Math.min(1, ((x[i] - x0) * dx + (z[i] - z0) * dz) / (dx * dx + dz * dz)));
            const d = Math.hypot(x[i] - x0 - dx * t, z[i] - z0 - dz * t), end = Math.min(t, 1 - t) * Math.hypot(dx, dz);
            // (a block's flanks fall off over its half-width, its ends taper over 3 km; noise breaks the line)
            const wob = w * (0.7 + 0.6 * fbm(x[i] / 4000, 1.3, z[i] / 4000, 4, 0.5));
            u += 0.45 * rate * Math.exp(-((d / wob) ** 2) * 1.6) * Math.min(1, end / 3000 + 0.15);
          }
          for (const [px, pz, w, rate] of peaks) { const d2 = ((x[i] - px) ** 2 + (z[i] - pz) ** 2) / (w * w); if (d2 < 9) u += rate * Math.exp(-d2 * 1.3); }
          // ridged noise for crags along the crests
          const ridged = 1 - Math.abs(2 * noise(x[i] / 900, 3.3, z[i] / 900) - 1);
          u *= 0.42;
          uplift[i] = u * (0.6 + 0.55 * fbm(x[i] / 2200, 4.1, z[i] / 2200, 4, 0.55) + 0.25 * ridged * ridged);
          height[i] = 30 * fbm(x[i] / 3000, 7.7, z[i] / 3000, 4, 0.5) + u * 1.2e5;
          // the rock's hardness: granite cores and resistant beds hold up cliffs and benches, softer rock wears to valleys
          const hard = fbm(x[i] / 1800, 9.1, z[i] / 1800, 4, 0.6), band = 0.5 + 0.5 * Math.sin(height[i] / 120 + 3 * fbm(x[i] / 3000, 2.2, z[i] / 3000, 2, 0.5));
          kfac[i] = Math.max(0.25, Math.min(2.2, 0.35 + 1.5 * hard * hard + 0.5 * band));
        }
      },
    });
    return g.streampower('ranges', raised, { years: 4000000, dt: 4000, K: 1.6e-5, m: 0.45, G: 1, kd: 0.008, talus: 40, outlets: 'edges', erodibilityLayer: 'kfac' });
  });
}

// the camp's land: shaped from the ranges' bajada, then carved and gullied
export function buildLand(g: any) {
  return g.once('land', () => {
    const ranges = buildRanges(g);
    const base = g.heightfield('land_grid', { size: [LAND.size, LAND.size], dx: LAND.dx, layers: { height: '0', rock: '0', wash: '0', wet: '0', exclude: '0' } });
    const shaped = g.fieldwrangle('landform', [base, ranges], {
      writes: ['height', 'rock', 'wash', 'wet'], seed: 41,
      code: ({ n, x, z, height, rock, wash, wet, input, fbm, smooth }: any) => {
        const R = input(1), h0 = R.sample('height', 0, 0);
        // the wash: a meandering bed running east-west about 40 m south of the camp, 8 to 14 m wide, 2.5 to 3.5 m deep
        const washZ = (xx: number) => 40 + 13 * Math.sin(xx / 68 + 0.5) + 6 * Math.sin(xx / 23 + 1.7) + 0.0004 * xx * xx * 0.02;
        const washW = (xx: number) => 5 + 2 * Math.sin(xx / 47 + 2.0) + 1.2 * Math.sin(xx / 13);
        for (let i = 0; i < n; i++) {
          const xi = x[i], zi = z[i];
          // the bajada from the ranges (their sediment apron), relative to the camp
          let h = R.sample('height', xi, zi) - h0;
          // a gentle fall to the south toward the wash near the camp, and rolling ground
          h += 2.2 * fbm(xi / 160, 0.3, zi / 160, 4, 0.5) - 1.1 + 0.4 * fbm(xi / 30, 2.2, zi / 30, 3, 0.5);
          // the wash and its banks
          const dzw = zi - washZ(xi), half = washW(xi), d = Math.abs(dzw);
          const depth = 2.8 + 0.6 * Math.sin(xi / 90);
          const cut = depth * (1 - smooth(half, half + 4 + 2 * fbm(xi / 20, 5.5, zi / 20, 2, 0.5), d));
          h -= cut + 0.25 * (1 - smooth(0, half, d)) * Math.sin(xi / 9) * 0.3;
          wash[i] = 1 - smooth(half - 0.5, half + 1.2, d);
          // the granite knoll to the west and the outcrop to the north-east: rounded, lumpy, rocky
          const k1 = Math.hypot((xi + 165) / 75, (zi - 15) / 62), k2 = Math.hypot((xi - 125) / 40, (zi + 150) / 32), k3 = Math.hypot((xi + 330) / 110, (zi + 240) / 90);
          const lump = 0.75 + 0.5 * fbm(xi / 14, 9.1, zi / 14, 4, 0.55);
          const knoll = 24 * Math.exp(-k1 * k1 * 1.3) * lump + 11 * Math.exp(-k2 * k2 * 1.5) * lump + 30 * Math.exp(-k3 * k3 * 1.2) * lump;
          h += knoll;
          rock[i] = Math.min(1, smooth(0.3, 0.75, Math.exp(-k1 * k1 * 1.3)) + smooth(0.3, 0.75, Math.exp(-k2 * k2 * 1.5)) + smooth(0.3, 0.75, Math.exp(-k3 * k3 * 1.2)));
          // where water comes: the wash's bed and banks most, then near it
          wet[i] = Math.max(1 - smooth(half, half + 16, d), 0.3 * Math.exp(-d / 35));
          height[i] = h;
        }
      },
    });
    // rain cuts small gullies down the bajada into the wash, and rounds the knolls
    const gullied = g.erode('gullied', shaped, { iterations: 220, rain: 0.008, capacity: 2.2, dissolve: 0.25, deposit: 0.3, evaporation: 0.25, talus: 38, thermalRate: 0.15, softnessLayer: '' });
    return g.fieldwrangle('land_layers', gullied, {
      reads: ['discharge', 'rock', 'wash', 'wet'], writes: ['water', 'exclude', 'gully'],
      code: ({ n, x, z, water, wet, exclude, gully, discharge, smooth }: any) => {
        // (gullies: the cells whose discharge is in the top few per cent: the rills that feed the wash)
        const q = Float32Array.from(discharge).sort(), lo = q[Math.floor(n * 0.93)], hi = q[Math.floor(n * 0.995)];
        for (let i = 0; i < n; i++) {
          gully[i] = smooth(lo, hi, discharge[i]);
          water[i] = Math.min(1, wet[i] + 0.5 * gully[i]);
          const r = Math.hypot(x[i], z[i]);
          // no plants on the camp and its approaches (low shrubs at 8 to 12 m are placed by hand)
          exclude[i] = 1 - smooth(11, 13, r);
        }
      },
    });
  });
}

export default graph('land', g => {
  const ranges = buildRanges(g), land = buildLand(g);
  g.assert('ranges_rise', ranges, {
    expect: ['fields.terrain.layers.height.max - fields.terrain.layers.height.min > 700', 'fields.terrain.layers.height.max - fields.terrain.layers.height.min < 2600'],
    values: ['fields.terrain.layers.height.max', 'fields.terrain.layers.height.min'],
  });
  g.assert('land_has_its_wash', land, {
    expect: ['fields.terrain.layers.wash.max > 0.99', 'fields.terrain.layers.rock.max > 0.9', 'fields.terrain.layers.exclude.max == 1'],
    values: ['fields.terrain.layers.height.min', 'fields.terrain.layers.height.max', 'fields.terrain.layers.wash.mean'],
  });
});
