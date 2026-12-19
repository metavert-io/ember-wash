// The bed of coals and ash, from the fire's own history: every piece of wood the fire burned leaves its coals where it lay
// when that stretch of it crumbled (the bake's segments: the moment each one's mass is gone, the piece's pose then), a few
// tens of fragments a segment by its volume, tumbled a few centimetres as they fell and heaped where several fell together.
// Each coal is its own lump (its shape, its size and its cracks from its own seed). It glows at the bed's temperature where it
// lies (hotter toward the middle and where the draft reaches in, cooler at the edges); as it burns it shrinks and greys over
// with white ash, and at the end of its life (longer the bigger it was) it is a flake of grey-white ash, or, at the cool
// edges where it went out, black charcoal; thickest where the most wood burned, a few bits strewn out to the stones and between
// them; its fines, small flat flakes of charcoal and ash, strewn round where each piece crumbled. All
// of it from the bake and fixed seeds, so any moment of the evening is the same.
//   createBed({ data, groundAt, stones, blackbody, gain }) -> { group, U, set(bed, breath, gust, lit, wind), time(t),
//     glow(t) -> [x, y, z, weight] (where the hot coals are, for the coals' light),
//     burnMap({ origin, size, n, downwind }) -> Float32Array (n x n RGBA): the ground under it, for the ground's material
//       (desert/terrain.js): R and G the story times by which a tenth and nine tenths of what fell on each cell had fallen,
//       B how much fell there (1 the thickest), A the scorch (the sand at the stones' feet, in their gaps, a little downwind) }
import * as THREE from 'three/webgpu';
import { Fn, float, vec2, vec3, attribute, uniform, mix, smoothstep, clamp, max, length, dot,
  mx_noise_float, positionLocal, positionWorld, normalWorld, time, select, sin, cos, pow } from 'three/tsl';

