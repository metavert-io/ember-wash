// The fire ring's stones broken for real (Node, for bake.mjs): each stone's mesh, welded and refined to centimetre
// triangles, is broken by planes (old fractures: broad flat faces, a slab off a side, a shoulder off the top, a spall off the
// face toward the fire) and by spheres (chips: shallow shell-shaped scars knocked off its edges and corners). A break cuts
// the triangles it crosses along its own surface and lays what it removes onto it, so its edge is a true edge in the mesh;
// its face is a little uneven, as granite parts across its grains, and a chip's scar ripples round where it was struck.
// What must not move does not: no break comes within `margin` of a kept point (where fuel rests, tools/ring-contacts.mjs ->
// scenes/ring-rests.json) or of the stone's top, and each stone keeps its height. Normals are made per corner, split where
// the surface turns more than `cusp` degrees, so the breaks' edges are drawn sharp.
//   fractureStones({ pos, stone, edge, index }, stones, { keep, groundAt, seed }) ->
//     { pos (Float32Array), normal (Float32Array), edge (0 crease, 0.5 smooth, 1 sharp outward edge), fresh (0..1: on a
//       break's face), stone (Uint8Array), index (Uint32Array), report }
const H = (a, b = 0, c = 0) => { let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1); h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h ^= h >>> 13; return ((h >>> 0) % 1e6) / 1e6; };
const rng = seed => { let s = (seed >>> 0) || 1; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); };
// (value noise in 3-D, 0..1)
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi, s = t => t * t * (3 - 2 * t);
  const u = s(xf), v = s(yf), w = s(zf), L = (a, b, t) => a + (b - a) * t;
  const c = (i, j, k) => H(xi + i, yi + j, zi + k);
  return L(L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v), L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v), w);
}
const fbm = (x, y, z) => vnoise(x, y, z) * 0.6 + vnoise(x * 2.1 + 7, y * 2.1, z * 2.1) * 0.3 + vnoise(x * 4.3, y * 4.3 + 3, z * 4.3) * 0.1;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = a => Math.hypot(a[0], a[1], a[2]);
const norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// ---- a welded mesh: V (positions), A (per vertex: [edge, fresh]), F (triangles)
function weld(pos, edge, ids) {
  const key = new Map(), V = [], A = [], remap = new Map();
  for (const i of ids) {
    const k = `${Math.round(pos[i * 3] * 1e6)},${Math.round(pos[i * 3 + 1] * 1e6)},${Math.round(pos[i * 3 + 2] * 1e6)}`;
    let j = key.get(k); if (j === undefined) { j = V.length; key.set(k, j); V.push([pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]); A.push([edge[i], 0]); }
    else A[j][0] = Math.max(A[j][0], edge[i]);
    remap.set(i, j);
  }
  return { V, A, remap };
}
// split the edges that `at(a, b)` says (a share 0..1 along a -> b, or null), retriangulating each triangle by how many of
// its edges split; returns the new vertices' indices by edge
function splitEdges(M, at) {
  const mid = new Map(), ek = (a, b) => (a < b ? `${a},${b}` : `${b},${a}`);
  const midOf = (a, b) => {
    const k = ek(a, b); if (mid.has(k)) return mid.get(k);
    const lo = a < b ? a : b, hi = a < b ? b : a, t = at(lo, hi); if (t == null) { mid.set(k, -1); return -1; }
    const P = M.V[lo], Q = M.V[hi], j = M.V.length;
    M.V.push([P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t, P[2] + (Q[2] - P[2]) * t]);
    M.A.push([M.A[lo][0] + (M.A[hi][0] - M.A[lo][0]) * t, M.A[lo][1] + (M.A[hi][1] - M.A[lo][1]) * t]);
    mid.set(k, j); return j;
  };
  const F = [], d2 = (i, j) => { const a = M.V[i], b = M.V[j]; return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2; };
  let n = 0;
  for (const [a, b, c] of M.F) {
    const mab = midOf(a, b), mbc = midOf(b, c), mca = midOf(c, a), k = (mab >= 0) + (mbc >= 0) + (mca >= 0);
    if (!k) { F.push([a, b, c]); continue; }
    n++;
    if (k === 3) { F.push([a, mab, mca], [mab, b, mbc], [mca, mbc, c], [mab, mbc, mca]); continue; }
    // (rotate so the split edges come first)
    let t = [a, b, c], m = [mab, mbc, mca];
    while (!(m[0] >= 0 && (k === 1 || m[1] >= 0))) { t = [t[1], t[2], t[0]]; m = [m[1], m[2], m[0]]; }
    const [p, q, r] = t;
    if (k === 1) { F.push([p, m[0], r], [m[0], q, r]); continue; }
    // two: edges p-q (m0) and q-r (m1) split; r-p whole
    F.push([m[0], q, m[1]]);
    if (d2(p, m[1]) < d2(r, m[0])) F.push([p, m[0], m[1]], [p, m[1], r]); else F.push([p, m[0], r], [m[0], m[1], r]);
  }
  M.F = F; return n;
}
function refine(M, maxEdge) {
  const L2 = maxEdge * maxEdge;
  for (let pass = 0; pass < 12; pass++) if (!splitEdges(M, (a, b) => { const P = M.V[a], Q = M.V[b]; return (P[0] - Q[0]) ** 2 + (P[1] - Q[1]) ** 2 + (P[2] - Q[2]) ** 2 > L2 ? 0.5 : null; })) break;
}
// cut away where f > 0, laying it onto f = 0 with project(p) (and roughening it there with rough(p, out))
function cut(M, f, project, normalAt, rough) {
  const fv = M.V.map(f), eps = 1e-6;
  splitEdges(M, (a, b) => {
    const fa = fv[a], fb = fv[b]; if (!((fa > eps && fb < -eps) || (fa < -eps && fb > eps))) return null;
    // (the crossing by bisection: f may be a sphere's)
    let lo = 0, hi = 1; const P = M.V[a], Q = M.V[b];
    for (let i = 0; i < 24; i++) { const t = (lo + hi) / 2, v = f([P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t, P[2] + (Q[2] - P[2]) * t]); if ((v > 0) === (fa > 0)) lo = t; else hi = t; }
    return (lo + hi) / 2;
  });
  const on = new Uint8Array(M.V.length);
  for (let i = 0; i < M.V.length; i++) {
    const v = f(M.V[i]);
    if (v > eps) { const p = project(M.V[i]); M.V[i] = rough ? rough(p) : p; M.A[i][1] = 1; M.A[i][0] = 0.5; on[i] = 1; }
    else if (v > -eps) { on[i] = 2; M.A[i][0] = 1; }   // (its rim: the break's edge)
  }
  // (a triangle laid wholly onto the break faces out of it)
  for (const t of M.F) if (on[t[0]] && on[t[1]] && on[t[2]] && (on[t[0]] === 1 || on[t[1]] === 1 || on[t[2]] === 1)) {
    const n = cross(sub(M.V[t[1]], M.V[t[0]]), sub(M.V[t[2]], M.V[t[0]])), c = M.V[t[0]].map((_, k) => (M.V[t[0]][k] + M.V[t[1]][k] + M.V[t[2]][k]) / 3);
    if (dot(n, normalAt(c)) < 0) { const s = t[1]; t[1] = t[2]; t[2] = s; }
  }
  return on;
}

