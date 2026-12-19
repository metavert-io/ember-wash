// The wood: rounds (kindling, sticks, logs) and splits as real pieces are shaped, and the same pieces burning. Each piece's
// shape is its own, from its seed: a round tapers and bows a little, its section is never quite round, a log has knots and
// a furrowed bark, a stick has the stubs of twigs and ends snapped across the grain; a split is a quarter of its log with
// rough, fibrous faces that twist along the grain, the bark on its back, its ends sawn. Burning: char spreads from the side
// that faces the fire and from the thin edges, corners and ends first, cracking into blocks whose cracks glow at the wood's
// own temperature; the bark scorches, cracks and falls away in patches; the piece loses its mass from the outside in, its
// corners rounding first, and burns through where the bake says it has; ash whitens it.
// One shading for all: the piles and the campers' carried pieces use woodGeometry() and woodMaterial() (unburnt); the fire
// draws every laid piece from the same seed, so a piece looks the same in the pile, in a hand and in the fire.
//
// The frame (shared with the fire bake and the campers): a piece's long axis is local +Y, from -length/2 to +length/2;
// a split is a quarter round of a log of `diameter`, its pith edge on the local Y axis and its bark arc facing local +Z.
//   woodGeometry(type, length, diameter, seed) -> BufferGeometry (in metres, in that frame)
//   woodMaterial() -> MeshStandardNodeMaterial (unburnt wood; the geometry's attributes say which piece is which)
import * as THREE from 'three/webgpu';
import { Fn, float, vec2, vec3, vec4, attribute, uniform, mix, smoothstep, clamp, max, min, abs, pow, sin, cos, fract, floor, length, normalize, dot, cross,
  mx_noise_float, mx_fractal_noise_float, mx_worley_noise_vec2, positionGeometry, normalLocal, frontFacing, positionWorld, positionView, cameraPosition, normalView, cameraViewMatrix, normalWorld, normalWorldGeometry, normalViewGeometry, texture, textureLoad, ivec2, int, select, time, varying, dFdx, dFdy, sign } from 'three/tsl';

export const kindOf = type => ({ tinder: 0, kindling: 1, stick: 2, split: 3, log: 4 }[type] ?? 2);

// ---- the shape of a piece (on the CPU, so its normals are true and every user gets the same piece)
const mkRand = seed => { let s = ((Math.floor(seed * 7919) ^ 0x5bd1e995) >>> 0) || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };
const TAU = Math.PI * 2;
const wrapA = d => { d = (d + Math.PI) % TAU; if (d < 0) d += TAU; return d - Math.PI; };

function shapeOf(type, L, D, seed) {
  const r = mkRand(seed + 0.5), kind = kindOf(type), R = D / 2, twig = kind <= 2;
  const sp = { type, kind, L, R, split: type === 'split', twig };
  sp.taper = (r() - 0.5) * 2 * (twig ? 0.22 : 0.07);
  const bowA = r() * TAU, bow = L * (twig ? 0.012 + 0.03 * r() : 0.004 + 0.006 * r());
  const wig = [0, 1].map(() => ({ k: 1.5 + 2.5 * r(), ph: r() * TAU, a: L * (twig ? 0.004 : 0.0015) * r() }));
  sp.centre = y => { const v = 2 * y / L, b = bow * (1 - v * v); let ox = Math.cos(bowA) * b, oz = Math.sin(bowA) * b; for (const w of wig) { const s = w.a * Math.sin(w.k * Math.PI * v + w.ph); ox += -Math.sin(bowA) * s; oz += Math.cos(bowA) * s; } return [ox, oz]; };
  // the section: an oval, lumps that wander along the piece
  const ovA = r() * TAU, oval = (twig ? 0.04 : 0.06) * r();
  const lumps = Array.from({ length: 4 }, (_, k) => ({ n: 2 + Math.floor(r() * 5) + k, ph: r() * TAU, w: (r() - 0.5) * 12 / L, a: (twig ? 0.012 : 0.022) / (1 + k * 0.6) }));
  // knots (logs, splits' backs) and the stubs of twigs (sticks, kindling)
  const nk = twig ? Math.floor(r() * 3.2) : 1 + Math.floor(r() * 2.6);
  sp.knots = Array.from({ length: nk }, () => ({ y: (r() - 0.5) * L * 0.8, a: r() * TAU, s: twig ? 0.35 + 0.5 * r() : 0.1 + 0.12 * r(), w: twig ? 0.35 + 0.2 * r() : 0.5 + 0.4 * r() }));
  // bark: a log's in furrows a couple of centimetres apart, wandering; a twig's smooth
  const nF = Math.max(3, Math.round(TAU * R / (0.018 + 0.012 * r()))), fph = [r() * TAU, r() * TAU, r() * TAU], fdepth = 0 * r();   // (no furrows in the mesh: 26 points round a log cannot hold its two dozen furrows, they aliased into stripes; the bark's map has them)
  sp.bark = kind === 1 ? 0.0006 : kind === 2 ? 0.0012 : kind === 3 ? 0.004 : 0.0055;   // m
  sp.furrow = (a, y) => fdepth ? fdepth * Math.pow(Math.abs(Math.sin(nF * a / 2 + 1.3 * Math.sin(y * 9 + fph[0]) + 0.6 * Math.sin(y * 23 + fph[1]) + 0.8 * Math.sin(a * 3 + fph[2]))), 3) : 0;
  sp.knotAt = (a, y) => { let k = 0; for (const q of sp.knots) { const dy = (y - q.y) / (q.w * R), da = wrapA(a - q.a) * R / (q.w * R); k = Math.max(k, q.s * Math.exp(-(dy * dy + da * da) * 2.2)); } return k; };
  sp.radius = (a, y) => {
    let f = 1 + sp.taper * y / L + oval * Math.cos(2 * (a - ovA));
    for (const l of lumps) f += l.a * Math.sin(l.n * a + l.ph + l.w * y);
    return R * (f + sp.knotAt(a, y) - sp.furrow(a, y) + (sp.nodeBulge ? sp.nodeBulge(y) : 0));
  };
  // ends: logs and splits sawn (a plane a few degrees off square, a slight ridge where the saw finished); sticks snapped
  // across the grain (slanted, splintered); a break where the fire burnt it through: ragged
  const endOf = (sgn) => {
    const tilt = (r() - 0.5) * (twig ? 0.0 : 0.12), tA = r() * TAU, sl = twig ? (0.5 + 0.9 * r()) : 0, sA = r() * TAU, sph = r() * TAU;
    return (a, rho, broken) => {
      if (broken) return R * rho * (0.6 * Math.cos(a - sA) + 0.35 * Math.sin(5 * a + sph) * rho + 0.25 * Math.sin(11 * a + sph * 2) * rho) * 0.8;
      if (twig) return R * rho * (sl * Math.cos(a - sA) * 0.7 + 0.22 * Math.sin(7 * a + sph) * rho + 0.12 * Math.sin(13 * a + sph));
      return sgn * Math.tan(tilt) * R * rho * Math.cos(a - tA) + 0.0015 * Math.sin(3 * a + sph) * rho;
    };
  };
  sp.endB = endOf(-1); sp.endT = endOf(1);
  if (sp.split) {
    // the quarter: its bark arc's ends a little either side of 45 degrees; its faces' undulation and fibres; a twist
    sp.aL = -Math.PI / 4 * (0.85 + 0.3 * r()); sp.aR = Math.PI / 4 * (0.85 + 0.3 * r());
    sp.twist = (r() - 0.5) * 0.3;
    sp.pith = [(r() - 0.5) * 0.08 * R, r() * 0.05 * R];
    const faceW = [0, 1].map(() => ({ bulge: (r() - 0.5) * 0.08, ridges: Array.from({ length: 5 }, (_, k) => ({ k: (3 + 4 * k) * (0.8 + 0.4 * r()), ph: r() * TAU, w: (r() - 0.5) * 6 / L, a: 0.03 / (1 + k * 0.9) })) }));
    // (torn, not cut: ridges and hollows along the grain, finer ones on them; the edges ragged where fibres tore away)
    const tear = [0, 1].map(() => ({ ph: r() * TAU, ph2: r() * TAU, k: 21 + 8 * r() }));
    sp.faceDisp = (side, d, y) => { const F = faceW[side], Tq = tear[side]; let v = F.bulge * Math.sin(Math.PI * d); for (const q of F.ridges) v += q.a * Math.sin(q.k * d + q.ph + q.w * y + 0.4 * Math.sin(y * 7 + q.ph)); v += 0.014 * Math.sin(Tq.k * d + Tq.ph + 2.0 * Math.sin(y * 5 + Tq.ph2)) * Math.sin(y * 3.1 + Tq.ph); const edge = Math.max(0, 1 - Math.min(d, 1 - d) / 0.1); v += edge * 0.03 * Math.sin(y * 47 + Tq.ph * 3) * Math.sin(y * 19 + Tq.ph2); return R * v * (0.4 + 0.6 * Math.sin(Math.PI * Math.min(1, d * 1.2))) + R * edge * 0.02 * Math.sin(y * 47 + Tq.ph * 3); };
  }
  // a stick's nodes: where its leaves and side twigs grew, a slight swelling every several centimetres (wk.y on a twig)
  if (kind === 2) {
    const nN = Math.max(1, Math.round(L / (0.06 + 0.08 * r())));
    sp.nodes = Array.from({ length: nN }, (_, k) => ({ y: (-0.5 + (k + 0.25 + 0.5 * r()) / nN) * L, s: 0.03 + 0.05 * r() }));
    sp.nodeAt = y => { let m = 0; for (const q of sp.nodes) m = Math.max(m, Math.exp(-(((y - q.y) / (R * 0.9)) ** 2))); return m; };
    sp.nodeBulge = y => { let m = 0; for (const q of sp.nodes) m = Math.max(m, q.s * Math.exp(-(((y - q.y) / (R * 0.9)) ** 2))); return m; };
  }
  // kindling: slivers split from bigger wood, not rounds: half of them a narrow wedge with a strip of bark on its back, the
  // rest four split faces; the section centred on the piece's axis, its pith (for the grain's rings) where the wood came from
  if (kind === 1) {
    sp.sliver = true; sp.twist = (r() - 0.5) * 0.6;
    const E = [];
    if (r() < 0.5) {
      const da = 0.5 + 0.45 * r(), Rw = Math.sqrt(2 * Math.PI * R * R / da);
      E.push({ a: [0, 0], b: [Math.sin(-da / 2) * Rw, Math.cos(-da / 2) * Rw], face: 2 }, { arc: { R: Rw, a0: -da / 2, a1: da / 2 }, face: 0 }, { a: [Math.sin(da / 2) * Rw, Math.cos(da / 2) * Rw], b: [0, 0], face: 2.01 });
      sp.pithXZ = [0, 0]; sp.Rparent = Rw;
    } else {
      const asp = 1.2 + 0.9 * r(), ha = R * Math.sqrt(Math.PI / 4 * asp), hb = R * Math.sqrt(Math.PI / 4 / asp), sk = (r() - 0.5) * 0.5 * hb;
      const c = [[-ha + sk, -hb], [ha + sk, -hb], [ha - sk, hb], [-ha - sk, hb]];
      for (let k = 0; k < 4; k++) E.push({ a: c[k], b: c[(k + 1) % 4], face: 2 + 0.01 * k });
      const pa = r() * TAU, pd = R * (3 + 4 * r());
      sp.pithXZ = [Math.sin(pa) * pd, Math.cos(pa) * pd]; sp.Rparent = pd + 2 * R;
    }
    // (the centroid, from the outline as a polygon)
    const ring = [];
    for (const e of E) if (e.arc) for (let k = 0; k <= 8; k++) { const a = e.arc.a0 + (e.arc.a1 - e.arc.a0) * k / 8; ring.push([Math.sin(a) * e.arc.R, Math.cos(a) * e.arc.R]); } else ring.push(e.a);
    let A = 0, gx = 0, gz = 0;
    for (let i = 0; i < ring.length; i++) { const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length], c = x0 * z1 - x1 * z0; A += c; gx += (x0 + x1) * c; gz += (z0 + z1) * c; }
    sp.cxz = [gx / (3 * A), gz / (3 * A)];
    sp.edges = E;
    sp.edgeRidge = E.map(() => Array.from({ length: 3 }, (_, k) => ({ k: (2 + 3 * k) * (0.8 + 0.4 * r()), ph: r() * TAU, w: (r() - 0.5) * 8 / L, a: 0.05 / (1 + k) })));
  }
  // splinters: a split's torn edges keep a few long slivers of wood half torn away, lifting off the edge where two faces
  // meet; a sliver of kindling one now and then. (Drawn last, so every draw before them, and so every piece's shape, is as
  // it was.)
  if (sp.split || sp.sliver) {
    const big = sp.split, ns = big ? 4 + Math.floor(r() * 5) : Math.floor(r() * 2.4);
    sp.splinters = Array.from({ length: ns }, () => ({ edge: r(), side: r(), y: (r() - 0.5) * L * 0.8, dir: r() < 0.5 ? -1 : 1,
      L: big ? 0.035 + 0.075 * r() : 0.012 + 0.02 * r(), w: big ? 0.003 + 0.004 * r() : 0.0015 + 0.0015 * r(), t: big ? 0.0011 + 0.0012 * r() : 0.0006 + 0.0005 * r(),
      lift: big ? 0.004 + 0.009 * r() : 0.0015 + 0.002 * r(), curl: (r() - 0.5) * 2, out: r() }));
  }
  return sp;
}

