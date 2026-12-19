// Levels of detail for a height-grid mesh by its triangles alone (the vertices stay, with their full-resolution normals):
// the grid is cut into chunks, each drawn at the coarsest step (1, 2, 4, 8, ...) whose surface stays within an error of the
// full one, the error allowed growing with the chunk's distance from the camera (`perMetre`: about half a pixel on a
// 900-pixel-high 50-degree view at 0.0004) and never below `floor`. Neighbouring chunks meet without cracks: each chunk's
// border is a ring of four trapezoids whose outer edges take the finer of its own step and its neighbour's, so both sides
// of an edge share the same vertices.
//   const lod = gridLod(pos (Float32Array x,y,z per grid vertex), nx, nz, { chunk: 32, perMetre: 0.0004, floor: 0, margin })
//   lod.indices(camPos) -> Uint32Array (triangles, wound like the full grid's), lod.stats -> { triangles, full, steps }
//   lod.stale(camPos) -> whether the camera has moved more than margin / 2 since the last indices()
export function gridLod(pos, nx, nz, { chunk = 32, perMetre = 0.0004, floor = 0, margin = 40, maxStep = 16 } = {}) {
  const cx = Math.ceil((nx - 1) / chunk), cz = Math.ceil((nz - 1) / chunk), chunks = [];
  const Y = k => pos[k * 3 + 1];
  for (let b = 0; b < cz; b++) for (let a = 0; a < cx; a++) {
    const i0 = a * chunk, j0 = b * chunk, w = Math.min(chunk, nx - 1 - i0), h = Math.min(chunk, nz - 1 - j0);
    const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let j = j0; j <= j0 + h; j++) for (let i = i0; i <= i0 + w; i++) { const k = j * nx + i; for (let c = 0; c < 3; c++) { box[c] = Math.min(box[c], pos[k * 3 + c]); box[c + 3] = Math.max(box[c + 3], pos[k * 3 + c]); } }
    // (each step's largest height error against the full grid: the coarse cells split on alternating diagonals)
    const err = { 1: 0 };
    for (let s = 2; s <= Math.min(maxStep, w / 2, h / 2); s *= 2) {
      if (w % s || h % s) break;
      let e = 0;
      for (let j = j0; j <= j0 + h; j++) for (let i = i0; i <= i0 + w; i++) {
        const ci = Math.min(Math.floor((i - i0) / s), w / s - 1), cj = Math.min(Math.floor((j - j0) / s), h / s - 1), u = (i - i0) / s - ci, v = (j - j0) / s - cj;
        const A = (j0 + cj * s) * nx + i0 + ci * s, B = A + s, C = A + s * nx, D = C + s, alt = (ci + cj) % 2;
        // (as the full grid splits its cells: odd ones on the diagonal B-C, even ones on A-D)
        let y;
        if (alt) y = u + v <= 1 ? Y(A) + (Y(B) - Y(A)) * u + (Y(C) - Y(A)) * v : Y(D) + (Y(C) - Y(D)) * (1 - u) + (Y(B) - Y(D)) * (1 - v);
        else y = u >= v ? Y(A) + (Y(B) - Y(A)) * u + (Y(D) - Y(B)) * v : Y(A) + (Y(C) - Y(A)) * v + (Y(D) - Y(C)) * u;
        e = Math.max(e, Math.abs(y - Y(j * nx + i)));
      }
      err[s] = e;
    }
    chunks.push({ a, b, i0, j0, w, h, box, err, step: 1 });
  }
  const at = (a, b) => (a >= 0 && b >= 0 && a < cx && b < cz ? chunks[b * cx + a] : null);
  let centre = null;
  const stats = { triangles: 0, full: 2 * (nx - 1) * (nz - 1), steps: {} };

  function indices(cam) {
    centre = [cam.x, cam.y, cam.z];
    for (const c of chunks) {
      const dx = Math.max(c.box[0] - cam.x, 0, cam.x - c.box[3]), dy = Math.max(c.box[1] - cam.y, 0, cam.y - c.box[4]), dz = Math.max(c.box[2] - cam.z, 0, cam.z - c.box[5]);
      const D = Math.max(0, Math.hypot(dx, dy, dz) - margin), allowed = Math.max(floor, D * perMetre);
      let s = 1; for (const k of Object.keys(c.err).map(Number).sort((p, q) => p - q)) if (c.err[k] <= allowed) s = k;
      c.step = s;
    }
    const out = []; stats.steps = {};
    const P = (i, j) => j * nx + i, xz = k => [pos[k * 3], pos[k * 3 + 2]];
    // (a triangle wound so it faces up, as the full grid's do)
    const tri = (p, q, r) => { const [x0, z0] = xz(p), [x1, z1] = xz(q), [x2, z2] = xz(r); if ((z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0) > 0) out.push(p, q, r); else out.push(p, r, q); };
    for (const c of chunks) {
      const s = c.step, { i0, j0, w, h, a, b } = c; stats.steps[s] = (stats.steps[s] ?? 0) + 1;
      if (s === 1) {
        for (let j = j0; j < j0 + h; j++) for (let i = i0; i < i0 + w; i++) {
          const A = P(i, j), B = A + 1, C = A + nx, D = C + 1;
          if ((i + j) % 2) { out.push(A, C, B, B, C, D); } else { out.push(A, C, D, A, D, B); }
        }
        continue;
      }
      // the inside at step s
      for (let j = j0 + s; j < j0 + h - s; j += s) for (let i = i0 + s; i < i0 + w - s; i += s) {
        const A = P(i, j), B = P(i + s, j), C = P(i, j + s), D = P(i + s, j + s);
        if (((i - i0) / s + (j - j0) / s) % 2) { tri(A, C, B); tri(B, C, D); } else { tri(A, C, D); tri(A, D, B); }
      }
      // the ring: four trapezoids, each between the chunk's edge (at the finer of its step and its neighbour's) and the
      // inside's edge
      const side = (nb, outerPts, innerPts) => {
        const so = Math.min(s, nb ? nb.step : s), O = outerPts(so), I = innerPts();
        // (merge the two by where they lie along the side)
        let p = 0, q = 0;
        const t = pt => pt[2];
        while (p < O.length - 1 || q < I.length - 1) {
          const adv = q >= I.length - 1 || (p < O.length - 1 && t(O[p + 1]) <= t(I[q + 1]));
          if (adv) { tri(O[p][0], O[p + 1][0], I[q][0]); p++; } else { tri(O[p][0], I[q + 1][0], I[q][0]); q++; }
        }
      };
      const line = (n, f) => Array.from({ length: n }, (_, k) => f(k));
      // (each point: [index, -, t along the side 0..1])
      side(at(a, b - 1), so => line(w / so + 1, k => [P(i0 + k * so, j0), 0, k * so / w]), () => line(w / s - 1, k => [P(i0 + s + k * s, j0 + s), 0, (s + k * s) / w]));
      side(at(a, b + 1), so => line(w / so + 1, k => [P(i0 + k * so, j0 + h), 0, k * so / w]), () => line(w / s - 1, k => [P(i0 + s + k * s, j0 + h - s), 0, (s + k * s) / w]));
      side(at(a - 1, b), so => line(h / so + 1, k => [P(i0, j0 + k * so), 0, k * so / h]), () => line(h / s - 1, k => [P(i0 + s, j0 + s + k * s), 0, (s + k * s) / h]));
      side(at(a + 1, b), so => line(h / so + 1, k => [P(i0 + w, j0 + k * so), 0, k * so / h]), () => line(h / s - 1, k => [P(i0 + w - s, j0 + s + k * s), 0, (s + k * s) / h]));
    }
    stats.triangles = out.length / 3;
    return Uint32Array.from(out);
  }
  const stale = cam => !centre || Math.hypot(cam.x - centre[0], cam.y - centre[1], cam.z - centre[2]) > margin / 2;
  return { indices, stale, stats, chunks };
}
