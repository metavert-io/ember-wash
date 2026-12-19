// Pops: the jumps a viewer sees in the campers' motion. A pop is a jerk, not a speed: a sudden change of velocity, a frame
// whose step is far from its neighbours' steps, a direction that flips, a twist that snaps. Fast smooth motion (a toss, a
// quick reach) is not a pop.
// Measured as the page draws it: at 60 frames a second, the packed clip's sampler blending between the baked frames (30 a
// second) as the page does, the held things drawn as the page draws them (bone x the attachment's offset x its regrips,
// eased as the page eases them, into the pocket as the page puts it there; a roasting fork turned and aimed as
// web/src/people/roastfork.js does it; a thing passed from one hand to the other followed across the change). What is
// measured, each frame:
//   the middle of each palm (handL, handR), both ends of each thing held in a hand (end0:<item>, end1:<item>), the middle
//   of the head (head), both shoulders' joints (shoulderL, shoulderR), the pelvis (the root bone: pelvis); the pelvis's
//   and the head's turning (pelvisTurn, headTurn: the bone's whole rotation, any axis) and each forearm's twist (twistL,
//   twistR: the turn of the forearm's two bones about their own length, pronation and supination).
// Each frame's velocity v (the step since the frame before, a second's worth), and from it two tests at every frame:
//   1. the acceleration across it: |v(next) - v(before)| over the two frames' time (m/s^2 or deg/s^2) against a ceiling,
//      the most that part of a person reaches doing what the camper is doing (POP_ACCEL, by the action at either end:
//      the step passes under whichever allows it). Measured over two frames because the page blends linearly between
//      baked frames: a velocity changes at a baked frame, and this is that change over the baked frame's time;
//   2. the step against its neighbours': the step's distance from the mean of the steps a baked frame before and after
//      it, against that mean step (or POP_FLOOR, the least step a viewer sees move, if the mean is smaller). Over
//      POP_RATIO it is a pop: a step more than twice its neighbours', or reversed, or turned off their way.
// The ceilings, from these measurements of people (a person's part reaches its peak acceleration once per movement; a
// smooth movement of D over T reaches 5.77 D / T^2 at its peak, 3.08 times its peak speed over T [F]):
//   [F] Flash & Hogan 1985, The coordination of arm movements: an experimentally confirmed mathematical model, J Neurosci
//       5(7):1688-1703: hand paths in reaching are minimum-jerk: speed peaks at 1.875 D / T, acceleration at 5.77 D / T^2.
//   [V] Valevicius, Boser, Lavoie, Murgatroyd, Pilarski, Chapman, Vette & Hebert 2018, Characterization of normative hand
//       movements during two functional upper limb tasks, PLoS One 13(6):e0199549: the hand's peak speed moving things
//       about a table, 0.82-1.47 m/s by movement (SD 0.05-0.20); the fastest a reach and grasp across the body.
//   [B] Bates 2006, The dynamics of the human head during natural activities that require clear vision (MIT, Mechanical
//       Engineering): the head's angular speed rarely over 160 deg/s in pitch and 200 deg/s in yaw, the trunk's rarely
//       over 90 deg/s in pitch.
//   [M] Menz, Lord & Fitzpatrick 2003, Acceleration patterns of the head and pelvis when walking on level and irregular
//       surfaces, Gait & Posture 18:35-46: walking, the head is held steadier than the pelvis (its accelerations are
//       attenuated from the pelvis's).
//   [PB] Perry & Burnfield 2010, Gait Analysis: Normal and Pathological Function (2nd ed.): walking, the body's centre
//       rises and falls about 5 cm with each step, at about two steps a second.
//   [H] Herneth, Ganguly & Haddadin 2024, Functional kinematic and kinetic requirements of the upper limb during
//       activities of daily living (IROS 2024, arXiv:2408.14361): forearm pronation and supination at most about 185
//       deg/s over 24 daily activities.
//   [P] Pickford, McCormack, Hidalgo-Mazzei, Bell & Clarke 2019, Quantifying sit-to-stand and stand-to-sit transitions in
//       free-living environments using the activPAL thigh-worn activity monitor, Gait & Posture 73: the thigh's peak
//       angular speed in healthy adults, 71 deg/s standing up and 75 deg/s sitting down.
// From them (m/s^2; the turns deg/s^2):
//   a hand: at work (moving things at a task: up to [V]'s 0.9 m/s over 10 cm) 13; reaching ([V]'s fastest, 1.47 m/s
//     and two SD, over 20 cm) 25; into or out of a chair, squatting, turning on the spot or walking (the arm swung by the
//     body: as reaching) 25; a toss (a lob let go at up to 4.5 m/s from a swing of some 40 cm: 25 on average, twice it at
//     its peak) 50;
//   a held thing's end: its hand's, and the hand's turn at that distance from it: the forearm and wrist turning at
//     [H]'s 185 deg/s at work (and twice that reaching, four times in a toss) over 0.3 s [F] (33, 65, 130 rad/s^2);
//   the head: at work its own turns at [B]'s 200 deg/s over 0.25 s (43 rad/s^2, its middle 12 cm from the neck: 5.2)
//     with the seated trunk's sway, 6; reaching, squatting and tossing, the trunk bending at [B]'s 90 deg/s over 0.4 s on
//     the hips (12 rad/s^2, the head 0.75 m up: 9) with the head's own turns, 12; into or out of a chair ([P]'s 75 deg/s
//     over 0.6 s, 6.7 rad/s^2, the head 1.1 m from the knee: 7) 10; walking (the pelvis's, below, attenuated [M]) and
//     turning, 8;
//   the shoulders: as the head (the shoulder joints ride the trunk; reaching, the shoulder girdle goes with the arm: 15);
//   the pelvis: at work 3; reaching 4; into or out of a chair ([P]'s thigh, 6.7 rad/s^2 at 0.45 m from the knee: 3, and
//     the weight caught on the feet or the seat) 6; squatting 6; turning on the spot 5; walking ([PB]'s 5 cm rise and fall
//     at two steps a second, 4 m/s^2 as a sine, twice that where a heel strikes) 8; a toss 5;
//   the pelvis's turning (deg/s^2): at work 400; reaching 800; into or out of a chair, squatting, tossing 1200 (the trunk
//     at [B]'s 90 deg/s over 0.25 s); turning on the spot (half a turn in 0.8 s [F]: 1600) and walking (the walk's own
//     turns as it goes round the fire) 1600;
//   the head's turning (deg/s^2): [B]'s 200 deg/s over 0.25 s [F], 2500; reaching, squatting, turning and walking with
//     the trunk's turn on it, 3500;
//   the forearm's twist (deg/s^2): [H]'s 185 deg/s over 0.3 s [F], 1900 at work; twice it reaching, into and out of a
//     chair, squatting, turning and walking (3800); four times in a toss (7600).
//   The step-against-neighbours test: POP_RATIO 1 (a step twice its neighbours', or stopped or reversed between them)
//   over POP_FLOOR: 0.15 m/s for a point (2.5 mm a frame at 60 fps: 3 px at 1 m from the page's camera, 1 px at 3 m),
//   30 deg/s for a turn (half a degree a frame), 60 deg/s for a forearm's twist (a degree a frame).
// A place: the frames over within 0.25 s of each other.
//   popsOf({ rig, sample, attachments, actions, fuel, ignition, roasting, lengthOf, roastFork, t0, t1, fps, list })
//     -> { frames, over, places, maxRatio, worst, byPart, list: [{ t0, t1, frames, kinds, parts, worst }] }
//     sample(t, quats, root) fills a frame's local quaternions and root (a clip sampler's); attachments: the anim's;
//     actions: this camper's (actions.json); lengthOf(item) -> m; roastFork: web/src/people/roastfork.js's
import { worldFromLocal } from 'daedala/character/collide';
import { jointAngles } from 'daedala/character/rig';
import { qrot, qmul, qconj, qslerp, add, sub, scale, dist, lerp, length } from 'daedala/character/math';

