// The campsite's layout, as data: the fire ring's stones, the woodpile and the kindling heaps piece by piece, the tent,
// the chairs, the dog's spot, the props, the places to keep clear, the breeze over the evening and the story's clock.
// scenes/camp.ts checks it in a graph, and bake.mjs writes it to web/public/data/camp.json for the page and the other
// layers (the fire's bake, the campers' bake).
//
// Frame: metres, y up, +x east, +z south (north is -z), the fire ring's centre at ground level the origin.
// A wood piece's frame: `pos` is the middle of the piece, its long axis local +Y; a split is a quarter round of a log of
// `diameter`, its pith edge along local Y and its bark arc toward local +Z (so `pos` is the middle of that edge);
// `quat` is [x, y, z, w].
import { groundAt, benchAt, bearingDir, RING } from '../web/src/shared/camp.js';

// the roasting forks' length, extended (scenes/props.ts models them at it)
export const FORK_LENGTH = 1.1;

export const T_END = 2280;

// ---- small deterministic helpers
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
type V3 = [number, number, number];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sc = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
const r3v = (v: number[]) => v.map(r4);
// a rotation matrix's columns (the images of local X, Y, Z) as a quaternion [x, y, z, w]
export function quatFromBasis(X: V3, Y: V3, Z: V3): [number, number, number, number] {
  const m00 = X[0], m10 = X[1], m20 = X[2], m01 = Y[0], m11 = Y[1], m21 = Y[2], m02 = Z[0], m12 = Z[1], m22 = Z[2];
  const tr = m00 + m11 + m22; let x, y, z, w;
  if (tr > 0) { const s = 0.5 / Math.sqrt(tr + 1); w = 0.25 / s; x = (m21 - m12) * s; y = (m02 - m20) * s; z = (m10 - m01) * s; }
  else if (m00 > m11 && m00 > m22) { const s = 2 * Math.sqrt(1 + m00 - m11 - m22); w = (m21 - m12) / s; x = 0.25 * s; y = (m01 + m10) / s; z = (m02 + m20) / s; }
  else if (m11 > m22) { const s = 2 * Math.sqrt(1 + m11 - m00 - m22); w = (m02 - m20) / s; x = (m01 + m10) / s; y = 0.25 * s; z = (m12 + m21) / s; }
  else { const s = 2 * Math.sqrt(1 + m22 - m00 - m11); w = (m10 - m01) / s; x = (m02 + m20) / s; y = (m12 + m21) / s; z = 0.25 * s; }
  const l = Math.hypot(x, y, z, w); return [x / l, y / l, z / l, w / l];
}
export function rotate(q: number[], v: V3): V3 {
  const [x, y, z, w] = q, ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2], iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2];
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}
// a horizontal direction from a yaw (radians, about +y; 0 = +x)
const horiz = (yaw: number): V3 => [Math.cos(yaw), 0, -Math.sin(yaw)];
const UP: V3 = [0, 1, 0];

// ---- a wood piece lying down. Round (log, stick, kindling): its axis along h, its middle at `mid`. Split (a quarter
// round): lying on one split face, the wood above it toward side S = up x h, its pith edge along h at `edge` (on the
// support). Returns the pose and an oriented box that holds it (for the overlap checks).
export type Piece = { id: string, type: string, length: number, diameter: number, seed: number, pos: number[], quat: number[], layer?: number, size?: string };
export type Box = { c: V3, ax: [V3, V3, V3], h: V3 };
export function lyingRound(mid: V3, yaw: number, length: number, diameter: number, tilt = 0) {
  // local Y along h (tilted up by `tilt` radians toward its +end), local Z up-ish, X = Y x Z
  const h0 = horiz(yaw), h: V3 = [h0[0] * Math.cos(tilt), Math.sin(tilt), h0[2] * Math.cos(tilt)];
  const S = cross(UP, h0), Z = cross(h, S) as V3, X = cross(h, Z) as V3;
  const zl = Math.hypot(...Z), xl = Math.hypot(...X);
  const q = quatFromBasis(sc(X, 1 / xl), h, sc(Z, 1 / zl));
  const R = diameter / 2;
  return { pos: mid, quat: q, box: { c: mid, ax: [rotate(q, [1, 0, 0]), rotate(q, [0, 1, 0]), rotate(q, [0, 0, 1])], h: [R, length / 2, R] } as Box };
}
export function lyingSplit(edge: V3, yaw: number, length: number, diameter: number) {
  const h = horiz(yaw), S = cross(UP, h);
  const X = sc(add(UP, sc(S, -1)), Math.SQRT1_2), Z = sc(add(UP, S), Math.SQRT1_2);
  const q = quatFromBasis(X, h, Z);
  const R = diameter / 2;
  // the quarter disc lies in the (S, up) quadrant: its box there is [0, R] x [0, R]
  return { pos: edge, quat: q, box: { c: add(edge, add(sc(S, R / 2), sc(UP, R / 2))), ax: [S, h, UP], h: [R / 2, length / 2, R / 2] } as Box };
}

