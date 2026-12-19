// The flames as a volume: a box over the fire, ray marched. What burns where comes from the bake: every flaming piece of
// wood is a source, its flame as tall as the solver's flame there and leaning with the fire's lean; a compute pass sums
// them each frame into a coarse grid (how much flame, how hot, where the root is, how far up its own flame). The march adds
// the detail: the gas is carried up through a field of noise that rises and speeds up as it climbs; the flame is continuous
// low down and breaks into tongues with dark gaps between them higher up, where the noise decides flame or gap; the soot
// in it emits and absorbs by Kirchhoff's law at its temperature (Planck's law and the eye's sensitivity, in the scene's
// units), so however deep the eye looks into the fire it never sees more than soot at that temperature: a yellow body,
// orange at the tongues' edges, dull red and dark at the tips where the soot cools; a thin, faint blue zone sits at the roots
// where the gas meets the air before soot forms. The march stops at whatever the scene has drawn in front (the wood, the
// coals, the ground); every texture in the loop is read at an explicit level (derivatives are undefined there), and where
// each pixel starts is a blue-noise offset turned each frame, with more steps when the eye is close.
import * as THREE from 'three/webgpu';
import { Fn, If, Loop, Break, float, int, vec2, vec3, vec4, uvec3, uniform, uniformArray, instanceIndex, textureStore, texture3D, mix, smoothstep, clamp, max, min, abs, pow, exp,
  normalize, dot, length, positionWorld, cameraPosition, cameraNear, cameraFar, cameraViewMatrix, cameraProjectionMatrix, screenUV, screenSize, screenCoordinate,
  viewportDepthTexture, perspectiveDepthToViewZ, fract, sin, time, textureLoad, ivec2, select } from 'three/tsl';

// a tileable 3D noise (rgb: three fBm fields for the warp, a: a finer one for the erosion), made once
function noiseTexture(n = 64) {
  const data = new Uint8Array(n * n * n * 4), g = new Float32Array(n * n * n * 3);
  let s = 7; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  // value noise on lattices of 4, 8, 16, 32 cells, tileable, three channels and a fourth at finer scales
  const lat = c => { const L = new Float32Array(c * c * c); for (let i = 0; i < L.length; i++) L[i] = r(); return L; };
  const sample = (L, c, x, y, z) => {
    const fx = x * c, fy = y * c, fz = z * c, ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz), tx = fx - ix, ty = fy - iy, tz = fz - iz;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty), sz = tz * tz * (3 - 2 * tz);
    const at = (a, b, d) => L[((iz + d) % c) * c * c + ((iy + b) % c) * c + ((ix + a) % c)];
    const l = (a, b, t) => a + (b - a) * t;
    return l(l(l(at(0, 0, 0), at(1, 0, 0), sx), l(at(0, 1, 0), at(1, 1, 0), sx), sy), l(l(at(0, 0, 1), at(1, 0, 1), sx), l(at(0, 1, 1), at(1, 1, 1), sx), sy), sz);
  };
  const oct = [4, 8, 16, 32].map(c => [c, [lat(c), lat(c), lat(c), lat(c)]]);
  for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = i / n, y = j / n, z = k / n, o = ((k * n + j) * n + i) * 4;
    for (let ch = 0; ch < 4; ch++) {
      let v = 0, a = 0.5, w = 0;
      for (let q = ch === 3 ? 1 : 0; q < 4; q++) { v += a * sample(oct[q][1][ch], oct[q][0], x, y, z); w += a; a *= 0.5; }
      data[o + ch] = Math.round(v / w * 255);
    }
  }
  const t = new THREE.Data3DTexture(data, n, n, n);
  t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}