// a piece's surface between y0 and y1 (in the root piece's frame; a broken piece is part of its root), as a geometry in the
// piece's own frame (centred on its middle)
function buildPiece(type, L, D, seed, y0 = -L / 2, y1 = L / 2) {
  const sp = shapeOf(type, L, D, seed), R = sp.R, kind = sp.kind, len = y1 - y0, mid = (y0 + y1) / 2;
  const brokenB = y0 > -L / 2 + 1e-4, brokenT = y1 < L / 2 - 1e-4;
  const P = [], W = [], X = [], K = [], O = [], I = [];
  const rows = Math.max(3, Math.ceil(len / Math.min(0.028, Math.max(0.012, R * 1.2))));
  const push = (p, w, x, k, o = [x[1], x[2], R]) => { P.push(p[0], p[1] - mid, p[2]); W.push(...w); X.push(...x); K.push(...k); O.push(o[0], o[1], o[2], 0); return P.length / 3 - 1; };
  // (each outline point's circle of curvature in the section, for what is drawn round the piece (its flame's sheet): its
  // centre and radius. A round's is its section's middle; a split's or a sliver's from the outline's turn there, over a
  // stencil wide enough to step across the hair's breadth where two faces meet: a face is nearly flat (a radius of a few
  // times the piece's), a corner tight (a few millimetres))
  const oscOf = (o) => {
    const pts = o.pts, n = pts.length;
    if (!sp.split && !sp.sliver) return pts.map(q => [o.c[0], o.c[1], Math.hypot(q.p[0] - o.c[0], q.p[1] - o.c[1])]);
    const gap = R * 0.04, far = R * 4;
    const step = (i, d) => { let j = i; for (let k = 0; k < n; k++) { j = (j + d + n) % n; if (Math.hypot(pts[j].p[0] - pts[i].p[0], pts[j].p[1] - pts[i].p[1]) > gap) return j; } return (i + d + n) % n; };
    return pts.map((q, i) => {
      const a = pts[step(i, -1)].p, b = pts[step(i, 1)].p, p = q.p;
      const e1 = [p[0] - a[0], p[1] - a[1]], e2 = [b[0] - p[0], b[1] - p[1]], l1 = Math.hypot(...e1) || 1e-6, l2 = Math.hypot(...e2) || 1e-6;
      // (the outward normal: across the chord from the point before to the point after, away from the section's middle)
      let nx = b[1] - a[1], nz = -(b[0] - a[0]); const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
      if (nx * (p[0] - o.c[0]) + nz * (p[1] - o.c[1]) < 0) { nx = -nx; nz = -nz; }
      // (the turn, positive where the outline bends round the wood; a hollow is taken as flat)
      const turn = Math.atan2(e1[0] * e2[1] - e1[1] * e2[0], e1[0] * e2[0] + e1[1] * e2[1]);
      const convex = Math.sign(turn) === Math.sign((a[0] - o.c[0]) * (b[1] - o.c[1]) - (a[1] - o.c[1]) * (b[0] - o.c[0]));
      const Rk = convex ? Math.min(far, Math.max(0.0006, 0.5 * (l1 + l2) / Math.max(Math.abs(turn), 1e-4))) : far;
      return [p[0] - nx * Rk, p[1] - nz * Rk, Rk];
    });
  };
  const endOff = (top, a, rho) => (top ? sp.endT(a, rho, brokenT) : sp.endB(a, rho, brokenB)) * (top ? 1 : -1) * (top ? 1 : 1);
  // (on a split, where a point lies about the pith edge, untwisted, for its end's offset: so the end is a function of the
  // place alone, and wherever two faces meet, or the side meets the end, their points move together and leave no gap)
  const splitAR = (x, z, yN) => {
    const [cx, cz] = sp.centre(yN), tw = sp.twist * yN / L, tp = 1 + sp.taper * yN / L, dx = x - cx, dz = z - cz;
    const ux = (dx * Math.cos(tw) + dz * Math.sin(tw)) / tp, uz = (-dx * Math.sin(tw) + dz * Math.cos(tw)) / tp;
    return [Math.atan2(ux, uz), Math.hypot(ux, uz) / R];
  };
  // how exposed a point is (corners, ends, knots and stubs char and wear first)
  const nearEnd = y => Math.max(0, 1 - Math.min(y - y0, y1 - y) / (R * 1.6));
  // the section's outline at y: [{ p: [x, z], face, around, depth, corner }]. around: on bark, metres round it over 2 pi R
  // (a round's 0..1); on a split face, metres across it from its start. depth: how far out from the pith (0 .. 1 at the bark).
  // Faces: 0 bark, 2 a split face (2.0x, one number per face, so their edges stay sharp)
  const outline = (y) => {
    const [cx, cz] = sp.centre(y), pts = [];
    if (sp.sliver) {
      const tw = sp.twist * y / L, ct = Math.cos(tw), st = Math.sin(tw), taper = 1 + sp.taper * y / L, C = sp.cxz;
      const rot = ([x, z]) => { x -= C[0]; z -= C[1]; return [cx + (x * ct - z * st) * taper, cz + (x * st + z * ct) * taper]; };
      sp.edges.forEach((e, ei) => {
        if (e.arc) {
          const n = 4;
          for (let k = 0; k <= n; k++) { const a = e.arc.a0 + (e.arc.a1 - e.arc.a0) * k / n, rr = e.arc.R * (1 + 0.02 * Math.sin(a * 9 + y * 13) * Math.sin(Math.PI * k / n)); pts.push({ p: rot([Math.sin(a) * rr, Math.cos(a) * rr]), face: 0, around: (a - e.arc.a0) * e.arc.R / (TAU * R), depth: 1, corner: k === 0 || k === n ? 1 : 0 }); }
          return;
        }
        const n = 3, dx = e.b[0] - e.a[0], dz = e.b[1] - e.a[1], Ld = Math.hypot(dx, dz), nx = dz / Ld, nz = -dx / Ld;
        for (let k = 0; k <= n; k++) {
          const d = k / n; let disp = 0; for (const q of sp.edgeRidge[ei]) disp += q.a * Math.sin(q.k * d + q.ph + q.w * y) * Math.sin(Math.PI * d);
          const x = e.a[0] + dx * d + nx * disp * R, z = e.a[1] + dz * d + nz * disp * R;
          pts.push({ p: rot([x, z]), face: e.face, around: d * Ld, depth: Math.min(1, Math.hypot(x - sp.pithXZ[0], z - sp.pithXZ[1]) / sp.Rparent), corner: k === 0 || k === n ? 1 : 0 });
        }
      });
      return { pts, c: [cx, cz] };
    }
    if (!sp.split) {
      const n = kind === 2 ? 10 : 26;
      for (let k = 0; k <= n; k++) { const a = k / n * TAU, rr = sp.radius(a, y); pts.push({ p: [cx + Math.sin(a) * rr, cz + Math.cos(a) * rr], face: 0, around: k / n, depth: 1, corner: 0, a }); }
      return { pts, c: [cx, cz] };
    }
    const tw = sp.twist * y / L, ct = Math.cos(tw), st = Math.sin(tw), taper = 1 + sp.taper * y / L;
    const rot = ([x, z]) => [cx + (x * ct - z * st) * taper, cz + (x * st + z * ct) * taper];
    const arcPt = a => { const rr = sp.radius(a, y); return [Math.sin(a) * rr, Math.cos(a) * rr]; };
    const nF = 14, nA = 16, pith = sp.pith;
    const face = (side, from, to) => {   // from the pith out to the arc's end (side 0) or back (side 1)
      const dir = [to[0] - from[0], to[1] - from[1]], Ld = Math.hypot(...dir), nrm = side === 0 ? [-dir[1] / Ld, dir[0] / Ld] : [dir[1] / Ld, -dir[0] / Ld];
      const out = [];
      // (its two ends exactly on the corners it runs between, so the face and the bark, and the two faces at the pith, meet
      // with no gap between them)
      for (let k = 0; k <= nF; k++) { const d = k / nF, dd = side === 0 ? d : 1 - d, disp = k === 0 || k === nF ? 0 : sp.faceDisp(side, dd, y); out.push({ p: rot([from[0] + dir[0] * d + nrm[0] * disp, from[1] + dir[1] * d + nrm[1] * disp]), face: 2 + 0.01 * side, around: dd * Ld, depth: dd, corner: Math.max(1 - dd / 0.18, dd > 0.88 ? (dd - 0.88) / 0.12 : 0, 0) }); }
      return out;
    };
    const aStart = arcPt(sp.aL), aEnd = arcPt(sp.aR);
    pts.push(...face(0, pith, aStart));
    for (let k = 0; k <= nA; k++) { const a = sp.aL + (sp.aR - sp.aL) * k / nA; pts.push({ p: rot(arcPt(a)), face: 0, around: (a - sp.aL) / TAU, depth: 1, corner: Math.max(0, 1 - Math.min(k, nA - k) / 2.5), a }); }
    pts.push(...face(1, aEnd, pith));
    // the centroid of the quarter (what it shrinks toward as it burns)
    let sx = 0, sz = 0; for (const q of pts) { sx += q.p[0]; sz += q.p[1]; }
    return { pts, c: [sx / pts.length, sz / pts.length] };
  };
  // the side: rows along the piece, each following the outline; corners between faces get their own vertices
  const rowsPts = [];
  for (let j = 0; j <= rows; j++) {
    const v = j / rows, yN = y0 + len * v, o = outline(yN), osc = oscOf(o);
    rowsPts.push(o.pts.map((q, qi) => {
      const [a, er] = sp.split ? splitAR(q.p[0], q.p[1], yN) : [q.a ?? Math.atan2(q.p[0] - o.c[0], q.p[1] - o.c[1]), 1];
      const off = endOff(false, a, er) * (1 - v) + endOff(true, a, er) * v;
      const y = yN + off;
      const knot = q.face === 0 && q.a != null ? sp.knotAt(q.a, yN) : 0;
      const fur = q.face === 0 && q.a != null ? sp.furrow(q.a, yN) : 0;
      const ex = Math.min(1, Math.max(q.corner, nearEnd(yN), knot * (sp.twig ? 1.6 : 3)) + (kind === 1 ? 0.35 : kind === 2 ? 0.15 : 0));
      // (wk.w: how near a broken end this is, where the fire burnt it through: the stretch either side of a break glows)
      const nearBreak = Math.max(brokenB ? Math.max(0, 1 - (yN - y0) / (R * 2.5)) : 0, brokenT ? Math.max(0, 1 - (y1 - yN) / (R * 2.5)) : 0);
      // (wk.y: a log's furrow; a stick's node)
      return { x: q.p[0], y, z: q.p[1], w: [(yN - y0) / len, q.around, q.face, q.depth], ex: [ex, o.c[0], o.c[1], q.face === 0 ? sp.bark : 0], k: [knot, sp.nodeAt ? sp.nodeAt(yN) : fur * 8, 0, nearBreak], osc: osc[qi] };
    }));
  }
  // the side: one vertex per row and outline point (corners are already two points, one per face), strips between
  // neighbours of the same face
  const nP = rowsPts[0].length, ids = rowsPts.map((row, j) => row.map(q => {
    // (no bark to peel at the rims or at a split's corners: the end and the faces must not come apart from it)
    if (j === 0 || j === rows || q.ex[0] >= 0.99 && (sp.split || sp.sliver)) q.ex[3] = 0;
    return push([q.x, q.y, q.z], q.w, q.ex, q.k, q.osc);
  }));
  for (let i = 0; i < nP - 1; i++) {
    if (rowsPts[0][i].w[2] !== rowsPts[0][i + 1].w[2]) continue;
    for (let j = 0; j < rows; j++) { const a = ids[j][i], b = ids[j][i + 1], c = ids[j + 1][i], d = ids[j + 1][i + 1]; I.push(a, c, b, b, c, d); }
  }
  // the ends: rings in toward the middle of the section (a round's pith; a split's centroid), following the end's profile
  for (const top of [false, true]) {
    const j = top ? rows : 0, yN = top ? y1 : y0, o = outline(yN), cen = o.c, row = rowsPts[j], brk = (top ? brokenT : brokenB) ? 1 : 0;   // (wk.z: a broken end)
    const rings = sp.R > 0.02 ? [1, 0.72, 0.45, 0.2] : [1, 0.5];
    // (on an end, wcoord.y is the angle round the pith over 2 pi and .w the distance from it over the wood's radius: a round's
    // pith is its middle; a split's is its edge; a sliver's is where the wood it was split from had it)
    const pithXZ = sp.sliver ? (() => { const tw = sp.twist * yN / L, C = sp.cxz, x = sp.pithXZ[0] - C[0], z = sp.pithXZ[1] - C[1], [cx0, cz0] = sp.centre(yN); return [cx0 + x * Math.cos(tw) - z * Math.sin(tw), cz0 + x * Math.sin(tw) + z * Math.cos(tw)]; })() : sp.split ? sp.pith : cen;
    const Rref = sp.sliver ? sp.Rparent : R;
    // (the angle measured from the line through the pith and the section's middle, so it never wraps across the face; a
    // round keeps its own 0..1 round it)
    const a0 = Math.atan2(cen[0] - pithXZ[0], cen[1] - pithXZ[1]);
    const endW = (x, z) => [wrapA(Math.atan2(x - pithXZ[0], z - pithXZ[1]) - a0) / TAU + 0.5, Math.min(1, Math.hypot(x - pithXZ[0], z - pithXZ[1]) / Rref)];
    const ringIds = rings.map(rho => row.map(q => {
      const x = cen[0] + (q.x - cen[0]) * rho, z = cen[1] + (q.z - cen[1]) * rho;
      const [a, er] = sp.split ? splitAR(x, z, yN) : [Math.atan2(q.x - cen[0], q.z - cen[1]), rho];
      const y = yN + endOff(top, a, er), ew = endW(x, z), ang = sp.split || sp.sliver ? ew[0] : q.w[1], pd = sp.split || sp.sliver ? ew[1] : rho;
      return push([x, y, z], [top ? 1 : 0, ang, 1, pd], [rho === 1 ? q.ex[0] : nearEnd(yN) * 0.6 + q.ex[0] * 0.4, cen[0], cen[1], 0], [0, 0, brk, brk]);
    }));
    const [angC, pdC] = sp.split || sp.sliver ? endW(cen[0], cen[1]) : [0, 0];
    const c = push([cen[0], yN + (sp.split ? endOff(top, ...splitAR(cen[0], cen[1], yN)) : endOff(top, 0, 0)), cen[1]], [top ? 1 : 0, angC, 1, pdC], [0.6, cen[0], cen[1], 0], [0, 0, brk, brk]);
    for (let q = 0; q < rings.length; q++) for (let i = 0; i < nP - 1; i++) {
      const a = ringIds[q][i], b = ringIds[q][i + 1];
      if (q < rings.length - 1) { const a2 = ringIds[q + 1][i], b2 = ringIds[q + 1][i + 1]; if (top) I.push(a, a2, b, a2, b2, b); else I.push(a, b, a2, a2, b, b2); }
      else if (top) I.push(a, c, b); else I.push(a, b, c);
    }
  }
  // the splinters: each a thin sliver tapering to a point, lying along a corner where two faces meet (on the split face, not
  // the bark), its root buried in the wood, its free end lifting off the edge and curling a little; drawn as the face it tore
  // from (the same fibres; it chars and burns with the piece), and exposed, so it chars and wears away first. Only those
  // that lie wholly on this stretch of the piece (a broken piece keeps the ones on its part).
  for (const q of sp.splinters ?? []) {
    const yA = q.y, yB = q.y + q.dir * q.L;
    if (Math.min(yA, yB) - 0.012 < y0 + R * 0.6 || Math.max(yA, yB) + 0.012 > y1 - R * 0.6) continue;
    const c0 = cornersOf(outline(yA).pts);
    if (!c0.length) continue;
    const ci = Math.min(c0.length - 1, Math.floor(q.edge * c0.length));
    // (on a split face: of the corner's two faces the one that is not bark; at the pith edge either)
    const onA = c0[ci].faceA === 0 ? false : c0[ci].faceB === 0 ? true : q.side < 0.5;
    const NS = 6, rings = [];
    let tip = -1;
    for (let j = 0; j <= NS; j++) {
      const sl = j / NS * (q.L + 0.01) - 0.01, f = Math.max(sl, 0) / q.L;   // (from a centimetre buried to the tip)
      const y = yA + q.dir * sl, o = outline(y), cs = cornersOf(o.pts)[ci];
      if (!cs) break;
      const d = onA ? cs.dA : cs.dB, oth = onA ? cs.dB : cs.dA;
      // (the face's outward normal: across it, toward the side the other face is not on)
      let nx = -d[1], nz = d[0]; if (nx * oth[0] + nz * oth[1] < 0) { nx = -nx; nz = -nz; }
      const wd = q.w * (sl < 0 ? 1 : Math.pow(1 - f, 0.6)), tk = q.t * (sl < 0 ? 1 : 1 - 0.6 * f);
      const up = sl < 0 ? tk / 2 - 0.004 * (-sl / 0.01) : tk / 2 - 0.0003 + q.lift * Math.pow(f, 1.6);
      // (its free end twisting a little and standing out past the edge, so it shows against what is behind)
      const side = q.curl * 0.002 * f * f - (0.002 + 0.007 * q.out) * Math.pow(f, 1.5) * (sp.split ? 1 : 0.4);
      const cx = cs.p[0] - d[0] * (wd / 2 + side) + nx * up, cz = cs.p[1] - d[1] * (wd / 2 + side) + nz * up;
      const wF = [(y - y0) / len, (onA ? cs.aroundA : cs.aroundB) - wd / 2, onA ? cs.faceA : cs.faceB, onA ? cs.depthA : cs.depthB];
      const exF = [1, o.c[0], o.c[1], 0], kF = [0, 1, 0, 0], osc = [cx, cz, Math.max(wd, tk) / 2 + 1e-4];   // (wk.y 1: a splinter)
      if (j === NS) { tip = push([cx, y, cz], wF, exF, kF, osc); break; }
      rings.push([[d[0], d[1], 1], [nx, nz, 1], [d[0], d[1], -1], [nx, nz, -1]].map(([a, b, sg], k) => {
        const h = (k % 2 === 0 ? wd : tk) / 2 * sg;
        return push([cx + a * h, y, cz + b * h], wF, exF, kF, osc);
      }));
    }
    if (tip < 0 || rings.length < 2) continue;
    // (each triangle wound clockwise from outside, away from the splinter's axis there, so that after the flip below it is
    // counter-clockwise from outside as the rest are)
    const at = i => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
    const mid = rg => { const a = at(rg[0]), b = at(rg[2]); return [(a[0] + b[0]) / 2, (a[2] + b[2]) / 2]; };
    const tri = (a, b, c, ax) => {
      const A = at(a), Bp = at(b), C = at(c), u = [Bp[0] - A[0], Bp[1] - A[1], Bp[2] - A[2]], v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
      const nx = u[1] * v[2] - u[2] * v[1], nz = u[0] * v[1] - u[1] * v[0];
      const mx = (A[0] + Bp[0] + C[0]) / 3 - ax[0], mz = (A[2] + Bp[2] + C[2]) / 3 - ax[1];
      if (nx * mx + nz * mz > 0) I.push(a, c, b); else I.push(a, b, c);
    };
    for (let j = 0; j < rings.length - 1; j++) {
      const ax = mid(rings[j]);
      for (let k = 0; k < 4; k++) { const a = rings[j][k], b = rings[j][(k + 1) % 4], c = rings[j + 1][k], dd = rings[j + 1][(k + 1) % 4]; tri(a, b, c, ax); tri(b, dd, c, ax); }
    }
    const last = rings[rings.length - 1], axL = mid(last);
    for (let k = 0; k < 4; k++) tri(last[k], last[(k + 1) % 4], tip, axL);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('wcoord', new THREE.Float32BufferAttribute(W, 4));
  g.setAttribute('wex', new THREE.Float32BufferAttribute(X, 4));
  g.setAttribute('wk', new THREE.Float32BufferAttribute(K, 4));
  g.setAttribute('wosc', new THREE.Float32BufferAttribute(O, 4));
  for (let i = 0; i < I.length; i += 3) { const t = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = t; }   // (counter-clockwise from outside)
  g.setIndex(I);
  g.computeVertexNormals();
  weldNormals(g);
  return g;
}
// the corners of a section's outline, where one face gives way to another: the corner (between the two points either side
// of it), the way each face runs into it, and each face's coordinates there
function cornersOf(pts) {
  const n = pts.length, out = [];
  const unit = (a, b) => { const x = a[0] - b[0], z = a[1] - b[1], l = Math.hypot(x, z) || 1; return [x / l, z / l]; };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    if (pts[i].face === pts[j].face) continue;
    const ip = (i - 1 + n) % n, jn = (j + 1) % n;
    out.push({ p: [(pts[i].p[0] + pts[j].p[0]) / 2, (pts[i].p[1] + pts[j].p[1]) / 2], dA: unit(pts[i].p, pts[ip].p), dB: unit(pts[j].p, pts[jn].p),
      faceA: pts[i].face, faceB: pts[j].face, aroundA: pts[i].around, aroundB: pts[j].around, depthA: pts[i].depth, depthB: pts[j].depth });
  }
  return out;
}
// coincident vertices of the same face share one normal (a round's seam; the strips either side of it)
function weldNormals(g) {
  const P = g.attributes.position.array, N = g.attributes.normal.array, W = g.attributes.wcoord.array, sum = new Map(), key = i => `${Math.round(P[i * 3] * 1e5)},${Math.round(P[i * 3 + 1] * 1e5)},${Math.round(P[i * 3 + 2] * 1e5)},${W[i * 4 + 2]}`;
  const n = P.length / 3;
  for (let i = 0; i < n; i++) { const k = key(i), v = sum.get(k) ?? [0, 0, 0]; v[0] += N[i * 3]; v[1] += N[i * 3 + 1]; v[2] += N[i * 3 + 2]; sum.set(k, v); }
  for (let i = 0; i < n; i++) { const v = sum.get(key(i)), L = Math.hypot(...v) || 1; N[i * 3] = v[0] / L; N[i * 3 + 1] = v[1] / L; N[i * 3 + 2] = v[2] / L; }
}