// do two oriented boxes overlap (separating axes)? gap: how far apart they must be
export function boxesOverlap(a: Box, b: Box, gap = 0) {
  const axes: V3[] = [...a.ax, ...b.ax];
  for (const u of a.ax) for (const v of b.ax) { const c = cross(u, v); const l = Math.hypot(...c); if (l > 1e-6) axes.push(sc(c, 1 / l)); }
  const d: V3 = [b.c[0] - a.c[0], b.c[1] - a.c[1], b.c[2] - a.c[2]];
  for (const L of axes) {
    const ra = a.h[0] * Math.abs(dot(a.ax[0], L)) + a.h[1] * Math.abs(dot(a.ax[1], L)) + a.h[2] * Math.abs(dot(a.ax[2], L));
    const rb = b.h[0] * Math.abs(dot(b.ax[0], L)) + b.h[1] * Math.abs(dot(b.ax[1], L)) + b.h[2] * Math.abs(dot(b.ax[2], L));
    if (Math.abs(dot(d, L)) > ra + rb + gap) return false;
  }
  return true;
}
// the least distance between two segments (for round pieces as capsules)
export function segDist(p1: V3, q1: V3, p2: V3, q2: V3) {
  const d1: V3 = [q1[0] - p1[0], q1[1] - p1[1], q1[2] - p1[2]], d2: V3 = [q2[0] - p2[0], q2[1] - p2[1], q2[2] - p2[2]], r: V3 = [p1[0] - p2[0], p1[1] - p2[1], p1[2] - p2[2]];
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r), c = dot(d1, r), b = dot(d1, d2), den = a * e - b * b;
  let s = den > 1e-12 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
  let t = (b * s + f) / e;
  if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); } else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); }
  const x: V3 = [p1[0] + d1[0] * s - p2[0] - d2[0] * t, p1[1] + d1[1] * s - p2[1] - d2[1] * t, p1[2] + d1[2] * s - p2[2] - d2[2] * t];
  return Math.hypot(...x);
}

// ---------------------------------------------------------------- the fire ring
function buildRing() {
  const R = rng(101), stones = [];
  const n = 11;
  let a = R() * 0.5;
  for (let i = 0; i < n; i++) {
    const w = 0.21 + R() * 0.07, depth = 0.17 + R() * 0.07, h = 0.13 + R() * 0.09;
    const rc = RING.innerRadius + depth / 2;
    const x = Math.cos(a) * rc, z = Math.sin(a) * rc;
    // (set into the sand by about a third of its height, its top sloping a little outward)
    const y = benchAt(x, z) + h * 0.2;
    const yaw = -a * 180 / Math.PI + 90 + (R() - 0.5) * 16;   // degrees: its long side along the circle
    stones.push({ id: `ring${String(i + 1).padStart(2, '0')}`, pos: r3v([x, y, z]), size: r3v([w, h, depth]), yaw: Math.round(yaw * 10) / 10, kind: R() < 0.7 ? 'boulder' : 'block', seed: 200 + i });
    a += (2 * Math.PI) / n * (0.96 + R() * 0.08);
  }
  return { centre: [0, 0, 0], innerRadius: RING.innerRadius, pit: { radius: RING.pitRadius, depth: RING.pitDepth, floorY: -RING.pitDepth }, stones };
}