// a lump: a sphere subdivided and pushed about by noise, squashed and stretched into a coal, a flat piece or a long fragment
function lumpGeometry(kind, seed, detail = 2) {
  const g0 = new THREE.IcosahedronGeometry(1, detail), P0 = g0.attributes.position;
  const map = new Map(), pos = [], idx = [];
  for (let i = 0; i < P0.count; i++) { const k = `${P0.getX(i).toFixed(4)},${P0.getY(i).toFixed(4)},${P0.getZ(i).toFixed(4)}`; let v = map.get(k); if (v === undefined) { v = pos.length / 3; map.set(k, v); pos.push(P0.getX(i), P0.getY(i), P0.getZ(i)); } idx.push(v); }
  let s = seed; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const waves = Array.from({ length: 7 }, (_, k) => ({ d: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), f: 1.5 + k * 1.3 + r(), ph: r() * 6.28, a: 0.16 / (1 + k * 0.7) }));
  const sc = kind === 0 ? [1, 0.75, 0.9] : kind === 1 ? [1.15, 0.45, 1] : [1.9, 0.5, 0.6];
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.length; i += 3) {
    v.set(pos[i], pos[i + 1], pos[i + 2]);
    let f = 1; for (const w of waves) f += w.a * Math.sin(v.dot(w.d) * w.f + w.ph);
    for (const w of waves.slice(0, 2)) { const d = v.dot(w.d); if (d > 0.55) f *= 0.55 / d + (1 - 0.55 / d) * 0.25; }
    pos[i] = v.x * f * sc[0]; pos[i + 1] = v.y * f * sc[1]; pos[i + 2] = v.z * f * sc[2];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

const RING = 0.43;   // (the stones' inner faces stand about here)

// where the wood's coals fall: one deposit per segment, at the moment it crumbled
function depositsOf(data) {
  const { doc, S, pieces } = data, seg = data.raw, CH = data.CH, ch = data.ch, NF = doc.segs.frames, fr = doc.segs.frame;
  const dead = new Float32Array(S).fill(-1);
  for (let s = 0; s < S; s++) { let was = false; for (let f = 0; f < NF; f++) { const m = seg[(f * S + s) * CH + ch.mass]; if (m > 0) was = true; else if (was) { dead[s] = doc.t0 + f * fr; break; } } }
  const out = [], pos = new THREE.Vector3(), quat = new THREE.Quaternion(), c = new THREE.Vector3(), ax = new THREE.Vector3();
  for (let s = 0; s < S; s++) {
    if (dead[s] < 0) continue;
    const t = dead[s] - 0.25;
    // (the piece that held it just before: the one alive then with this segment)
    const p = pieces.find(q => q.segs.includes(s) && q.born <= t && q.died >= t - 1e-6) ?? pieces.find(q => q.segs.includes(s));
    if (!p) continue;
    data.poseAt(p, t, pos, quat);
    const k = p.segs.indexOf(s), u = p.segU[k], y = p.y0 + (p.y1 - p.y0) * u - (p.y0 + p.y1) / 2, half = (doc.segs.y1[s] - doc.segs.y0[s]) / 2;
    c.set(0, y, 0); if (p.shape === 'split') c.z += p.diameter * 0.25;
    c.applyQuaternion(quat).add(pos); ax.set(0, 1, 0).applyQuaternion(quat);
    out.push({ t: dead[s], c: [c.x, c.y, c.z], ax: [ax.x, ax.y, ax.z], half, r: doc.segs.r0[s], tinder: p.shape === 'bundle', s });
  }
  return out;
}

export function createBed({ data, groundAt, stones = [], blackbody, gain }) {
  const U = { T: uniform(300), t: uniform(0), ash: uniform(0), gust: uniform(1), breath: uniform(1), lit: uniform(new THREE.Color(0, 0, 0)), wind: uniform(new THREE.Vector2(0, 1)), on: uniform(0) };
  // ---- the fragments, from the deposits, with fixed seeds
  const deps = depositsOf(data);
  const frags = [];
  const inStone = (x, z) => stones.some(st => { const dx = x - st.pos[0], dz = z - st.pos[2]; return dx * dx / (st.size[0] * st.size[0] * 0.3) + dz * dz / (st.size[2] * st.size[2] * 0.3) < 1; });
  for (const d of deps) {
    let s = (d.s * 2654435761 + 977) >>> 0 || 1; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    const vol = Math.PI * d.r * d.r * d.half * 2, n = Math.max(3, Math.min(24, Math.round(vol * (d.tinder ? 6e5 : 4.5e5))));
    for (let k = 0; k < n; k++) {
      // (along the stretch, round it, then the tumble: further for small bits, a few strewn far)
      const a = (r() - 0.5) * 2 * d.half, ang = r() * 6.2832, rad = d.r * (0.4 + 0.9 * r());
      let x = d.c[0] + d.ax[0] * a + Math.cos(ang) * rad, z = d.c[2] + d.ax[2] * a + Math.sin(ang) * rad;
      const tumble = 0.012 + 0.04 * r() ** 2 + (r() < 0.06 ? 0.08 + 0.12 * r() : 0), ta = r() * 6.2832;
      x += Math.cos(ta) * tumble; z += Math.sin(ta) * tumble;
      // (inside the ring, but for a few small bits out between the stones)
      const rr = Math.hypot(x, z), stray = r() < 0.05;
      const lim = stray ? 0.62 : RING - 0.02;
      if (rr > lim) { x *= lim / rr; z *= lim / rr; }
      if (inStone(x, z)) { const q = (Math.hypot(x, z) - 0.06) / Math.hypot(x, z); x *= q; z *= q; }
      const size = Math.min(0.026, Math.max(0.005, (d.tinder ? 0.3 : 0.75) * d.r * (0.4 + 1.1 * r() ** 1.5) + (stray ? -0.004 : 0))) * (stray ? 0.6 : 1);
      const kind = r() < 0.5 ? 0 : r() < 0.55 ? 1 : 2;
      frags.push({ x, z, size, born: d.t + r() * 2, life: (d.tinder ? 120 : 400) + 40000 * size * (0.6 + 0.8 * r()), kind, seed: r(), yaw: r() * 6.2832, tilt: r() * 6.2832 });
    }
    // (and its fines: small flat flakes of charcoal and ash strewn round where it crumbled, black where they went out, grey
    // where they burned through; more where more wood was)
    for (let k = 0, nf = Math.round(n * 1.4); k < nf; k++) {
      const a = (r() - 0.5) * 2 * d.half, ang = r() * 6.2832, rad = d.r * (0.6 + 1.6 * r()) + 0.02 * r() ** 2;
      let x = d.c[0] + d.ax[0] * a + Math.cos(ang) * rad, z = d.c[2] + d.ax[2] * a + Math.sin(ang) * rad;
      const rr = Math.hypot(x, z), lim = r() < 0.08 ? 0.62 : RING - 0.01; if (rr > lim) { x *= lim / rr; z *= lim / rr; }
      if (inStone(x, z)) { const q = (Math.hypot(x, z) - 0.05) / Math.hypot(x, z); x *= q; z *= q; }
      frags.push({ x, z, size: 0.0035 + 0.006 * r(), born: d.t + 1 + r() * 30, life: 60 + 240 * r(), kind: 1, seed: r(), yaw: r() * 6.2832, tilt: r() * 0.6, flake: true });
    }
  }
  // ---- their resting heights: each laid on the ground or on what fell there before it, in time order (heaps where many fell)
  frags.sort((a, b) => a.born - b.born);
  const H = 0.008, NG = Math.ceil(1.4 / H), hgt = new Float32Array(NG * NG), cell = (x, z) => { const i = Math.floor((x + 0.7) / H), j = Math.floor((z + 0.7) / H); return i < 0 || j < 0 || i >= NG || j >= NG ? -1 : j * NG + i; };
  // (a coal rolls off a heap steeper than its angle of repose, about 35 degrees: it settles in the lowest spot nearby; the
  // bed is never more than a few centimetres deep)
  const topAt = (x, z, reach) => { let top = 0; for (let dj = -reach; dj <= reach; dj++) for (let di = -reach; di <= reach; di++) { const c = cell(x + di * H, z + dj * H); if (c >= 0) top = Math.max(top, hgt[c]); } return top; };
  for (const f of frags) {
    const c0 = cell(f.x, f.z), reach = Math.max(1, Math.round(f.size / H));
    let top = topAt(f.x, f.z, reach);
    for (let k = 0; k < 6 && top > 0.004; k++) {
      let bx = f.x, bz = f.z, bt = top;
      for (let a = 0; a < 8; a++) { const ang = a * 0.785 + f.yaw, st = f.size * 0.9 + 0.006, x = f.x + Math.cos(ang) * st, z = f.z + Math.sin(ang) * st, tt = topAt(x, z, reach); if (tt < bt - st * 0.7 && Math.hypot(x, z) < RING - 0.02) { bt = tt; bx = x; bz = z; } }
      if (bx === f.x && bz === f.z) break;
      f.x = bx; f.z = bz; top = bt;
    }
    top = Math.min(top, 0.07);
    f.y = groundAt(f.x, f.z) + top + f.size * 0.32;
    for (let dj = -reach; dj <= reach; dj++) for (let di = -reach; di <= reach; di++) { const c = cell(f.x + di * H, f.z + dj * H); if (c >= 0 && di * di + dj * dj <= reach * reach) hgt[c] = Math.max(hgt[c], top + f.size * 0.55 * (1 - (di * di + dj * dj) / (reach * reach + 1))); }
    void c0;
  }
  // (each fragment's distance from where the most coals lie, for its warmth)
  let cx = 0, cz = 0, cw = 0; for (const f of frags) { const w = f.size ** 3; cx += f.x * w; cz += f.z * w; cw += w; }
  cx /= cw || 1; cz /= cw || 1;
  const spread = Math.sqrt(frags.reduce((a, f) => a + ((f.x - cx) ** 2 + (f.z - cz) ** 2) * f.size ** 3, 0) / (cw || 1)) || 0.15;
  const bA = attribute('ba', 'vec4'), bB = attribute('bb', 'vec4'), bC = attribute('bc', 'vec4');   // (x, y, z, size) (born, life, seed, warmth) (yaw, tilt, sx, sz)
  const age = U.t.sub(bB.x), burn = clamp(age.div(bB.y), 0, 1);
  // ---- each coal its own: the lump pushed about by its own noise, stretched its own way, shrinking as it burns and
  // flattening to a flake at the end
  const lumpPos = Fn(() => {
    const on = age.greaterThanEqual(0.0);
    // (its own lumps: two waves across it, each coal's own way round, cheap enough for thousands of them)
    const p0 = positionLocal, k = bB.z.mul(6.2832), n = sin(p0.x.mul(cos(k)).add(p0.z.mul(sin(k))).mul(3.1).add(bB.z.mul(17.0))).mul(sin(p0.y.mul(2.7).add(p0.x.mul(sin(k.mul(1.7)))).mul(2.3).add(bB.z.mul(29.0)))).mul(0.24).add(1.0);
    const p1 = p0.mul(n).mul(vec3(bC.z, mix(float(1.0), float(0.35), smoothstep(0.75, 1.0, burn)), bC.w));
    const sz = select(on, bA.w.mul(float(1).sub(burn.mul(burn).mul(0.55))), float(0));
    const c = cos(bC.x), s = sin(bC.x), ct = cos(bC.y.mul(0.35)), st = sin(bC.y.mul(0.35)), p = p1.mul(sz);
    const q1 = vec3(p.x, p.y.mul(ct).sub(p.z.mul(st)), p.y.mul(st).add(p.z.mul(ct)));
    const q2 = vec3(q1.x.mul(c).sub(q1.z.mul(s)), q1.y, q1.x.mul(s).add(q1.z.mul(c)));
    return vec3(bA.x, bA.y.sub(bA.w.mul(burn).mul(0.25)), bA.z).add(q2);
  })();
  // ---- its glow and its ash (the coals with their fissures, crust and hot spots; the fines, a few millimetres across and
  // seen only as specks, by the same temperatures and ash without the noise that would be lost on them)
  const up = clamp(normalWorld.y, 0, 1), warm = bB.w;   // (warm: 1 where the most coals lie, toward 0 at the bed's edge)
  const Tbed = U.T.min(1320.0);
  // (a coal at the edge cools and goes out: black; in the heap it burns to white ash)
  const out = smoothstep(0.35, 0.1, warm);
  const ashColOf = () => mix(vec3(0.34, 0.33, 0.31), vec3(0.72, 0.7, 0.67), smoothstep(0.85, 1.0, burn).mul(float(1).sub(out)));
  const colourOf = (T, ashCover) => mix(vec3(0.014, 0.012, 0.011), ashColOf(), ashCover.mul(0.92)).mul(U.lit.mul(up.mul(0.6).add(0.4)))
    .add(blackbody.emit(T, 0.92).mul(float(1).sub(ashCover.mul(0.85))).mul(U.on).mul(gain));
  const T0 = Tbed.mul(mix(float(0.82), float(1.04), warm)).mul(float(1).sub(burn.mul(burn).mul(0.35))).add(float(1).sub(up).mul(70.0)).sub(out.mul(burn).mul(400.0)).sub(25.0);
  const ash0 = smoothstep(0.3, 0.95, burn).mul(float(1).sub(out.mul(0.8))).add(smoothstep(0.05, 0.9, U.ash).mul(0.35).mul(up));
  const m = new THREE.MeshBasicNodeMaterial();
  m.positionNode = lumpPos;
  {
    const wp = positionWorld.mul(70.0).add(vec3(bB.z.mul(170.0), 0, bB.z.mul(130.0)));
    const fissure = smoothstep(0.1, 0.0, mx_noise_float(wp.mul(0.6)).abs()).mul(0.9);
    const breathe = mx_noise_float(vec3(positionWorld.xz.mul(7.0), time.mul(0.5).mul(U.gust))).mul(0.3).mul(U.breath).add(1.0);
    const crust = smoothstep(0.3, 0.75, mx_noise_float(wp.mul(0.22)).mul(0.5).add(0.5)).mul(up.mul(0.7).add(0.3));
    const hot = smoothstep(0.58, 0.86, mx_noise_float(vec3(positionWorld.xz.mul(9.0), time.mul(0.06))).mul(0.5).add(0.5));
    const T = T0.mul(breathe.sub(1.0).mul(0.09).add(1.0)).sub(crust.mul(110.0)).add(fissure.mul(90.0)).add(hot.mul(130.0).mul(U.gust.mul(0.3).add(0.7)));
    m.colorNode = colourOf(T, clamp(ash0.add(crust.sub(0.5).mul(0.15)).sub(fissure.mul(0.5)), 0, 1));
  }
  const mf = new THREE.MeshBasicNodeMaterial();
  mf.positionNode = lumpPos;
  mf.colorNode = colourOf(T0.add(bB.z.sub(0.5).mul(160.0)), clamp(ash0.add(bB.z.sub(0.5).mul(0.3)), 0, 1));
  const n = frags.length, A = new Float32Array(n * 4), Bb = new Float32Array(n * 4), C = new Float32Array(n * 4);
  frags.forEach((f, i) => {
    const d = Math.hypot(f.x - cx, f.z - cz) / (spread * 1.6), warmth = Math.max(0, Math.min(1, 1 - d * d)) * Math.max(0, Math.min(1, (RING - Math.hypot(f.x, f.z)) / 0.08));
    let s = (Math.floor(f.seed * 1e6) * 2654435761) >>> 0 || 1; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    A.set([f.x, f.y, f.z, f.size], i * 4); Bb.set([f.born, f.life, f.seed, warmth], i * 4); C.set([f.yaw, f.tilt, 0.65 + 0.75 * r(), 0.65 + 0.75 * r()], i * 4);
  });
  // (three coal shapes, and the fines in a mesh of their own, coarser: they are a few millimetres across)
  const meshes = [0, 1, 2, 3].map(k => {
    // (in the order they fall: only those fallen by now are drawn)
    const ids = frags.map((f, i) => ((f.flake ? 3 : f.kind) === k ? i : -1)).filter(i => i >= 0).sort((a, b) => frags[a].born - frags[b].born), cnt = ids.length;
    const pick = src => { const o = new Float32Array(cnt * 4); ids.forEach((i, j) => o.set(src.subarray(i * 4, i * 4 + 4), j * 4)); return o; };
    const lump = lumpGeometry(k === 3 ? 1 : k, 7 + k * 31, k === 3 ? 1 : 2), geo = new THREE.InstancedBufferGeometry();
    geo.index = lump.index; for (const a of ['position', 'normal']) geo.setAttribute(a, lump.attributes[a]);
    geo.setAttribute('ba', new THREE.InstancedBufferAttribute(pick(A), 4)); geo.setAttribute('bb', new THREE.InstancedBufferAttribute(pick(Bb), 4)); geo.setAttribute('bc', new THREE.InstancedBufferAttribute(pick(C), 4));
    geo.instanceCount = 1;   // (at least one, unborn and so drawn at no size: the pipeline is ready before the first coal falls)
    const mesh = new THREE.Mesh(geo, k === 3 ? mf : m); mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = false;
    mesh.userData.born = Float64Array.from(ids, i => frags[i].born);
    return mesh;
  });

  const group = new THREE.Group(); group.add(...meshes);
  const hide = new URLSearchParams(location.search).get('firedebug')?.includes('nobed');
  return {
    group, U,
    // bed: the bake's bed now; breath: how much the draft stirs it (1 calm .. 2 in a gust); gust: its pace; lit: the fire's
    // light on the bed's tops (scene units, rgb); wind: the breeze (the windward side runs hotter)
    set(bed, breath, gust = 1, lit = null, wind = null) {
      if (lit) U.lit.value.setRGB(lit[0], lit[1], lit[2]);
      if (wind) { const l = Math.hypot(wind[0], wind[2]) || 1; U.wind.value.set(wind[0] / l, wind[2] / l); }
      U.T.value = bed.T; U.on.value = bed.mass > 0.003 ? 1 : 0;
      U.ash.value = Math.min(0.85, bed.ash / Math.max(bed.mass * 0.25 + 1e-4, 1e-4));
      U.breath.value = breath; U.gust.value = gust;
      group.visible = !hide;
    },
    time(t) {
      U.t.value = t;
      for (const mesh of meshes) { const b = mesh.userData.born; let lo = 0, hi = b.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (b[mid] <= t) lo = mid + 1; else hi = mid; } mesh.geometry.instanceCount = Math.max(lo, 1); }
    },
    // where the glowing coals are now (a weighted middle and how much is glowing), for the coals' light
    glow(t) {
      let x = 0, z = 0, y = 0, w = 0;
      for (const f of frags) { const a = t - f.born; if (a < 0 || a > f.life) continue; const k = f.size ** 2 * (1 - a / f.life); x += f.x * k; y += f.y * k; z += f.z * k; w += k; }
      return w > 0 ? [x / w, y / w, z / w, w] : [cx, groundAt(cx, cz), cz, 0];
    },
    count: frags.length,
    // the ground under it: where the wood burned out, from what fell where and when (each fragment its own patch, a coal's
    // wider than a flake's, weighed by its size), the fall's times and its amount on a grid; blown downwind a little, later
    // and thinner; and the sand's scorch round the inside of the ring, most at the stones' feet and out through their gaps
    burnMap({ origin, size, n, downwind = [0, 1] }) {
      const cs = size / n, N = n * n, tot = new Float32Array(N), cum = new Float32Array(N), t10 = new Float32Array(N), t90 = new Float32Array(N);
      // (each fragment's own patch where it lay, and the fine ash it shed over a wider round, more from some than others)
      // (the fine ash kept in by the stones: only a little of it gets past them)
      const splat = (f, fn) => { splat1(f, 0.03 + f.size * 4, (f.flake ? 0.4 : 1) * f.size * f.size, fn, false); splat1(f, 0.22 + f.size * 6, 0.1 * (0.3 + 1.4 * f.seed) * f.size * f.size, fn, true); };
      const splat1 = (f, rad, w, fn, walled) => {
        const r2 = rad * rad;
        const i0 = Math.max(0, Math.floor((f.x - rad - origin[0]) / cs)), i1 = Math.min(n - 1, Math.floor((f.x + rad - origin[0]) / cs));
        const j0 = Math.max(0, Math.floor((f.z - rad - origin[1]) / cs)), j1 = Math.min(n - 1, Math.floor((f.z + rad - origin[1]) / cs));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const dx = origin[0] + (i + 0.5) * cs - f.x, dz = origin[1] + (j + 0.5) * cs - f.z, d2 = dx * dx + dz * dz;
          if (d2 < r2) fn(j * n + i, w * (1 - d2 / r2) ** 2 * (walled && Math.hypot(dx + f.x, dz + f.z) > RING + 0.02 ? 0.15 : 1));
        }
      };
      for (const f of frags) splat(f, (k, w) => { tot[k] += w; });
      // (in the order they fell: when a tenth and when nine tenths of each cell's had fallen)
      for (const f of frags) splat(f, (k, w) => { const a = cum[k], b = a + w; cum[k] = b; if (a < 0.1 * tot[k] && b >= 0.1 * tot[k]) t10[k] = f.born; if (a < 0.9 * tot[k] && b >= 0.9 * tot[k]) t90[k] = f.born; });
      // (the amount: 1 - e^-(fallen / a typical heap's), so a heap is thick and its fringe thin)
      const some = Array.from(tot).filter(v => v > 0).sort((a, b) => a - b), W0 = Math.max(1e-9, (some[Math.floor(some.length * 0.9)] ?? 1e-6) * 0.2);
      const amt = Float32Array.from(tot, v => 1 - Math.exp(-v / W0));
      // (blown downwind: the fines lifted off the bed settle a little way off, thinner and later the farther they went)
      const dl = Math.hypot(downwind[0], downwind[1]) || 1, dw = [downwind[0] / dl, downwind[1] / dl];
      const out = new Float32Array(N * 4);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const k = j * n + i, x = origin[0] + (i + 0.5) * cs, z = origin[1] + (j + 0.5) * cs;
        let a = amt[k], ta = t10[k], tb = t90[k];
        for (let d = 0.04; d <= 0.6; d += 0.04) for (const side of [-0.3, 0, 0.3]) {
          const sx = x - dw[0] * d - dw[1] * d * side, sz = z - dw[1] * d + dw[0] * d * side;
          const si = Math.floor((sx - origin[0]) / cs), sj = Math.floor((sz - origin[1]) / cs); if (si < 0 || sj < 0 || si >= n || sj >= n) continue;
          const s2 = sj * n + si, b = amt[s2] * 0.4 * Math.exp(-d / 0.2) * (1 - 0.5 * Math.abs(side));
          if (b > a) { a = b; ta = t10[s2] + 30 + 250 * d; tb = t90[s2] + 90 + 600 * d; }
        }
        // (the scorch: the sand baked and sooted round the inside of the ring, at the stones' feet and out through the gaps
        // between them, more on the side the smoke leans to)
        const r = Math.hypot(x, z), lean = r > 1e-6 ? (x * dw[0] + z * dw[1]) / r : 0;
        const sc = (0.35 + 0.65 * Math.max(0, Math.min(1, (r - 0.15) / 0.25))) * (1 - Math.max(0, Math.min(1, (r - 0.46) / 0.16))) * (0.75 + 0.3 * Math.max(0, lean));
        out.set([ta, Math.max(tb, ta + 1), a, Math.min(1, sc)], k * 4);
      }
      return out;
    },
  };
}
