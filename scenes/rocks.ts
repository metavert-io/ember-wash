// The land's loose rock: granite boulders weathered round (the knolls' tors and the boulders strewn below them), blocks and
// slabs split off them, and the wash's cobbles; a dozen stones a size each, made by the stone op at a unit size for the
// page to instance (bake-rocks.mjs places them over the land field: on the rocky ground, a few on the bench, cobbles in
// the wash).
//   daedala test scenes/rocks.ts
import { graph } from 'daedala';

// [kind, squash, thin, seed]: boulders (0), blocks (5), flat slabs (2), pebbles (4); each made 1 m across at x = 3 * i
export const ROCKS = [
  [0, 0.8, 1, 11], [0, 0.65, 0.9, 12], [0, 0.95, 1, 13], [0, 0.55, 1.1, 14], [5, 0.7, 0.9, 15], [5, 0.85, 1, 16],
  [2, 0.6, 1, 17], [2, 0.45, 1.2, 18], [0, 0.75, 0.85, 19], [4, 0.7, 1, 20], [4, 0.6, 1, 21], [4, 0.8, 1, 22],
];

export function buildRocks(g: any) {
  return g.once('rocks', () => {
    const plan = g.points('rock_plan', { positions: ROCKS.map((_, i) => [i * 3, 0, 0]), attribs: {
      kind: ROCKS.map(r => r[0]), size: ROCKS.map(() => 1), squash: ROCKS.map(r => r[1]), thin: ROCKS.map(r => r[2]), seed: ROCKS.map(r => r[3]), yaw: ROCKS.map(() => 0),
    } });
    const set = g.stone('rock_set', plan, { density: 180, weather: 1.05, lean: 6 });
    // (a far set: each stone down to about 140 triangles, the same shape at a distance)
    const far = g.reduce('rock_set_far', set, { triangles: ROCKS.length * 140 });
    return { set, far };
  });
}

export default graph('rocks', g => {
  const { set: rocks, far } = buildRocks(g);
  g.assert('far_rocks_light', far, { expect: ['prims <= 1800', 'prims >= 1000'], values: ['prims'] });
  g.assert('rocks_made', rocks, { expect: ['points > 5000', 'bbox.size.y < 1.4', 'detail.stone.stones == 12'], values: ['points', 'prims', 'bbox.size.y'] });
});