// ---------------------------------------------------------------- the woodpile: quarter splits and logs, stacked
function buildWoodpile() {
  const R = rng(202), centre: V3 = [2.6, 0, -1.2], yaw0 = 0.42;   // the pieces lie about 24 degrees off east-west
  const h0 = horiz(yaw0), S0 = cross(UP, h0);
  const layers: [string, number][][] = [
    [['split', 4]], [['log', 4]], [['split', 4]], [['split', 2]],
  ];
  const pieces: (Piece & { box: Box, layer: number })[] = [];
  let base = Math.max(...[-0.25, 0, 0.25].map(s => benchAt(centre[0] + h0[0] * s, centre[2] + h0[2] * s)));
  let ns = 0, nl = 0;
  layers.forEach((spec, li) => {
    const items: { type: string, D: number, L: number }[] = [];
    for (const [type, count] of spec) for (let k = 0; k < count; k++) items.push({ type, D: type === 'log' ? 0.1 + R() * 0.04 : 0.15 + R() * 0.05, L: 0.38 + R() * 0.07 });
    const widths = items.map(it => it.type === 'log' ? it.D : it.D / 2), total = widths.reduce((a, b) => a + b, 0) + (items.length - 1) * 0.012;
    let s = -total / 2 + (li % 2 ? 0.03 : 0), top = 0;
    items.forEach((it, k) => {
      const yaw = yaw0 + (R() - 0.5) * 0.05, along = (R() - 0.5) * 0.05, w = widths[k];
      let made;
      if (it.type === 'log') {
        const mid: V3 = add(add(centre, add(sc(S0, s + w / 2), sc(h0, along))), [0, 0, 0]); mid[1] = base + it.D / 2 + 0.002;
        made = lyingRound(mid, yaw, it.L, it.D); top = Math.max(top, it.D);
      } else {
        // a split on a split face: its pith edge on the support, the wood toward +S (or, every other one, turned end for
        // end so the wood lies toward -S)
        const flip = (k + li) % 2 === 1;
        const edge: V3 = add(centre, add(sc(S0, flip ? s + w : s), sc(h0, along))); edge[1] = base + 0.002;
        made = lyingSplit(edge, flip ? yaw + Math.PI : yaw, it.L, it.D); top = Math.max(top, it.D / 2);
      }
      s += w + 0.012;
      const id = it.type === 'log' ? `log${String(++nl).padStart(2, '0')}` : `split${String(++ns).padStart(2, '0')}`;
      pieces.push({ id, type: it.type, length: r4(it.L), diameter: r4(it.D), seed: 300 + pieces.length, pos: r3v(made.pos), quat: r3v(made.quat), layer: li, box: made.box });
    });
    base += top + 0.004;
  });
  // what rests on what: a piece may be taken once nothing above rests on it
  for (const p of pieces) (p as any).under = pieces.filter(o => o.layer === p.layer + 1 && boxesOverlap(grow(p.box, 0.01), grow(o.box, 0.01))).map(o => o.id);
  return { pos: centre, yaw: r4(yaw0 * 180 / Math.PI), pieces };
}
const grow = (b: Box, m: number): Box => ({ c: b.c, ax: b.ax, h: [b.h[0] + m, b.h[1], b.h[2] + m] });