export const POP_FPS = 60;
export const POP_ACCEL = {
  //        hand  head shoulder pelvis pelvisTurn headTurn twist  tipTurn (rad/s^2: a held thing's end, at its distance)
  work: { hand: 13, head: 6, shoulder: 6, pelvis: 3, pelvisTurn: 400, headTurn: 2500, twist: 1900, tipTurn: 33 },
  reach: { hand: 25, head: 12, shoulder: 15, pelvis: 4, pelvisTurn: 800, headTurn: 3500, twist: 3800, tipTurn: 65 },
  chair: { hand: 25, head: 10, shoulder: 10, pelvis: 6, pelvisTurn: 1200, headTurn: 3500, twist: 3800, tipTurn: 65 },
  squat: { hand: 25, head: 12, shoulder: 12, pelvis: 6, pelvisTurn: 1200, headTurn: 3500, twist: 3800, tipTurn: 65 },
  turn: { hand: 25, head: 8, shoulder: 8, pelvis: 5, pelvisTurn: 1600, headTurn: 3500, twist: 3800, tipTurn: 65 },
  walk: { hand: 25, head: 8, shoulder: 8, pelvis: 8, pelvisTurn: 1600, headTurn: 3500, twist: 3800, tipTurn: 65 },
  toss: { hand: 50, head: 12, shoulder: 15, pelvis: 5, pelvisTurn: 1200, headTurn: 3500, twist: 7600, tipTurn: 130 },
};
export const POP_RATIO = 1;
export const POP_FLOOR = { point: 0.15, turn: 30, twist: 60 };
// (a sit-down that settles: the settling back into the chair after its window, as daedala/character/seat's SIT_SETTLE)
export const SIT_SETTLE = 1.1;
// (the page's easing of a change of hold, and how a thing goes into a pocket: web/src/people/index.js)
const STOW_HIDE = 0.3, STOW_DEPTH = 0.06;
const R2D = 180 / Math.PI;

