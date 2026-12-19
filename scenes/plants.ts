// The desert's plants: the species' variants (the desertplant op, the same builder the page runs for its levels of detail),
// the foliage atlas of the desert sprays (the twig op's creosote, palo verde, mesquite, brittlebush and ocotillo sprays,
// photographed by bake), and where they grow (desertscatter over the land field). bake-plants.mjs writes them for the page.
//
//   npm test                                         (the checks)
//   npm run daedala -- render scenes/plants.ts saguaro_3 --view persp
import { graph } from 'daedala';

// Each species' variants, smallest first: the scatter's size (0..1) picks one by its share. Seeds are the builder's.
export const VARIANTS: Record<string, { seed: number, height: number, [k: string]: any }[]> = {
  saguaro: [{ seed: 1, height: 1.6, arms: 0 }, { seed: 2, height: 3.6, arms: 0 }, { seed: 3, height: 5.4, arms: 1 }, { seed: 4, height: 7.2, arms: 2, holes: 1 }, { seed: 5, height: 8.8, arms: 3 }, { seed: 6, height: 10.5, arms: 5, holes: 2 }],
  teddybear: [{ seed: 1, height: 0.75 }, { seed: 2, height: 1.05 }, { seed: 3, height: 1.3 }, { seed: 4, height: 1.55 }],
  chainfruit: [{ seed: 1, height: 1.9 }, { seed: 2, height: 2.6 }, { seed: 3, height: 3.3 }],
  pricklypear: [{ seed: 1, height: 0.55 }, { seed: 2, height: 0.8 }, { seed: 3, height: 1.0 }, { seed: 4, height: 1.25 }],
  ocotillo: [{ seed: 1, height: 2.8, leafy: 1 }, { seed: 2, height: 3.8, leafy: 0.8 }, { seed: 3, height: 4.8, leafy: 0.5 }, { seed: 4, height: 5.6, leafy: 0.15 }],
  barrel: [{ seed: 1, height: 0.45 }, { seed: 2, height: 0.7 }, { seed: 3, height: 0.95 }, { seed: 4, height: 1.2 }],
  paloverde: [{ seed: 1, height: 3.6 }, { seed: 2, height: 5.0 }, { seed: 3, height: 6.5 }],
  mesquite: [{ seed: 1, height: 4.5 }, { seed: 2, height: 6.0 }, { seed: 3, height: 7.5 }],
  creosote: [{ seed: 1, height: 0.9 }, { seed: 2, height: 1.2 }, { seed: 3, height: 1.45 }, { seed: 4, height: 1.75 }, { seed: 5, height: 2.05 }],
  brittlebush: [{ seed: 1, height: 0.45 }, { seed: 2, height: 0.6 }, { seed: 3, height: 0.8 }, { seed: 4, height: 0.95 }],
};
export const SPRAYS = ['creosote', 'paloverde', 'mesquite', 'brittlebush', 'ocotillo'];
export const ATLAS = { cells: [4, 5] as [number, number], frame: [-0.1, 0, 0.1, 0.2] as [number, number, number, number], res: [1024, 1280] as [number, number] };

export function buildVariant(g: any, species: string, k: number, lod = 1) {
  const v = VARIANTS[species][k], { seed, height, ...rest } = v;
  return g.once(`${species}_${k}_${lod}`, () => g.desertplant(`${species}_${k}${lod === 1 ? '' : `_lod${lod}`}`, { preset: species, seed, height, lod, ...rest }));
}

// the atlas: 20 cells, 4 variants of each spray, cell = 4 x spray + variant
export function buildAtlas(g: any) {
  return g.once('sprays_atlas', () => {
    const cells = [];
    for (let i = 0; i < SPRAYS.length; i++) for (let v = 0; v < 4; v++) cells.push(g.twig(`spray_${SPRAYS[i]}_${v}`, { preset: SPRAYS[i], variant: v, cell: 4 * i + v, steer: false }));
    const all = g.merge('sprays', cells);
    return g.bake('sprays_atlas', all, { view: 'front', mode: 'atlas', cells: ATLAS.cells, frame: ATLAS.frame, res: ATLAS.res, samples: 3, layers: ['alpha', 'normal', 'thickness', 'occlusion', 'shade', 'leafid', 'wood'], occlusion: { slab: 0.003 } });
  });
}

export default graph('plants', g => {
  // one of each species at the middle distance's level of detail, and the tallest saguaro close up
  for (const sp of Object.keys(VARIANTS)) {
    const k = VARIANTS[sp].length - 1, p = buildVariant(g, sp, k, 1);
    g.assert(`${sp}_stands`, p, { expect: [`approx(bbox.max.y, ${VARIANTS[sp][k].height}, 0.2)`, 'bbox.min.y > -0.3', 'prims > 200', 'mesh.degenerate < prims * 0.2'], values: ['bbox.max.y', 'bbox.size.x', 'prims'] });
  }
  const sag = buildVariant(g, 'saguaro', 5, 0);
  g.assert('saguaro_close_up', sag, { expect: ['detail.desertplant.ribs >= 12', 'detail.desertplant.ribs <= 24', 'detail.desertplant.arms == 5', 'detail.desertplant.byMat.spine > 50000'], values: ['detail.desertplant.ribs', 'detail.desertplant.byMat.spine', 'prims'] });
  const atlas = buildAtlas(g);
  // every cell holds its spray: a fair share of it covered (mesquite's feathery leaves least, about 5 %)
  g.assert('sprays_cover', atlas, { expect: ['detail.bake.coverage.length == 20', ...Array.from({ length: 20 }, (_, k) => `detail.bake.coverage[${k}] > 0.04`)], values: ['detail.bake.coverage'] });
});