// ---------------------------------------------------------------- the kindling: three heaps sorted by size, a tinder bundle
function buildKindling() {
  const R = rng(303), centre: V3 = [1.5, 0, 1.0], yaw0 = -0.35;
  const h0 = horiz(yaw0), S0 = cross(UP, h0);
  // [kind, count per layer, layers, diameter range (m), length range (m)]: pencil-thick kindling, finger-thick and
  // wrist-thick sticks
  const heaps: { type: string, size: string, per: number, layers: number, d: [number, number], l: [number, number], off: number }[] = [
    { type: 'kindling', size: 'pencil', per: 11, layers: 3, d: [0.008, 0.014], l: [0.28, 0.4], off: -0.3 },
    { type: 'stick', size: 'finger', per: 8, layers: 2, d: [0.016, 0.026], l: [0.36, 0.5], off: 0.02 },
    { type: 'stick', size: 'wrist', per: 5, layers: 2, d: [0.035, 0.055], l: [0.45, 0.6], off: 0.36 },
  ];
  const pieces: (Piece & { box: Box, a: V3, b: V3 })[] = [];
  const counter: Record<string, number> = {};
  for (const hp of heaps) {
    const hc = add(centre, sc(S0, hp.off));
    let base = benchAt(hc[0], hc[2]);
    for (let li = 0; li < hp.layers; li++) {
      let maxD = 0;
      const ds = Array.from({ length: hp.per }, () => hp.d[0] + R() * (hp.d[1] - hp.d[0])), total = ds.reduce((a, b) => a + b, 0) + (hp.per - 1) * 0.004;
      let s = -total / 2 + (li % 2 ? ds[0] * 0.5 : 0);
      for (let k = 0; k < hp.per; k++) {
        const D = ds[k], L = hp.l[0] + R() * (hp.l[1] - hp.l[0]);
        const yaw = yaw0 + (R() - 0.5) * 0.14 + (li % 2 ? 0.05 : -0.05), along = (R() - 0.5) * 0.08;
        const mid = add(hc, add(sc(S0, s + D / 2), sc(h0, along)));
        // resting on the layer below (its tallest), or on the sand
        mid[1] = base + D / 2 + 0.001;
        let made = lyingRound(mid, yaw, L, D);
        let a = add(made.pos as V3, sc(rotate(made.quat, [0, 1, 0]), -L / 2)), b = add(made.pos as V3, sc(rotate(made.quat, [0, 1, 0]), L / 2));
        // nudge it along S until it is clear of every stick already placed
        for (let tries = 0; tries < 40; tries++) {
          const hit = pieces.find(o => segDist(a, b, o.a, o.b) < (D + o.diameter) / 2 + 0.0015);
          if (!hit) break;
          mid[0] += S0[0] * 0.003; mid[2] += S0[2] * 0.003; s += 0.003;
          made = lyingRound(mid, yaw, L, D);
          a = add(made.pos as V3, sc(rotate(made.quat, [0, 1, 0]), -L / 2)); b = add(made.pos as V3, sc(rotate(made.quat, [0, 1, 0]), L / 2));
        }
        s += D + 0.004; maxD = Math.max(maxD, D);
        counter[hp.size] = (counter[hp.size] ?? 0) + 1;
        const id = `${hp.size}${String(counter[hp.size]).padStart(2, '0')}`;
        pieces.push({ id, type: hp.type, size: hp.size, length: r4(L), diameter: r4(D), seed: 500 + pieces.length, pos: r3v(made.pos), quat: r3v(made.quat), layer: li, box: made.box, a, b });
      }
      base += maxD * 0.97;   // (the next layer settles a little into the gaps; the lift below keeps them apart)
    }
  }
  // the tinder bundle (dry grass and shredded bark, loosely balled) beside the pencil heap
  const tp = add(centre, add(sc(S0, -0.62), sc(h0, 0.05)));
  const tinder = { id: 'tinder', type: 'tinder', size: r3v([0.16, 0.08, 0.13]), pos: r3v([tp[0], benchAt(tp[0], tp[2]) + 0.035, tp[2]]), seed: 499 };
  // (the vertical spacing above can leave a stick pressing into one below by a hair: lift any that do)
  for (let pass = 0, moved = 1; pass < 60 && moved; pass++) { moved = 0; for (let i = 0; i < pieces.length; i++) for (let j = 0; j < i; j++) {
    const p = pieces[i], o = pieces[j], need = (p.diameter + o.diameter) / 2 + 0.001, d = segDist(p.a, p.b, o.a, o.b);
    if (d < need) { const up = Math.max(0.0005, need - d + 0.0005); p.pos[1] = r4(p.pos[1] + up); p.a[1] += up; p.b[1] += up; p.box = { ...p.box, c: [p.box.c[0], p.box.c[1] + up, p.box.c[2]] }; moved++; }
  } }
  return { pos: centre, yaw: r4(yaw0 * 180 / Math.PI), heaps: heaps.map(h => ({ size: h.size, type: h.type, centre: r3v(add(centre, sc(S0, h.off))) })), tinder, pieces };
}

