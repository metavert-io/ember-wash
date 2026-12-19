// The dog's head, tail and jaw measured as the page draws them: posed live at every frame (60 a second), with what the
// page gives it to look at (the campers' heads and hands from their baked motion, the forks, the fire, what it hears),
// read from the rig's own forward kinematics. Over the evening at 1x, or over the tour as it plays (each beat at its rate,
// its frames 1/60 s apart in real time: what the viewer sees).
//   const H = headTrack(E, rig, campers, { t0, t1, fps } | { times, rates, wall, beat })   E: web/src/dog/motion.js's
//     createEvening; campers: web/src/dog/campers.js's camperPoints (or null: nothing to look at); times: story times,
//     rates: the story's rate at each (default 1), wall: the real times (default the story's), beat: a stretch's number
//     for each frame (frames of two stretches are a cut apart and never compared)
//   H = { t, wall, rate, beat, yaw, pitch, roll (the muzzle against the body's heading, radians), nose ([x, y, z] world),
//     tail (the tail's tip, world), jaw (radians open), w (the head's world angular velocity from the frame before, per
//     real second), wRel (the same of the head in the chest's frame), look, state (the pose's own), cpu (ms per pose) }
//   const J = headJerks(H, HEAD_LIMITS)   the frames where a part's motion jumps (a pop is a sudden change of velocity,
//     not a fast turn):
//     - the head's angular acceleration (the change of its angular velocity over a frame) over alphaMax, the nose's
//       linear acceleration over accelMax, the tail's tip's over tailAccelMax, the jaw's angular one over jawAlphaMax;
//     - a step against its neighbours': |step - (previous + next) / 2| over max(|(previous + next) / 2|, floor), as
//       rotation vectors for the head, displacements for the nose and the tail's tip, an angle for the jaw, over ratioMax
//       (a snap, a flip, a direction reversed in a frame)
//     J = { frames: [{ k, t, why: ['alpha' | 'ratio' | 'accel' | 'noseRatio' | 'tailAccel' | 'tailRatio' | 'jawAlpha' |
//       'jawRatio'], ... }], places (flagged frames a quarter second apart or less taken together), the peaks of each and
//       their times, byBeat: { beat: places } }
//   tourFrames(camp, actions, gates, { fps, secs }) -> { times, rates, wall, beat, beats } for headTrack: the tour as the
//     page's director plays it (its own beats), each beat's frames 1/fps s apart in real time
//   pageInputs(E, campers, t, rate) -> what the page gives the dog to look at at a frame
//   loadCampers(dataDir) -> the campers' points read from the page's data (Node only)
import { fk } from 'daedala/character/rig';
import { qmul, qconj, qrot } from 'daedala/character/math';

// the rotation vector taking a to b (rad, world axes)
const rotvec = (a, b) => {
  let d = qmul(b, qconj(a));
  if (d[3] < 0) d = d.map(x => -x);
  const s = Math.hypot(d[0], d[1], d[2]); if (s < 1e-12) return [0, 0, 0];
  const ang = 2 * Math.atan2(s, d[3]); return [d[0] / s * ang, d[1] / s * ang, d[2] / s * ang];
};

// the page's inputs at a frame: the attention offered (a function of the time, its points read at the time asked, or at
// the frame's time for code that asks without one), what it hears, and the rate the story plays at
export function pageInputs(E, campers, t, rate = 1) {
  const point = (id, part, tt) => campers?.at(id, part, tt ?? t) ?? null;
  return { attention: tt => E.attentionFor(tt, point), events: E.eventsNear(t, point, rate), rate };
}