// what the camper is doing, for the ceilings: one action's class
export function popClass(a, fuelById, ignition) {
  if (!a) return 'work';
  const T = a.target ?? {};
  switch (a.kind) {
    case 'walk': return 'walk';
    case 'turn': return 'turn';
    case 'crouch': case 'kneel': case 'lie': return 'squat';
    case 'stand': return T.from === 'sit' ? 'chair' : 'squat';
    case 'sit': return T.at ? 'chair' : 'work';
    case 'pick': case 'give': case 'take': case 'skewer': return 'reach';
    case 'place': { const f = fuelById.get(T.piece); return f && f.tPlace > ignition && f.phase !== 'tinder' && f.phase !== 'teepee' ? 'toss' : 'reach'; }
    default: return 'work';
  }
}
// the classes at t: the action's, and a sit-down's settling back after its window
export function popClassesAt(actions, t, fuelById, ignition) {
  const a = actions.find(x => t >= x.t0 && t < x.t1) ?? null, out = [{ c: popClass(a, fuelById, ignition), a }];
  const s = actions.find(x => x.kind === 'sit' && x.target?.at && x.target?.settle && t >= x.t1 && t < x.t1 + SIT_SETTLE);
  if (s) out.push({ c: 'chair', a: s });
  return out;
}

// a held thing's offset from its hand at t, as the page eases it: its regrips in turn, into the pocket
export function heldOffset(a, t) {
  let p = [...a.offset.pos], qq = [...a.offset.rot];
  for (const st of a.regrips ?? []) { if (!st || t <= st.t0) continue; const u = smoother(Math.min(1, (t - st.t0) / (st.t1 - st.t0))); p = lerp(p, st.offset.pos, u); qq = qslerp(qq, st.offset.rot, u); }
  if (a.stow) { const e = Math.min(1, Math.max(0, (t - (a.t1 - STOW_HIDE)) / STOW_HIDE)); p = [p[0], p[1] + STOW_DEPTH * e * e * (3 - 2 * e), p[2]]; }
  return { pos: p, rot: qq };
}
const smoother = u => u * u * u * (u * (u * 6 - 15) + 10);

// what is measured at one frame: points { name: [x, y, z] } (with, for a held thing's ends, `arm`: its distance from
// the hand), rotations { name: quat } and twists { name: degrees }
export function popFrame(rig, w, lq, t, H, roast, lengthOf, roastFork) {
  const S = rig.roles.sides, head = rig.roles.head, hl = rig.bones[head].length, P = {}, R = {}, W = {}, arm = {};
  P.pelvis = w.pos[0];
  P.head = add(w.pos[head], qrot(w.rot[head], [0, hl * 0.5, 0]));
  R.pelvisTurn = w.rot[0]; R.headTurn = w.rot[head];
  for (const s of ['L', 'R']) {
    P['shoulder' + s] = w.pos[S[s].upperarm];
    const m = S[s].fingers.middle?.[0];
    P['hand' + s] = m >= 0 ? lerp(w.pos[S[s].hand], w.pos[m], 0.5) : w.pos[S[s].hand];
    const q = i => [lq[i * 4], lq[i * 4 + 1], lq[i * 4 + 2], lq[i * 4 + 3]];
    W['twist' + s] = (jointAngles(rig, S[s].forearm, q(S[s].forearm)).twist + jointAngles(rig, S[s].forearmTwist, q(S[s].forearmTwist)).twist) * R2D;
  }
  for (const a of H) {
    if (t < a.t0 || t >= a.t1) continue;
    const { pos: p, rot: qq } = heldOffset(a, t);
    const hp = w.pos[a.bone], hr = w.rot[a.bone], L = lengthOf(a.item) ?? 0;
    let pose = { pos: add(hp, qrot(hr, p)), quat: qmul(hr, qq) };
    const rr = roast.get(a.item);
    if (rr && roastFork) { const Q = roastFork(pose, hp, rr, t, L); if (Q) pose = { pos: Q.pos, quat: Q.quat }; }
    const ax = qrot(pose.quat, [0, 1, 0]);
    const e0 = add(pose.pos, scale(ax, L / 2)), e1 = sub(pose.pos, scale(ax, L / 2));
    P['end0:' + a.item] = e0; P['end1:' + a.item] = e1; arm['end0:' + a.item] = dist(e0, hp); arm['end1:' + a.item] = dist(e1, hp);
  }
  return { P, R, W, arm };
}
const kindOf = n => (n.startsWith('end') ? 'tip' : n.replace(/[LR]$/, ''));

