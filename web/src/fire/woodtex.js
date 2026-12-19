// The wood's close-up detail, as tileable maps made once (procedural, a fraction of a second; plain JavaScript, so the page
// and a bake can both make them): RGBA bytes, each channel a quantity the shading reads.
//   bark   (a log's or a split's back; 0.2 m round by 0.4 m along, 512 x 1024): R height (0 the bottom of a furrow, 1 the top
//          of a plate), G tone (weathered grey .. fresh brown), B lichen (0 none; up to 0.5 grey-green, over 0.5 yellow-orange),
//          A crevice (1 open, 0 deep in a furrow or a check)
//   twig   (a stick's or a kindling's bark; 0.04 m round by 0.08 m along, 256 x 512): R height (fine wrinkles, lenticels raised),
//          G tone, B lenticel, A crack
//   fibre  (a split face; 0.05 m across by 0.2 m along, 256 x 1024): R height (fibres and torn ridges), G tone (streaks), B check
//          (a drying crack along the grain), A ray fleck
// makeWoodMaps() -> { bark, twig, fibre: { width, height, size: [m, m], data: Uint8Array } }
const fract = x => x - Math.floor(x);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mod = (a, n) => ((a % n) + n) % n;

// a tileable value-noise lattice of period (px, py), sampled with smooth interpolation
function lattice(px, py, seed) {
  let s = (seed * 2654435761) >>> 0 || 1; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const L = new Float32Array(px * py); for (let i = 0; i < L.length; i++) L[i] = r();
  return (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y), tx = x - ix, ty = y - iy, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const x0 = mod(ix, px), x1 = mod(ix + 1, px), y0 = mod(iy, py) * px, y1 = mod(iy + 1, py) * px;
    const a = L[y0 + x0], b = L[y0 + x1], c = L[y1 + x0], d = L[y1 + x1];
    return a + (b - a) * sx + (c - a + (a - b - c + d) * sx) * sy;
  };
}
// fBm over u, v in 0..1 of the tile, starting at (cx, cy) cells, octaves doubling
function fbm(cx, cy, oct, seed) {
  const L = Array.from({ length: oct }, (_, k) => lattice(cx << k, cy << k, seed + k * 31));
  return (u, v) => { let s = 0, a = 0.5, w = 0; for (let k = 0; k < oct; k++) { s += a * L[k](u * (cx << k), v * (cy << k)); w += a; a *= 0.5; } return s / w; };
}
// tileable cellular noise on a (cx, cy) grid of jittered points; sx, sy weigh the distance along u and v (a feature longer
// along u for sx < 1)
function cells(cx, cy, seed, sx = 1, sy = 1) {
  let s = (seed * 40503 + 17) >>> 0 || 1; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const P = new Float32Array(cx * cy * 3); for (let i = 0; i < cx * cy; i++) { P[i * 3] = 0.15 + 0.7 * r(); P[i * 3 + 1] = 0.15 + 0.7 * r(); P[i * 3 + 2] = r(); }
  const out = { f1: 0, f2: 0, id: 0 };
  return (u, v) => {
    const x = u * cx, y = v * cy, ix = Math.floor(x), iy = Math.floor(y);
    let f1 = 1e9, f2 = 1e9, id = 0;
    // (two cells along v: a cell drawn out along it can win from two rows away)
    for (let j = -2; j <= 2; j++) for (let i = -1; i <= 1; i++) {
      const gx = ix + i, gy = iy + j, k = (mod(gy, cy) * cx + mod(gx, cx)) * 3;
      const dx = (gx + P[k] - x) * sx, dy = (gy + P[k + 1] - y) * sy, d = Math.sqrt(dx * dx + dy * dy);
      if (d < f1) { f2 = f1; f1 = d; id = P[k + 2]; } else if (d < f2) f2 = d;
    }
    out.f1 = f1; out.f2 = f2; out.id = id; return out;
  };
}
const map = (W, H, size, fn) => {
  const data = new Uint8Array(W * H * 4), px = [0, 0, 0, 0];
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    fn((i + 0.5) / W, (j + 0.5) / H, px);
    const o = (j * W + i) * 4;
    for (let c = 0; c < 4; c++) data[o + c] = Math.max(0, Math.min(255, Math.round(px[c] * 255)));
  }
  return { width: W, height: H, size, data };
};