export function headTrack(E, rig, campers, { t0, t1, fps = 60, times = null, rates = null, wall = null, beat = null } = {}) {
  const h = rig.index.get('head'), chest = rig.index.get('chest'), L = rig.bones[h].length;
  const tailEnd = ['tail5', 'tail4', 'tail3'].map(n => rig.index.get(n)).find(i => i !== undefined), tailLen = tailEnd !== undefined ? rig.bones[tailEnd].length : 0;
  const T = times ?? Array.from({ length: Math.floor((t1 - t0) * fps) + 1 }, (_, k) => t0 + k / fps), n = T.length;
  const RT = rates ?? new Array(n).fill(1), WT = wall ?? T, BT = beat ?? new Array(n).fill(0);
  const yaw = new Float64Array(n), pitch = new Float64Array(n), roll = new Float64Array(n), jaw = new Float64Array(n), nose = new Array(n), tail = new Array(n), qW = new Array(n), qR = new Array(n);
  const look = new Array(n), state = new Array(n);
  let cpu = 0;
  for (let k = 0; k < n; k++) {
    const t = T[k], c0 = performance.now();
    const r = E.at(t, pageInputs(E, campers, t, RT[k]));
    cpu += performance.now() - c0;
    const W = fk(rig, r.pose), hr = W.rot[h], cr = W.rot[chest];
    const d = qrot(hr, [0, 1, 0]), x = qrot(hr, [1, 0, 0]), f = [Math.sin(r.facing), 0, Math.cos(r.facing)], left = [f[2], 0, -f[0]];
    yaw[k] = Math.atan2(d[0] * left[0] + d[2] * left[2], d[0] * f[0] + d[2] * f[2]);
    pitch[k] = Math.asin(Math.max(-1, Math.min(1, d[1])));
    // (the roll: the head's left axis against the level one across the muzzle)
    const lv = [d[2], 0, -d[0]], ll = Math.hypot(lv[0], lv[2]) || 1;
    roll[k] = Math.atan2(x[1], (x[0] * lv[0] + x[2] * lv[2]) / ll);
    nose[k] = [W.pos[h][0] + d[0] * L, W.pos[h][1] + d[1] * L, W.pos[h][2] + d[2] * L];
    if (tailEnd !== undefined) { const td = qrot(W.rot[tailEnd], [0, 1, 0]); tail[k] = [W.pos[tailEnd][0] + td[0] * tailLen, W.pos[tailEnd][1] + td[1] * tailLen, W.pos[tailEnd][2] + td[2] * tailLen]; } else tail[k] = [0, 0, 0];
    jaw[k] = r.face?.jaw ?? 0;
    qW[k] = hr; qR[k] = qmul(qconj(cr), hr);
    look[k] = r.look ?? null; state[k] = r.state;
  }
  const w = [[0, 0, 0]], wRel = [[0, 0, 0]];
  for (let k = 1; k < n; k++) {
    const dt = WT[k] - WT[k - 1];
    if (BT[k] !== BT[k - 1] || !(dt > 0)) { w.push([0, 0, 0]); wRel.push([0, 0, 0]); continue; }
    w.push(rotvec(qW[k - 1], qW[k]).map(v => v / dt)); wRel.push(rotvec(qR[k - 1], qR[k]).map(v => v / dt));
  }
  return { t: T, wall: WT, rate: RT, beat: BT, yaw, pitch, roll, jaw, nose, tail, w, wRel, look, state, cpu: cpu / n };
}

// the ceilings (see scenes/dog.ts for where they come from): the head's angular acceleration (rad/s^2), the nose's linear
// one (m/s^2), the tail's tip's (m/s^2), the jaw's angular one (rad/s^2); a step against its neighbours' (ratio), each with
// a floor under which a step counts as still (rad and m in a 60th of a second)
export const HEAD_LIMITS = { alphaMax: 160, accelMax: 40, tailAccelMax: 660, jawAlphaMax: 170, ratioMax: 1.5, floor: 0.004, floorNose: 0.001, floorTail: 0.001, floorJaw: 0.002 };

