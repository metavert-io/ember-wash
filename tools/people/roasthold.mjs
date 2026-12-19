// How a seated camper holds a long roasting fork with its tines on a point (the tip's path the fire roasts along): the
// fork along the fist's grip line, as the hold has it (roasting, the handle diagonally across the palm: daedala's
// performer turns it so, ROAST_OBLIQUE, and the hold passed in is that turned one), the hand where it comfortably holds a
// long fork, by the right knee,
// turned about the shaft for the wrist (not by the path's spin: the page turns the fork in the fingers for that). The
// shaft's direction (its elevation and its bearing from the body's facing: where on the sphere round the point the grip
// lies) and its roll in the hand are chosen each frame by trying the arm as daedala's performer will solve it
// (daedala/character/ik's solveLimb, the elbow toward the seated arm's own pole): the tines on the point, the wrist and
// the forearm's twist well inside what a person takes, the arm, the butt end and the shaft out of the body, the hand
// near its comfortable place; from frame to frame from where it was (a local search: it moves with the point and the body
// and never jumps), the first frame from a search of the whole range.
//   roastHold({ rig, caps, L, side }) -> hold(frame, tip, offset, t, handNow) -> { pos, rot } (the fork's pose: its middle,
//     its tines along its local +Y); hold.last: that frame's choice and measures ({ x, tipErr, dev, flexion, twist })
//   frame: the performer's frame (the pose and the world before the arms are solved, the state)
//   offset: the fork in the hand bone's frame (the hold the hand has, or is turning to); handNow: the hand's pose a frame
//     ago, or null
import { solveLimb } from 'daedala/character/ik';
import { jointAngles, fk, restPose } from 'daedala/character/rig';
import { posed, penetrations, pairDepth, radiusAt, radiusToward } from 'daedala/character/collide';
import { qframe, qmul, qaxis, qrot, qconj, add, sub, scale, normalize, dot, dist, clamp, pmul, pinv } from 'daedala/character/math';

const D2R = Math.PI / 180;
// a person's wrist (degrees): bent toward the little finger ULNAR, toward the thumb RADIAL, flexed or extended FLEXION,
// the forearm turned TWIST either way, before it costs (the rig's own limits are wider: its wrist's `flex` is the bend
// toward the little finger or the thumb, its `abd` the flexion)
const ULNAR = 30, RADIAL = 12, FLEXION = 22, TWIST = 70;
// (each degree past ULNAR priced at about a millimetre of the tines off the point at 35 degrees, more beyond: the trunk's
// reach, which this search does not see, makes up the millimetres)
const ULNAR_W = 12;
// the comfortable place for the grip: COMFORT_FWD ahead of the knee, COMFORT_UP over it, COMFORT_OUT to its outer side
const COMFORT_FWD = 0.02, COMFORT_UP = 0.14, COMFORT_OUT = 0.02;
// how far the comfortable place drifts over a long roast (m: ahead, up, out), and how slowly (its slowest and fastest
// periods, s): sums of a few slow sines, each camper its own (seed), smooth and under a third of a hertz, far below a tremor
const SETTLE = [0.018, 0.025, 0.012], SETTLE_PERIODS = [11, 17, 29];
function settle(t, seed) {
  return SETTLE.map((a, j) => a * SETTLE_PERIODS.reduce((s, P, k) => s + Math.sin(2 * Math.PI * t / (P * (1 + 0.13 * j)) + seed * (1.7 + j) + k * 2.1), 0) / SETTLE_PERIODS.length * (j === 1 ? 1 : 1));
}
// (the seated arm's pole, as the performer sets it: the elbow down, out to its side and back)
const POLE_OUT = 1.0, POLE_BACK = -0.7;
// (the performer keeps a hand's target out of the body and off the legs before it solves the arm: the wrist a hand's
// radius and 4 mm off every capsule but the arms', the hand (from 2 cm past the wrist to the middle knuckle) and the
// forearm's wrist half OFF_LEGS clear of the legs; a hold that asks for less is moved, and its tines leave the point)
const OFF_LEGS = 0.003, OUT_OF_BODY = 0.004;
// (the arm CLEAR off the body: the performer turns an arm that touches it, and the trunk's reach and the body's sway move
// the thigh under the hand by a few millimetres)
const CLEAR = 0.02;
// (the most the hold's elevation, bearing and roll change in a frame, degrees: about a centimetre at the grip)
const STEP = [0.6, 0.6, 2];