// a tileable blue-noise threshold map (void and cluster, 64 x 64): where each pixel starts its march, so the grain left at
// the flames' thin tips is fine and even, with no clumps; turned each frame along the golden ratio
export function blueNoise(n = 64, sigma = 1.5) {
  const N = n * n, E = new Float32Array(N), on = new Uint8Array(N), rank = new Float32Array(N);
  const R = Math.ceil(sigma * 4), K = [];
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) K.push([dx, dy, Math.exp(-(dx * dx + dy * dy) / (2 * sigma * sigma))]);
  const splat = (i, s) => { const x = i % n, y = (i / n) | 0; for (const [dx, dy, w] of K) E[((y + dy + n) % n) * n + ((x + dx + n) % n)] += s * w; };
  let seed = 3; const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  // start: a tenth of the pixels at random, relaxed until no tightest cluster is also the largest void
  const start = [];
  for (let k = 0; k < N / 10; k++) { let i; do { i = (r() * N) | 0; } while (on[i]); on[i] = 1; splat(i, 1); start.push(i); }
  const tight = () => { let b = -1, v = -1e9; for (let i = 0; i < N; i++) if (on[i] && E[i] > v) { v = E[i]; b = i; } return b; };
  const loose = () => { let b = -1, v = 1e9; for (let i = 0; i < N; i++) if (!on[i] && E[i] < v) { v = E[i]; b = i; } return b; };
  for (let it = 0; it < N; it++) { const a = tight(); on[a] = 0; splat(a, -1); const b = loose(); if (a === b) { on[a] = 1; splat(a, 1); break; } on[b] = 1; splat(b, 1); }
  // ranks: remove the tightest of the start down to none, then add into the largest voids up to all
  const ones = on.reduce((a, v) => a + v, 0), keep = on.slice(), Ek = E.slice();
  for (let k = ones - 1; k >= 0; k--) { const a = tight(); on[a] = 0; splat(a, -1); rank[a] = k; }
  on.set(keep); E.set(Ek);
  for (let k = ones; k < N; k++) { const b = loose(); on[b] = 1; splat(b, 1); rank[b] = k; }
  const data = new Uint8Array(N); for (let i = 0; i < N; i++) data[i] = Math.round((rank[i] + 0.5) / N * 255);
  const t = new THREE.DataTexture(data, n, n, THREE.RedFormat, THREE.UnsignedByteType);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true;
  return t;
}