export function headJerks(H, lim = HEAD_LIMITS) {
  const L = { ...HEAD_LIMITS, ...lim }, rel = !!lim.rel, w = rel ? H.wRel : H.w, t = H.t, WT = H.wall ?? t, BT = H.beat, n = t.length, out = [], N = H.nose, TL = H.tail, JW = H.jaw;
  const mag = v => Math.hypot(v[0], v[1], v[2]);
  const pk = { alpha: [0, 0], ratio: [0, 0], accel: [0, 0], noseRatio: [0, 0], tailAccel: [0, 0], tailRatio: [0, 0], jawAlpha: [0, 0], jawRatio: [0, 0] };
  let omegaPeak = 0, speedPeak = 0;
  // (a step against its neighbours': the middle one of three against their mean, over the mean or the floor)
  const against = (sP, s, sN, fl) => { const m = [(sP[0] + sN[0]) / 2, (sP[1] + sN[1]) / 2, (sP[2] + sN[2]) / 2]; return mag([s[0] - m[0], s[1] - m[1], s[2] - m[2]]) / Math.max(mag(m), fl); };
  const same = (a, b) => !BT || BT[a] === BT[b];
  const st = (P, j) => [P[j + 1][0] - P[j][0], P[j + 1][1] - P[j][1], P[j + 1][2] - P[j][2]];
  const acc = (P, k, d0, dt) => { const a = st(P, k - 1), b = st(P, k); return mag([b[0] / dt - a[0] / d0, b[1] / dt - a[1] / d0, b[2] / dt - a[2] / d0]) / dt; };
  for (let k = 1; k < n - 1; k++) {
    if (!same(k - 1, k + 1)) continue;
    const dt = WT[k + 1] - WT[k], d0 = WT[k] - WT[k - 1];
    if (!(dt > 0 && d0 > 0) || Math.abs(dt - d0) > 1e-6) continue;
    const fr = dt * 60, even = k + 2 < n && same(k, k + 2) && Math.abs((WT[k + 2] - WT[k + 1]) - dt) < 1e-6;
    // (w[k]: from frame k-1 to k; w[k+1]: from k to k+1)
    const v = {
      alpha: mag([w[k + 1][0] - w[k][0], w[k + 1][1] - w[k][1], w[k + 1][2] - w[k][2]]) / dt,
      accel: rel ? 0 : acc(N, k, d0, dt), tailAccel: rel ? 0 : acc(TL, k, d0, dt),
      jawAlpha: rel ? 0 : Math.abs((JW[k + 1] - JW[k]) / dt - (JW[k] - JW[k - 1]) / d0) / dt,
      ratio: 0, noseRatio: 0, tailRatio: 0, jawRatio: 0,
    };
    omegaPeak = Math.max(omegaPeak, mag(w[k])); speedPeak = Math.max(speedPeak, mag(st(N, k - 1)) / d0);
    if (even) {
      v.ratio = against(w[k].map(x => x * d0), w[k + 1].map(x => x * dt), w[k + 2].map(x => x * dt), L.floor * fr);
      if (!rel) {
        v.noseRatio = against(st(N, k - 1), st(N, k), st(N, k + 1), L.floorNose * fr);
        v.tailRatio = against(st(TL, k - 1), st(TL, k), st(TL, k + 1), L.floorTail * fr);
        const j0 = JW[k] - JW[k - 1], j1 = JW[k + 1] - JW[k], j2 = JW[k + 2] - JW[k + 1], jm = (j0 + j2) / 2;
        v.jawRatio = Math.abs(j1 - jm) / Math.max(Math.abs(jm), L.floorJaw * fr);
      }
    }
    for (const key in pk) if (v[key] > pk[key][0]) pk[key] = [v[key], t[k]];
    const why = [v.alpha > L.alphaMax && 'alpha', v.ratio > L.ratioMax && 'ratio', v.accel > L.accelMax && 'accel', v.noseRatio > L.ratioMax && 'noseRatio',
      v.tailAccel > L.tailAccelMax && 'tailAccel', v.tailRatio > L.ratioMax && 'tailRatio', v.jawAlpha > L.jawAlphaMax && 'jawAlpha', v.jawRatio > L.ratioMax && 'jawRatio'].filter(Boolean);
    if (why.length) out.push({ k, t: t[k], wall: WT[k], beat: BT?.[k] ?? 0, ...v, why, omega: Math.max(mag(w[k]), mag(w[k + 1])) });
  }
  // a run of flagged frames within a quarter second (real time) of one stretch is one place
  const places = [];
  for (const j of out) {
    const p = places[places.length - 1];
    if (p && p.beat === j.beat && j.wall - p.wall1 < 0.25) { p.wall1 = j.wall; p.t1 = j.t; p.n++; for (const key in pk) p[key] = Math.max(p[key], j[key]); p.why = [...new Set([...p.why, ...j.why])]; }
    else places.push({ ...j, t0: j.t, t1: j.t, wall1: j.wall, n: 1 });
  }
  const byBeat = {}; for (const p of places) byBeat[p.beat] = (byBeat[p.beat] ?? 0) + 1;
  const peak = Object.fromEntries(Object.entries(pk).flatMap(([key, [v, at]]) => [[`${key}Peak`, v], [`${key}At`, at]]));
  return { frames: out, places, byBeat, ...peak, omegaPeak, speedPeak };
}