// ---------------------------------------------------------------- the rest of the camp
function buildCamp() {
  const toward = (p: number[]) => { const l = Math.hypot(p[0], p[2]); return r3v([-p[0] / l, 0, -p[2] / l]); };
  const at = (x: number, z: number) => r3v([x, groundAt(x, z), z]);
  // the tent, upwind of the fire and 7.4 m from it, its door facing the fire
  const tc = [-6.5, 0, -3.5], door = toward(tc);
  const tent = {
    centre: at(tc[0], tc[2]), door, yaw: r4(Math.atan2(door[0], door[2]) * 180 / Math.PI),
    footprint: { width: 2.1, depth: 2.1 }, height: 1.3, vestibule: 0.6,
    // the floor's corners (door side first), each staked, and the fly's guy lines out to their stakes
    corners: [] as number[][], guys: [] as number[][][],
  };
  {
    const f = [door[0], door[2]], s = [-f[1], f[0]], hw = 1.05;
    for (const [a, b] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) { const x = tc[0] + f[0] * hw * a + s[0] * hw * b, z = tc[2] + f[1] * hw * a + s[1] * hw * b; tent.corners.push(at(x, z)); }
    for (const [a, b] of [[1.75, 1.2], [1.75, -1.2], [-1.75, -1.2], [-1.75, 1.2]]) {
      const x = tc[0] + f[0] * a + s[0] * b, z = tc[2] + f[1] * a + s[1] * b;
      const xa = tc[0] + f[0] * a * 0.55 + s[0] * b * 0.6, za = tc[2] + f[1] * a * 0.55 + s[1] * b * 0.6;
      tent.guys.push([r3v([xa, groundAt(xa, za) + 0.95, za]), at(x, z)]);
    }
  }
  // the chairs: on the fire's north side, the campers facing south over the fire (and, at night, the Milky Way's core)
  const chair = (id: string, bearing: number, r: number) => {
    const [dx, dz] = bearingDir(bearing), p = [dx * r, 0, dz * r], f = toward(p);
    return { id, kind: 'camp chair', pos: at(p[0], p[2]), facing: f, yaw: r4(Math.atan2(f[0], f[2]) * 180 / Math.PI), seat: { height: 0.44, depth: 0.46, width: 0.52, front: 0.22, backTop: 0.92 },
      sit: r3v([p[0] + f[0] * 0.02, groundAt(p[0], p[2]) + 0.47, p[2] + f[2] * 0.02]) };
  };
  const seats = [chair('chairA', 318, 1.82), chair('chairB', 20, 1.8)];
  const dp = [-1.2, 0, 1.3];
  const dogSpot = { pos: at(dp[0], dp[2]), facing: toward(dp) };
  // the props: a cooler between the chairs and behind them, a lantern, the hot dogs and the matches on its lid; a water
  // jug by the tent; two roasting forks leaning on the cooler
  const cp = [-0.55, 0, -2.75], cy = groundAt(cp[0], cp[2]), lid = cy + 0.42;
  const props = {
    cooler: { id: 'cooler', pos: r3v([cp[0], cy, cp[2]]), yaw: 8, size: [0.64, 0.42, 0.4], lidY: r4(lid) },
    lantern: { id: 'lantern', pos: r3v([cp[0] - 0.18, lid, cp[2] + 0.02]), height: 0.26, lightAt: r3v([cp[0] - 0.18, lid + 0.15, cp[2] + 0.02]), on: { from: 'dusk' } },
    hotdogPack: { id: 'hotdogPack', pos: r3v([cp[0] + 0.1, lid, cp[2] - 0.05]), size: [0.2, 0.035, 0.11] },
    buns: { id: 'buns', pos: r3v([cp[0] + 0.12, lid + 0.035, cp[2] + 0.09]), size: [0.24, 0.07, 0.14] },
    matches: { id: 'matches', pos: r3v([cp[0] + 0.22, lid, cp[2] + 0.12]), size: [0.055, 0.016, 0.036] },
    waterJug: { id: 'waterJug', pos: at(-5.0, -2.2), size: [0.25, 0.32, 0.18] },
    // (each fork's shaft rests on the cooler's south top edge, its handle on the sand, its tines out over the lid: a long
    // telescoping fork, so the campers can roast from well back of the fire)
    roastingSticks: [0, 1].map(k => {
      const ex = cp[0] + 0.02 + k * 0.13, ez = cp[2] + 0.2, hx = ex + 0.16, hz = ez + 0.56, hy = groundAt(hx, hz) + 0.012;
      const d = [ex - hx, lid + 0.006 - hy, ez - hz], l = Math.hypot(d[0], d[1], d[2]), L = FORK_LENGTH;
      return { id: `fork${k + 1}`, kind: 'roasting fork', length: L, handle: r3v([hx, hy, hz]), tip: r3v([hx + d[0] / l * L, hy + d[1] / l * L, hz + d[2] / l * L]), restsOn: r3v([ex, lid + 0.006, ez]) };
    }),
  };
  return { tent, seats, dogSpot, props };
}