// the turn from one rotation to the next as a rotation vector (radians, world axes)
function turnVec(a, b) {
  let d = qmul(b, qconj(a)); if (d[3] < 0) d = d.map(x => -x);
  const s = Math.hypot(d[0], d[1], d[2]); if (s < 1e-12) return [0, 0, 0];
  const ang = 2 * Math.atan2(s, d[3]); return [d[0] / s * ang, d[1] / s * ang, d[2] / s * ang];
}

export function popsOf({ rig, sample, attachments, actions, fuel, ignition, roasting, lengthOf, roastFork, t0, t1, fps = POP_FPS, list = false, trace = null, gap = 0.25 }) {
  const fuelById = new Map((fuel ?? []).map(f => [f.id, f]));
  const q = new Float32Array(rig.count * 4), r = new Float32Array(3);
  const roast = new Map((roasting ?? []).map(x => [x.fork, x]));
  const H = (attachments ?? []).filter(a => a.hand);
  // (a ring of the last frames' velocities per channel: v[k] the step into frame k, a second's worth)
  const N = 8, hist = new Map(), times = new Float64Array(N), cls = new Array(N);
  const vel = (name, k) => hist.get(name)?.[((k % N) + N) % N] ?? null;
  const setVel = (name, k, v) => { let h = hist.get(name); if (!h) { h = new Array(N).fill(null); hist.set(name, h); } h[k % N] = v; };
  let prev = null, frames = 0, over = 0, maxRatio = 0, worst = null;
  const rows = [], byPart = {};
  const k0 = Math.ceil(t0 * fps - 1e-6), k1 = Math.floor(t1 * fps + 1e-6);
  // (evaluated at frame k - 2, once its neighbours' steps two frames either side are known)
  const evaluate = (k) => {
    const t = times[k % N], C = cls[k % N];
    if (!C) return;
    for (const [name, h] of hist) {
      const vb = vel(name, k - 1), v = vel(name, k), va = vel(name, k + 1), v2b = vel(name, k - 2), v2a = vel(name, k + 2);
      if (!v) continue;
      const kind = name.startsWith('end') ? 'tip' : kindOf(name), isTurn = kind === 'pelvisTurn' || kind === 'headTurn', isTwist = kind === 'twist';
      const sc = isTurn ? R2D : 1;
      let best = null;
      // 1. the acceleration across the frame
      if (vb && va) {
        const acc = (isTwist ? Math.abs(va[0] - vb[0]) : length(sub(va.slice(0, 3), vb.slice(0, 3)))) * fps / 2 * sc;
        for (const c of C) {
          const A = POP_ACCEL[c.c], ceil = kind === 'tip' ? A.hand + A.tipTurn * (v[3] ?? 0) : A[kind];
          const ratio = acc / ceil; if (!best || ratio < best.ratio) best = { ratio, test: 'accel', value: acc, ceiling: ceil, c: c.c };
        }
      }
      // 2. the step against its neighbours'
      let step = null;
      if (v2b && v2a) {
        const m = isTwist ? [(v2b[0] + v2a[0]) / 2] : scale(add(v2b.slice(0, 3), v2a.slice(0, 3)), 0.5);
        const dev = (isTwist ? Math.abs(v[0] - m[0]) : length(sub(v.slice(0, 3), m))) * sc, ref = Math.max((isTwist ? Math.abs(m[0]) : length(m)) * sc, isTwist ? POP_FLOOR.twist : isTurn ? POP_FLOOR.turn : POP_FLOOR.point);
        step = { ratio: dev / ref / POP_RATIO, test: 'step', value: dev, ceiling: ref * POP_RATIO };
      }
      // (a pop by either test: the acceleration over the most the activity allows, or the step far from its neighbours')
      const worstOf = [best, step].filter(Boolean).reduce((x, y) => (!x || y.ratio > x.ratio ? y : x), null);
      if (!worstOf) continue;
      if (trace) trace(t, name, best, step);
      const bp = (byPart[kind] ??= { over: 0, max: 0 });
      if (worstOf.ratio > bp.max) bp.max = +worstOf.ratio.toFixed(3);
      if (worstOf.ratio > maxRatio) { maxRatio = worstOf.ratio; worst = { t: +t.toFixed(3), part: name, test: worstOf.test, value: +worstOf.value.toFixed(2), ceiling: +worstOf.ceiling.toFixed(2) }; }
      if (worstOf.ratio > 1) { over++; bp.over++; rows.push({ t, part: name, kind, test: worstOf.test, value: worstOf.value, ceiling: worstOf.ceiling, ratio: worstOf.ratio, action: C[0].a?.kind ?? null }); }
    }
  };
  for (let k = k0; k <= k1 + 2; k++) {
    if (k <= k1) {
      const t = k / fps;
      sample(t, q, r);
      const w = worldFromLocal(rig, q, r), F = popFrame(rig, w, q, t, H, roast, lengthOf, roastFork);
      frames++;
      times[k % N] = t;
      cls[k % N] = [...popClassesAt(actions, t, fuelById, ignition), ...popClassesAt(actions, t - 1 / fps, fuelById, ignition)];
      // (each channel's step into this frame: a channel that was not there the frame before has none)
      for (const name of hist.keys()) setVel(name, k, null);
      if (prev) {
        for (const [n, p] of Object.entries(F.P)) { const u = prev.P[n]; if (u) setVel(n, k, [...scale(sub(p, u), fps), F.arm[n] ?? 0]); }
        for (const [n, p] of Object.entries(F.R)) setVel(n, k, scale(turnVec(prev.R[n], p), fps));
        for (const [n, p] of Object.entries(F.W)) { let d = p - prev.W[n]; d -= 360 * Math.round(d / 360); setVel(n, k, [d * fps]); }
      }
      prev = F;
    } else { times[k % N] = NaN; cls[k % N] = null; for (const name of hist.keys()) setVel(name, k, null); }
    if (k - 2 >= k0 + 2) evaluate(k - 2);
  }
  // (the frames over, gathered into places: within `gap` s of each other)
  const places = [];
  for (const o of rows.sort((a, b) => a.t - b.t)) {
    const l = places[places.length - 1];
    if (l && o.t - l.t1 <= gap + 1e-6) { l.t1 = o.t; l.rows.push(o); } else places.push({ t0: o.t, t1: o.t, rows: [o] });
  }
  const out = places.map(p => {
    const wr = p.rows.reduce((b, x) => (x.ratio > b.ratio ? x : b));
    const parts = {}; for (const x of p.rows) parts[x.part] = Math.max(parts[x.part] ?? 0, +x.ratio.toFixed(2));
    return { t0: +p.t0.toFixed(3), t1: +p.t1.toFixed(3), frames: new Set(p.rows.map(x => x.t)).size, kinds: [...new Set(p.rows.map(x => x.action))], parts, worst: { t: +wr.t.toFixed(3), part: wr.part, test: wr.test, value: +wr.value.toFixed(2), ceiling: +wr.ceiling.toFixed(2), ratio: +wr.ratio.toFixed(2) } };
  });
  // (and how far over in all: the sum over the frames over of how many times their ceiling they are, less one)
  const excess = rows.reduce((a, r) => a + r.ratio - 1, 0);
  return { fps, frames, over, places: out.length, maxRatio: +maxRatio.toFixed(3), excess: +excess.toFixed(3), worst, byPart, list: list ? out : out.slice(0, 40) };
}

// how long each thing a hand can hold is (m): the piles' pieces and the fuel, the tinder, the props
export function lengthsOf(camp, act) {
  const L = new Map();
  for (const p of [...(camp.woodpile?.pieces ?? []), ...(camp.kindling?.pieces ?? [])]) L.set(p.id, p.length);
  if (camp.kindling?.tinder) L.set(camp.kindling.tinder.id, camp.kindling.tinder.size?.[0] ?? 0.16);
  for (const f of act.fuel ?? []) if (!L.has(f.id)) L.set(f.id, f.length);
  for (const f of camp.props?.roastingSticks ?? []) L.set(f.id, f.length);
  L.set('matches', 0.055); L.set('match', 0.05); L.set('hotdog1', 0.14); L.set('hotdog2', 0.14); L.set('treat', 0.05);
  return id => L.get(id) ?? 0.05;
}
