// The campsite: the fire ring's stones (the stone op), the woodpile and the kindling heaps piece by piece, the tent, the
// chairs, the dog's spot, the props and the breeze, from scenes/layout.ts, with checks that nothing passes through anything
// and the paths stay clear. bake.mjs writes it to web/public/data/camp.json.
//
//   npm test                                     (every scene's checks)
//   npm run daedala -- render scenes/camp.ts ring_stones --view persp
import { graph } from 'daedala';
import { buildLayout, boxesOverlap, segDist, rotate } from './layout.ts';
import { settledAt } from '../web/src/shared/camp.js';

type V3 = [number, number, number];
// the layout's own measurements, made once when the graph is built and handed to the graph as params (so they are in the
// cache key with the layout itself)
export function measureLayout(L: ReturnType<typeof buildLayout>) {
  const W = L.woodpile.pieces as any[], K = L.kindling.pieces as any[];
  let woodOverlaps = 0, stickOverlaps = 0, stickGap = Infinity, ringOverlaps = 0;
  for (let i = 0; i < W.length; i++) for (let j = 0; j < i; j++) if (boxesOverlap(W[i].box, W[j].box, -0.001)) woodOverlaps++;
  const ends = (p: any): [V3, V3] => { const ax = rotate(p.quat, [0, 1, 0]); return [[p.pos[0] - ax[0] * p.length / 2, p.pos[1] - ax[1] * p.length / 2, p.pos[2] - ax[2] * p.length / 2], [p.pos[0] + ax[0] * p.length / 2, p.pos[1] + ax[1] * p.length / 2, p.pos[2] + ax[2] * p.length / 2]]; };
  for (let i = 0; i < K.length; i++) for (let j = 0; j < i; j++) {
    const [a, b] = ends(K[i]), [c, d] = ends(K[j]), gap = segDist(a, b, c, d) - (K[i].diameter + K[j].diameter) / 2;
    stickGap = Math.min(stickGap, gap); if (gap < -0.0005) stickOverlaps++;
  }
  // the ring's stones as boxes about their yaw (a little shrunk: they are rounded)
  const S = L.ring.stones.map((s: any) => { const a = s.yaw * Math.PI / 180; return { c: s.pos as V3, ax: [[Math.cos(a), 0, -Math.sin(a)], [0, 1, 0], [Math.sin(a), 0, Math.cos(a)]] as [V3, V3, V3], h: [s.size[0] * 0.42, s.size[1] / 2, s.size[2] * 0.42] as V3 }; });
  for (let i = 0; i < S.length; i++) for (let j = 0; j < i; j++) if (boxesOverlap(S[i], S[j])) ringOverlaps++;
  // what stands in the way of the paths and the ring's clear walk-round
  const obstacles = L.walk.obstacles.filter(o => !['ring', 'woodpile', 'kindling'].includes(o.id));
  let blocked = 0;
  for (const k of L.walk.keepClear) for (const o of obstacles) {
    const c = o.centre;
    if (k.kind === 'circle') { if (Math.hypot(c[0] - k.centre![0], c[1] - k.centre![1]) < k.radius! + o.radius) blocked++; }
    else {
      const [ax, az] = k.from!, [bx, bz] = k.to!, dx = bx - ax, dz = bz - az, u = Math.max(0, Math.min(1, ((c[0] - ax) * dx + (c[1] - az) * dz) / (dx * dx + dz * dz)));
      if (Math.hypot(ax + dx * u - c[0], az + dz * u - c[1]) < k.width! / 2 + o.radius) blocked++;
    }
  }
  // everything set down stands on settled ground (camp.js's SITES): the pieces' ends, the chairs' feet, the cooler and its
  // forks, the tent's corners and stakes, the jug, the dog's spot
  const feet: number[][] = [];
  for (const p of [...W, ...K]) { const ax = rotate(p.quat, [0, 1, 0]); for (const u of [-0.5, 0, 0.5]) feet.push([p.pos[0] + ax[0] * p.length * u, p.pos[2] + ax[2] * p.length * u]); }
  for (const s of L.seats as any[]) for (const [a, b] of [[0.3, 0.3], [0.3, -0.3], [-0.3, 0.3], [-0.3, -0.3]]) feet.push([s.pos[0] + a, s.pos[2] + b]);
  const P = L.props as any;
  feet.push([P.cooler.pos[0], P.cooler.pos[2]], [P.waterJug.pos[0], P.waterJug.pos[2]], [L.dogSpot.pos[0], L.dogSpot.pos[2]], [L.kindling.tinder.pos[0], L.kindling.tinder.pos[2]]);
  for (const f of P.roastingSticks) feet.push([f.handle[0], f.handle[2]]);
  for (const c of L.tent.corners as number[][]) feet.push([c[0], c[2]]);
  for (const g of L.tent.guys as number[][][]) feet.push([g[1][0], g[1][2]]);
  for (const s of L.ring.stones as any[]) feet.push([s.pos[0], s.pos[2]]);
  const unsettled = feet.filter(([x, z]) => settledAt(x, z) < 1).length;
  return {
    unsettled,
    woodPieces: W.length, sticks: K.length, woodOverlaps, stickOverlaps, stickGap: Math.round(stickGap * 1e5) / 1e5, ringStones: S.length, ringOverlaps,
    pathsBlocked: blocked, tentDistance: Math.round(Math.hypot(L.tent.centre[0], L.tent.centre[2]) * 100) / 100,
    logs: W.filter(p => p.type === 'log').length, splits: W.filter(p => p.type === 'split').length,
  };
}