export function roastHold({ rig, caps, L, side = 'R', seed = 1 }) {
  const S = rig.roles.sides[side], sg = side === 'L' ? -1 : 1;
  const armIds = new Set(['upperarm', 'forearm', 'hand'].map(n => caps?.index.get(n + side)).filter(i => i != null));
  const legIds = caps ? caps.caps.map((c, i) => (c.group === 'leg' ? i : -1)).filter(i => i >= 0) : [];
  const handR = caps?.caps[caps.index.get('hand' + side)]?.r ?? 0.024;
  const W0 = fk(rig, restPose(rig)), mid = S.fingers.middle?.[0] ?? -1;
  const knuckles = mid >= 0 ? qrot(qconj(W0.rot[S.hand]), sub(W0.pos[mid], W0.pos[S.hand])) : [0, 0.08, 0];
  let last = null;
  // (the legs as the performer leaves them: solved again after the trunk's reach with the knees turned a little out, 0.15
  // of the way to each side of the feet's own facing; a frame's world before that has the knees straight ahead)
  const legsSet = frame => {
    const P = { root: frame.pose.root, d: frame.pose.d.slice() }, W = { pos: frame.world.pos.slice(), rot: frame.world.rot.slice() }, s = frame.state;
    const rt = [-Math.cos(s.yaw), 0, Math.sin(s.yaw)];
    for (const h of ['L', 'R']) {
      const F = s.feet?.[h], foot = rig.roles.sides[h].foot; if (!F || F.planted === false || s.kneeDown || foot < 0) continue;
      const fy = F.yaw ?? s.yaw, kf = [Math.sin(fy), 0, Math.cos(fy)];
      solveLimb(rig, P, h, 'leg', { pos: W.pos[foot], rot: W.rot[foot], pole: normalize(add(kf, scale(rt, (h === 'L' ? -1 : 1) * 0.15))) }, W);
    }
    return { P, W };
  };
  const evaluate = (frame, base, tip, offset, x, comfort, handNow) => {
    const yaw = frame.state.yaw, f = [Math.sin(yaw), 0, Math.cos(yaw)], rt = [-Math.cos(yaw), 0, Math.sin(yaw)];
    const el = x[0] * D2R, az = x[1] * D2R, dir = normalize(add(add(scale(f, Math.cos(el) * Math.cos(az)), scale(rt, sg * Math.cos(el) * Math.sin(az))), [0, Math.sin(el), 0]));
    const pose = { pos: sub(tip, scale(dir, L / 2)), rot: qmul(qframe(dir, [0, 1, 0]), qaxis([0, 1, 0], x[2] * D2R)) };
    const hand = pmul(pose, pinv(offset));
    const pole = normalize(add([0, -1, 0], add(scale(rt, sg * POLE_OUT), scale(f, POLE_BACK))));
    const P = { root: frame.pose.root, d: base.P.d.slice() }, W = { pos: base.W.pos.slice(), rot: base.W.rot.slice() };
    solveLimb(rig, P, side, 'arm', { pos: hand.pos, rot: hand.rot, pole }, W);
    // (the fork where the solved hand has it: its tines against the point)
    const held = pmul({ pos: W.pos[S.hand], rot: W.rot[S.hand] }, offset), ax = qrot(held.rot, [0, 1, 0]);
    const tipErr = dist(add(held.pos, scale(ax, L / 2)), tip);
    const wa = jointAngles(rig, S.hand, P.d[S.hand]), dev = wa.flex / D2R, flexion = wa.abd / D2R;
    const twist = S.forearmTwist >= 0 ? jointAngles(rig, S.forearmTwist, P.d[S.forearmTwist]).twist / D2R : 0;
    const over = (v, lim) => Math.max(0, v - lim) / 10;
    let cost = tipErr * 1000 + over(dev, ULNAR) ** 2 * ULNAR_W + over(-dev, RADIAL) ** 2 * 4 + over(Math.abs(flexion), FLEXION) ** 2 * 4 + over(Math.abs(twist), TWIST) ** 2 * 2;
    // (the grip near its comfortable place)
    cost += dist(add(pose.pos, scale(dir, dot(sub(hand.pos, pose.pos), dir))), comfort) * 3;
    if (caps) {
      // (the arm out of the body, the butt end out of the forearm, the shaft clear of the legs)
      const pc = posed(caps, W);
      let arm = 0, legs = 0, moved = 0;
      for (const p of penetrations(caps, W, { only: armIds, P: pc, limit: -CLEAR })) if (!(armIds.has(p.i) && armIds.has(p.j))) arm = Math.max(arm, p.depth + CLEAR);
      const end = sub(held.pos, scale(ax, L / 2)), shaft = { a: add(end, scale(ax, 0.16)), b: add(held.pos, scale(ax, L / 2)), r: 0.012, group: 'prop' };
      const butt = Math.max(0, pairDepth({ a: end, b: add(end, scale(ax, 0.03)), r: 0.016, group: 'prop' }, pc[caps.index.get('forearm' + side)]).depth);
      for (const j of legIds) legs = Math.max(legs, pairDepth(shaft, pc[j]).depth);
      // (and the hand's place where the performer would not move it)
      const wr = W.pos[S.hand];
      for (const c of pc) {
        if (c.group === 'arm') continue;
        const ab = sub(c.b, c.a), u = clamp(dot(sub(wr, c.a), ab) / (dot(ab, ab) || 1), 0, 1), on = add(c.a, scale(ab, u)), d = dist(wr, on);
        const n = d > 1e-6 ? scale(sub(wr, on), 1 / d) : [0, 1, 0];
        moved = Math.max(moved, (c.group === 'leg' ? radiusToward(c, u, n) : radiusAt(c, u)) + handR + OUT_OF_BODY - d);
      }
      // (its forearm from the elbow as the arm stands before that solve: the trunk's reach has solved it for the place alone)
      const P2 = { root: frame.pose.root, d: base.P.d.slice() }, W2 = { pos: base.W.pos.slice(), rot: base.W.rot.slice() };
      solveLimb(rig, P2, side, 'arm', { pos: wr }, W2);
      const hn = handNow?.rot ?? W.rot[S.hand];
      const handCap = { ...pc[caps.index.get('hand' + side)], a: add(wr, qrot(hn, [0, 0.02, 0])), b: add(wr, qrot(hn, knuckles)) };
      const foreCap = { ...pc[caps.index.get('forearm' + side)], a: W2.pos[S.forearm], b: wr };
      for (const j of legIds) for (const [cap, isHand] of [[handCap, true], [foreCap, false]]) {
        const q = pairDepth(cap, pc[j]); if (!isHand && q.q.s < 0.45) continue;
        moved = Math.max(moved, q.depth + OFF_LEGS);
      }
      cost += Math.max(0, arm) * 200 + butt * 400 + Math.max(0, legs) * 200 + Math.max(0, moved + 0.002) * 400;
    }
    return { x, cost, tipErr, dev, flexion, twist, pose };
  };
  const hold = (frame, tip, offset, t, handNow = null) => {
    const yaw = frame.state.yaw, f = [Math.sin(yaw), 0, Math.cos(yaw)], rt = [-Math.cos(yaw), 0, Math.sin(yaw)];
    const base = legsSet(frame), knee = base.W.pos[S.shin];
    // (and never quite still over a long roast: the place drifts by SETTLE a few centimetres, slowly, as a person shifts
    // the arm's weight, now toward resting on the knee, now off it; the search follows it, the tines on their point)
    const dr = settle(t, seed);
    const comfort = add(knee, add(scale(f, COMFORT_FWD + dr[0]), add(scale(rt, sg * (COMFORT_OUT + dr[2])), [0, COMFORT_UP + dr[1], 0])));
    const ev = x => evaluate(frame, base, tip, offset, x, comfort, handNow);
    let best;
    const going = last && t > last.t && t - last.t < 0.2;
    if (!going) {
      // (the first frame: the whole range of directions and rolls, then refined)
      for (let el = -55; el <= 5; el += 5) for (let az = -40; az <= 40; az += 8) for (let roll = 0; roll < 360; roll += 15) {
        const e = ev([el, az, roll]); if (!best || e.cost < best.cost) best = e;
      }
    } else best = ev(last.x);
    // (from there, a little dearer the further it goes: it follows, it does not wander)
    const from = best.x, priced = e => ({ ...e, total: e.cost + (Math.abs(e.x[0] - from[0]) + Math.abs(e.x[1] - from[1]) + Math.abs(e.x[2] - from[2]) * 0.5) * 0.002 });
    best = priced(best);
    for (const step of [2, 1, 0.5, 0.25]) for (let it = 0; it < 4; it++) {
      let moved = false;
      for (let k = 0; k < 3; k++) for (const s of [-1, 1]) {
        const x = best.x.slice(); x[k] += s * step; const e = priced(ev(x));
        if (e.total < best.total - 1e-9) { best = e; moved = true; }
      }
      if (!moved) break;
    }
    // (and from frame to frame by no more than a hand shifts its hold: STEP degrees of the direction and the roll a frame)
    if (going) {
      const x = best.x.map((v, k) => clamp(v, last.x[k] - STEP[k], last.x[k] + STEP[k]));
      if (x.some((v, k) => v !== best.x[k])) best = ev(x);
    }
    last = { t, x: best.x };
    hold.last = best;
    return best.pose;
  };
  return hold;
}

