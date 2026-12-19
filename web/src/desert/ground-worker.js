// Makes the ground's close-up tile (desert/pavement.js: Daedala's stone tile) and the camp's maps (desert/groundmaps.js)
// off the main thread: a message { camp, actions } is answered with { pave: { data, albedo, ... }, maps } (buffers
// transferred).
import { coverTable } from 'daedala/ground/stones';
import { paveTile } from './pavement.js';
import { groundMaps } from './groundmaps.js';

self.onmessage = ({ data: { camp, actions, paws, campOnly } }) => {
  try {
    // (again with the dog's steps once its layer knows them: the camp's map alone)
    if (campOnly) { const M = groundMaps(camp, actions, paws); self.postMessage({ maps: { camp: M.camp } }, [M.camp.data.buffer, M.camp.time.buffer]); return; }
    const P = paveTile(), M = groundMaps(camp, actions, paws);
    // (the cover kept at densities 0, 1/16, ..., 1)
    self.postMessage({ pave: { data: P.data, albedo: P.albedo, size: P.size, tile: P.tile, height: P.height, grain: P.grain, stones: P.stones, cover: P.cover, coverTable: coverTable(P, 16), mean: P.mean, occlusion: P.occlusion }, maps: M },
      [P.data.buffer, P.albedo.buffer, M.bench.data.buffer, M.litter.data.buffer, M.exposure.data.buffer, M.camp.data.buffer, M.camp.time.buffer]);
  } catch (e) { self.postMessage({ error: String(e?.stack ?? e) }); }
};
