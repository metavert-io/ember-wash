// Small geometry for the fire lay: vectors, quaternions ([x, y, z, w]), the wood pieces' collision shapes and the tests
// between them. A helper module (no graph).
//
// A piece's frame (as the fire bake and the page use it): `pos` is the middle of the piece, its long axis local +Y.
// A round (tinder bundle, kindling, stick, log) is a capsule round that axis. A split is a quarter round of a log of
// `diameter`: its pith edge on local Y, the wedge opening toward local +Z (its two split faces at +-45 degrees from +Z);
// it is held by the square box on those two faces, which holds the quarter disc exactly at its corners.
export type V3 = [number, number, number];
export type Q = [number, number, number, number];

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const sc = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const UP: V3 = [0, 1, 0];
export const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
export const r4v = (v: number[]) => v.map(r4);

export function quatFromBasis(X: V3, Y: V3, Z: V3): Q {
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
// the frame whose +Y is `axis` and whose +Z leans toward `zHint` (made perpendicular)
export function frameAlong(axis: V3, zHint: V3): Q {
  const Y = norm(axis);
  let Z = sub(zHint, sc(Y, dot(zHint, Y)));
  if (len(Z) < 1e-6) Z = Math.abs(Y[1]) < 0.9 ? sub(UP, sc(Y, Y[1])) : sub([1, 0, 0], sc(Y, Y[0]));
  Z = norm(Z);
  return quatFromBasis(cross(Y, Z), Y, Z);
}

// ---- shapes
export type Shape = { kind: 'cap', a: V3, b: V3, r: number } | { kind: 'box', c: V3, ax: [V3, V3, V3], h: V3 };
export type Pose = { pos: V3, quat: Q };
export function shapeOf(type: string, length: number, diameter: number, pose: Pose): Shape {
  const Y = rotate(pose.quat, [0, 1, 0]);
  if (type === 'split') {
    const R = diameter / 2, e1 = rotate(pose.quat, [Math.SQRT1_2, 0, Math.SQRT1_2]), e2 = rotate(pose.quat, [-Math.SQRT1_2, 0, Math.SQRT1_2]);
    return { kind: 'box', c: add(pose.pos, sc(add(e1, e2), R / 2)), ax: [e1, Y, e2], h: [R / 2, length / 2, R / 2] };
  }
  const r = diameter / 2, half = Math.max(0, length / 2 - (type === 'tinder' ? r : 0));
  return { kind: 'cap', a: add(pose.pos, sc(Y, -half)), b: add(pose.pos, sc(Y, half)), r };
}
// a capsule's bounding box (for the box tests against splits)
function asBox(s: Shape): Extract<Shape, { kind: 'box' }> {
  if (s.kind === 'box') return s;
  const Y = sub(s.b, s.a), L = len(Y), y = L > 1e-9 ? sc(Y, 1 / L) : [0, 1, 0] as V3;
  const q = frameAlong(y, UP);
  return { kind: 'box', c: lerp3(s.a, s.b, 0.5), ax: [rotate(q, [1, 0, 0]), y, rotate(q, [0, 0, 1])], h: [s.r, L / 2 + s.r, s.r] };
}
// the least distance between two segments
export function segDist(p1: V3, q1: V3, p2: V3, q2: V3) {
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2);
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r), c = dot(d1, r), b = dot(d1, d2), den = a * e - b * b;
  let s = den > 1e-12 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
  let t = e > 1e-12 ? (b * s + f) / e : 0;
  if (t < 0) { t = 0; s = a > 1e-12 ? Math.min(1, Math.max(0, -c / a)) : 0; } else if (t > 1) { t = 1; s = a > 1e-12 ? Math.min(1, Math.max(0, (b - c) / a)) : 0; }
  return len(sub(add(p1, sc(d1, s)), add(p2, sc(d2, t))));
}
function boxesApart(a: Extract<Shape, { kind: 'box' }>, b: Extract<Shape, { kind: 'box' }>, gap: number) {
  const axes: V3[] = [...a.ax, ...b.ax];
  for (const u of a.ax) for (const v of b.ax) { const c = cross(u, v), l = len(c); if (l > 1e-6) axes.push(sc(c, 1 / l)); }
  const d = sub(b.c, a.c);
  for (const L of axes) {
    const ra = a.h[0] * Math.abs(dot(a.ax[0], L)) + a.h[1] * Math.abs(dot(a.ax[1], L)) + a.h[2] * Math.abs(dot(a.ax[2], L));
    const rb = b.h[0] * Math.abs(dot(b.ax[0], L)) + b.h[1] * Math.abs(dot(b.ax[1], L)) + b.h[2] * Math.abs(dot(b.ax[2], L));
    if (Math.abs(dot(d, L)) > ra + rb + gap) return true;
  }
  return false;
}
// are two shapes at least `gap` apart? (capsules exactly; anything with a split by boxes, which is conservative)
export function apart(s1: Shape, s2: Shape, gap = 0): boolean {
  if (s1.kind === 'cap' && s2.kind === 'cap') return segDist(s1.a, s1.b, s2.a, s2.b) >= s1.r + s2.r + gap;
  return boxesApart(asBox(s1), asBox(s2), gap);
}
// the clearance between two capsules (negative: they overlap); for boxes, +gap or -1 by the separating-axis test
export function clearance(s1: Shape, s2: Shape): number {
  if (s1.kind === 'cap' && s2.kind === 'cap') return segDist(s1.a, s1.b, s2.a, s2.b) - s1.r - s2.r;
  return boxesApart(asBox(s1), asBox(s2), 0) ? 0 : -1;
}
// the points of a shape's hull worth checking against the ring and the ground (ends and rim)
export function hullPoints(s: Shape): { p: V3, r: number }[] {
  if (s.kind === 'cap') return [{ p: s.a, r: s.r }, { p: s.b, r: s.r }, { p: lerp3(s.a, s.b, 0.5), r: s.r }];
  const out: { p: V3, r: number }[] = [];
  for (const i of [-1, 1]) for (const j of [-1, 1]) for (const k of [-1, 1]) out.push({ p: add(s.c, add(sc(s.ax[0], s.h[0] * i), add(sc(s.ax[1], s.h[1] * j), sc(s.ax[2], s.h[2] * k)))), r: 0 });
  return out;
}
// how far a capsule (the segment a-b, radius r at a and rb at b: a body's shin, a foot) goes into a piece's shape (m;
// negative: clear by that much): into a round exactly when its radius is even, else by its axis sampled every 1.5 cm (as
// into a split's box: each point's signed distance to the piece less the radius there)
export function capsuleInto(a: V3, b: V3, r: number, s: Shape, rb: number = r): number {
  if (s.kind === 'cap' && rb === r) return r + s.r - segDist(a, b, s.a, s.b);
  const n = Math.max(2, Math.ceil(len(sub(b, a)) / 0.015));
  let worst = -Infinity;
  for (let k = 0; k <= n; k++) {
    const p = lerp3(a, b, k / n), rr = r + (rb - r) * k / n;
    if (s.kind === 'cap') { worst = Math.max(worst, rr + s.r - segDist(p, p, s.a, s.b)); continue; }
    const d = sub(p, s.c), e = s.ax.map((ax, i) => Math.abs(dot(d, ax)) - s.h[i]);
    worst = Math.max(worst, rr - (Math.hypot(...e.map(v => Math.max(0, v))) + Math.min(0, Math.max(...e))));
  }
  return worst;
}