// a piece in metres, for the piles and the campers' hands: its own shape from its seed, with the piece's numbers as attributes
export function woodGeometry(type, length, diameter, seed = 0) {
  const g = buildPiece(type, length, diameter, seed);
  const n = g.attributes.position.count, info = new Float32Array(n * 4), sd = fract1(seed * 0.6180339);
  for (let i = 0; i < n; i++) info.set([diameter / 2, length, sd, kindOf(type)], i * 4);
  g.setAttribute('wpiece', new THREE.Float32BufferAttribute(info, 4));
  g.computeBoundingSphere();
  return g;
}
const fract1 = x => x - Math.floor(x);

// ---- shading
// The detail maps (woodtex.js), made once in a worker; until they come the wood is drawn plain (flat maps).
let MAPS = null;
export function woodMaps() {
  if (MAPS) return MAPS;
  const flat = (W, H) => {
    const d = new Uint8Array(W * H * 4); for (let i = 0; i < W * H; i++) d.set([128, 128, 0, 255], i * 4);
    const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
    return t;
  };
  MAPS = { bark: flat(512, 1024), twig: flat(256, 512), fibre: flat(256, 1024) };
  if (typeof Worker !== 'undefined') {
    try {
      const wk = new Worker(new URL('./woodtex-worker.js', import.meta.url), { type: 'module' });
      wk.onmessage = e => { for (const k of ['bark', 'twig', 'fibre']) { MAPS[k].image.data.set(e.data[k].data); MAPS[k].needsUpdate = true; } wk.terminate(); };
      wk.onerror = e => console.warn('the wood maps were not made:', e.message);
    } catch (e) { console.warn('the wood maps were not made:', e.message); }
  }
  return MAPS;
}