export function makeWoodMaps() {
  // ---- a log's bark: long plates split by deep furrows that wander, part and meet; fibrous strips on the plates, short checks
  // across them; weathered grey on the ridges, red-brown in the furrows; lichen in patches on the plates
  const plates = cells(11, 5, 3, 1, 0.45), warp = fbm(4, 4, 3, 11), stri = fbm(64, 4, 3, 21), cross = fbm(6, 24, 2, 41), tone = fbm(6, 6, 4, 51);
  const minor = cells(23, 9, 5, 1, 0.5), brk = fbm(8, 6, 2, 31), flakes = fbm(28, 14, 3, 33);
  const lich = fbm(5, 5, 4, 61), lichDot = fbm(48, 48, 2, 71), lichKind = fbm(3, 3, 2, 81), chk = fbm(8, 20, 2, 91);
  const bark = map(512, 1024, [0.2, 0.4], (u, v, px) => {
    // (the furrows wander well off the line of the grain, so they part and meet; a second, shallower set branches off them
    // and runs out, here and there)
    const wu = u + (warp(u, v) - 0.5) * 0.16, wv = v + (warp(u + 0.37, v + 0.61) - 0.5) * 0.09;
    const c = plates(wu, wv), edge = c.f2 - c.f1;
    const m = minor(wu + 0.013, wv), edge2 = m.f2 - m.f1, branch = smooth(0.45, 0.62, brk(u, v));
    const plate = Math.pow(smooth(0.0, 0.22, edge), 0.6) * (1 - 0.4 * branch * (1 - smooth(0.0, 0.12, edge2)));
    // (plates rough and fibrous, flaking: their highlights break up)
    let h = 0.12 + 0.7 * plate + (0.16 * stri(u, v) + 0.12 * flakes(u, v)) * plate;
    const ck = smooth(0.035, 0.0, Math.abs(fract(v * 26 + (chk(u, v) - 0.5) * 2.2) - 0.5)) * smooth(0.45, 0.65, cross(u, v)) * plate;
    h -= 0.14 * ck;
    const t = tone(u, v) * 0.6 + 0.4 * c.id;
    // lichen: crustose patches on the plates, dotted at their edges; most grey-green, some yellow-orange
    const patch = smooth(0.63, 0.7, lich(u, v) + 0.12 * (plate - 0.5)) * smooth(0.25, 0.6, plate);
    const dots = smooth(0.45, 0.6, lichDot(u, v));
    const lc = Math.min(1, patch * (0.55 + 0.45 * dots) + smooth(0.56, 0.7, lich(u, v)) * dots * 0.3 * plate);
    const yellow = lichKind(u, v) > 0.62;
    px[0] = Math.max(0, h); px[1] = t; px[2] = lc > 0.02 ? (yellow ? 0.5 + lc * 0.5 : lc * 0.5) : 0; px[3] = Math.min(1, smooth(0.0, 0.22, edge) * (1 - 0.7 * ck));
  });

  // ---- a stick's bark: smooth, fine wrinkles along it, lenticels (short raised dashes across it), a few fine cracks
  const wr = fbm(40, 3, 3, 101), lent = cells(10, 28, 7, 0.55, 2.2), tw = fbm(4, 6, 4, 111), crk = fbm(14, 2, 2, 121);
  const twig = map(256, 512, [0.04, 0.08], (u, v, px) => {
    // (lenticels: the cells' points stretched across the stick)
    const c = lent(u, v), len = smooth(0.18, 0.06, c.f1) * (c.id > 0.35 ? 1 : 0);
    const crack = smooth(0.02, 0.0, Math.abs(crk(u, v) - 0.5)) * smooth(0.55, 0.75, tw(u + 0.5, v));
    const h = 0.5 + 0.25 * (wr(u, v) - 0.5) + 0.3 * len - 0.35 * crack;
    px[0] = Math.max(0, Math.min(1, h)); px[1] = tw(u, v); px[2] = len; px[3] = 1 - crack;
  });

  // ---- a split face: torn fibres along the grain, ridges where it split unevenly, splinters lifted, drying checks, ray flecks
  const fb = fbm(96, 3, 3, 201), torn = fbm(10, 2, 3, 211), lift = cells(6, 10, 13), st = fbm(24, 2, 3, 221), cw = fbm(3, 6, 3, 231), rays = cells(30, 70, 17);
  const checks = [0.18, 0.47, 0.81].map((u0, k) => ({ u0, ph: k * 1.7, v0: 0.1 + 0.3 * k, len: 0.45 + 0.2 * k }));
  const fibre = map(256, 1024, [0.05, 0.2], (u, v, px) => {
    const c = lift(u, v), splinter = smooth(0.25, 0.05, c.f1) * (c.id > 0.7 ? 1 : 0);
    let h = 0.45 + 0.18 * (fb(u, v) - 0.5) + 0.3 * (torn(u, v) - 0.5) + 0.2 * splinter;
    let ck = 0;
    for (const q of checks) {
      const along = fract(v - q.v0), on = smooth(0, 0.05, along) * smooth(q.len, q.len - 0.1, along);
      const uc = q.u0 + (cw(q.u0, v) - 0.5) * 0.08, d = Math.abs(fract(u - uc + 0.5) - 0.5);
      ck = Math.max(ck, smooth(0.006, 0.0005, d) * on);
    }
    h -= 0.4 * ck;
    const r = rays(u, v), fleck = smooth(0.22, 0.08, r.f1) * (r.id > 0.55 ? 1 : 0);
    px[0] = Math.max(0, Math.min(1, h)); px[1] = st(u, v); px[2] = ck; px[3] = fleck;
  });
  return { bark, twig, fibre };
}
