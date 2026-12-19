// The camp's packed stones, as Daedala's stone tile (daedala/ground/stones) makes them: a bajada's desert pavement drawn
// from the bench's own silt (tans and browns near it, greys, rust-browns, a few pale quartz, the odd black one), most
// angular to subangular with crisp outlines and some water-worn and rounded, lying flush or a little proud; a third of them
// varnished on their exposed tops, brown to dark brown; the fine fraction (3 to 8 mm) as grit between them; gathered a
// little at two scales. The larger clasts (6 to 10 cm) are meshes (desert/litter.js).
//   import { STONES, PAVE_SETTINGS, paveTile } from './pavement.js'; paveTile() -> stoneTile(...) (in the worker)
import { stoneTile, paletteFrom } from 'daedala/ground/stones';

export const SILT = [0xb5, 0xa0, 0x83];
// (their value about a fifth under the silt's, as a varnished pavement reads darker than its sand; the greys warm
// grey-browns; pale quartz a few in a hundred)
export const STONES = paletteFrom(SILT, { varnished: 0.02, spread: 0.3, brown: 0.24, grey: 0.16, rust: 0.12, pale: 0.04, value: 0.82, greySaturation: [0.45, 0.55] });
// desert varnish: a coat on a third of the stones' exposed tops, mostly dark brown, its strength each stone's own
export const VARNISH = { share: 0.3, from: [0x5a, 0x40, 0x2e], to: [0x3c, 0x2c, 0x22], strength: [0.45, 0.45], top: 2 };
// the tile: stones 1.2 mm to 3.2 cm in radius on a power law, sunk a quarter to a half of their thickness and standing a
// fifth to two fifths of their radius proud; 40 % water-worn (rounder), the rest angular (flat-topped, steep-shouldered,
// faceted, sharp corners); a thin bank of sand only against those over 3 cm across; their feet in each other's shade
export const PAVE_SETTINGS = {
  size: 1024, tile: 1.6, seed: 7, cover: 0.74, radius: [0.0012, 0.032], slope: 2.6, height: 0.024, grain: 0.0016,
  profile: 'dome', round: [4, 3], facets: 1, wear: [10, 14, 18], sides: [4, 7], rounded: { share: 0.4, round: [2, 0.6], wear: 4 }, rim: 4.5,
  bury: [0.25, 0.3], proud: [0.18, 0.25], lip: { share: 0.15, width: 0.3, from: 0.015 }, varnish: 0.1, coat: VARNISH,
  occlusion: { radius: 0.008, depth: 0.35 }, grit: { cover: 0.3, size: [1.0, 1.5], height: 0.04, alpha: 0.55, rank: [0, 0.5], follow: 0.85 },
  cluster: { scales: [[0.5, 0.5], [0.15, 0.5]], strength: 0.15, rank: 0.18 }, jitter: { value: 0.15, saturation: 0.12 },
};
export const paveTile = () => stoneTile({ ...PAVE_SETTINGS, palette: STONES });