// a bump from a height (metres) by its screen derivatives (Mikkelsen's surface gradient): the view-space normal
export const bumpView = (h, n = normalViewGeometry) => {
  const p = positionView, dpx = dFdx(p), dpy = dFdy(p), r1 = cross(dpy, n), r2 = cross(n, dpx), det = dot(dpx, r1);
  const grad = sign(det).mul(dFdx(h).mul(r1).add(dFdy(h).mul(r2)));
  return normalize(abs(det).mul(n).sub(grad));
};

// wood at a point -> { colour, height (m, for the bump), rough }. w = wcoord (along 0..1, around, face, depth), info = (radius
// m, length m, seed, kind), rest = the point in the piece's own frame (m), wk = (knot, a log's furrow / a stick's node, -, -).
//   bark: a log's or a split's (woodtex bark: plates and deep furrows, grey where weathered, red-brown down in the furrows,
//         lichen on the plates); a stick's (smooth, grey-tan to red-brown, lenticels, fine cracks, swollen nodes with their
//         rings, the stubs of side twigs pale where they snapped)
//   split faces: torn fibres along the grain, the growth rings as lines along it, heartwood red-brown, sapwood pale, drying
//         checks, ray flecks
//   end grain: the bark's ring and the pale line of the cambium, the band of sapwood, the heartwood's rings (early wood pale,
//         late wood dark), checks from the pith, saw marks on a sawn end; a snapped stick's end pale splinters
function woodSurface(w, info, rest, wk, nw = normalWorldGeometry, nv = normalViewGeometry, dirty = true) {
  const M = woodMaps();
  const face = w.z, kind = info.w, seed = info.z, R = info.x, along = rest.y;
  const isEnd = face.greaterThan(0.5).and(face.lessThan(1.5)), isSplitF = face.greaterThan(1.5);
  const thick = smoothstep(2.2, 2.8, kind), twig = float(1).sub(thick);   // (splits and logs: their bark; sticks and kindling: a twig's)
  // (bark round a piece: metres round it, on a whole number of tiles so a round's seam meets; each piece its own offset)
  const circ = R.mul(6.2832);
  const nL = max(floor(circ.div(0.2).add(0.5)), 1.0), nT = max(floor(circ.div(0.04).add(0.5)), 1.0);
  const tb = texture(M.bark, vec2(w.y.mul(nL).add(seed.mul(7.31)), along.div(0.4).add(seed.mul(3.17))));
  const tt = texture(M.twig, vec2(w.y.mul(nT).add(seed.mul(5.13)), along.div(0.08).add(seed.mul(2.71))));
  // (a split face's fibres seen in relief: one step of parallax along the eye's ray, by a tangent frame from the screen's
  // derivatives, so the torn ridges stand up and the hollows sink as the eye moves)
  const uvF = vec2(w.y.div(0.05).add(seed.mul(3.3)).add(face.mul(17.0)), along.div(0.2).add(seed.mul(1.9)));
  const tf0 = texture(M.fibre, uvF);
  const dp1 = dFdx(positionView), dp2 = dFdy(positionView), duv1 = dFdx(uvF), duv2 = dFdy(uvF);
  const p2 = cross(dp2, nv), p1 = cross(nv, dp1);
  const Tt = normalize(p2.mul(duv1.x).add(p1.mul(duv2.x)).add(1e-7)), Bt = normalize(p2.mul(duv1.y).add(p1.mul(duv2.y)).add(1e-7));
  const Ve = normalize(positionView.negate()), vz = max(dot(Ve, nv), 0.25);
  // (the offset fades out as the pixel's footprint grows, and the map is read with the plain coordinate's gradients, so the
  // offset never picks a too-fine level: no shimmer from a metre or two)
  const fpF = max(length(dFdx(rest)), length(dFdy(rest)));
  const offM = vec2(dot(Ve, Tt), dot(Ve, Bt)).div(vz).mul(tf0.r.sub(0.5)).mul(0.004).mul(smoothstep(0.003, 0.001, fpF));
  const tf = texture(M.fibre, uvF.add(vec2(offM.x.div(0.05), offM.y.div(0.2)))).grad(duv1, duv2);
  // -- a log's bark
  // (each piece its own tone and warmth, and a slow variation along and round it: what still reads from a few metres off,
  // where the maps' detail has gone to their mean; by day the bark must read dark and brown against the pale split faces
  // and ends, the sand and the sky's blue)
  const tone = mix(float(0.8), float(1.14), fract(seed.mul(13.7))).mul(mx_noise_float(rest.mul(vec3(7.0, 1.6, 7.0)).add(seed.mul(17.0))).mul(0.12).add(1.0));
  const warm = mix(vec3(1.04, 0.98, 0.9), vec3(0.97, 0.97, 0.98), fract(seed.mul(4.3)));
  const hb = tb.r, plate = smoothstep(0.25, 0.8, hb), lichA = tb.b;
  const ridge = mix(vec3(0.17, 0.13, 0.1), vec3(0.31, 0.25, 0.19), pow(tb.g, 1.3));
  const logBark0 = mix(vec3(0.1, 0.065, 0.042), ridge, plate.mul(0.8).add(0.2)).mul(mix(float(0.7), float(1.0), tb.a)).mul(tone).mul(warm);
  const yellow = lichA.greaterThan(0.5), cov = yellow.select(lichA.sub(0.5).mul(2.0), lichA.mul(2.0));
  const lichC = yellow.select(vec3(0.5, 0.42, 0.2), vec3(0.4, 0.42, 0.35)).mul(tb.g.mul(0.2).add(0.88));
  const logBark = mix(logBark0, lichC, cov.mul(0.5));
  // -- a stick's bark (each stick its own hue: greyer, redder, browner)
  const hue = mix(vec3(1.02, 0.9, 0.8), vec3(0.95, 0.95, 0.97), fract(seed.mul(7.7)));
  const tw0 = mix(vec3(0.15, 0.105, 0.07), vec3(0.33, 0.25, 0.17), tt.g).mul(hue).mul(tone);
  const node = wk.y.mul(twig);
  const nodeRing = smoothstep(0.55, 0.95, node).mul(0.35).add(smoothstep(0.035, 0.0, abs(fract(along.mul(900.0)).sub(0.5)).mul(0.1)).mul(smoothstep(0.3, 0.9, node)).mul(0.25));
  const twigBark0 = mix(tw0, vec3(0.52, 0.47, 0.39), tt.b.mul(0.7)).mul(mix(float(0.35), float(1.0), tt.a)).mul(float(1).sub(nodeRing));
  // (a side twig's stub: bark wrinkled round its base, the wood where it snapped pale at its tip; a log's knot dark, ringed)
  const knot = wk.x;
  const stubTip = smoothstep(0.22, 0.4, knot).mul(twig);
  const twigBark = mix(mix(twigBark0, twigBark0.mul(0.7), smoothstep(0.05, 0.2, knot).mul(twig)), vec3(0.58, 0.47, 0.31), stubTip);
  const knotC = mix(vec3(0.12, 0.07, 0.04), vec3(0.06, 0.04, 0.03), smoothstep(0.3, 0.8, knot.div(max(knot, 0.05)).mul(knot.mul(3.0))));
  const bark = mix(twigBark, mix(logBark, knotC, smoothstep(0.03, 0.12, knot)), thick);
  // -- inside: heartwood and sapwood, the growth rings (a sliver's from the wood it was split from: its rings are wider)
  const depth = w.w, ringsPerM = kind.lessThan(1.5).select(float(70.0), float(300.0));
  const Rr = kind.lessThan(1.5).select(R.mul(5.0), R);
  // (on a split face the rings run nearly straight along it, as on a radial cut; they wander a little round an end)
  const ringPh = depth.mul(Rr).mul(ringsPerM).add(mx_noise_float(vec3(along.mul(0.8), w.y.mul(isEnd.select(2.0, 0.3)), seed.mul(9.0))).mul(isEnd.select(1.2, 0.35)));
  const ring = fract(ringPh), late = smoothstep(0.6, 0.86, ring).mul(float(1).sub(smoothstep(0.9, 1.0, ring)));
  const sapW = mix(float(0.78), float(0.7), fract(seed.mul(3.3)));
  const heart = mix(vec3(0.34, 0.17, 0.085), vec3(0.21, 0.105, 0.052), late);
  const sap = mix(vec3(0.62, 0.52, 0.35), vec3(0.5, 0.4, 0.26), late);
  const inner = mix(heart, sap, smoothstep(sapW, sapW.add(0.05), depth));
  // split faces: the fibre map's streaks, checks and flecks
  // (torn hollows in shadow, splinters catching light; each piece split long ago or lately: the old faces weathered grey)
  const weather = smoothstep(0.55, 1.0, fract(seed.mul(5.7))).mul(0.45);
  const splitC0 = mix(inner.mul(tf.g.mul(0.34).add(0.82)).mul(mix(float(0.68), float(1.08), tf.r)), vec3(0.46, 0.42, 0.36).mul(tf.g.mul(0.2).add(0.85)), weather).mul(float(1).sub(tf.b.mul(0.8))).add(vec3(0.04, 0.035, 0.025).mul(tf.a));
  // (a splinter, torn from the edge: its fibres paler and fresher than the face it came from; wk.y marks it on a split)
  const splinter = wk.y.mul(smoothstep(2.5, 3.5, kind));
  const splitC = mix(splitC0, splitC0.mul(1.2).add(vec3(0.06, 0.05, 0.035)), splinter.mul(float(1).sub(weather)));
  // end grain
  const ang = w.y, barkT = kind.lessThan(2.5).select(float(0.08), float(0.045)), cambium = float(1).sub(barkT);
  const check = smoothstep(0.028, 0.0, abs(fract(ang.mul(7.0).add(mx_noise_float(vec3(depth.mul(2.0), seed.mul(7.0), 1.0)).mul(0.35))).sub(0.5)).mul(depth.add(0.1))).mul(smoothstep(0.15, 0.6, depth)).mul(smoothstep(cambium, cambium.sub(0.05), depth));
  const saw = sin(rest.x.mul(0.8).add(rest.z.mul(0.6)).mul(700.0).add(sin(rest.x.mul(90.0).add(rest.z.mul(70.0))).mul(1.5))).mul(0.5).add(0.5);
  const pith = smoothstep(0.04, 0.015, depth);
  // (a seasoned end goes grey-brown in the weather)
  const endWood = mix(mix(inner, vec3(0.42, 0.37, 0.3), 0.22).mul(0.95).mul(saw.mul(0.08).add(0.94)), vec3(0.05, 0.032, 0.02), max(check.mul(0.85), pith.mul(0.7)));
  const endBark = mix(vec3(0.5, 0.36, 0.2), vec3(0.11, 0.08, 0.06), smoothstep(cambium.add(0.012), cambium.add(0.03), depth));
  const sawn = mix(endWood, endBark, smoothstep(cambium.sub(0.004), cambium.add(0.004), depth));
  const snapped = mix(vec3(0.62, 0.52, 0.36), vec3(0.45, 0.36, 0.24), tt.g);
  const end = mix(sawn, snapped, kind.greaterThan(1.5).and(kind.lessThan(2.5)).select(1.0, 0.0));
  // (dirt on the faces that lay on the ground, in patches)
  const dirt = smoothstep(-0.2, -0.75, nw.y).mul(smoothstep(0.35, 0.65, mx_noise_float(rest.mul(vec3(18.0, 7.0, 18.0)).add(seed.mul(13.0))).mul(0.5).add(0.5)));
  const colour = dirty ? mix(select(isEnd, end, select(isSplitF, splitC, bark)), vec3(0.2, 0.16, 0.12), dirt.mul(0.55)) : select(isEnd, end, select(isSplitF, splitC, bark));
  // heights (m) for the bump: a log's furrows near a centimetre deep, a stick's wrinkles a fraction of a millimetre, split
  // fibres a millimetre, an end's late wood standing a little proud of its early wood, its checks open
  const hBark = mix(tt.r.mul(0.0006), hb.mul(0.006), thick).add(smoothstep(0.2, 0.6, knot).mul(twig).mul(0.0));
  const hSplit = tf.r.mul(0.004).mul(mix(float(1.0), float(0.3), smoothstep(0.001, 0.004, fpF)));
  const hEnd = late.mul(0.00015).sub(check.mul(0.0015)).add(saw.mul(0.00008));
  // (fine relief fades with the pixel's footprint, so the bark's ridges read at a metre or two and do not shimmer further off)
  const fp = max(length(dFdx(rest)), length(dFdy(rest)));
  // (the bark's coarse furrows keep much of their relief at a few metres; only what is finer than a pixel goes)
  const height = select(isEnd, hEnd, select(isSplitF, hSplit, hBark.mul(mix(float(1.0), float(0.45), smoothstep(0.002, 0.008, fp)))));
  // (bark matte and fibrous: no sheen on its ridges)
  const rough = select(isEnd, float(0.86), select(isSplitF, float(0.82), mix(float(0.93), float(0.97), cov.mul(thick))));
  return { colour, height, rough };
}