// The roll about its shaft that the wrist takes best, for a long fork held in a seated hand at a given place and pointing a
// given way: `poseAt(roll)` (radians) gives the fork's pose for each roll; each is tried by solving the arm as the performer
// will (the elbow toward the seated arm's own pole) with the hold `offset`, the turn the hand cannot reach (degrees), the
// wrist past a person's bend and the forearm past its twist each costing; the whole turn in 10 degree steps, then refined.
// (Kept from the hold the fork had before, rolled by whatever turned it there, the hand was asked for a turn past its wrist,
// and the arm's solve, giving what it could, flicked the fork's far end back and forth as the elbow's turn snapped between
// steps of its limits)
//   wristRoll({ rig, side }) -> roll(frame, poseAt, offset) -> radians
export function wristRoll({ rig, side = 'R' }) {
  const S = rig.roles.sides[side], sg = side === 'L' ? -1 : 1;
  return (frame, poseAt, offset) => {
    const yaw = frame.state.yaw, f = [Math.sin(yaw), 0, Math.cos(yaw)], rt = [-Math.cos(yaw), 0, Math.sin(yaw)];
    const pole = normalize(add([0, -1, 0], add(scale(rt, sg * POLE_OUT), scale(f, POLE_BACK))));
    const ev = deg => {
      const hand = pmul(poseAt(deg * D2R), pinv(offset));
      const P = { root: frame.pose.root, d: frame.pose.d.slice() }, W = { pos: frame.world.pos.slice(), rot: frame.world.rot.slice() };
      solveLimb(rig, P, side, 'arm', { pos: hand.pos, rot: hand.rot, pole }, W);
      const hr = W.rot[S.hand], c = Math.abs(hr[0] * hand.rot[0] + hr[1] * hand.rot[1] + hr[2] * hand.rot[2] + hr[3] * hand.rot[3]);
      const miss = 2 * Math.acos(Math.min(1, c)) / D2R;
      const wa = jointAngles(rig, S.hand, P.d[S.hand]), dev = wa.flex / D2R, flexion = wa.abd / D2R;
      const twist = S.forearmTwist >= 0 ? jointAngles(rig, S.forearmTwist, P.d[S.forearmTwist]).twist / D2R : 0;
      const over = (v, lim) => Math.max(0, v - lim) / 10;
      return miss + (over(dev, ULNAR) + over(-dev, RADIAL)) ** 2 * 4 + over(Math.abs(flexion), FLEXION) ** 2 * 4 + over(Math.abs(twist), TWIST) ** 2 * 2;
    };
    let best = 0, bc = Infinity;
    for (let d = 0; d < 360; d += 10) { const c = ev(d); if (c < bc) { bc = c; best = d; } }
    for (const step of [5, 2.5, 1, 0.5]) for (const s of [-1, 1]) { const c = ev(best + s * step); if (c < bc) { bc = c; best += s * step; } }
    return best * D2R;
  };
}