export function buildCamp(g: any) {
  return g.once('camp', () => {
    const L = buildLayout(), M = measureLayout(L);
    // every piece as a point: its middle, its axis, its size; detail.camp holds the measurements
    const pieces = g.generate('pieces', { params: { pieces: [...L.woodpile.pieces, ...L.kindling.pieces].map((p: any) => [p.pos, p.quat, p.length, p.diameter, p.type]), M }, code: ({ params, detail }: any) => {
      const P: number[] = [], axis: number[] = [], len: number[] = [], dia: number[] = [], type: string[] = [];
      for (const [pos, q, l, d, t] of params.pieces) {
        P.push(...pos); len.push(l); dia.push(d); type.push(t);
        const [x, y, z, w] = q;   // the long axis, local +Y, turned by the quaternion
        axis.push(2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x));
      }
      detail.camp = params.M;
      return { P, attribs: { axis: { type: 'f32x3', data: axis }, length: { type: 'f32', data: len }, diameter: { type: 'f32', data: dia }, type: { type: 'str', data: type } } };
    } });
    // the fire ring: granite stones, chipped and weathered, each at its place in the layout (the bake sets them into the sand
    // by its measured height)
    const plan = g.points('ring_plan', { positions: L.ring.stones.map((s: any) => s.pos), attribs: {
      kind: L.ring.stones.map((s: any) => (s.kind === 'block' ? 5 : 0)), size: L.ring.stones.map((s: any) => s.size[0]),
      squash: L.ring.stones.map((s: any) => s.size[1] / s.size[0] * 1.6), thin: L.ring.stones.map((s: any) => s.size[2] / s.size[0] * 1.25),
      yaw: L.ring.stones.map((s: any) => s.yaw), seed: L.ring.stones.map((s: any) => s.seed),
    } });
    const stones = g.stone('ring_stones', plan, { density: 2500, weather: 0.95, lean: 4 });
    return { L, M, pieces, stones };
  });
}

export default graph('camp', g => {
  const { pieces, stones } = buildCamp(g);
  g.assert('piles_hold_together', pieces, {
    expect: ['detail.camp.woodOverlaps == 0', 'detail.camp.stickOverlaps == 0', 'detail.camp.woodPieces >= 12', 'detail.camp.sticks >= 40', 'detail.camp.logs >= 4', 'detail.camp.splits >= 8'],
    values: ['detail.camp.woodPieces', 'detail.camp.sticks', 'detail.camp.stickGap'],
  });
  g.assert('camp_laid_out', pieces, {
    expect: ['detail.camp.ringOverlaps == 0', 'detail.camp.ringStones >= 10', 'detail.camp.pathsBlocked == 0', 'detail.camp.unsettled == 0', 'detail.camp.tentDistance > 6', 'detail.camp.tentDistance < 9'],
    values: ['detail.camp.tentDistance', 'detail.camp.pathsBlocked', 'detail.camp.unsettled'],
  });
  g.assert('ring_stones_made', stones, { expect: ['points > 2000', 'bbox.size.x > 1.2', 'bbox.size.x < 2.2', 'bbox.size.y < 0.5'], values: ['bbox.size.x', 'bbox.size.y', 'prims'] });
});
