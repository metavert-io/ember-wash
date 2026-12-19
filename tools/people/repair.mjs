// The campers' motion mended where it pops (tools/people/pops.mjs measures it), after the performer has run and before the
// clip is packed: tools/people/bake-motion.mjs runs it on every frame it recorded, so the page plays what it gives, and
// measures its checks on what it gives. Nothing is retimed: every frame keeps its time, every action, pick, place,
// hand-over, sit and stand its own.
// Each place the measure finds (a frame whose velocity changes faster than a person's part does, or whose step is far
// from its neighbours'), in turn:
//   the body's curves low-passed through a window round it: each bone's rotation and the pelvis's place averaged under a
//   Gaussian of SIGMAS[i] frames, the low-pass eased in and out over the window's ends; the hands' own ways low-passed the
//   same and the arms solved back onto them (the elbow toward where the low-passed arm has it, the hand turned as its
//   low-passed way turns it); every joint inside its limits. The upper body's alone first (the spine, the head and the
//   arms; the pelvis and the legs as they were), then the whole body's: the pelvis no higher than the legs reach the feet
//   where they were, and each leg put back onto its foot exactly (the knee bent about its own hinge, the thigh swung about
//   the hip, the foot turned as it was: a planted foot stays planted, a rolling foot's contact holds).
//   Frames the world fixes are not moved, nor the hands in them: a thing taken or let go (an attachment's start and end, a
//   toss let go), a hand-over to the dog, held over PIN frames either side and eased into.
//   Kept only if it leaves the window and the frames round it less over in all and no worse a worst frame, every foot
//   where it was (within FOOT_HOLD), a hand at a fixed frame where it was (HAND_HOLD, HAND_TURN), no hand moved past MISS
//   from where it is meant to be where it was within it, and the body no further into itself (each pair of its parts over
//   its limit no more often and no deeper than it was, at every frame and halfway between); otherwise the next, wider
//   low-pass is tried.
//   repairPops({ rig, frames: { Q, R }, t0, fps, att, gives, actions, fuel, ignition, roasting, lengthOf, roastFork,
//     selfOver, handErr, t1 }) -> { stats, moved }
//     frames: Q[k] the bones' local quaternions (Float32Array 4 x bones, as three.js bones hold them), R[k] the root's
//     position, at t0 + k / fps (changed in place); selfOver(world) -> Map('a|b' -> { n, max }) of the body's pairs over
//     their limits; handErr: { L, R } Float32Array per frame, how far each hand is from where it is meant to be (m, NaN
//     where it is free); moved: Float32Array per frame, how far either hand was moved (m)
import { worldFromLocal } from 'daedala/character/collide';
import { solveLimb } from 'daedala/character/ik';
import { limitJoint, limitExcess, jointAngles } from 'daedala/character/rig';
import { qmul, qconj, qnorm, qslerp, qangle, qaxis as qaxisOf, qbetween as qbetweenOf, add, sub, scale, dot, dist, lerp, normalize, smoother } from 'daedala/character/math';
import { popsOf } from './pops.mjs';

// the low-passes tried at a place, widest last (sigma in frames at 30 fps); the window: the place, PAD s each side, and
// three sigmas more; a fixed frame held PIN frames either side
export const SIGMAS = [1.2, 2, 3.2, 5, 8, 12], PAD = 0.1, PIN = 2, GAP = 0.1;
// (a foot put back no further than this from where it was, m; its turn ten times it in radians)
export const FOOT_HOLD = 0.0005;
// (a hand at a fixed frame (a thing taken or let go there) put back no further than this, m, and turned no further than
// this, rad)
export const HAND_HOLD = 0.001, HAND_TURN = 0.02;
// (a hand meant to be somewhere is moved no further than MISS from it, m, where it was within it)
export const MISS = 0.05;
// the passes over the whole evening
export const PASSES = 3;