// Light from hot things, in the scene's units. The page's sun at 3.2 stands for about 100 000 lux, so one lux is 3.2e-5 of
// a unit (LUX); a surface's luminance (cd/m^2) times LUX is what it shows before the exposure. Glowing char and soot are
// near blackbodies: luminance = sigma T^4 x efficacy(T) / pi (efficacy: the visible share, by the eye's sensitivity).
export const LUX = 3.2e-5;
const planck = (l, T) => 1.191042972e-16 / (Math.pow(l, 5) * (Math.exp(0.014387769 / (l * T)) - 1));
const vlambda = l => 1.019 * Math.exp(-285.4 * (l * 1e6 - 0.559) ** 2);   // the photopic curve (a close Gaussian fit)
export function luminance(T) {   // cd/m^2 of a blackbody at T
  let v = 0; for (let l = 380; l <= 780; l += 5) v += planck(l * 1e-9, T) * vlambda(l * 1e-9) * 5e-9;
  return 683 * v;   // (radiance x 683 lm/W)
}
// the blackbody colour (linear, max 1) of a temperature and its luminance in scene units (rgb, a), from the bake's table
export function blackbodyNode(table, flameRoll = 1.0) {
  const n = table.n;
  // (a camera rolls off its highlights: glowing surfaces, from dull embers to white-hot char, some thousandfold in luminance,
  // are pressed toward what a photograph of a campfire shows, a few tens, round the luminance of coals at 1350 K, so char at
  // 1000-1100 K reads red-orange beside the flames and not black, as it does to the eye; the flames keep more of their
  // range, as they do in a photograph exposed for the firelit faces round them: their cores stand some five stops over the
  // ground they light, and the tone curve clips them to yellow)
  const ref = luminance(1350);
  const lut = pw => {
    const data = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      // (the colour scaled to a luminance of 1, so colour times luminance shows that luminance: a deep orange's largest
      // channel is three or four times its luminance)
      const T = table.T0 + (table.T1 - table.T0) * i / (n - 1), L = luminance(T), c = [table.rgb[i * 3], table.rgb[i * 3 + 1], table.rgb[i * 3 + 2]];
      const Y = Math.max(0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], 1e-4);
      data.set([c[0] / Y, c[1] / Y, c[2] / Y, ref * Math.pow(L / ref, pw) * LUX], i * 4);
    }
    const tex = new THREE.DataTexture(data, n, 1, THREE.RGBAFormat, THREE.FloatType); tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
    return tex;
  };
  const surf = lut(0.45), flame = lut(flameRoll);
  // (an explicit level: shaders call this inside loops and branches, where derivatives are undefined)
  const look = (tex, T) => texture(tex, vec2(clamp(float(T).sub(table.T0).div(table.T1 - table.T0), 0, 1).mul((n - 1) / n).add(0.5 / n), 0.5), float(0));
  const f = T => look(surf, T).rgb;
  // emit(T, emissivity): what a glowing surface at T shows (scene units), its colour times its luminance
  f.emit = (T, e = 0.9) => { const s = look(surf, T); return s.rgb.mul(s.a).mul(e).mul(float(T).greaterThan(table.T0 + 1).select(1, 0)); };
  // emitFlame(T): the same for the flames' soot
  f.emitFlame = (T, e = 1.0) => { const s = look(flame, T); return s.rgb.mul(s.a).mul(e).mul(float(T).greaterThan(table.T0 + 1).select(1, 0)); };
  return f;
}
// (kept for shapes that want a 0..1 measure of how hot something looks)
export const glowOf = T => pow(clamp(float(T).sub(720.0).div(480.0), 0, 2.5), 3.0);

