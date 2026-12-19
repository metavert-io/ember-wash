// The roasting forks where the fire roasts with them. The campers' bake holds each fork as a person holds a long fork, its
// tines on the tip's path (actions.json `roasting`: for each fork its window, tStart to tEnd, and the tip's path,
// [t, x, y, z, spin] every dt) and its shaft along the fist's grip line, and keeps it as an offset from the hand that
// holds it. Drawn from the hand, the fork turns in the fingers by the path's spin (about its own shaft, from the window's
// start; after its end on round to the nearest whole turn over UNROLL s, so it is put down as it is held), and inside the
// window it is aimed the last of the way onto the path's tip from the hand's grip (the bake's tines are within a
// centimetre or two of it: a degree or so), eased in and out over ROAST_BLEND s. The hand's grip stays on the shaft. Of
// each of the spin's turns the wrist takes a share (wristRollAt: the bake turns the hand by it), the fingers the rest.
// Plain arrays, no three.js, so the checks run the same code in Node.
//   roastFork(held, hand, r, t, L) -> null where the fork is drawn as held, else { pos, quat, w, angle, slide }
//     held   { pos: [x, y, z], quat: [x, y, z, w] }  the fork as the hand holds it (its middle; its tines along local +Y)
//     hand   [x, y, z]                               the holding hand's bone, in the world
//     r      a roasting entry of actions.json         L  the fork's length (m)
//     w      how far it is aimed onto the path (0..1); angle  degrees between the held fork's shaft and the drawn one;
//     slide  metres the grip moves along the shaft
import { qmul, qaxis, qslerp, qrot, qbetween, normalize, sub, add, scale, dot, length } from 'daedala/character/math';

export const ROAST_BLEND = 0.5, UNROLL = 3;
// the wrist turning the fork with each of the path's turns: WRIST_ROLL.k of the turn as it goes, no more than
// WRIST_ROLL.max (rad: a forearm turns about 70 degrees each way from the middle, Gates et al. 2016), and back over
// WRIST_ROLL.back s once the turn is done while the fingers hold the fork where it is (the rest of each turn is the
// fingers' own)
export const WRIST_ROLL = { k: 0.35, max: 0.16, back: 1.6 };

// the path's tip at t, between its samples: [x, y, z, spin]
export function tipAt(r, t) {
  const P = r.tipPath, dt = r.dt ?? (P.length > 1 ? P[1][0] - P[0][0] : 1);
  const u = Math.max(0, Math.min(P.length - 1, (t - P[0][0]) / dt)), i = Math.min(P.length - 2, Math.floor(u)), f = u - i;
  if (P.length < 2) return P[0].slice(1, 5);
  return [1, 2, 3, 4].map(k => P[i][k] + (P[i + 1][k] - P[i][k]) * f);
}

// how far onto the path's tip a fork is aimed at t: 0 outside its window, easing to 1 over the first ROAST_BLEND s and
// back to 0 over the last
export function roastWeight(r, t) {
  if (!(t > r.tStart && t < r.tEnd)) return 0;
  const e = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  return Math.min(e((t - r.tStart) / ROAST_BLEND), e((r.tEnd - t) / ROAST_BLEND));
}

// how far the fork has turned in the fingers at t (radians about its shaft): the path's spin from its start, then on to
// the nearest whole turn
export function spinAt(r, t) {
  const P = r.tipPath, s0 = P[0][4];
  if (!(t > r.tStart)) return 0;
  if (t < r.tEnd) return tipAt(r, t)[3] - s0;
  const s1 = P[P.length - 1][4] - s0, to = Math.round(s1 / (2 * Math.PI)) * 2 * Math.PI;
  const x = Math.max(0, Math.min(1, (t - r.tEnd) / UNROLL)), e = x * x * (3 - 2 * x);
  return s1 + (to - s1) * e;
}

// how far the wrist has turned the fork about its shaft at t (radians; the bake turns the hand by it and the fingers
// turn the fork by the rest of the spin): through each turn of the path's spin, WRIST_ROLL.k of it as it goes (no more
// than WRIST_ROLL.max), then back to none over WRIST_ROLL.back s
export function wristRollAt(r, t) {
  if (!(t > r.tStart && t < r.tEnd)) return 0;
  const P = r.tipPath, dt = r.dt ?? 0.5, ease = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  // (the turns: runs of samples over which the spin changes; the last one begun by t)
  let turn = null;
  for (let i = 1; i < P.length && P[i - 1][0] <= t; i++) {
    if (P[i][4] === P[i - 1][4]) continue;
    if (turn && Math.abs(turn.i1 - (i - 1)) < 1e-9) { turn.i1 = i; continue; }
    turn = { i0: i - 1, i1: i };
  }
  if (!turn) return 0;
  const t0 = P[turn.i0][0], t1 = P[turn.i1][0], spin = tc => tipAt(r, tc)[3], s0 = P[turn.i0][4];
  const roll = tc => Math.max(-WRIST_ROLL.max, Math.min(WRIST_ROLL.max, WRIST_ROLL.k * (spin(Math.min(tc, t1)) - s0)));
  return t <= t1 ? roll(t) : roll(t1) * (1 - ease((t - t1) / WRIST_ROLL.back));
}

export function roastFork(held, hand, r, t, L) {
  if (!(t > r.tStart && t < r.tEnd + UNROLL)) return null;
  // (the hand turns it by the wrist's roll: the fingers by the rest of the spin)
  const w = roastWeight(r, t), rolled = qmul(held.quat, qaxis([0, 1, 0], spinAt(r, t) - wristRollAt(r, t)));
  if (w <= 0) return { pos: held.pos, quat: rolled, w: 0, angle: 0, slide: 0 };
  const p = tipAt(r, t), tip = [p[0], p[1], p[2]];
  // (the grip: where the hand is along the shaft as it holds the fork)
  const axis = qrot(held.quat, [0, 1, 0]), s = Math.max(-L / 2, Math.min(L / 2, dot(sub(hand, held.pos), axis)));
  const grip = add(held.pos, scale(axis, s));
  // (aimed: from the grip to the tip, the tines on the tip, by the least turn from how it is held)
  const d = normalize(sub(tip, grip));
  const quat = qmul(qbetween(axis, d), rolled), pos = sub(tip, scale(d, L / 2));
  const angle = Math.acos(Math.max(-1, Math.min(1, dot(axis, d)))) * 180 / Math.PI;
  const slide = (L / 2 - length(sub(tip, grip))) - s;
  return { pos: add(held.pos, scale(sub(pos, held.pos), w)), quat: qslerp(rolled, quat, w), w, angle, slide };
}