export function repairPops({ rig, frames, t0, fps, att = [], gives = [], actions, fuel, ignition, roasting, lengthOf, roastFork, selfOver = null, handErr = null, t1 = null }) {
  const n = frames.Q.length, B = rig.count, S = rig.roles.sides;
  const T = k => t0 + k / fps, K = t => (t - t0) * fps;
  const stats = { places: 0, mended: 0, left: [], passes: [] };
  const moved = new Float32Array(n);
  // ---- the frames the world fixes
  const pinned = new Uint8Array(n);
  const pin = t => { if (!Number.isFinite(t)) return; const k = Math.round(K(t)); for (let j = k - PIN; j <= k + PIN; j++) if (j >= 0 && j < n) pinned[j] = 1; };
  for (const a of att) { if (!a.hand) continue; pin(a.t0); pin(a.t1); if (a.glide) pin(a.glide.t0); }
  for (const g of gives) { pin(g.t0); pin(g.t1); }
  pinned[0] = 1; pinned[n - 1] = 1;
  // ---- the measure, on the frames as they stand (the page's blend between frames: nlerp, the root lerped)
  const sampleOf = (Q, R) => (t, q, r) => {
    const f = Math.max(0, Math.min(n - 1, K(t))), i = Math.min(n - 2, Math.floor(f)), u = f - i, a = Q[i], b = Q[i + 1];
    for (let j = 0; j < B * 4; j += 4) {
      let bx = b[j], by = b[j + 1], bz = b[j + 2], bw = b[j + 3];
      if (a[j] * bx + a[j + 1] * by + a[j + 2] * bz + a[j + 3] * bw < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; }
      const x = a[j] + (bx - a[j]) * u, y = a[j + 1] + (by - a[j + 1]) * u, z = a[j + 2] + (bz - a[j + 2]) * u, w = a[j + 3] + (bw - a[j + 3]) * u, l = 1 / (Math.hypot(x, y, z, w) || 1);
      q[j] = x * l; q[j + 1] = y * l; q[j + 2] = z * l; q[j + 3] = w * l;
    }
    for (let c = 0; c < 3; c++) r[c] = R[i][c] + (R[i + 1][c] - R[i][c]) * u;
  };
  const measure = (Q, R, ta, tb, gap = 0.25) => popsOf({ gap, rig, sample: sampleOf(Q, R), attachments: att, actions, fuel, ignition, roasting, lengthOf, roastFork, t0: Math.max(t0, ta), t1: Math.min(t1 ?? T(n - 1), tb), list: true });
  // ---- a frame's local quaternions as a pose the solvers take, and back
  const poseOf = (q, r) => ({ root: { pos: [r[0], r[1], r[2]], rot: qnorm(qmul([q[0], q[1], q[2], q[3]], qconj(rig.bones[0].restRot))) }, d: rig.bones.map((b, i) => (i === 0 ? [0, 0, 0, 1] : qnorm(qmul(qconj(b.restLocalRot), [q[i * 4], q[i * 4 + 1], q[i * 4 + 2], q[i * 4 + 3]])))) });
  const setBones = (q, pose, bones) => { for (const b of bones) q.set(qnorm(qmul(rig.bones[b].restLocalRot, pose.d[b])), b * 4); };
  const inLimits = q => { for (let i = 1; i < B; i++) { const L = rig.bones[i].restLocalRot, d = qmul(qconj(L), [q[i * 4], q[i * 4 + 1], q[i * 4 + 2], q[i * 4 + 3]]); if (limitExcess(rig, i, d) > 0) q.set(qnorm(qmul(L, limitJoint(rig, i, d))), i * 4); } return q; };
  const below = i => { const out = [i]; for (let k = i + 1; k < B; k++) if (out.includes(rig.bones[k].parent)) out.push(k); return out; };
  const armBones = { L: below(S.L.upperarm), R: below(S.R.upperarm) }, legBones = { L: below(S.L.thigh), R: below(S.R.thigh) };
  const handBone = { L: S.L.hand, R: S.R.hand };
  // (the upper body: the spine and all it carries, the head and the arms; the pelvis, the hips and the legs not)
  const upperSet = new Set(below(rig.roles.spine[0]));
  // ---- the body into itself over frames k0..k1 and halfway between them
  const blendQ = (a, b, u) => { const q = new Float32Array(B * 4); for (let j = 0; j < B * 4; j += 4) { const s = a[j] * b[j] + a[j + 1] * b[j + 1] + a[j + 2] * b[j + 2] + a[j + 3] * b[j + 3] < 0 ? -1 : 1; let l = 0; for (let c = 0; c < 4; c++) { q[j + c] = a[j + c] + (s * b[j + c] - a[j + c]) * u; l += q[j + c] ** 2; } l = 1 / Math.sqrt(l || 1); for (let c = 0; c < 4; c++) q[j + c] *= l; } return q; };
  // (the frames as they stand are measured once and kept until they change)
  const selfCache = new Map();
  const bodyOver = (Q, R, k0, k1, cached = false) => {
    const c = new Map(); if (!selfOver) return c;
    const addTo = o => { for (const [k, v] of o) { const e = c.get(k); if (!e) c.set(k, { n: v.n, max: v.max }); else { e.n += v.n; e.max = Math.max(e.max, v.max); } } };
    const at = (key, f) => { if (!cached) return f(); let v = selfCache.get(key); if (!v) selfCache.set(key, v = f()); return v; };
    for (let k = k0; k <= k1; k++) { addTo(at(k, () => selfOver(worldFromLocal(rig, Q[k], R[k])))); if (k < k1) addTo(at(k + 0.5, () => selfOver(worldFromLocal(rig, blendQ(Q[k], Q[k + 1], 0.5), lerp(R[k], R[k + 1], 0.5))))); }
    return c;
  };
  // (no pair of the body's parts over its limit more often than it was, nor deeper)
  const noWorse = (a, b) => { for (const [k, v] of a) { const w = b.get(k) ?? { n: 0, max: 0 }; if (v.n > w.n || v.max > w.max + 1e-4) return false; } return true; };
  // ---- the low-pass over frames wa..wb (each frame's weight eased in from the window's ends over `ramp` frames, and from
  // the fixed frames)
  // (the body's weight eases in from the window's ends; the hands' also from the fixed frames, where they stay exactly
  // where they were: a thing taken or let go is taken or let go where the performer had it)
  const weightAt = (k, wa, wb, ramp) => (k <= 0 || k >= n - 1 ? 0 : smoother(Math.min(1, (k - wa) / ramp, (wb - k) / ramp)));
  const handWeightAt = (k, wa, wb, ramp) => {
    let w = weightAt(k, wa, wb, ramp);
    for (let j = Math.max(0, k - ramp); j <= Math.min(n - 1, k + ramp) && w > 0; j++) if (pinned[j]) w = Math.min(w, smoother(Math.abs(k - j) / ramp));
    return pinned[k] ? 0 : w;
  };

  const lowPass = (Q, R, wa, wb, sigma, mode = 'whole') => {
    const upper = mode === 'upper';
    const rad = Math.ceil(2.5 * sigma), ramp = Math.max(2, Math.ceil(2 * sigma));
    const g = Array.from({ length: 2 * rad + 1 }, (_, i) => Math.exp(-0.5 * ((i - rad) / sigma) ** 2));
    const at = k => Math.min(n - 1, Math.max(0, k));
    const W = k => worldFromLocal(rig, Q[k], R[k]);
    // (the hands' ways as they were, round the window)
    const worlds = new Map(); const wOf = k => { k = at(k); let w = worlds.get(k); if (!w) worlds.set(k, w = W(k)); return w; };
    const outQ = [], outR = [];
    for (let k = wa; k <= wb; k++) {
      const beta = weightAt(k, wa, wb, ramp), c = Q[k];
      if (beta <= 0) { outQ.push(c); outR.push(R[k]); continue; }
      const q = Float32Array.from(c);
      for (let j = 0; j < B * 4; j += 4) {
        if (upper && !upperSet.has(j >> 2)) continue;
        let x = 0, y = 0, z = 0, ww = 0;
        for (let i = -rad; i <= rad; i++) { const o = Q[at(k + i)], sg = o[j] * c[j] + o[j + 1] * c[j + 1] + o[j + 2] * c[j + 2] + o[j + 3] * c[j + 3] < 0 ? -g[i + rad] : g[i + rad]; x += o[j] * sg; y += o[j + 1] * sg; z += o[j + 2] * sg; ww += o[j + 3] * sg; }
        const l = Math.hypot(x, y, z, ww) || 1; x /= l; y /= l; z /= l; ww /= l;
        const a = c[j] + (x - c[j]) * beta, bb = c[j + 1] + (y - c[j + 1]) * beta, cc = c[j + 2] + (z - c[j + 2]) * beta, dd = c[j + 3] + (ww - c[j + 3]) * beta, l2 = Math.hypot(a, bb, cc, dd) || 1;
        q[j] = a / l2; q[j + 1] = bb / l2; q[j + 2] = cc / l2; q[j + 3] = dd / l2;
      }
      const r = [0, 0, 0]; let gs = 0;
      for (let i = -rad; i <= rad; i++) { const o = R[at(k + i)]; for (let cc = 0; cc < 3; cc++) r[cc] += o[cc] * g[i + rad]; gs += g[i + rad]; }
      const rk = upper ? R[k] : Float32Array.from([0, 1, 2].map(cc => R[k][cc] + (r[cc] / gs - R[k][cc]) * beta));
      // the hands onto their own ways, low-passed; the legs onto the feet where they were
      const w0 = wOf(k);
      if (!upper) rootReach(q, rk, w0);
      const pose = poseOf(q, rk), wq = worldFromLocal(rig, q, rk);
      for (const h of ['L', 'R']) {
        const hb = handBone[h]; let p = [0, 0, 0], ps = 0, rq = null;
        for (let i = -rad; i <= rad; i++) { const o = wOf(k + i); p = add(p, scale(o.pos[hb], g[i + rad])); ps += g[i + rad]; }
        p = scale(p, 1 / ps);
        { let x = 0, y = 0, z = 0, ww = 0; const c0 = w0.rot[hb]; for (let i = -rad; i <= rad; i++) { const o = wOf(k + i).rot[hb], sg = dot4(o, c0) < 0 ? -g[i + rad] : g[i + rad]; x += o[0] * sg; y += o[1] * sg; z += o[2] * sg; ww += o[3] * sg; } rq = qnorm([x, y, z, ww]); }
        const bh = handWeightAt(k, wa, wb, ramp), pos = lerp(w0.pos[hb], p, bh), rot = qslerp(w0.rot[hb], rq, bh);
        const sh = wq.pos[S[h].upperarm], el = wq.pos[S[h].forearm], ax = normalize(sub(pos, sh)), e = sub(el, sh);
        solveLimb(rig, pose, h, 'arm', { pos, rot, pole: normalize(sub(e, scale(ax, dot(e, ax)))) });
        setBones(q, pose, armBones[h]);
      }
      if (!upper) for (const h of ['L', 'R']) legOnto(q, rk, h, Q[k], w0);
      if (process.env.REPAIR_DEBUG2) { const wa_ = worldFromLocal(rig, q, rk); const before = ['L', 'R'].map(h => dist(wa_.pos[S[h].foot], w0.pos[S[h].foot]).toFixed(5) + '/' + qangle(wa_.rot[S[h].foot], w0.rot[S[h].foot]).toFixed(4)); const qc = Float32Array.from(q); inLimits(qc); const ch = []; for (let i = 1; i < B; i++) { let d = 0; for (let c = 0; c < 4; c++) d += Math.abs(qc[i * 4 + c] - q[i * 4 + c]); if (d > 1e-4) ch.push(rig.bones[i].name + ':' + d.toFixed(3)); } const wb_ = worldFromLocal(rig, qc, rk); console.log('    lp', T(k).toFixed(3), 'beta', beta.toFixed(2), 'feet', before.join(' '), 'after limits', ['L', 'R'].map(h => dist(wb_.pos[S[h].foot], w0.pos[S[h].foot]).toFixed(5)).join(' '), ch.join(' ')); }
      outQ.push(inLimits(q)); outR.push(rk);
    }
    return { Q: outQ, R: outR };
  };
  // a leg put back onto its foot as it was: from the leg as it was (its own bones' turns), the knee opened or closed in its
  // own plane to the hip's new distance from the ankle, the thigh swung about the hip onto it, the foot turned in the world
  // exactly as it was (its toes and its rolling contact with it)
  const setWorld = (q, w, i, R) => { const par = rig.bones[i].parent; q.set(qnorm(qmul(qconj(w.rot[par]), R)), i * 4); };
  function legOnto(q, rk, h, q0, w0) {
    const L = S[h], F = L.foot, kn = L.shin, Rl = rig.bones[kn].restLocalRot;
    for (const b of legBones[h]) for (let c = 0; c < 4; c++) q[b * 4 + c] = q0[b * 4 + c];
    const tgt = w0.pos[F];
    // (the knee bent about its own hinge (the joint's flexion axis), by bisection, until the hip is as far from the ankle as
    // from where the foot goes; within the knee's flexion)
    const k0 = [q[kn * 4], q[kn * 4 + 1], q[kn * 4 + 2], q[kn * 4 + 3]], d0 = qmul(qconj(Rl), k0);
    const lim = rig.joint[kn]?.lim?.flex, f0 = jointAngles(rig, kn, d0).flex;
    const flexAt = D => { if (!lim) return 0; const f = jointAngles(rig, kn, qmul(qaxisOf([1, 0, 0], D), d0)).flex; return Math.max(0, lim[0] * Math.PI / 180 - f, f - lim[1] * Math.PI / 180) - Math.max(0, lim[0] * Math.PI / 180 - f0, f0 - lim[1] * Math.PI / 180); };
    const setFlex = D => q.set(qnorm(qmul(Rl, qmul(qaxisOf([1, 0, 0], D), d0))), kn * 4);
    const reachAt = D => { setFlex(D); const w = worldFromLocal(rig, q, rk); return dist(w.pos[L.thigh], w.pos[F]); };
    const want = dist(worldFromLocal(rig, q, rk).pos[L.thigh], tgt);
    let lo = -0.6, hi = 0.6;
    while (flexAt(lo) > 1e-9 && lo < 0) lo += 0.01;
    while (flexAt(hi) > 1e-9 && hi > 0) hi -= 0.01;
    const rlo = reachAt(lo), rhi = reachAt(hi), inc = rhi > rlo;
    let D = 0;
    if ((want - rlo) * (want - rhi) > 0) D = Math.abs(want - rlo) < Math.abs(want - rhi) ? lo : hi;
    else { let a = lo, b = hi; for (let it = 0; it < 30; it++) { const m = (a + b) / 2, r = reachAt(m); if ((r < want) === inc) a = m; else b = m; } D = (a + b) / 2; }
    setFlex(D);
    let w = worldFromLocal(rig, q, rk);
    const hip = w.pos[L.thigh], sw = qbetweenOf(normalize(sub(w.pos[F], hip)), normalize(sub(tgt, hip)));
    setWorld(q, w, L.thigh, qnorm(qmul(sw, w.rot[L.thigh]))); w = worldFromLocal(rig, q, rk);
    setWorld(q, w, F, w0.rot[F]);
  }
  // the pelvis no higher than the legs reach the feet where they were: lowered as little as that takes
  function rootReach(q, rk, w0) {
    const w = worldFromLocal(rig, q, rk); let drop = 0;
    for (const h of ['L', 'R']) {
      const L = S[h], hip = w.pos[L.thigh], tgt = w0.pos[L.foot], reach = (legLen[h] ?? 1) - 0.002;
      const hz = Math.hypot(hip[0] - tgt[0], hip[2] - tgt[2]); if (hz >= reach) continue;
      const need = hip[1] - tgt[1] - Math.sqrt(reach * reach - hz * hz); if (need > drop) drop = need;
    }
    if (drop > 0) rk[1] -= drop;
  }
  const legLen = {};
  { const w = worldFromLocal(rig, frames.Q[0], frames.R[0]); for (const h of ['L', 'R']) { const L = S[h]; const a = dist(w.pos[L.thigh], w.pos[L.shin]), b = dist(w.pos[L.shin], w.pos[L.foot]); legLen[h] = Math.sqrt(a * a + b * b + 2 * a * b * Math.cos(4.5 * Math.PI / 180)); } }
  // ---- the places, mended in turn
  const view = (Q, R, wa, cand) => ({ Q: new Proxy(Q, { get: (o, k) => { const i = typeof k === 'string' && /^\d+$/.test(k) ? +k : NaN; return i >= wa && i < wa + cand.Q.length ? cand.Q[i - wa] : o[k]; } }), R: new Proxy(R, { get: (o, k) => { const i = typeof k === 'string' && /^\d+$/.test(k) ? +k : NaN; return i >= wa && i < wa + cand.R.length ? cand.R[i - wa] : o[k]; } }) });
  for (let pass = 0; pass < PASSES; pass++) {
    const all = measure(frames.Q, frames.R, T(0), T(n - 1), GAP);
    stats.passes.push({ over: all.over, places: all.places });
    if (!all.places) break;
    let mendedHere = 0;
    for (const p of all.list) {
      stats.places++;
      const margin = 0.25, ta = p.t0 - margin, tb = p.t1 + margin;
      const before = measure(frames.Q, frames.R, ta, tb);
      if (!before.over) continue;
      let done = false;
      for (const [sigma, mode] of SIGMAS.flatMap(sg => [[sg, 'upper'], [sg, 'whole']])) {
        const extra = Math.ceil(3 * sigma), wa = Math.max(1, Math.floor(K(p.t0 - PAD)) - extra), wb = Math.min(n - 2, Math.ceil(K(p.t1 + PAD)) + extra);
        const cand = lowPass(frames.Q, frames.R, wa, wb, sigma, mode);
        const V = view(frames.Q, frames.R, wa, cand);
        const after = measure(V.Q, V.R, ta, tb);
        const dbg = process.env.REPAIR_DEBUG ? (...a) => console.log('  repair', p.t0.toFixed(2), p.t1.toFixed(2), 'sigma', sigma, mode, ...a) : () => {};
        // (better: less over in all, and no frame further over than the worst was)
        if (!(after.excess < before.excess * 0.95 && after.maxRatio <= before.maxRatio + 1e-6)) { dbg('worse', before.over, before.excess, before.maxRatio, '->', after.over, after.excess, after.maxRatio); continue; }
        // (every foot where it was)
        let feetOK = true, fd = 0, fa = 0;
        for (let k = wa; k <= wb; k++) { const a = worldFromLocal(rig, frames.Q[k], frames.R[k]), b = worldFromLocal(rig, cand.Q[k - wa], cand.R[k - wa]); for (const h of ['L', 'R']) { const F = S[h].foot; fd = Math.max(fd, dist(a.pos[F], b.pos[F])); fa = Math.max(fa, qangle(a.rot[F], b.rot[F])); if (dist(a.pos[F], b.pos[F]) > FOOT_HOLD || qangle(a.rot[F], b.rot[F]) > FOOT_HOLD * 10) feetOK = false; } }
        if (!feetOK) { dbg('feet', fd.toFixed(5), fa.toFixed(5)); continue; }
        // (and at the fixed frames, the hands exactly where they were)
        let handsOK = true;
        for (let k = wa; k <= wb && handsOK; k++) { if (!pinned[k]) continue; const a = worldFromLocal(rig, frames.Q[k], frames.R[k]), b = worldFromLocal(rig, cand.Q[k - wa], cand.R[k - wa]); for (const h of ['L', 'R']) { const hb = handBone[h]; if (dist(a.pos[hb], b.pos[hb]) > HAND_HOLD || qangle(a.rot[hb], b.rot[hb]) > HAND_TURN) handsOK = false; } }
        if (!handsOK) { dbg('hands'); continue; }
        // (and no hand moved from where it was meant to be past MISS where it was within it)
        if (handErr) {
          let missOK = true;
          for (let k = wa; k <= wb && missOK; k++) { const a = worldFromLocal(rig, frames.Q[k], frames.R[k]), b = worldFromLocal(rig, cand.Q[k - wa], cand.R[k - wa]); for (const h of ['L', 'R']) { const e = handErr[h][k]; if (!(e >= 0)) continue; const e1 = e + dist(a.pos[handBone[h]], b.pos[handBone[h]]); if (e1 > MISS && e1 > e + 1e-4) missOK = false; } }
          if (!missOK) { dbg('miss'); continue; }
        }
        if (selfOver && !noWorse(bodyOver(V.Q, V.R, wa, wb), bodyOver(frames.Q, frames.R, wa, wb, true))) { dbg('self'); continue; }
        dbg('ok', before.over, before.maxRatio, '->', after.over, after.maxRatio);
        for (let k = wa; k <= wb; k++) {
          const a = worldFromLocal(rig, frames.Q[k], frames.R[k]), b = worldFromLocal(rig, cand.Q[k - wa], cand.R[k - wa]);
          moved[k] += Math.max(dist(a.pos[handBone.L], b.pos[handBone.L]), dist(a.pos[handBone.R], b.pos[handBone.R]));
          frames.Q[k] = cand.Q[k - wa]; frames.R[k] = cand.R[k - wa];
          selfCache.delete(k); selfCache.delete(k + 0.5); selfCache.delete(k - 0.5);
        }
        done = true; mendedHere++; stats.mended++;
        break;
      }
      if (!done && pass === PASSES - 1) stats.left.push({ t0: p.t0, t1: p.t1, worst: p.worst });
    }
    if (!mendedHere) break;
  }
  const fin = measure(frames.Q, frames.R, T(0), T(n - 1));
  stats.final = { over: fin.over, places: fin.places, maxRatio: fin.maxRatio, worst: fin.worst };
  return { stats, moved };
}
const dot4 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