// unburnt wood for anyone's pieces
export function woodMaterial() {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.86, metalness: 0 });
  const w = attribute('wcoord', 'vec4'), info = attribute('wpiece', 'vec4'), wk = attribute('wk', 'vec4');
  const S = woodSurface(w, info, positionGeometry, wk);
  m.colorNode = S.colour;
  m.roughnessNode = S.rough;
  m.normalNode = bumpView(S.height);
  return m;
}

// ---- the burning pieces: every piece the fire has, built once from its seed into one geometry; each frame the fire fills
// a texture with its state: row = the piece; texels 0..7 per segment (Ts, char, mass, r), 8..15 (flame, ash, Q, Tc), 16 its
// place (x, y, z, alive: 1, or 2 while any of it flames), 17 its turn (a quaternion). The vertex stage puts each piece where
// it is and wears it away.
export const MAXSEG = 8;
const POSE = MAXSEG * 2;
const qrot = (q, v) => v.add(cross(q.xyz, cross(q.xyz, v).add(v.mul(q.w))).mul(2.0));

// a burning piece at a vertex: its state between its two nearest segments, and where it is in the world (posed, worn away,
// its bark peeled), for the wood and for what is drawn on it (its flames). place(offset, onlyFlaming): the position node;
// offset(P, N) adds a world offset to the surface point P with normal N.
export function burningPiece(tex, fireCentre = null) {
  const w = attribute('wcoord', 'vec4'), info = attribute('wpiece', 'vec4'), row = attribute('wrow', 'vec4'), wex = attribute('wex', 'vec4');
  const at = (k, x) => textureLoad(tex, ivec2(int(k).add(x), int(row.x)));
  const u = clamp(w.x, 0, 1), n = row.y, f = clamp(u.mul(n).sub(0.5), 0, n.sub(1)), k0 = floor(f), k1 = min(k0.add(1), n.sub(1)), ft = f.sub(k0);
  const sA = mix(at(k0, 0), at(k1, 0), ft), sB = mix(at(k0, MAXSEG), at(k1, MAXSEG), ft);
  const rest = positionGeometry.add(vec3(0, row.z, 0));   // (the point in its root's frame: its colour does not jump where it breaks)
  const ex = wex.x;
  const peelN = mx_noise_float(rest.mul(vec3(38.0, 9.0, 38.0)).add(info.z.mul(31.0))).mul(0.5).add(0.5);
  // the bark comes away in patches as it scorches: where it has, the surface steps down by its thickness
  const peel = smoothstep(0.0, 0.08, smoothstep(430.0, 640.0, sA.x).mul(0.75).add(sA.y.mul(2.0)).sub(peelN.mul(0.8)).sub(0.05)).mul(wex.w.greaterThan(0).select(1, 0));
  const pose = textureLoad(tex, ivec2(int(POSE), int(row.x))), q = textureLoad(tex, ivec2(int(POSE + 1), int(row.x)));
  // the burning: the piece loses its outside (the bake's radius), the exposed parts most (corners round off, ends and knots
  // wear back), unevenly; a stretch the bake has burnt through thins to nothing. Bark gone in a patch: in by its thickness.
  const P0 = positionGeometry.sub(normalLocal.mul(wex.w.mul(peel)));
  const cen = vec3(wex.y, P0.y, wex.z);
  const loss = float(1).sub(clamp(sA.w, 0, 1));
  const wobble = mx_noise_float(rest.mul(vec3(20.0, 6.0, 20.0)).add(info.z.mul(17.0))).mul(0.35);
  const sh = clamp(float(1).sub(loss.mul(float(0.7).add(ex.mul(0.9)).add(wobble))), 0.04, 1.0).mul(smoothstep(0.0, 0.18, sA.z).mul(0.85).add(0.15));
  const Pw0 = select(sA.z.lessThan(0.004), cen, cen.add(P0.sub(cen).mul(sh)));
  // the ash: a layer that builds on the faces that burned longest (the up side, the side toward the fire, the exposed edges
  // and ends) as the bake's ash cover grows, and stands proud of the char, a few millimetres thick where it is thick; as the
  // piece wastes it cracks and falls away, from its sides and underside first (it hangs on on top), so it thins as the
  // piece shrinks. All of it from the bake's state now (ash cover, radius left), so it is the same whenever the clock lands.
  // (Worked out per vertex, smooth: the colour adds only a finer noise for the rims of its patches.)
  const osc = attribute('wosc', 'vec4');
  const nd = vec3(positionGeometry.x.sub(osc.x), 0, positionGeometry.z.sub(osc.y)), nSl = nd.div(max(length(nd), 1e-5));
  const nSw = qrot(q, nSl), upS = nSw.y;
  const facingV = fireCentre ? dot(nSw, normalize(fireCentre.sub(pose.xyz.add(qrot(q, Pw0))))).mul(0.5).add(0.5) : float(0.5);
  const lowN = mx_noise_float(rest.mul(vec3(14.0, 5.0, 14.0)).add(info.z.mul(11.0)));
  const shed = loss.mul(float(1).sub(smoothstep(-0.1, 0.75, upS)).mul(1.25).add(0.25));
  const coverV = sB.y.mul(1.3).mul(clamp(upS.mul(0.7).add(0.45), 0, 1).mul(0.55).add(facingV.mul(0.25)).add(ex.mul(0.3))).add(lowN.mul(0.3)).sub(shed).sub(0.22);
  const ashThickV = smoothstep(0.1, 0.55, coverV).mul(smoothstep(0.0, 0.16, coverV));
  const Pn = Pw0.add(nSl.mul(ashThickV.mul(0.0025)));
  // (what is drawn: this point's distance from its section's middle, whether it is on an end, how far from the nearer end)
  const rLocal = length(Pw0.sub(cen)), isEnd = w.z.greaterThan(0.5).and(w.z.lessThan(1.5));
  const endDist = min(u, float(1).sub(u)).mul(row.w);
  const place = (offset = null, onlyFlaming = false) => Fn(() => {
    const nl = normalLocal, nW = qrot(q, nl);
    if (!offset) normalLocal.assign(nW);
    const Pw = pose.xyz.add(qrot(q, Pn));
    const out = offset ? Pw.add(offset(Pw, nW)) : Pw;
    return select(pose.w.greaterThan(onlyFlaming ? 1.5 : 0.5), out, vec3(0, -1000, 0));
  })();
  // (the surface's normal in the world, turned with the piece: its own, not three's normal accessors, which the posing above
  // feeds)
  const nWv = varying(qrot(q, attribute('normal', 'vec3')));
  return { w, info, row, wex, sA, sB, rest, ex, peel, pose, q, place, Pn, cen, sh, rLocal, isEnd, endDist, nWv, coverV: varying(coverV) };
}