export function fractureStones(ring, stones, { keep = [], groundAt = () => 0, seed = 7, maxEdge = 0.015, margin = 0.03, topKeep = 0.012, cusp = 32 } = {}) {
  const { pos, stone, edge, index } = ring, ns = stones.length, report = [];
  const outV = [], outN = [], outE = [], outF = [], outS = [], outI = [];
  for (let k = 0; k < ns; k++) {
    // ---- this stone, welded and refined
    const ids = []; for (let i = 0; i < stone.length; i++) if (stone[i] === k) ids.push(i);
    const W = weld(pos, edge, ids), M = { V: W.V, A: W.A, F: [] };
    for (let t = 0; t < index.length; t += 3) if (stone[index[t]] === k) { const f = [W.remap.get(index[t]), W.remap.get(index[t + 1]), W.remap.get(index[t + 2])]; if (f[0] !== f[1] && f[1] !== f[2] && f[0] !== f[2]) M.F.push(f); }
    const tris0 = M.F.length;
    refine(M, maxEdge);
    const st = stones[k], c = st.pos, R = rng((st.seed ?? k + 1) * 7919 + seed);
    let top = -Infinity; for (const v of M.V) top = Math.max(top, v[1]);
    const kept = (keep[k] ?? []).map(p => p.slice());
    // (what no break may reach: within margin of a kept point, or near the top)
    const guarded = M.V.filter(v => v[1] > top - topKeep || kept.some(p => (v[0] - p[0]) ** 2 + (v[1] - p[1]) ** 2 + (v[2] - p[2]) ** 2 < margin * margin));
    const out = [c[0], 0, c[2]], r0 = Math.hypot(c[0], c[2]) || 1, radial = [c[0] / r0, 0, c[2] / r0], tang = [-radial[2], 0, radial[0]];
    const support = n => { let hi = -Infinity, lo = Infinity; for (const v of M.V) { const d = dot(v, n); hi = Math.max(hi, d); lo = Math.min(lo, d); } return [lo, hi]; };
    const visible = sel => { let a = 0, b = 0; for (const v of M.V) if (sel(v)) { b++; if (v[1] > groundAt(v[0], v[2]) + 0.006) a++; } return b ? a / b : 0; };
    let planes = 0, chips = 0, tries = 0;
    // ---- breaks: old fractures, broad and flat
    const want = 3 + Math.floor(R() * 3);
    for (let g = 0; g < 160 && planes < want; g++) {
      tries++;
      // (which way: the outer face, a shoulder off the top, a spall off the face toward the fire, now and then a side)
      const pick = R(), up = pick < 0.35 ? 0.15 + R() * 0.35 : pick < 0.7 ? 0.45 + R() * 0.5 : 0.05 + R() * 0.3;
      const horiz = pick < 0.35 ? radial : pick < 0.55 ? [-radial[0], 0, -radial[2]] : pick < 0.8 ? norm([radial[0] + tang[0] * (R() - 0.5) * 2, 0, radial[2] + tang[2] * (R() - 0.5) * 2]) : (R() < 0.5 ? tang : [-tang[0], 0, -tang[2]]);
      const az = (R() - 0.5) * 0.9, ca = Math.cos(az), sa = Math.sin(az), h2 = [horiz[0] * ca - horiz[2] * sa, 0, horiz[0] * sa + horiz[2] * ca];
      const n = norm([h2[0] * Math.sqrt(1 - up * up), up, h2[2] * Math.sqrt(1 - up * up)]);
      const [lo, hi] = support(n), depth = (hi - lo) * (0.05 + R() * 0.13), d0 = hi - depth;
      if (guarded.some(v => dot(v, n) > d0 - 0.003)) continue;
      if (visible(v => dot(v, n) > d0) < 0.5) continue;
      const f = p => dot(p, n) - d0, wav = 18 + R() * 14, amp = 0.0006 + R() * 0.0008, o = R() * 100;
      cut(M, f, p => { const e = f(p); return [p[0] - n[0] * e, p[1] - n[1] * e, p[2] - n[2] * e]; }, () => n,
        p => { const s = amp * (fbm(p[0] * wav + o, p[1] * wav, p[2] * wav) * 1.6 + vnoise(p[0] * wav * 4, p[1] * wav * 4 + o, p[2] * wav * 4) * 0.4); return [p[0] - n[0] * s, p[1] - n[1] * s, p[2] - n[2] * s]; });
      planes++;
    }
    // ---- chips: shell-shaped scars off what sticks out (a sphere's bite, rippled round its centre)
    const wantC = 7 + Math.floor(R() * 7);
    for (let g = 0; g < 160 && chips < wantC; g++) {
      tries++;
      // (struck where the stone stands out most along some way: an edge or a corner)
      const dir = norm([R() * 2 - 1, R() * 1.4 - 0.3, R() * 2 - 1]); let best = null, bd = -Infinity;
      for (const v of M.V) { const d = dot(v, dir); if (d > bd) { bd = d; best = v; } }
      if (!best || best[1] < groundAt(best[0], best[2]) + 0.01) continue;
      const rad = 0.018 + R() * 0.03, depth = 0.003 + R() * 0.008, cen = [best[0] + dir[0] * (rad - depth), best[1] + dir[1] * (rad - depth), best[2] + dir[2] * (rad - depth)];
      const f = p => rad - Math.hypot(p[0] - cen[0], p[1] - cen[1], p[2] - cen[2]);
      if (guarded.some(v => f(v) > -0.003)) continue;
      const rip = 0.00025 + R() * 0.0003, rk = 900 + R() * 500;
      cut(M, f, p => { const d = norm(sub(p, cen)); return [cen[0] + d[0] * rad, cen[1] + d[1] * rad, cen[2] + d[2] * rad]; }, p => norm(sub(cen, p)),
        p => { const d = norm(sub(p, cen)), e = Math.hypot(p[0] - best[0], p[1] - best[1], p[2] - best[2]), s = rip * Math.sin(e * rk) * Math.exp(-e * 25); return [p[0] + d[0] * s, p[1] + d[1] * s, p[2] + d[2] * s]; });
      chips++;
    }
    // ---- normals per corner, split where the surface turns sharply
    const FN = M.F.map(([a, b, c2]) => { const n = cross(sub(M.V[b], M.V[a]), sub(M.V[c2], M.V[a])); return { n: norm(n), w: len(n) }; });
    const around = M.V.map(() => []); M.F.forEach((t, fi) => { for (const v of t) around[v].push(fi); });
    const cosC = Math.cos(cusp * Math.PI / 180), base = outV.length / 3, corner = new Map();
    for (let fi = 0; fi < M.F.length; fi++) {
      const tri = [];
      for (const v of M.F[fi]) {
        const me = FN[fi].n, n = [0, 0, 0]; let split = false;
        for (const g of around[v]) { if (dot(FN[g].n, me) >= cosC) { n[0] += FN[g].n[0] * FN[g].w; n[1] += FN[g].n[1] * FN[g].w; n[2] += FN[g].n[2] * FN[g].w; } else split = true; }
        const nn = norm(n), key = `${v}|${Math.round(nn[0] * 200)},${Math.round(nn[1] * 200)},${Math.round(nn[2] * 200)}`;
        let j = corner.get(key);
        if (j === undefined) {
          j = outV.length / 3; corner.set(key, j);
          outV.push(...M.V[v]); outN.push(...nn);
          // (a split corner: a sharp edge, outward if the faces round it bend away from each other)
          let e = M.A[v][0];
          if (split) { let conv = 0; for (const g of around[v]) { const cg = M.F[g].map(q => M.V[q]).reduce((s, p) => [s[0] + p[0] / 3, s[1] + p[1] / 3, s[2] + p[2] / 3], [0, 0, 0]); conv += dot(sub(cg, M.V[v]), nn) < 0 ? 1 : -1; } e = conv >= 0 ? 1 : 0; }
          outE.push(e); outS.push(M.A[v][1]); outI.push(k);
        }
        tri.push(j);
      }
      outF.push(...tri);
    }
    report.push({ id: st.id, trianglesBefore: tris0, triangles: M.F.length, breaks: planes, chips, tries, guarded: guarded.length, kept: kept.length });
  }
  return { pos: Float32Array.from(outV), normal: Float32Array.from(outN), edge: Float32Array.from(outE), fresh: Float32Array.from(outS), stone: Uint8Array.from(outI), index: Uint32Array.from(outF), report };
}