export function createFlameVolume(renderer, { blackbody, gain, res = [48, 64, 48], size = [1.3, 1.75, 1.3], maxSources = 96, steps = 40, stepsNear = 48 }) {
  const [NX, NY, NZ] = res;
  const field = new THREE.Storage3DTexture(NX, NY, NZ);
  field.type = THREE.HalfFloatType; field.format = THREE.RGBAFormat; field.minFilter = field.magFilter = THREE.LinearFilter;
  field.wrapS = field.wrapT = field.wrapR = THREE.ClampToEdgeWrapping;
  const noise = noiseTexture(64), blue = blueNoise(64);
  // sources: a = one end of its root line (x, y, z) and flame height; b = width, brightness, kind (0 flame, 1 coal flame),
  // spare; c = the root line's other end (a piece's segment: the flame rises from the whole of its top, not a point)
  const srcA = uniformArray(Array.from({ length: maxSources }, () => new THREE.Vector4(0, -1e3, 0, 0)), 'vec4');
  const srcB = uniformArray(Array.from({ length: maxSources }, () => new THREE.Vector4()), 'vec4');
  const srcC = uniformArray(Array.from({ length: maxSources }, () => new THREE.Vector4(0, -1e3, 0, 0)), 'vec4');
  const U = { n: uniform(0, 'int'), origin: uniform(new THREE.Vector3(-0.65, -0.1, -0.65)), size: uniform(new THREE.Vector3(...size)), lean: uniform(new THREE.Vector3(0, 1, 0)), bend: uniform(0) };
  const sz = U.size;   // (the box fits the flames each frame)
  U.frame = uniform(0); U.steps = uniform(steps, 'int'); U.loops = uniform(Math.round(steps * 1.6), 'int');
  // the look's constants (?fk=name:value,... overrides them, for tuning)
  const K0 = { kappa: 6.5, contrast: 3.4, th0: 0.44, th1: 0.58, tEdge: 1100, tCore: 1500, tDrop: 400, blue: 0.4, fs: 2.2, fine: 0.65, low: 0.4, lowS: 0.1, ss: 3.2, sp: 5.0, sheet: 1.5, base: 0.4, coreDim: 0.5, coreT: 170, cd: 0.28, fade: 0.07, stepIn: 0.62, stepOut: 1.6, stepEdge: 0.6, loops: 1.45, ws: 6.5, wa: 0.3, wk: 12, wm: 0.18, absorb: 1, quench: 0.025, wh: 1 };
  for (const kv of (new URLSearchParams(location.search).get('fk') ?? '').split(',').filter(Boolean)) { const [k, v] = kv.split(':'); if (k in K0) K0[k] = +v; }
  const K = Object.fromEntries(Object.entries(K0).map(([k, v]) => [k, float(v)]));
  // ---- the field: how much flame, how hot, how near a root (blue), at each cell
  const build = Fn(() => {
    const id = int(instanceIndex), k = id.div(NX * NY), rem = id.sub(k.mul(NX * NY)), j = rem.div(NX), i = rem.sub(j.mul(NX));
    const p = U.origin.add(vec3(float(i).add(0.5).div(NX), float(j).add(0.5).div(NY), float(k).add(0.5).div(NZ)).mul(sz));
    const keep = float(1).toVar(), heat = float(0).toVar(), blue = float(0).toVar(), wz = float(1e-4).toVar(), sz2 = float(0).toVar();
    Loop(U.n, ({ i: q }) => {
      const a = srcA.element(q), b = srcB.element(q), c = srcC.element(q), H = max(a.w, 0.02), W = b.x;
      // (from the nearest point of its root line)
      const ab = c.xyz.sub(a.xyz), tl = clamp(dot(p.sub(a.xyz), ab).div(max(dot(ab, ab), 1e-6)), 0.0, 1.0);
      const rel = p.sub(a.xyz.add(ab.mul(tl)));
      // its axis leans with the fire's lean, more as it climbs (a tongue bends over in the breeze)
      const up = max(rel.y, 0.0), zh = up.div(H);
      const off = vec3(U.lean.x, 0, U.lean.z).mul(U.bend.mul(zh).mul(zh).mul(H).add(up.mul(0.35)));
      const d = rel.sub(off), perp = length(vec2(d.x, d.z));
      // the flame's outline: at its root as wide as the piece it stands on (b.w, its radius; a coal's flame or the tinder's
      // have none and start narrow), fullest a fifth of the way up, tapering to its tip
      const pr = b.w, hasPiece = pr.greaterThan(0.0);
      const Rroot = hasPiece.select(pr.add(0.012), W.mul(0.15));
      const R = mix(Rroot, W.mul(0.5), smoothstep(0.0, 0.22, zh)).mul(pow(clamp(float(1).sub(zh.mul(0.9)), 0.0, 1.0), 0.6));
      const inR = smoothstep(1.0, 0.3, perp.div(max(R, 1e-3)));
      // (under its root only the sheet that wraps the piece's sides, down to its underside: no flame hangs below the wood)
      const below = hasPiece.select(pr.mul(1.75).add(0.01), float(0.03));
      const along = smoothstep(below.negate(), 0.0, rel.y).mul(float(1).sub(smoothstep(0.8, 1.2, zh)));
      // (a piece's own flame is thin where it leaves the wood, a sheet the sheath draws; it thickens as it climbs and joins
      // the others: the volume is the flame above the wood, fed from each piece)
      const thin = hasPiece.select(smoothstep(-0.02, 0.22, zh).mul(0.75).add(0.25), float(1.0));
      const dq = clamp(inR.mul(along).mul(b.y).mul(thin), 0, 1);
      keep.mulAssign(float(1).sub(dq.mul(0.85)));
      heat.assign(max(heat, dq.mul(float(1).sub(zh.mul(0.55))).mul(float(1).sub(b.z.mul(0.6)))));
      blue.assign(max(blue, dq.mul(smoothstep(0.16, 0.0, zh)).mul(float(1).sub(b.z)).add(dq.mul(b.z))));
      wz.addAssign(dq); sz2.addAssign(dq.mul(clamp(zh, 0, 1.3)));
    });
    textureStore(field, uvec3(i, j, k), vec4(float(1).sub(keep), heat, blue, sz2.div(wz))).toWriteOnly();
  })().compute(NX * NY * NZ);

  // ---- the march
  // (a stretch's mean of smoothstep(a, b, x) with x running straight from x0 to x1: the difference of its integral over the
  // stretch, P(u) = u^3 - u^4 / 2 the integral of 3u^2 - 2u^3; the crease 1 - |2e - 1| to the power k likewise)
  const ssInt = (a, b, x) => { const w = b.sub(a), u = clamp(x.sub(a).div(w), 0, 1); return u.mul(u).mul(u).mul(float(1).sub(u.mul(0.5))).mul(w).add(max(x.sub(b), 0)); };
  const ssAvg = (a, b, x0, x1) => { const d = x1.sub(x0); return select(abs(d).greaterThan(1e-4), ssInt(a, b, x1).sub(ssInt(a, b, x0)).div(d), smoothstep(a, b, x0.add(x1).mul(0.5))); };
  // (x to a whole power by squaring, multiplications only; any other power by pow)
  const ipow = (x, n) => { if (!Number.isInteger(n) || n < 1 || n > 64) return pow(x, float(n)); let r = null, b = x, m = n; while (m > 0) { if (m & 1) r = r ? r.mul(b) : b; m >>= 1; if (m) b = b.mul(b); } return r; };
  const crInt = (e, n) => { const lo = e.lessThanEqual(0.5), z = clamp(select(lo, e.mul(2.0), float(2).sub(e.mul(2.0))), 0, 1), P = ipow(z, n + 1).div(2 * (n + 1)); return select(lo, P, float(1 / (n + 1)).sub(P)); };
  const creaseAvg = (e0, e1, n) => { const d = e1.sub(e0); return select(abs(d).greaterThan(1e-4), crInt(e1, n).sub(crInt(e0, n)).div(d), ipow(float(1).sub(abs(e0.add(e1).sub(1.0))), n)); };
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, transparent: true, depthWrite: false, depthTest: false, fog: false });
  m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.blendSrcAlpha = THREE.OneFactor; m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  m.outputNode = Fn(() => {
    const ro = cameraPosition, rd = normalize(positionWorld.sub(cameraPosition));
    const inv = vec3(1).div(rd), t0s = U.origin.sub(ro).mul(inv), t1s = U.origin.add(sz).sub(ro).mul(inv);
    const tmin = min(t0s, t1s), tmax = max(t0s, t1s);
    const tEnter = max(max(max(tmin.x, tmin.y), tmin.z), 0.0), tExit = min(min(tmax.x, tmax.y), tmax.z);
    // what the scene has drawn in front: the march stops there (one depth copy, read at this pixel; the page's depth buffer
    // may be reversed and 32-bit float)
    const depthNode = viewportDepthTexture(screenUV);
    if (renderer.reversedDepthBuffer || renderer.backend?.parameters?.reversedDepthBuffer) depthNode.value.type = THREE.FloatType;
    const dz = depthNode.x, vz = perspectiveDepthToViewZ(dz, cameraNear, cameraFar);
    const fwd = normalize(vec3(cameraViewMatrix[0].z, cameraViewMatrix[1].z, cameraViewMatrix[2].z)).negate();
    const noDepth = new URLSearchParams(location.search).get('firedebug') === 'nodepth';
    const tEnd = noDepth ? tExit : min(tExit, vz.negate().div(max(dot(rd, fwd), 1e-4)));
    const col = vec3(0).toVar(), trans = float(1).toVar();
    const onWood = tEnd.lessThan(tExit.sub(1e-4));   // (the ray ends on something the scene drew, not out of the box)
    If(tEnd.greaterThan(tEnter), () => {
      // the step: short inside the flames, long through the empty air round them (more steps when the eye is close)
      const dt0 = tEnd.sub(tEnter).div(float(U.steps)).max(0.012);
      const dtIn = dt0.mul(K.stepIn), dtOut = dt0.mul(K.stepOut);
      // where along its first step each pixel starts: a blue-noise offset, turned each frame by the golden ratio (a
      // low-discrepancy pattern: no clumps of light or dark grain, and successive frames fill in each other's gaps)
      const bn = textureLoad(blue, ivec2(int(screenCoordinate.x).mod(64), int(screenCoordinate.y).mod(64))).r;
      const jit = fract(bn.add(U.frame.mul(0.6180339887)));
      // (every sample stands for the stretch of ray since the one before it, dl: the first from where the ray enters, the
      // last ends exactly where the ray does, so every pixel integrates the whole of its path, wherever its samples fall)
      const t = tEnter.add(dtOut.mul(jit).max(1e-4)).toVar(), dl = dtOut.mul(jit).max(1e-4).toVar();
      // (the last sample's phi and licks, for integrating each stretch exactly where a flame's edge falls inside it; whether
      // there was one; fine stepping until this t after stepping back into a flame met on a long step)
      const phiP = float(0).toVar(), eP = float(0.5).toVar(), have = float(0).toVar(), fineTo = float(-1).toVar(), coarse = float(1).toVar(), wqP = float(0.5).toVar(), haveW = float(0).toVar(), edgeW = float(0).toVar(), wnV = vec3(0).toVar(), wasBack = float(0).toVar();
      Loop(U.loops, ({ i }) => {
        If(trans.lessThan(0.025), () => { Break(); });
        const back0 = wasBack.greaterThan(0.5).or(i.equal(0));
        const last = t.greaterThanEqual(tEnd).toVar();
        If(last, () => { dl.subAssign(t.sub(tEnd)); t.assign(tEnd); });
        const p = ro.add(rd.mul(t)), q = p.sub(U.origin).div(sz);
        // the gas rising through the noise: a warp that rises and speeds up with height, larger higher up
        const hb = clamp(q.y, 0, 1);
        // (the warp's noise is slow, tens of centimetres across: read every other step, held between)
        If(K0.wh ? int(i).bitAnd(1).equal(0).or(back0) : float(1).greaterThan(0), () => { wnV.assign(texture3D(noise, p.mul(vec3(1.1, 0.55, 1.1)).add(vec3(0, time.mul(-0.9), 0)), float(0)).rgb.sub(0.5)); });
        const wn = wnV;
        // (the flame thins to nothing toward the box's faces, so a flame is never cut flat where the box ends; and the warp
        // dies away toward them, so it never carries flame from inside out to a face, where it would be cut)
        const qb = min(q, vec3(1).sub(q)), qm = min(min(qb.x, qb.y), qb.z);
        const warp = wn.mul(vec3(0.16, 0.1, 0.16)).mul(hb.mul(1.6).add(0.25)).mul(smoothstep(0.0, 0.22, qm));
        const s = texture3D(field, q.add(warp.div(sz)), float(0));
        const f = s.x.mul(smoothstep(0.0, K.fade, qm));
        const inFlame = f.greaterThan(0.004).toVar();
        // (a long step that lands in a flame steps back and comes in again finely, so no flame's edge is stepped over)
        const back = inFlame.and(coarse.greaterThan(0.5)).and(dl.greaterThan(dtIn.mul(1.05))).and(last.not()).and(i.greaterThan(0)).toVar();
        If(back, () => { fineTo.assign(t); t.subAssign(dl.sub(dtIn)); coarse.assign(0); have.assign(0); haveW.assign(0); });
        If(inFlame.and(back.not()), () => {
          // h: how far up its own flame this is (0 the root, 1 the tip); the flame is continuous low down and breaks into
          // separate tongues higher up, where the eddies tear it
          const h = s.w;
          // the licks: finer noise rising faster (the gas speeds up as it climbs), its contrast stretched so it decides
          // between flame and gap
          const e = texture3D(noise, p.mul(vec3(K.fs, K.fs.mul(0.42), K.fs)).add(wn.mul(0.35)).add(vec3(0.3, time.mul(-2.2), 0.7)), float(0)).w;
          const m = clamp(e.mul(K.fine).add(wn.y.add(0.5).mul(float(1).sub(K.fine))).sub(0.5).mul(K.contrast).add(0.5), 0, 1);
          // (where the field runs out, toward the box's faces and past the flames' reach, the licks die with it: the flame
          // fades out there of itself, and is never cut off where the march stops looking)
          const sf = smoothstep(0.004, 0.07, f);
          const phi0 = f.mul(float(1).sub(h.mul(0.35))).add(m.sub(0.5).mul(h.mul(0.9).add(0.55)).mul(sf)).sub(h.mul(h).mul(0.25)).sub(float(1).sub(sf).mul(0.3));
          // fine wisps: at a tongue's edge and toward the tips the gas tears into thin strands, drawn out upward and carried
          // with the flow (a finer noise, ridged so it makes strands rather than blobs; fetched only there)
          // (thin shells round the noise's middle, the ridge to a high power; integrated over each stretch like the creases,
          // so a strand between two samples is not hit or missed; less its mean, so the edge as a whole neither grows nor
          // shrinks: the strands reach out where the gaps between them draw in)
          const wisp = float(0).toVar();
          edgeW.assign(smoothstep(K.th0.sub(0.22), K.th0, phi0).mul(smoothstep(K.th1.add(0.2), K.th1, phi0)).max(smoothstep(0.55, 0.85, h).mul(smoothstep(K.th0.sub(0.3), K.th0, phi0))));
          const edge = edgeW;
          If(edge.greaterThan(0.02), () => {
            const wq = texture3D(noise, p.mul(vec3(K.ws, K.ws.mul(0.37), K.ws)).add(wn.mul(0.6)).add(vec3(0.71, time.mul(-3.4), 0.29)), float(0)).w;
            const ridge = select(haveW.greaterThan(0.5), creaseAvg(wqP, wq, K0.wk), ipow(float(1).sub(abs(wq.mul(2.0).sub(1.0))), K0.wk));
            wisp.assign(ridge.sub(K.wm).mul(K.wa).mul(edge));
            wqP.assign(wq); haveW.assign(1);
          }).Else(() => { haveW.assign(0); });
          const phi = phi0.add(wisp);
          // (each stretch's share of flame, integrated over it with phi running straight between its ends: a thin edge that
          // falls between two samples counts as much as it covers, so the edges do not flicker between hit and missed)
          const rho = select(have.greaterThan(0.5), ssAvg(K.th0, K.th1, phiP, phi), smoothstep(K.th0, K.th1, phi));
          // the sheets and folds: where the gas turns over on itself the flame is a thin bright crease (a ridged noise carried
          // up with the flow, drawn out upward); deep inside a thick tongue, past the band where fuel meets air, the gas is
          // fuel-rich, cooler and dimmer: the darker cores between and within the tongues
          // (from the licks' own noise: where it crosses its middle the gas folds over; no extra fetch per step; integrated
          // over the stretch as the edges are)
          const sheet = select(have.greaterThan(0.5), creaseAvg(eP, e, K0.sp), ipow(float(1).sub(abs(e.mul(2.0).sub(1.0))), K0.sp));
          const inner = select(have.greaterThan(0.5), ssAvg(K.th1, K.th1.add(K.cd), phiP, phi), smoothstep(K.th1, K.th1.add(K.cd), phi));
          const dens = rho.mul(K.base.add(K.sheet.mul(sheet))).mul(float(1).sub(inner.mul(K.coreDim)));
          // temperature: the soot is hottest in the thick of a tongue low in the flame and along its creases; cooler at a
          // tongue's edge, in its fuel-rich core and toward the tips, where it stops glowing and shows dark against the flame
          // behind (the soot edges)
          const core = clamp(rho.mul(0.55).add(s.y.mul(0.35)).add(m.sub(0.5).mul(0.6)), 0, 1);
          const T = mix(K.tEdge, K.tCore, core).sub(h.mul(h).mul(K.tDrop)).sub(inner.mul(K.coreT)).add(sheet.mul(70.0));
          // the soot: none at the roots (the blue zone, where the gas meets the air before soot forms), most mid-flame
          const soot = smoothstep(0.05, 0.4, float(1).sub(s.z)).mul(smoothstep(0.0, K.low, h).mul(float(1).sub(K.lowS)).add(K.lowS));
          // emission and absorption by Kirchhoff's law: a layer of optical depth k dl shows (1 - e^-k dl) of the blackbody
          // radiance at its temperature, and dims what is behind it by e^-k dl; so the flame can never look brighter than
          // soot at its temperature, however deep the eye looks into it
          // (next to a burning surface the gas is fuel and has not met the air yet: the dark zone a centimetre or two deep, so
          // the wood and its glowing cracks show through the flame in front of them and a piece seen through the fire reads
          // as wood, not as a flat shape cut out of the flame; and the flame fades within a few centimetres of the eye, so an
          // eye inside the fire sees what is round it)
          const clearW = select(onWood, smoothstep(0.0, K.quench, tEnd.sub(t)), float(1)).mul(smoothstep(0.03, 0.18, t));
          const dtau = dens.mul(soot).mul(K.kappa).mul(dl).mul(clearW);
          const em = float(1).sub(exp(dtau.negate()));
          const Lb = vec3(0.12, 0.22, 1.0).mul(350.0 * 3.2e-5).mul(smoothstep(0.35, 0.8, s.z)).mul(rho).mul(K.blue).mul(clearW);   // (the blue zone: CH's light, faint, only at the roots)
          col.addAssign(trans.mul(blackbody.emitFlame(T).mul(em).add(Lb.mul(dl))));
          trans.mulAssign(exp(dtau.negate().mul(K.absorb)));
          phiP.assign(phi); eP.assign(e); have.assign(1);
        });
        If(inFlame.not(), () => { have.assign(0); haveW.assign(0); edgeW.assign(0); });
        If(last, () => { Break(); });
        // the next step: fine in the flames (and until past where a long step met one), long in the empty air; never so
        // short that the loop runs out before the ray's end
        // (after stepping back, the next sample is where it stepped back to)
        const fine = inFlame.or(t.lessThan(fineTo));
        const need = tEnd.sub(t).div(max(float(U.loops).sub(float(i)).sub(2.0), 1.0));
        // (and finer still across a flame's edge, where its strands and thin tongues are)
        // (and coarser again where what is in front already hides most of what lies behind: its grain would not show)
        const step = select(back, float(0), max(select(fine, dtIn.mul(mix(float(1), K.stepEdge, edgeW)).mul(mix(float(1.9), float(1), smoothstep(0.06, 0.35, trans))), dtOut), need)).toVar();
        coarse.assign(select(fine.or(back), float(0), float(1)));
        t.addAssign(step); dl.assign(select(back, dtIn, step)); wasBack.assign(select(back, float(1), float(0)));
      });
    });
    if (new URLSearchParams(location.search).get('firedebug') === 'depth') return vec4(vec3(clamp(vz.negate().div(3.0), 0, 1), clamp(tEnter.div(3.0), 0, 1), 0), 1);
    return vec4(col.mul(gain), float(1).sub(trans));
  })();
  const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0.5, 0.5), m);
  box.frustumCulled = false; box.renderOrder = 20;
  return {
    mesh: box, U, noise,
    // sources: [{ x, y, z, H, W, I, kind, x1?, y1?, z1?, r? }] (the root a point, or the line to x1, y1, z1 along the top of
    // a piece of radius r); lean: [x, y, z];
    // centre: the fire's middle on the ground
    update(sources, lean, bend, centre, camera) {
      const n = Math.min(sources.length, maxSources);
      for (let k = 0; k < maxSources; k++) {
        const s = sources[k];
        if (k < n) { srcA.array[k].set(s.x, s.y, s.z, s.H); srcB.array[k].set(s.W, s.I, s.kind, s.r ?? 0); srcC.array[k].set(s.x1 ?? s.x, s.y1 ?? s.y, s.z1 ?? s.z, 0); }
        else { srcA.array[k].set(0, -1e3, 0, 0); srcC.array[k].set(0, -1e3, 0, 0); }
      }
      U.frame.value = (U.frame.value + 1) % 4096;
      if (camera) { const c = camera.position, o = U.origin.value, z = U.size.value; const dx = Math.max(o.x - c.x, 0, c.x - o.x - z.x), dy = Math.max(o.y - c.y, 0, c.y - o.y - z.y), dz = Math.max(o.z - c.z, 0, c.z - o.z - z.z); U.steps.value = Math.round(steps + (stepsNear - steps) * Math.min(1, Math.max(0, 1.4 - Math.hypot(dx, dy, dz)) / 1.2)); U.loops.value = Math.round(U.steps.value * K0.loops); }
      U.n.value = n; U.lean.value.set(lean[0], lean[1], lean[2]); U.bend.value = bend;
      // the box round the flames: the sources' reach, leaning with the breeze, a margin for the licks
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let k = 0; k < n; k++) {
        const q = sources[k], r = q.W * 0.6 + 0.09, dx = lean[0] * (0.35 + bend) * q.H * 1.1, dz = lean[2] * (0.35 + bend) * q.H * 1.1;
        for (const [x, y, z] of [[q.x, q.y, q.z], [q.x1 ?? q.x, q.y1 ?? q.y, q.z1 ?? q.z]]) {
          x0 = Math.min(x0, x - r, x + dx - r); x1 = Math.max(x1, x + r, x + dx + r); z0 = Math.min(z0, z - r, z + dz - r); z1 = Math.max(z1, z + r, z + dz + r);
          y0 = Math.min(y0, y - 0.06 - (q.r ?? 0) * 1.75); y1 = Math.max(y1, y + q.H * 1.35 + 0.1);
        }
      }
      if (n) {
        U.origin.value.set(x0, y0, z0); U.size.value.set(Math.min(2.2, x1 - x0), Math.min(2.8, y1 - y0), Math.min(2.2, z1 - z0));
        box.position.copy(U.origin.value); box.scale.copy(U.size.value);
      }
      box.visible = n > 0 && new URLSearchParams(location.search).get('firedebug') !== 'novol';
      if (n > 0) renderer.compute(build);
    },
  };
}
