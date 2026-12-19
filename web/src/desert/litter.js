// What lies loose on the ground round the camp, as real meshes (Daedala's scatterLitter: they cast shadows and stand out
// against the sky at a low eye): pebbles bigger than the close-up relief's stones (3 to 9 cm, from the same palette:
// varnished, granite, volcanic, quartz), sunk a third into the ground and thinned where sand lies over the pavement; dead
// twigs and stems shed by the shrubs, under them and blown a little downwind; bark and wood chips round the woodpile and
// along its path to the ring. What is here is the camp's own: where each kind lies, how thick, and its colours.
//   const litter = createLitter(ctx, terrain) -> { group }
import { scatterLitter, pebbleGeometry, twigGeometry, barkChipGeometry, pebbleMaterial, litterMaterial, annulus, aroundSources } from 'daedala/nodes/litter';
import { STONES } from './pavement.js';
import { MOUNDS, SITES } from '../shared/camp.js';

const TURN = 6.283;   // (a piece's yaw drawn over a full turn's range, as the camp's litter was first laid)

export function createLitter(ctx, terrain) {
  const B = terrain.maps.bench;
  const benchAt = (x, z, c) => { const i = Math.floor((x - B.origin[0]) / (B.size / B.n)), j = Math.floor((z - B.origin[1]) / (B.size / B.n)); return i < 0 || j < 0 || i >= B.n || j >= B.n ? 0 : B.data[(j * B.n + i) * 4 + c] / 255; };
  const inRing = (x, z) => Math.hypot(x, z) < 0.95;
  const onSite = (x, z, pad = 0.15) => SITES.some(S => S.id !== 'ring' && Math.hypot(x - S.at[0], z - S.at[1]) < S.r * 0.75 + pad) || inRing(x, z);
  // chips: round the woodpile, along its path to the ring, a few by the kindling (the try says which)
  const chipAt = (R, t) => {
    if (t < 110) { const a = R() * TURN, d = 0.35 + R() ** 0.7 * 0.8; return [2.6 + Math.cos(a) * d, -1.2 + Math.sin(a) * d]; }
    if (t < 170) { const u = R(); return [2.6 + (0.5 - 2.6) * u + (R() - 0.5) * 0.7, -1.2 + (-0.2 - -1.2) * u + (R() - 0.5) * 0.7]; }
    const a = R() * TURN, d = 0.5 + R() * 0.6; return [1.5 + Math.cos(a) * d, 1.0 + Math.sin(a) * d];
  };
  const lengths = [0.12, 0.2, 0.28, 0.36, 0.18, 0.45], radii = [0.004, 0.005, 0.006, 0.0075, 0.0035, 0.009];
  const { group } = scatterLitter({
    heightAt: (x, z) => terrain.heightAt(x, z), seed: 8821,
    sets: [
      // pebbles: six shapes, each with its own colour; fewer where sand lies, in the washed rills, the crusted hollows and on
      // the trodden ground, and near the camp
      { name: 'pebbles', variants: 6, count: 260, tries: 260 * 12, geometry: v => pebbleGeometry(100 + v), material: pebbleMaterial(),
        place: annulus({ radius: [1.0, 15], bias: 0.5 }), exclude: (x, z) => onSite(x, z),
        keep: (x, z) => (1 - 0.92 * benchAt(x, z, 0)) * (1 - 0.7 * benchAt(x, z, 1)) * (1 - 0.8 * benchAt(x, z, 2)) * (1 - 0.6 * benchAt(x, z, 3)) * (0.35 + 0.65 * Math.min(1, Math.hypot(x, z) / 8)),
        size: [0.015, 0.03, 2.2], sink: [0.25, 0.15], tilt: [0.4, 0.4], turn: TURN, palette: STONES, shade: [0.85, 0.25], varnish: 0.15, jitter: { saturation: 0.12 } },
      // the larger clasts: angular stones 6 to 10 cm across, sparse (about one a square metre), half sunk, thinned like the
      // pebbles
      { name: 'clasts', variants: 4, count: 180, tries: 180 * 12, geometry: v => pebbleGeometry(140 + v, { cuts: 5, detail: 1 }), material: pebbleMaterial(),
        place: annulus({ radius: [1.4, 14.6], bias: 0.5 }), exclude: (x, z) => onSite(x, z, 0.3),
        keep: (x, z) => (1 - 0.95 * benchAt(x, z, 0)) * (1 - 0.8 * benchAt(x, z, 1)) * (1 - 0.8 * benchAt(x, z, 2)) * (1 - 0.7 * benchAt(x, z, 3)),
        size: [0.03, 0.02], sink: [0.35, 0.15], tilt: [0.3, 0.3], turn: TURN, palette: STONES, shade: [0.8, 0.25], varnish: 0.3, jitter: { saturation: 0.12 } },
      // twigs and dead stems: under the shrubs (their mounds' heads, blown downwind; the bare mounds' fewer), a few anywhere
      { name: 'twigs', variants: 6, count: 110, tries: 110 * 20, geometry: v => twigGeometry(300 + v, { length: lengths[v], radius: radii[v] }),
        material: litterMaterial({ dark: [0.2, 0.17, 0.14], pale: [0.42, 0.39, 0.35], roughness: 0.9, grain: [40, 0.15, 0.92] }),
        place: aroundSources(MOUNDS, { share: 0.8, spread: [0.2, 1.1], drift: [0.34, 0.94], skip: m => (m.bare ? 0.7 : 0), elsewhere: annulus({ radius: [2, 14], bias: 1 }) }),
        exclude: (x, z) => onSite(x, z, 0.3) || Math.hypot(x, z) > 23, size: [0.7, 0.6], lift: 0.002, tilt: [0, 0.1], turn: TURN },
      // bark and wood chips (they take the light, not the shadows)
      { name: 'chips', variants: 1, count: 220, tries: 210, geometry: () => barkChipGeometry(),
        material: litterMaterial({ dark: [0.12, 0.08, 0.055], pale: [0.42, 0.31, 0.2], roughness: 0.92 }),
        place: chipAt, exclude: inRing, size: [0.012, 0.035, 1.5], lift: 0.001, tilt: [0.3, 0.3], turn: TURN,
        tone: R => (R() < 0.6 ? 0.1 * R() : 0.5 + 0.5 * R()), castShadow: false },
    ],
  });
  return { group };
}