export function createBurningWood({ data, seedOf, blackbody, fireCentre, gain, coalLight, bedA, bedB, gust }) {
  const W2 = MAXSEG * 2 + 2, rowsN = data.pieces.length + 2, state = new Float32Array(W2 * rowsN * 4);
  const tex = new THREE.DataTexture(state, W2, rowsN, THREE.RGBAFormat, THREE.FloatType); tex.needsUpdate = true;
  // the geometry: every piece (but the tinder), from its root's seed over its own stretch of the root
  const parts = [];
  for (const p of data.pieces) {
    if (p.shape === 'bundle') continue;
    const root = data.pieces[p.root] ?? p, rootL = root.y1 - root.y0;
    const g = buildPiece(p.type, rootL, p.diameter, seedOf(root), p.y0 - (root.y0 + root.y1) / 2, p.y1 - (root.y0 + root.y1) / 2);
    const n = g.attributes.position.count, info = new Float32Array(n * 4), row = new Float32Array(n * 4), sd = fract1(seedOf(root) * 0.6180339);
    for (let i = 0; i < n; i++) { info.set([p.diameter / 2, rootL, sd, kindOf(p.type)], i * 4); row.set([p.i, Math.min(p.segs.length, MAXSEG), (p.y0 + p.y1) / 2 - (root.y0 + root.y1) / 2, p.y1 - p.y0], i * 4); }
    g.setAttribute('wpiece', new THREE.Float32BufferAttribute(info, 4)); g.setAttribute('wrow', new THREE.Float32BufferAttribute(row, 4));
    parts.push(g);
  }
  const geo = mergeGeometries(parts);
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.86, metalness: 0 });
  const B = burningPiece(tex, fireCentre), { w, info, rest, ex, peel } = B, wk = attribute('wk', 'vec4');
  const NW = normalize(B.nWv), NV = normalize(cameraViewMatrix.mul(vec4(NW, 0)).xyz);
  m.positionNode = B.place();
  // (the state once per vertex, carried to the pixels)
  const sA = varying(B.sA), sB = varying(B.sB);
  // the surface: char spreads from the fire's side and from the exposed parts; its depth says how much of it is black
  const toFire = normalize(vec3(fireCentre.x.sub(positionWorld.x), fireCentre.y.sub(positionWorld.y).sub(0.05), fireCentre.z.sub(positionWorld.z)));
  const facing = dot(NW, toFire).mul(0.5).add(0.5);
  const patchy = mx_fractal_noise_float(rest.mul(vec3(30.0, 8.0, 30.0)).add(info.z.mul(40.0)), 2, 2.0, 0.5).mul(0.5).add(0.5);
  // (the bake's char is the share of the radius charred; a millimetre of char is a black surface, so what shows is its
  // depth in millimetres: the fire's side and the exposed parts first, patchy at the edge of it)
  const charMM = sA.y.mul(info.x).mul(1000.0);
  const isEndF = w.z.greaterThan(0.5).and(w.z.lessThan(1.5));
  // (a broken end shows the char's ring round the wood still sound inside: charred from the outside in, as deep as the bake says)
  const endRing = isEndF.select(smoothstep(float(1).sub(sA.y).sub(0.06), float(1).sub(sA.y).add(0.04), w.w).mul(wk.z), float(0));
  const charAmt = max(smoothstep(0.15, 0.85, charMM.mul(facing.mul(0.9).add(0.35).add(ex.mul(0.8))).add(patchy.sub(0.5).mul(0.5))), endRing);
  // char checking: the char shrinks as it forms and splits into blocks, an alligator's hide: long cracks along the grain that
  // wander, and between them deeper, wider cracks across it, staggered from one strip to the next as bricks are (now and then
  // one is missing: a longer block); blocks one to two times the char's depth across and half as long again along the grain;
  // hairlines while the char is thin, wider and deeper where it is hotter; each crack's walls dark, its floor the hottest char
  // (metres across the surface: round the bark, across a split face, out from the pith on an end)
  const R = info.x, isSplitF = w.z.greaterThan(1.5), circ = select(isSplitF, w.y, select(isEndF, w.w.mul(R), w.y.mul(6.2832).mul(R)));
  const size = mix(float(0.004), float(0.022), smoothstep(0.5, 9.0, charMM));
  const hsh = (a, b) => fract(sin(a.mul(12.9898).add(b.mul(78.233)).add(info.z.mul(37.7))).mul(43758.5453));
  const wan = mx_noise_float(vec3(rest.y.div(size).mul(0.22), circ.div(size).mul(0.3), info.z.mul(5.0)));
  // (the cracks along the grain: each where it falls, not evenly spaced, wandering, most of them hairlines)
  const wan2 = mx_noise_float(vec3(circ.div(size).mul(0.55), rest.y.div(size).mul(0.35), info.z.mul(3.0).add(11.0)));
  const uu = circ.div(size).add(wan.mul(0.6)).add(wan2.mul(0.25)), fi = floor(uu);
  const pL = i => i.add(hsh(i, float(1.3)).sub(0.5).mul(0.85));
  const l0 = abs(uu.sub(pL(fi.sub(1.0)))), l1 = abs(uu.sub(pL(fi))), l2 = abs(uu.sub(pL(fi.add(1.0))));
  const du = min(min(l0, l1), l2), iL = select(l1.lessThanEqual(min(l0, l2)), fi, select(l0.lessThan(l2), fi.sub(1.0), fi.add(1.0)));
  const si = select(uu.greaterThanEqual(pL(fi)), fi, fi.sub(1.0));
  const wL = pow(hsh(iL, float(2.7)), 1.6).mul(1.4).add(0.25);
  // (the cracks across it, in each strip between two of those: spaced unevenly, slanted a little, now and then missing)
  const vv = rest.y.div(size.mul(1.6)).add(hsh(si, float(3.1))).add(uu.sub(si).mul(hsh(si, float(9.1)).sub(0.5).mul(0.8))).add(mx_noise_float(vec3(uu.mul(1.3), rest.y.div(size).mul(0.2), 7.0)).mul(0.45)).add(wan2.mul(0.3));
  const fj = floor(vv), pT = j => j.add(hsh(si, j).sub(0.5).mul(0.9));
  const t0 = abs(vv.sub(pT(fj.sub(1.0)))), t1 = abs(vv.sub(pT(fj))), t2 = abs(vv.sub(pT(fj.add(1.0))));
  const dv = min(min(t0, t1), t2), jT = select(t1.lessThanEqual(min(t0, t2)), fj, select(t0.lessThan(t2), fj.sub(1.0), fj.add(1.0)));
  const cell = hsh(si, fj), heat = smoothstep(880.0, 1150.0, sA.x), crossOn = hsh(si, jT.add(0.7)).greaterThan(0.2).select(1.0, 0.0);
  const wT = pow(hsh(si, jT.add(0.3)), 1.3).mul(1.2).add(0.4);
  const wBase = mix(float(0.03), float(0.085), smoothstep(1.0, 8.0, charMM)).mul(heat.mul(0.8).add(1.0));
  const dLong = du.div(wBase.mul(wL)), dCross = dv.mul(1.6).div(wBase.mul(1.35).mul(wT)).add(float(1).sub(crossOn).mul(10.0));
  const dCrack = min(dLong, dCross), wide = select(dLong.lessThan(dCross), wL, wT.mul(1.2));
  const crackMask = smoothstep(0.3, 1.5, charMM).mul(isEndF.select(0.5, 1.0)).mul(charAmt);
  const crack = smoothstep(1.0, 0.0, dCrack).mul(crackMask), crackCore = smoothstep(0.55, 0.0, dCrack).mul(crackMask).mul(smoothstep(0.95, 1.4, wide));
  const blockTone = clamp(cell.mul(0.7).add(wan.mul(0.3)).add(0.15), 0.0, 1.0);
  // (deep char's blocks are grey-black with a satin sheen, each tilted a little its own way, so the pattern catches the
  // light; the cracks between them are black)
  const deep = smoothstep(2.0, 10.0, charMM);
  const blocks = mix(vec3(0.015, 0.013, 0.012), mix(vec3(0.045, 0.042, 0.04), vec3(0.085, 0.082, 0.08), deep), blockTone.mul(0.8).add(0.1));
  const tiltW = vec3(blockTone.sub(0.5), fract(blockTone.mul(5.3)).sub(0.5).mul(0.5), fract(blockTone.mul(9.7)).sub(0.5)).mul(0.6).mul(deep).mul(charAmt);
  // ash: white-grey, on the faces that burned longest (the up side, the side toward the fire, the exposed edges and ends),
  // in patches that grow as the bake's ash cover does; thin and grey at a patch's rim, where it lifts and flakes, thick and
  // pale in its middle; never in the cracks, which stay open and dark; the glow shows through it where it is thin
  // (the layer's cover as the vertices worked it out, with a finer noise for its patches' rims)
  const ashN = mx_noise_float(rest.mul(vec3(55.0, 22.0, 55.0)).add(info.z.mul(11.0))).mul(0.5).add(0.5);
  const cover = B.coverV.add(ashN.sub(0.5).mul(0.3));
  const ash = smoothstep(0.0, 0.16, cover).mul(float(1).sub(crack.mul(0.9)));
  const ashThick = smoothstep(0.1, 0.55, cover).mul(ash);
  const flake = ash.sub(ashThick).max(0.0).mul(smoothstep(0.45, 0.7, mx_noise_float(rest.mul(260.0).add(info.z.mul(3.0)))));
  const ashCol = mix(vec3(0.34, 0.325, 0.31), vec3(0.68, 0.66, 0.62), ashThick).mul(ashN.mul(0.25).add(0.85)).mul(float(1).sub(flake.mul(0.55)));
  const charCol = mix(blocks.mul(float(1).sub(crack.mul(min(wide, 1.0)).mul(0.7))), ashCol, ash);
  const S = woodSurface(w, info, rest, wk, NW, NV, false), base = S.colour;
  // under peeled bark: the wood beneath, scorched; scorch before char, near the fire
  const under = mix(vec3(0.5, 0.36, 0.22), vec3(0.24, 0.13, 0.06), smoothstep(450.0, 600.0, sA.x));
  const baseP = mix(base, under, peel);
  const scorch = smoothstep(390.0, 580.0, sA.x).mul(facing.mul(0.7).add(0.3)).mul(float(1).sub(charAmt));
  m.colorNode = mix(mix(baseP, baseP.mul(vec3(0.42, 0.3, 0.2)), scorch), charCol, charAmt);
  m.roughnessNode = mix(mix(S.rough, mix(float(0.9), float(0.62), deep.mul(float(1).sub(crack))), charAmt), float(0.97), ash);   // (char: matte while thin; deep char's blocks have a satin sheen)
  // (the wood's own relief, flattening as the char takes it; the char's blocks each tilted their own way)
  m.normalNode = normalize(bumpView(S.height.mul(float(1).sub(charAmt.mul(0.85))), NV).add(cameraViewMatrix.mul(vec4(tiltW, 0)).xyz));

  // ---- the glow. The bake's Ts is the char's mean round the girth; a burning piece is anything but even: hotter toward the
  // fire, cooler on the side that sees the night sky, in slow patches (where the char is thin or cracked open, where the air
  // reaches it); the draft's breath swells and dims it. Hottest of all are its cracks, slits into the burning char beneath;
  // the faces that rest on the coals, which take the bed's heat; a stretch charred through (the core as hot as its char) and
  // wasting away, which glows from inside before it breaks; and a broken end, fresh char meeting the air. (Its mean over the
  // surface stays near the bake's: the hot cracks and patches are few, the rest a little cooler.)
  const Ts = sA.x, Tc = sB.w;
  const side = facing.sub(0.5).mul(2.0);
  const patch = patchy.sub(0.5).mul(1.6);
  const breath = mx_noise_float(vec3(rest.y.mul(6.0).add(info.z.mul(11.0)), rest.x.add(rest.z).mul(5.0), gust.y)).mul(gust.x);
  // (while a stretch flames hard, the gas blowing out of it keeps the air off its char: the surface sits black under the flame
  // and only its cracks' floors glow; it glows all over once the flames die back)
  const blown = smoothstep(0.08, 0.45, sB.x);
  const T0 = Ts.add(side.mul(45.0)).add(patch.mul(130.0)).add(breath.mul(45.0)).sub(25.0).sub(blown.mul(170.0));
  // (the coals: a mound bedA = (x, y0, z, R), bedB = (h, T, there, -); a face within a few centimetres of its top takes its heat)
  const rho = length(positionWorld.xz.sub(bedA.xz)).div(max(bedA.w, 0.02));
  const yBed = bedA.y.add(bedB.x.mul(max(float(1).sub(rho.mul(rho)), 0)));
  const contact = smoothstep(0.07, 0.0, positionWorld.y.sub(yBed)).mul(smoothstep(1.15, 0.85, rho)).mul(NW.y.negate().mul(0.35).add(0.65)).mul(bedB.z);
  const T1 = mix(T0, max(T0, bedB.y.mul(float(1).sub(rho.mul(rho).mul(0.15))).sub(20.0)), contact);
  const through = smoothstep(-320.0, -60.0, Tc.sub(Ts)).mul(smoothstep(700.0, 860.0, Ts));
  const waste = min(smoothstep(0.45, 0.08, sA.z).add(smoothstep(0.85, 0.4, sA.w).mul(0.6)), 1.0).mul(smoothstep(650.0, 850.0, Ts));
  const T2 = T1.add(through.mul(55.0)).add(waste.mul(120.0)).add(wk.w.mul(smoothstep(650.0, 850.0, Ts)).mul(80.0));
  // (only some of the cracks glow: those that reach the burning char beneath, in patches; more on the fire's side)
  const hotCrack = crackCore.mul(smoothstep(0.38, 0.74, mx_noise_float(vec3(circ, rest.y.mul(0.7), info.z).div(size.mul(5.0)).add(4.0)).mul(0.5).add(0.5).add(side.mul(0.2)).add(contact.mul(0.4)).add(heat.mul(0.15))));
  // (end grain chars first and glows in its checks; a broken end's char ring is the brightest thing on a piece)
  const endChk = smoothstep(0.035, 0.0, abs(fract(w.y.mul(7.0).add(mx_noise_float(vec3(w.w.mul(3.0), info.z.mul(7.0), 2.0)).mul(0.4))).sub(0.5)).mul(w.w.add(0.15))).mul(smoothstep(0.2, 0.7, w.w));
  const Tl = isEndF.select(T2.add(wk.z.mul(110.0)).add(endChk.mul(130.0)).add(15.0), T2.add(hotCrack.mul(200.0)));
  // (thin ash lets the glow through, a little paled; thick ash hides it but for the cracks)
  const glowMask = charAmt.mul(float(1).sub(ashThick.mul(0.88).mul(float(1).sub(hotCrack.mul(0.7))))).mul(float(1).sub(ash.sub(ashThick).mul(0.25)));
  const glow = blackbody.emit(Tl, 0.92).mul(glowMask);
  // the faces toward the coals take their glow
  const toCoals = coalLight.xyz.sub(positionWorld), dC = length(toCoals);
  const below = clamp(dot(NW, toCoals.div(max(dC, 1e-3))), 0, 1).mul(smoothstep(0.5, 0.05, dC));
  const coalLit = m.colorNode.mul(coalLight.w).mul(below);
  // the blue where the flames meet the wood: the gas meeting the air in a thin zone on the surface, before soot forms (CH and
  // C2's light, faint): seen along the surface, under a flaming stretch and low on its sides; it wavers with the gas, fades
  // toward the ends of the flaming stretch, and is never on an end
  const V = normalize(cameraPosition.sub(positionWorld)), ndv = abs(dot(NW, V));
  const flameW = smoothstep(0.015, 0.07, sB.x).mul(isEndF.select(0.0, 1.0)).mul(smoothstep(0.0, max(R.mul(2.5), 0.012), B.endDist));
  const waver = smoothstep(0.35, 0.75, mx_noise_float(positionWorld.mul(vec3(14.0, 5.0, 14.0)).add(vec3(0, time.mul(-1.6), 0))).mul(0.5).add(0.5));
  const rootBlue = vec3(0.36, 0.33, 1.0).mul(float(40.0 * LUX)).mul(smoothstep(0.45, 0.05, ndv)).mul(smoothstep(0.35, -0.45, NW.y)).mul(flameW).mul(waver);
  m.emissiveNode = glow.add(coalLit).add(rootBlue).mul(gain);
  const dbg = new URLSearchParams(location.search).get('wooddebug');
  if (dbg === 'ff') { m.side = THREE.DoubleSide; m.colorNode = vec3(0); m.emissiveNode = select(frontFacing, vec3(0.6, 0, 0), vec3(0, 0.6, 0)); }
  if (dbg === 'up') { m.colorNode = vec3(0); m.emissiveNode = vec3(normalWorld.y.max(0), normalWorld.y.negate().max(0), 0).mul(0.6); }
  if (dbg === 'normal') { m.colorNode = vec3(0); m.emissiveNode = normalWorld.mul(0.5).add(0.5).mul(0.6); }
  if (dbg === 'state') { m.colorNode = vec3(0); m.emissiveNode = vec3(sA.y.mul(4.0), sA.z, sA.x.div(1500.0)).mul(0.6); }
  if (dbg === 'black') { m.colorNode = vec3(0); m.emissiveNode = vec3(0); }
  if (dbg === 'splinter') { m.side = THREE.DoubleSide; m.colorNode = vec3(0); m.emissiveNode = select(frontFacing, vec3(0.6, 0.02, 0), vec3(0, 0.6, 0.02)).mul(wk.y.mul(smoothstep(2.5, 3.5, info.w)).mul(0.95).add(0.05)); }
  if (dbg === 'temp') { m.colorNode = vec3(0); m.emissiveNode = vec3(smoothstep(600.0, 1300.0, Tl), contact, wk.z).mul(0.6); }
  const mesh = new THREE.Mesh(geo, m);
  mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true;
  return { mesh, geo, state: tex, data: state, width: W2, POSE };
}

// (BufferGeometryUtils' merge, for the attributes these pieces have)
function mergeGeometries(gs) {
  const names = Object.keys(gs[0].attributes), out = new THREE.BufferGeometry(), idx = [];
  let base = 0;
  const arrays = Object.fromEntries(names.map(k => [k, []]));
  for (const g of gs) {
    for (const k of names) arrays[k].push(g.attributes[k].array);
    for (const i of g.index.array) idx.push(i + base);
    base += g.attributes.position.count;
  }
  for (const k of names) {
    const size = gs[0].attributes[k].itemSize, total = arrays[k].reduce((a, b) => a + b.length, 0), arr = new Float32Array(total);
    let o = 0; for (const a of arrays[k]) { arr.set(a, o); o += a.length; }
    out.setAttribute(k, new THREE.Float32BufferAttribute(arr, size));
  }
  out.setIndex(base > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  return out;
}