// ---------------------------------------------------------------- the breeze: light, from the north-north-west, gusting
export function buildWind() {
  const R = rng(404), t0 = -3600, t1 = 3600, dt = 1, n = (t1 - t0) / dt + 1;
  const gusts: [number, number][] = [];
  for (let t = t0; t < t1;) { t += 18 + R() * 40; gusts.push([t, 0.35 + R() * 0.65]); }
  const speed: number[] = [], bearing: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = t0 + i * dt;
    let s = 1.5 + 0.28 * Math.sin(2 * Math.PI * t / 97 + 0.7) + 0.16 * Math.sin(2 * Math.PI * t / 41 + 2.1) + 0.08 * Math.sin(2 * Math.PI * t / 13 + 0.4);
    for (const [tg, a] of gusts) { const u = t - tg; if (u > -4 && u < 14) s += a * (u < 0 ? Math.exp(-(u * u) / 4) : Math.exp(-u / 4.5)); }
    speed.push(Math.round(Math.max(0.8, Math.min(2.6, s)) * 100) / 100);
    // blowing toward 160 degrees (the way the smoke goes: south-south-east, down the bench toward the wash), wandering
    bearing.push(Math.round((160 + 9 * Math.sin(2 * Math.PI * t / 211 + 1.3) + 5 * Math.sin(2 * Math.PI * t / 67)) * 10) / 10);
  }
  return { note: 'speed (m/s) and bearing (degrees clockwise from north, the way the air moves) every dt s from t0; windAt(t) interpolates', from: 'north-north-west', t0, dt, speed, bearing };
}

// ---------------------------------------------------------------- the story's clock
// A late-summer evening at 32 degrees north (day 237): sunset at 18:31 local solar time, astronomical dusk at 19:57.
// Story t = 0 (the fire is begun) is golden hour, the sun 6 degrees up; the dusk is compressed about eight to one so it is
// fully dark by t = 900; the hot dogs by 21:00; then the clock runs nearly as the fire does while it burns down to its
// embers, to 21:15. Before t = 0 the camp is made in the afternoon light.
export const STORY = {
  lat: 32, dayOfYear: 237, note: 'clock: [story t (s), local solar time (h)], piecewise linear; t < 0 is the afternoon before the fire',
  clock: [[-3600, 14.5], [-600, 17.4], [0, 17.92], [900, 19.98], [1500, 21.0], [2280, 21.25]] as [number, number][],
  sunset: 18.52, dark: 19.95,
};

export function buildLayout() {
  const ring = buildRing(), woodpile = buildWoodpile(), kindling = buildKindling(), rest = buildCamp();
  // places to keep clear for walking: 0.6 m round the ring, and the paths from the piles to it
  const walk = {
    keepClear: [
      { kind: 'circle', centre: [0, 0], radius: 0.75 + 0.6, note: 'round the ring' },
      { kind: 'path', from: [woodpile.pos[0], woodpile.pos[2]], to: [0, 0], width: 1.0 },
      { kind: 'path', from: [kindling.pos[0], kindling.pos[2]], to: [0, 0], width: 1.0 },
    ],
    obstacles: [
      { id: 'ring', kind: 'circle', centre: [0, 0], radius: 0.78 },
      { id: 'woodpile', kind: 'circle', centre: [woodpile.pos[0], woodpile.pos[2]], radius: 0.42 },
      { id: 'kindling', kind: 'circle', centre: [kindling.pos[0], kindling.pos[2]], radius: 0.6 },
      { id: 'tent', kind: 'circle', centre: [rest.tent.centre[0], rest.tent.centre[2]], radius: 1.6 },
      ...rest.seats.map(s => ({ id: s.id, kind: 'circle', centre: [s.pos[0], s.pos[2]], radius: 0.36 })),
      { id: 'cooler', kind: 'circle', centre: [rest.props.cooler.pos[0], rest.props.cooler.pos[2]], radius: 0.42 },
    ],
    bounds: { min: [-12, -12], max: [12, 12] },
  };
  return { ring, woodpile, kindling, ...rest, walk };
}