// the tour as the page's director plays it: its beats (web/src/desert/director.js's own), each from its start to its end at
// its rate, the frames 1/fps s apart in real time
export async function tourFrames(camp, actions, gates, { fps = 60, secs = Infinity } = {}) {
  const { storyEvents, makeBeats } = await import('../../web/src/desert/director.js');
  const beats = makeBeats(camp, storyEvents(camp, actions, gates)), times = [], rates = [], wall = [], beat = [], out = [];
  let w0 = 0;
  beats.forEach((b, i) => {
    const dur = (b.to - b.from) / b.rate, k0 = times.length;
    for (let k = 0; k / fps < dur && w0 + k / fps < secs; k++) { times.push(b.from + k / fps * b.rate); rates.push(b.rate); wall.push(w0 + k / fps); beat.push(i); }
    out.push({ name: b.name, rate: b.rate, from: b.from, to: b.to, wall: w0, frames: times.length - k0 });
    w0 += dur;
  });
  return { times, rates, wall, beat, beats: out };
}

// the campers' points from the page's data (Node)
export async function loadCampers(dataDir) {
  const { readFileSync, existsSync } = await import('node:fs');
  const { createRig, ROLES_MAKEHUMAN } = await import('daedala/character/rig');
  const { unpackClip } = await import('daedala/character/clip');
  const { camperPoints } = await import('../../web/src/dog/campers.js');
  const T = { f32: Float32Array, u8: Uint8Array, u16: Uint16Array, u32: Uint32Array, i16: Int16Array, i8: Int8Array, i32: Int32Array };
  const pack = base => { const H = JSON.parse(readFileSync(base + '.json', 'utf8')), bin = readFileSync(base + '.bin'); return { H, get: path => { let o = H; for (const k of path.split('.')) o = o?.[k]; return new T[o.type](bin.buffer.slice(bin.byteOffset + o.offset, bin.byteOffset + o.offset + o.count * T[o.type].BYTES_PER_ELEMENT)); } }; };
  const out = {};
  for (const id of ['camperA', 'camperB']) {
    const base = `${dataDir}/people/anim-${id}`;
    if (!existsSync(base + '.json') || !existsSync(base + '.bin') || !existsSync(`${dataDir}/people/${id}.json`)) continue;
    const sk = JSON.parse(readFileSync(`${dataDir}/people/${id}.json`, 'utf8')).skeleton, A = pack(base);
    out[id] = { rig: createRig(sk, { roles: ROLES_MAKEHUMAN }), clip: unpackClip(A.H.clip, n => A.get(`clip.${n}`)) };
  }
  return Object.keys(out).length ? camperPoints(out) : null;
}
