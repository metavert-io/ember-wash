// The fire ring's stones as the page draws them, for the page and the tools alike: the camp bake's stones (data/desert/ring.*,
// broken and set a third into the sand), each one's crown raised, so the ring reads as stones from a fist to a head across
// standing well out of the sand. Only what is more than a few centimetres over the sand moves, and only up: each stone's foot
// (where the sand is banked against it, ring.json's feet), its place (camp.json) and everything near the ground where the
// campers kneel and the fire's wood lies stay where they were.
//   growStones(pos, normal, who, stones, groundAt)   in place: positions (xyz), normals (xyz, or null), each vertex's stone
// keep: stones left as baked, by id: ring08, on whose crown camperA's right knee rests as he kneels to build the teepee
// (actions.json's kneels at the north stones, t 11.5-35 and 79-94): raised, the crown would rise into the knee
export const RING_GROWTH = { up: 1.25, from: 0.04, to: 0.14, keep: ['ring08'] };

const sstep = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

export function growStones(pos, normal, who, stones, groundAt, g = RING_GROWTH) {
  const keep = new Set(g.keep ?? []), gy = stones.map(s => (keep.has(s.id) ? null : groundAt(s.pos[0], s.pos[2]))), n = who.length, k = g.up - 1, span = g.to - g.from;
  for (let i = 0; i < n; i++) {
    const s = who[i]; if (gy[s] == null) continue;
    const y = pos[i * 3 + 1] - gy[s], w = sstep(g.from, g.to, y);
    pos[i * 3 + 1] = gy[s] + y * (1 + k * w);
    if (normal) {
      // (a normal under the stretch: its vertical part divided by the stretch's slope there, then made unit again)
      const u = Math.max(0, Math.min(1, (y - g.from) / span)), dw = 6 * u * (1 - u) / span, slope = 1 + k * w + k * y * dw;
      const nx = normal[i * 3], ny = normal[i * 3 + 1] / slope, nz = normal[i * 3 + 2], l = Math.hypot(nx, ny, nz) || 1;
      normal[i * 3] = nx / l; normal[i * 3 + 1] = ny / l; normal[i * 3 + 2] = nz / l;
    }
  }
}
