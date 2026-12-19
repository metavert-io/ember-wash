// The two campers out of each other's way, and their feet out of the piles: a pass over the scheduled evening (after the
// standing back, the tinder and the forks) that moves only where a camper squats, kneels or waits and the ways walked
// between, never when anything happens (every action keeps its time; every piece its pick and place). A helper module
// (no graph): scenes/people/script.ts runs it; scenes/people.ts checks the baked motion against both (contact.json).
//
// - The piles: a squat or a kneel to pick from the woodpile or a kindling heap is moved back from it (along the way it
//   faces, or round it) until the legs, as they are in that posture, clear every piece still lying there by PILE_GAP.
// - A hand-over: the one who waits with the thing for one kneeling at work waits standing, behind that one's free side
//   (the side of the taking hand), not crouched beside the work.
// - Two at one pile or at the cooler at once (or one arriving as the other leaves): the second works from another side,
//   the nearest round it where its body clears the other's and its legs the pieces, within reach of what it takes.
// - The walks: a way that would pass through where the other camper is (squatting, kneeling, standing, seated, or walking
//   the same way at the same time) goes round, in the same time, at a walking pace.
//
// Where a body is on the ground, in a stance's own frame (u forward along its facing, v to its right, y up): the legs as
// capsules (measured on the larger camper's baked squat and kneel: the knees out over the toes, the feet turned out, the
// knee that is down and the foot behind it), and the rest as circles on the ground (the trunk, the hands reaching ahead).
import type { V3, Shape } from './geom.ts';
import { shapeOf, capsuleInto } from './geom.ts';

type XZ = [number, number];
type Cap = { a: V3, b: V3, r: number };
type Circle = { centre: XZ, radius: number, hands?: boolean };
export type Action = { actor: string, t0: number, t1: number, kind: string, target: any };

// legs (s: +1 the figure's right, -1 its left); a squat's knee as it reaches and as it opens out
const SQUAT_LEGS = (s: number): [V3, V3, number][] => [
  [[0.40, 0.40 * s, 0.50], [0.06, 0.28 * s, 0.14], 0.056], [[0.24, 0.47 * s, 0.56], [0.06, 0.28 * s, 0.14], 0.056],
  [[0.05, 0.275 * s, 0.16], [0.21, 0.38 * s, 0.05], 0.036],
];
// kneeling on the `k` side's knee (k: +1 right, -1 left): the other leg's knee up ahead and its foot out to its side
const KNEEL_LEGS = (k: number): [V3, V3, number][] => [
  [[0.47, -0.46 * k, 0.48], [0.09, -0.44 * k, 0.10], 0.052], [[0.31, -0.42 * k, 0.51], [0.09, -0.44 * k, 0.10], 0.052],
  [[0.08, -0.42 * k, 0.10], [0.18, -0.59 * k, 0.07], 0.036],
  [[0.03, 0.11 * k, 0.02], [-0.42, 0.10 * k, 0.12], 0.056], [[-0.42, 0.10 * k, 0.13], [-0.45, 0.2 * k, 0.02], 0.036],
];
// circles on the ground (u, v, radius): the trunk, the legs' ends, the hands reaching ahead
// (the hands ahead only while they work: picking, setting down, loading a fork, handing over, striking, blowing)
const ZONES: Record<string, (k: number) => [number, number, number][]> = {
  crouch: () => [[0.05, 0, 0.22], [0.33, 0.42, 0.1], [0.33, -0.42, 0.1], [0.14, 0.33, 0.08], [0.14, -0.33, 0.08]],
  kneel: k => [[0.0, 0, 0.22], [0.42, -0.45 * k, 0.1], [0.14, -0.52 * k, 0.09], [0.0, 0.11 * k, 0.08], [-0.22, 0.1 * k, 0.08], [-0.43, 0.14 * k, 0.11]],
  stand: () => [[0.03, 0, 0.24]],
  sit: () => [[-0.05, 0, 0.36], [0.3, 0, 0.2], [0.62, 0.12, 0.12], [0.62, -0.12, 0.12], [0.76, 0.12, 0.08], [0.76, -0.12, 0.08]],
  // (seated with the feet drawn back for someone passing in front: MAKE_WAY nearer the chair)
  sitBack: () => [[-0.05, 0, 0.36], [0.3, 0, 0.2], [0.62 - MAKE_WAY, 0.12, 0.12], [0.62 - MAKE_WAY, -0.12, 0.12], [0.76 - MAKE_WAY, 0.12, 0.08], [0.76 - MAKE_WAY, -0.12, 0.08]],
};
const HANDS: [number, number, number] = [0.55, 0, 0.2];
const WORK = new Set(['pick', 'place', 'skewer', 'give', 'take', 'strike', 'shield', 'blow', 'light']);
// a walking body (half its width with the arms' swing), the gap kept between two bodies, and between legs and pieces
export const WALK_R = 0.25, BODY_GAP = 0.05, PILE_GAP = 0.02;
// the paces a way round may be walked at (m/s): empty-handed (a brisk walk), with a light thing, with wood in both arms
export const ROUND_PACE = { empty: 1.3, light: 1.2, heavy: 1.15 };
// two walking past each other each keep this far (m) to their own right of where they would have met
export const KEEP_RIGHT = 0.35;
// two at one pile within this many seconds of each other work from sides at least this far apart (m)
export const SIDE_WINDOW = 2.5, SIDE_APART = 0.7;
// the tinder taken from this far (m) out from it, away from the kindling heaps
export const TINDER_AWAY = 0.32, TINDER_TURN = 75 * Math.PI / 180;
// the fire's smoke side, kept out of by a way planned again: a circle this far (m) downwind of the fire, this big
export const SMOKE_AT = 1.15, SMOKE_R = 0.75;
// a way planned round the woodpile keeps its middle this far from the pile's (m), with half a body's width more
export const WOODPILE_R = 0.43;

const norm2 = (v: XZ): XZ => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };
const d2 = (a: XZ, b: XZ) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const r2 = (v: number) => Math.round(v * 100) / 100, r4 = (v: number) => Math.round(v * 1e4) / 1e4;
const frame = (at: XZ, facing: XZ) => { const f = norm2(facing); return { at, f, r: [-f[1], f[0]] as XZ }; };
const world = (F: ReturnType<typeof frame>, u: number, v: number, y = 0): V3 => [F.at[0] + F.f[0] * u + F.r[0] * v, y, F.at[1] + F.f[1] * u + F.r[1] * v];
const kneeSign = (knee: string | null) => (knee === 'L' ? -1 : 1);
export function legsOf(kind: string, knee: string | null, at: XZ, facing: XZ, ground = 0): Cap[] {
  const F = frame(at, facing), L = kind === 'kneel' ? KNEEL_LEGS(kneeSign(knee)) : kind === 'crouch' ? [...SQUAT_LEGS(1), ...SQUAT_LEGS(-1)] : [];
  return L.map(([a, b, r]) => ({ a: world(F, a[0], a[1], ground + a[2]), b: world(F, b[0], b[1], ground + b[2]), r }));
}
export function zoneOf(kind: string, knee: string | null, at: XZ, facing: XZ, working = false): Circle[] {
  const F = frame(at, facing), Z = [...(ZONES[kind] ?? ZONES.stand)(kneeSign(knee)), ...(working && kind !== 'sit' ? [HANDS] : [])];
  return Z.map(([u, v, r], i) => { const p = world(F, u, v); return { centre: [p[0], p[2]] as XZ, radius: r, hands: working && i === Z.length - 1 }; });
}
// (two pairs of hands at work at once may meet: at a shared thing they reach for it from their own sides)
const gapOf = (A: Circle[], B: Circle[]) => { let g = Infinity; for (const a of A) for (const b of B) if (!(a.hands && b.hands)) g = Math.min(g, d2(a.centre, b.centre) - a.radius - b.radius); return g; };

// ---- where each camper is over the evening: walking (a way, at an even pace along it) or holding a posture somewhere
type Seg = { t0: number, t1: number, walk?: XZ[], kind?: string, at?: XZ, facing?: XZ, knee?: string | null, chair?: any, i: number, act?: string, since?: number, makeWay?: number[][] };
function occupancy(L: Action[], start: { pos: XZ, facing: XZ }, camp: any): Seg[] {
  let pos = start.pos, facing = start.facing, kind = 'stand', knee: string | null = null, chair: any = null, t = 0, since = 0;
  const out: Seg[] = [];
  const hold = (t0: number, t1: number, i: number, act = 'wait') => out.push({ t0, t1, kind, at: pos, facing, knee, chair, i, act, since, makeWay: L[i]?.target?.makeWay });
  L.forEach((a, i) => {
    const T = a.target ?? {};
    if (a.t0 > t + 1e-6) hold(t, a.t0, i);
    if (a.kind === 'walk') {
      out.push({ t0: a.t0, t1: a.t1, walk: T.path, i }); since = a.t1;
      const P = T.path, n = P.length; pos = P[n - 1]; if (n > 1) facing = norm2([P[n - 1][0] - P[n - 2][0], P[n - 1][1] - P[n - 2][1]]); kind = 'stand'; chair = null;
    } else {
      if (a.kind === 'turn' && T.facing) facing = T.facing;
      if ((a.kind === 'crouch' || a.kind === 'kneel') && T.at) { pos = T.at; facing = T.facing ?? facing; kind = a.kind; knee = T.knee ?? null; since = a.t0; }
      if (a.kind === 'wait' && T.at) { pos = T.at; if (T.facing) facing = T.facing; }
      if (a.kind === 'sit' && T.seat) { chair = camp.seats.find((s: any) => s.id === T.seat); kind = 'sit'; pos = [chair.pos[0], chair.pos[2]]; facing = [chair.facing[0], chair.facing[2]]; }
      // (getting up still takes the ground the posture took, until it is done)
      hold(a.t0, a.t1, i, a.kind);
      if (a.kind === 'stand') { kind = 'stand'; if (chair) { pos = [r2(chair.pos[0] + chair.facing[0] * 0.3), r2(chair.pos[2] + chair.facing[2] * 0.3)]; chair = null; } }
    }
    t = Math.max(t, a.t1);
  });
  out.push({ t0: t, t1: Infinity, kind, at: pos, facing, knee, chair, i: L.length });
  return out;
}
const pathLen = (p: XZ[]) => p.slice(1).reduce((s, q, i) => s + d2(p[i], q), 0);
function along(P: XZ[], u: number): XZ {
  const L = pathLen(P); let s = u * L;
  for (let i = 1; i < P.length; i++) { const l = d2(P[i - 1], P[i]); if (s <= l || i === P.length - 1) { const k = l > 0 ? Math.min(1, s / l) : 0; return [P[i - 1][0] + (P[i][0] - P[i - 1][0]) * k, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * k]; } s -= l; }
  return P[P.length - 1];
}
// the circles a camper takes on the ground at t
function circlesAt(S: Seg[], t: number): Circle[] {
  const s = S.find(x => t >= x.t0 && t < x.t1) ?? S[S.length - 1];
  if (s.walk) return [{ centre: along(s.walk, (t - s.t0) / Math.max(1e-6, s.t1 - s.t0)), radius: WALK_R }];
  if (s.kind === 'sit' && s.chair) return zoneOf((s.makeWay ?? []).some(([a, b]: number[]) => t >= a + 0.4 && t <= b - 0.4) ? 'sitBack' : 'sit', null, [s.chair.pos[0], s.chair.pos[2]], [s.chair.facing[0], s.chair.facing[2]]);
  return zoneOf(s.kind!, s.knee ?? null, s.at!, s.facing!, WORK.has(s.act ?? ''));
}

// ---- the pass
export function keepApart(actions: Action[], camp: any, obstacles: any[], fuelTimes: Map<string, { tPick: number }>, starts: any,
  { planPath, pace, pinned = null }: { planPath: (a: XZ, b: XZ, o: any[], pad?: number) => XZ[], pace: { walk: number, startStop: number }, pinned?: any }) {
  const log: string[] = [];
  const L = (who: string) => actions.filter(a => a.actor === who).sort((a, b) => a.t0 - b.t0);
  const occ = (who: string) => occupancy(L(who), starts[who], camp);
  // (pinned: a squat taken down onto one knee instead (the knee that goes down), and the getting up after it from there:
  // reaching to the far side of a heap squatting, the trunk bowed over it with the hat down by the sticks)
  for (const [key, knee] of Object.entries(pinned?.kneel ?? {}) as [string, string][]) {
    const [who, t0s] = key.split('@'), A = L(who), j = A.findIndex(a => a.kind === 'crouch' && Math.abs(a.t0 - +t0s) < 0.02);
    if (j < 0) continue;
    A[j].kind = 'kneel'; A[j].target = { ...A[j].target, knee };
    const up = A.slice(j + 1).find(a => a.kind === 'stand'); if (up?.target?.from === 'crouch') up.target = { ...up.target, from: 'kneel' };
    log.push(`${who} at ${t0s}: down on the ${knee} knee (pinned)`);
  }
  // the pieces lying on the piles (each until it is picked up), and the cooler's box (no knee into it either)
  const pieces = [...camp.woodpile.pieces, ...camp.kindling.pieces, ...(camp.kindling.tinder ? [{ ...camp.kindling.tinder, type: 'tinder', length: camp.kindling.tinder.size?.[0] ?? 0.16, diameter: 0.092, quat: [0, 0, -Math.SQRT1_2, Math.SQRT1_2] }] : [])]
    .map((p: any) => ({ id: p.id, until: fuelTimes.get(p.id)?.tPick ?? Infinity, shape: shapeOf(p.type, p.length, p.diameter, { pos: p.pos, quat: p.quat }) }));
  const co = camp.props.cooler, cy = (co.yaw ?? 0) * Math.PI / 180;
  const coolerBox: Shape = { kind: 'box', c: [co.pos[0], co.pos[1] + co.size[1] / 2, co.pos[2]], ax: [[Math.cos(cy), 0, -Math.sin(cy)], [0, 1, 0], [Math.sin(cy), 0, Math.cos(cy)]], h: [co.size[0] / 2, co.size[1] / 2, co.size[2] / 2] };
  const legsInto = (kind: string, knee: string | null, at: XZ, facing: XZ, t: number) => {
    let worst = -Infinity;
    for (const c of legsOf(kind, knee, at, facing)) {
      for (const p of pieces) if (p.until > t) worst = Math.max(worst, capsuleInto(c.a, c.b, c.r, p.shape));
      worst = Math.max(worst, capsuleInto(c.a, c.b, c.r, coolerBox));
    }
    return worst;
  };
  const near = (p: XZ, o: any) => o && d2(p, o.centre) < o.radius + 0.9;
  const pileOf = (p: XZ) => obstacles.find((o: any) => (o.id === 'woodpile' || o.id === 'kindling' || o.id === 'cooler') && near(p, o));
  // a stance and what follows it, moved to S facing F: the walk there ends at S and the one away sets off from it (each
  // in its own time), a turn before it faces F, the getting up and the waits there are from S
  const dirty = new Set<Action>(), into = new Map<Action, XZ>();
  // (each way as the schedule had it: a way planned again never goes nearer the fire than it did)
  const orig = new Map(actions.filter(a => a.kind === 'walk').map(a => [a, a.target.path as XZ[]]));
  const nearestFire = (P: XZ[]) => { let m = Infinity; for (let i = 1; i < P.length; i++) for (let k = 0; k <= 20; k++) { const q = [P[i - 1][0] + (P[i][0] - P[i - 1][0]) * k / 20, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * k / 20] as XZ; m = Math.min(m, Math.hypot(q[0], q[1])); } return m; };
  const moveStance = (who: string, j: number, S: XZ, F: XZ) => {
    const A = L(who), st = A[j];
    st.target = { ...st.target, at: S, facing: [r4(F[0]), r4(F[1])] };
    for (let m = j - 1; m >= 0 && m >= j - 4; m--) {
      const b = A[m];
      if (b.kind === 'turn') b.target = { ...b.target, facing: [r4(F[0]), r4(F[1])] };
      if (b.kind === 'walk') { const P = b.target.path.slice(); P[P.length - 1] = S; b.target = { ...b.target, path: P }; dirty.add(b); if (m === j - 1 || A.slice(m + 1, j).every(x => x.kind === 'look-at')) into.set(b, F); break; }
      if (!['turn', 'look-at', 'wait'].includes(b.kind)) break;
    }
    for (let m = j + 1; m < A.length; m++) {
      const b = A[m];
      if ((b.kind === 'stand' || b.kind === 'wait') && b.target?.at) b.target = { ...b.target, at: S };
      if (b.kind === 'walk') { const P = b.target.path.slice(); P[0] = S; b.target = { ...b.target, path: P }; dirty.add(b); break; }
    }
  };
  // (a way's obstacles: the camp's, the fire ring given a wide berth where the way already gave it one)
  // (and round the woodpile by its pieces' own reach, WOODPILE_R, not the narrower circle the schedule walks: feet went in)
  // (and round any piece the baked motion showed a foot of this way going into: pinned, keyed by the actor and a moment of
  // the way)
  const pieceAt = (id: string) => [...camp.woodpile.pieces, ...camp.kindling.pieces].find((p: any) => p.id === id);
  const avoidFor = (w: Action) => Object.entries(pinned?.walks ?? {}).flatMap(([key, ids]: [string, any]) => { const [who, ts] = key.split('@'); return who === w.actor && +ts >= w.t0 - 0.3 && +ts <= w.t1 + 0.3 ? ids : []; })
    .map((id: string) => pieceAt(id)).filter(Boolean).map((p: any) => ({ id: 'piece', centre: [p.pos[0], p.pos[2]] as XZ, radius: p.length / 2 + 0.05 }));
  // (and, once the logs are on, out of the smoke's side of the fire where the way did not already go there: round the
  // fire's downwind side then a way runs through the smoke and the heat)
  const toward = (() => { const Wd = camp.wind; if (!Wd?.bearing?.length) return 160; let sx = 0, sz = 0; for (let k = Math.max(0, Math.round(-Wd.t0 / Wd.dt)); k < Wd.bearing.length; k++) { sx += Math.sin(Wd.bearing[k] * Math.PI / 180); sz += Math.cos(Wd.bearing[k] * Math.PI / 180); } return Math.atan2(sx, sz) * 180 / Math.PI; })();
  const logsOn = Math.min(...[...fuelTimes].filter(([id]) => /^log/.test(id)).map(([, f]) => f.tPick), Infinity);
  const smoke = { id: 'smoke', centre: [r2(Math.sin(toward * Math.PI / 180) * SMOKE_AT), r2(-Math.cos(toward * Math.PI / 180) * SMOKE_AT)] as XZ, radius: SMOKE_R };
  const inSmoke = (P: XZ[]) => P.some((q, i) => i > 0 && [0, 0.25, 0.5, 0.75, 1].some(k => d2([P[i - 1][0] + (q[0] - P[i - 1][0]) * k, P[i - 1][1] + (q[1] - P[i - 1][1]) * k], smoke.centre) < smoke.radius));
  const campObs = (w: Action) => { const near = orig.has(w) ? nearestFire(orig.get(w)!) : 0, sm = w.t0 > logsOn && !inSmoke(orig.get(w) ?? w.target.path) ? [smoke] : []; return [...obstacles.map((o: any) => (o.id === 'ring' ? { ...o, radius: Math.max(o.radius, w.target?.wide ? 1.2 : 0, near - 0.22) } : o.id === 'woodpile' ? { ...o, radius: Math.max(o.radius, WOODPILE_R) } : o)), ...avoidFor(w), ...sm]; };
  // (a way into a squat or a kneel with no turn after it arrives facing the way the body will face there: its last
  // APPROACH m straight along it)
  const planInto = (from: XZ, S: XZ, F: XZ | undefined, obs: any[]) => (F ? [...planPath(from, [r2(S[0] - F[0] * APPROACH), r2(S[1] - F[1] * APPROACH)], obs), S] : planPath(from, S, obs));
  // (the pace a way may be walked at: empty-handed, with a light thing, or with wood held in both arms)
  const paceFor = (w: Action) => {
    if (!w.target?.carry?.length) return ROUND_PACE.empty;
    const heavy = actions.some(a => a.actor === w.actor && a.kind === 'pick' && a.t1 <= w.t0 + 1e-6 && ['two-hands', 'armful'].includes(a.target?.hold) && (a.target?.pieces ?? []).some((id: string) => w.target.carry.includes(id)));
    return heavy ? ROUND_PACE.heavy : ROUND_PACE.light;
  };

  // ---- 1. a hand-over to one kneeling at work: the giver waits standing behind the taker's free side
  for (const give of actions.filter(a => a.kind === 'give' && (a.target?.to === 'camperA' || a.target?.to === 'camperB'))) {
    const G = L(give.actor), gi = G.indexOf(give);
    let j = gi - 1; while (j >= 0 && !['crouch', 'kneel'].includes(G[j].kind)) { if (G[j].kind === 'walk') { j = -1; break; } j--; }
    if (j < 0) continue;
    const take = L(give.target.to).filter(a => a.t0 <= give.t0 + 0.5 && ['kneel', 'crouch'].includes(a.kind)).pop(); if (!take) continue;
    const Fk = frame(take.target.at, take.target.facing), side = (actions.find(a => a.kind === 'take' && a.actor === give.target.to && Math.abs(a.t0 - give.t0) < 0.5)?.target?.hand ?? 'L') === 'L' ? -1 : 1;
    const p = world(Fk, -GIVE_BACK, side * GIVE_SIDE), S: XZ = [r2(p[0]), r2(p[2])];
    const F = norm2([-S[0], -S[1]]);
    const st = G[j]; st.kind = 'wait'; st.target = { at: S, facing: [r4(F[0]), r4(F[1])], for: 'hand-over' };
    for (let m = j + 1; m < G.length && m <= gi + 4; m++) { const b = G[m]; if (b.kind === 'stand') { b.kind = 'wait'; b.target = { at: S, for: 'step away' }; } if (b.kind === 'walk') break; }
    moveStance(give.actor, j, S, F);
    log.push(`${give.actor} waits standing at ${S} to hand ${give.target.item} over`);
  }

  // ---- 2a. the tinder bundle, lying among the kindling heaps, taken from the side away from them: its squat TINDER_AWAY
  // out from it straight away from the heaps' middle, facing it (from the heaps' side, the feet were among the pencils)
  {
    const tb = camp.kindling.tinder, heaps = camp.kindling.heaps ?? [];
    if (tb && heaps.length) for (const who of ['camperA', 'camperB']) {
      const A = L(who), j = A.findIndex((a, m) => a.kind === 'crouch' && A[m + 1]?.kind === 'pick' && (A[m + 1].target?.pieces ?? []).includes('tinder'));
      if (j < 0) continue;
      const c: XZ = [heaps.reduce((s0: number, h: any) => s0 + h.centre[0], 0) / heaps.length, heaps.reduce((s0: number, h: any) => s0 + h.centre[2], 0) / heaps.length];
      // (turned toward the side the way there comes from, up to TINDER_TURN, so the way does not go round the tinder and
      // double back into the squat)
      const away0 = norm2([tb.pos[0] - c[0], tb.pos[2] - c[1]]), wIn0 = A.slice(0, j).reverse().find(a => a.kind === 'walk'), from: XZ = wIn0 ? wIn0.target.path[0] : starts[who].pos;
      const toFrom = norm2([from[0] - tb.pos[0], from[1] - tb.pos[2]]), ang = Math.atan2(away0[0] * toFrom[1] - away0[1] * toFrom[0], away0[0] * toFrom[0] + away0[1] * toFrom[1]), rot = Math.max(-TINDER_TURN, Math.min(TINDER_TURN, ang));
      const away: XZ = [away0[0] * Math.cos(rot) - away0[1] * Math.sin(rot), away0[0] * Math.sin(rot) + away0[1] * Math.cos(rot)], S: XZ = [r2(tb.pos[0] + away[0] * TINDER_AWAY), r2(tb.pos[2] + away[1] * TINDER_AWAY)];
      moveStance(who, j, S, [-away[0], -away[1]]);
      const wIn = A.slice(0, j).reverse().find(a => a.kind === 'walk'); if (wIn && A.slice(A.indexOf(wIn) + 1, j).every(x => x.kind === 'look-at')) into.set(wIn, [-away[0], -away[1]]);
      log.push(`${who} takes the tinder from ${S}, away from the heaps`);
    }
  }
  // ---- 2b. a stand-back toss made standing beside a heap: its feet off the heap's pieces, the spot turned round the fire
  // at the same distance, a few degrees at a time
  for (const who of ['camperA', 'camperB']) {
    const A = L(who);
    for (let j = 0; j < A.length; j++) {
      const st = A[j]; if (!(st.kind === 'wait' && st.target?.standBack && st.target?.at && st.target?.facing)) continue;
      const near0 = (S: XZ, F: XZ) => { let worst = -Infinity; const Fr = frame(S, F); for (const sg of [1, -1]) { const a = world(Fr, -0.06, sg * 0.12, 0.08), b = world(Fr, 0.24, sg * 0.15, 0.04); for (const p of pieces) if (p.until > st.t0 - 1.5) worst = Math.max(worst, capsuleInto(a, b, 0.05, p.shape)); } return worst; };
      const S0: XZ = st.target.at; if (near0(S0, st.target.facing) <= -PILE_GAP) continue;
      const R = Math.hypot(S0[0], S0[1]), b0 = Math.atan2(S0[1], S0[0]);
      let best: XZ | null = null;
      for (let k = 1; k <= 8 && !best; k++) for (const sg of [1, -1]) { const b = b0 + sg * k * 4 * Math.PI / 180, S: XZ = [r2(Math.cos(b) * R), r2(Math.sin(b) * R)], F = norm2([-S[0], -S[1]]); if (near0(S, F) <= -PILE_GAP) { best = S; break; } }
      if (!best) continue;
      const F = norm2([-best[0], -best[1]]);
      moveStance(who, j, best, F);
      log.push(`${who} stands back at t ${st.t0} from ${best} (from ${S0}: its feet were on a heap's piece)`);
    }
  }
  // ---- 2. the piles and the cooler: legs clear of the pieces; two at once, the second from another side
  const reachOf = (a: Action) => {
    const T = a.target ?? {}, id = T.pieces?.[0] ?? T.piece ?? T.prop;
    const p = camp.woodpile.pieces.find((x: any) => x.id === id) ?? camp.kindling.pieces.find((x: any) => x.id === id) ?? (id === 'tinder' ? camp.kindling.tinder : null)
      ?? (camp.props.roastingSticks ?? []).find((x: any) => x.id === id);
    if (!p) return null;
    const q = p.pos ?? [(p.handle[0] + p.tip[0]) / 2, 0, (p.handle[2] + p.tip[2]) / 2];
    return [q[0], q[2]] as XZ;
  };
  // (the middle of every piece taken from a pile in one squat: faced, and reached no further than from where it was; aimed
  // at the first piece only, the squat turned away from the rest and the trunk came down onto a thigh reaching for them)
  const middleOf = (works: Action[]) => {
    const P = works.filter(a => a.kind === 'pick').flatMap(a => (a.target?.pieces ?? []).map((id: string) => reachOf({ ...a, target: { pieces: [id] } }))).filter(Boolean) as XZ[];
    return P.length ? [P.reduce((s, q) => s + q[0], 0) / P.length, P.reduce((s, q) => s + q[1], 0) / P.length] as XZ : null;
  };
  // (two squatting at the cooler at once, each loading a fork: the one whose fork leans further along the cooler toward an
  // end works from that end, facing along the lid; the other from in front, over toward the other end)
  {
    const cx: XZ = [Math.cos(cy), -Math.sin(cy)], cz: XZ = [Math.sin(cy), Math.cos(cy)], c0: XZ = [co.pos[0], co.pos[2]];
    const at = (x: number, z: number): XZ => [r2(c0[0] + cx[0] * x + cz[0] * z), r2(c0[1] + cx[1] * x + cz[1] * z)];
    const atCooler = (who: string) => L(who).map((a, j) => ({ a, j })).filter(({ a }) => a.kind === 'crouch' && a.target?.at && d2(a.target.at, c0) < 1.0);
    for (const { a: sa, j: ja } of atCooler('camperA')) for (const { a: sb, j: jb } of atCooler('camperB')) {
      if (Math.abs(sa.t0 - sb.t0) > 3) continue;
      const forkOf = (who: string, j: number) => { const p = L(who).slice(j + 1, j + 3).find(x => x.kind === 'pick' && x.target?.prop); return (camp.props.roastingSticks ?? []).find((f: any) => f.id === p?.target?.prop); };
      const fa = forkOf('camperA', ja), fb = forkOf('camperB', jb); if (!fa || !fb) continue;
      const xa = (fa.handle[0] - c0[0]) * cx[0] + (fa.handle[2] - c0[1]) * cx[1], xb = (fb.handle[0] - c0[0]) * cx[0] + (fb.handle[2] - c0[1]) * cx[1];
      const [endWho, endJ, frontWho, frontJ, sg] = xb >= xa ? ['camperB', jb, 'camperA', ja, 1] : ['camperA', ja, 'camperB', jb, -1];
      const hl = co.size[0] / 2, hd = co.size[2] / 2;
      const E = at(sg * (hl + COOLER_END), COOLER_END_Z), Fr = at(-sg * COOLER_FRONT_SIDE, hd + COOLER_FRONT);
      const pack: XZ = [camp.props.hotdogPack.pos[0], camp.props.hotdogPack.pos[2]];
      moveStance(endWho, endJ, E, norm2([-sg * cx[0], -sg * cx[1]]));
      moveStance(frontWho, frontJ, Fr, norm2([pack[0] - Fr[0], pack[1] - Fr[1]]));
      // (placed so, as a pair: not moved again one by one below)
      for (const [w_, j_] of [[endWho, endJ], [frontWho, frontJ]] as [string, number][]) L(w_)[j_].target.paired = true;
      log.push(`at the cooler at once: ${endWho} from its end ${E}, ${frontWho} in front ${Fr}`);
    }
  }
  // (in the order they come: one already there keeps its place, the one to come works round it)
  const stances = actions.filter(a => (a.actor === 'camperA' || a.actor === 'camperB') && ['crouch', 'kneel'].includes(a.kind) && a.target?.at).sort((a, b) => a.t0 - b.t0);
  for (const st0 of stances) {
    const who = st0.actor, A = L(who), other = who === 'camperA' ? 'camperB' : 'camperA';
    {
      const j = A.indexOf(st0), st = st0;
      const pile = pileOf(st.target.at); if (!pile || st.target.paired) continue;
      let k = j + 1; while (k < A.length && !['stand', 'walk'].includes(A[k].kind)) k++;
      const t0 = st.t0, t1 = (A[k]?.t1 ?? st.t1), work = A.slice(j + 1, k).find(a => ['pick', 'place', 'skewer', 'rotate-stick'].includes(a.kind));
      // (only a squat or a kneel to take things from a pile or the cooler, or to put a prop back: where things are set into
      // the fire is the heat's and the smoke's to say)
      if (!work || !(work.kind === 'pick' || work.kind === 'skewer' || (work.kind === 'place' && work.target?.type === 'prop'))) continue;
      const busy = (t: number) => A.slice(j + 1, k).some(a => WORK.has(a.kind) && t >= a.t0 && t < a.t1);
      const aim = middleOf(A.slice(j + 1, k)) ?? (work && reachOf(work)) ?? [st.target.at[0] + st.target.facing[0] * 0.5, st.target.at[1] + st.target.facing[1] * 0.5] as XZ;
      const O = occ(other);
      // (against where the other is held in a posture from a moment before to a moment after: one arriving as the other
      // leaves too; a way walked past is the walks' to go round)
      const clashAt = (S: XZ, F: XZ) => { let g = Infinity; for (let t = t0 - 0.8; t <= t1 + 0.8; t += 0.1) { const s = O.find(x => t >= x.t0 && t < x.t1); if (!s || s.walk || (s.since ?? 0) > t0) continue; g = Math.min(g, gapOf(zoneOf(st.kind, st.target.knee, S, F, busy(t)), circlesAt(O, t))); } return g; };
      // (and the walks there and away still at a walking pace in their own times)
      const wIn = A.slice(0, j).reverse().find(a => a.kind === 'walk'), wOut = A.slice(k).find(a => a.kind === 'walk');
      // (and clear of the other near the pile then, walking or held in a posture, in the last and first 1.5 s of it: one
      // arriving as the other leaves, or coming in past the other kneeling at the fire)
      const walkable = (S: XZ, F: XZ) => [[wIn, 1], [wOut, 0]].every(([w, end]: any) => {
        if (!w) return true;
        const P = w.target.path, Q = end ? planInto(P[0], S, F, campObs(w)) : planPath(S, P[P.length - 1], campObs(w)), dw = w.t1 - w.t0;
        if (pathLen(Q) / dw > paceFor(w)) return false;
        for (let t = end ? w.t1 - 1.5 : w.t0; t <= (end ? w.t1 : w.t0 + 1.5); t += 0.1) { const s = O.find(x => t >= x.t0 && t < x.t1); if (s && gapOf([{ centre: along(Q, Math.max(0, Math.min(1, (t - w.t0) / dw))), radius: WALK_R }], circlesAt(O, t)) < (s.walk ? 0 : -HELD_SLACK)) return false; }
        return true;
      });
      // (one at the same pile just before or just after: another side of it, SIDE_APART away, so the one arriving does not
      // walk into where the other is getting up and going)
      const near = L(other).filter((b, m, B) => ['crouch', 'kneel'].includes(b.kind) && b.t0 <= t0 && b.target?.at && pileOf(b.target.at)?.id === pile.id && (() => { let q = m + 1; while (q < B.length && !['stand', 'walk'].includes(B[q].kind)) q++; const e = B[q]?.t1 ?? b.t1; return b.t0 < t1 + SIDE_WINDOW && e > t0 - SIDE_WINDOW; })()).map(b => b.target.at as XZ);
      // (at the kindling heaps, lying close in a row, the squat is placed by the model with a wider gap, HEAP_GAP: pushed
      // back from one heap, the feet went into the next)
      const heap = pile.id === 'kindling';
      const ok = (S: XZ, F: XZ) => legsInto(st.kind, st.target.knee, S, F, t0) <= -(heap ? HEAP_GAP : PILE_GAP) && near.every(q => d2(S, q) >= SIDE_APART) && clashAt(S, F) >= BODY_GAP && walkable(S, F);
      const S0: XZ = st.target.at, F0: XZ = norm2(st.target.facing);
      // (the body faces there the way the walk arrives when no turn follows it: the walk's last stretch along the facing)
      if (wIn && A.slice(A.indexOf(wIn) + 1, j).every(x => x.kind === 'look-at')) { into.set(wIn, F0); dirty.add(wIn); }
      if (ok(S0, F0)) continue;
      // (only its legs in a piece, by the model of them: left where it is for the baked motion's own contact check to say,
      // and moved straight back from the piece by what it measured (pinned, below); turning round what it reaches for
      // changes the whole reach, and the model's legs are a squat's, not the steps into it)
      if (!heap && clashAt(S0, F0) >= BODY_GAP && near.every(q => d2(S0, q) >= SIDE_APART)) continue;
      // candidates: back along the way it faces, then round what it reaches for, at the same reach and further, facing it
      const R0 = d2(S0, aim), b0 = Math.atan2(S0[1] - aim[1], S0[0] - aim[0]);
      const cands: { S: XZ, F: XZ, cost: number }[] = [];
      for (let db = 0; db <= Math.PI + 1e-9; db += Math.PI / 24) for (const sg of db ? [1, -1] : [1]) for (let dr = 0; dr <= 0.36; dr += 0.02) {
        const b = b0 + sg * db, R = R0 + dr, S: XZ = [r2(aim[0] + Math.cos(b) * R), r2(aim[1] + Math.sin(b) * R)], F = norm2([aim[0] - S[0], aim[1] - S[1]]);
        if (obstacles.some((o: any) => o.id !== pile.id && d2(S, o.centre) < o.radius + 0.2)) continue;
        if (d2(S, [camp.dogSpot.pos[0], camp.dogSpot.pos[2]]) < 0.9) continue;
        cands.push({ S, F, cost: dr * 2 + db * 0.5 + d2(S, S0) * 0.5 });
      }
      cands.sort((a, b) => a.cost - b.cost);
      const best = cands.find(c => ok(c.S, c.F));
      if (!best) {
        const legs0 = legsInto(st.kind, st.target.knee, S0, F0, t0), cl0 = clashAt(S0, F0);
        const bl = Math.min(...cands.map(c => legsInto(st.kind, st.target.knee, c.S, c.F, t0))), bc = Math.max(...cands.map(c => clashAt(c.S, c.F)));
        log.push(`${who} ${st.kind} at ${S0} (t ${st.t0}): no clear spot found (here legs ${legs0.toFixed(3)} clash ${cl0.toFixed(3)}; best legs ${bl.toFixed(3)}, best clash ${bc.toFixed(3)}, ${cands.length} tried)`); continue;
      }
      moveStance(who, j, best.S, best.F);
      log.push(`${who} ${st.kind} at t ${st.t0}: ${S0} -> ${best.S} (reach ${d2(best.S, aim).toFixed(2)} from ${R0.toFixed(2)})`);
    }
  }

  // (pinned from the baked motion's contact check: a squat or a kneel whose legs went into a piece, moved back from it by
  // that much more; keyed by the actor and the squat's start)
  for (const [key, back] of Object.entries(pinned?.stances ?? {}) as [string, number][]) {
    const [who, t0s] = key.split('@'), A = L(who), j = A.findIndex(a => ['crouch', 'kneel'].includes(a.kind) && Math.abs(a.t0 - +t0s) < 0.02);
    if (j < 0) continue;
    const st = A[j], F = norm2(st.target.facing), S: XZ = [r2(st.target.at[0] - F[0] * back), r2(st.target.at[1] - F[1] * back)];
    moveStance(who, j, S, F);
    const wIn = A.slice(0, j).reverse().find(a => a.kind === 'walk'); if (wIn && A.slice(A.indexOf(wIn) + 1, j).every(x => x.kind === 'look-at')) into.set(wIn, F);
    log.push(`${who} ${st.kind} at t ${st.t0}: back ${back} m from a piece it went into (pinned) -> ${S}`);
  }
  // (and pinned offsets: moved straight away from the piece it went into, the facing kept; at the kindling heaps, turned
  // to face the middle of what it takes again)
  for (const [key, off] of Object.entries(pinned?.offsets ?? {}) as [string, number[]][]) {
    const [who, t0s] = key.split('@'), A = L(who), j = A.findIndex(a => ['crouch', 'kneel'].includes(a.kind) && Math.abs(a.t0 - +t0s) < 0.02);
    if (j < 0) continue;
    const st = A[j], S: XZ = [r2(st.target.at[0] + off[0]), r2(st.target.at[1] + off[1])];
    let k = j + 1; while (k < A.length && !['stand', 'walk'].includes(A[k].kind)) k++;
    const mid = pileOf(st.target.at)?.id === 'kindling' ? middleOf(A.slice(j + 1, k)) : null;
    const F = mid ? norm2([mid[0] - S[0], mid[1] - S[1]]) : norm2(st.target.facing);
    moveStance(who, j, S, F);
    log.push(`${who} ${st.kind} at t ${st.t0}: ${off} m away from a piece it went into (pinned) -> ${S}`);
  }
  // (the ways to and from a moved stance planned again round the camp, and any pinned to go round a piece)
  for (const w of actions) if (w.kind === 'walk' && avoidFor(w).length) dirty.add(w);
  // (a stub of a last or first stretch, a few centimetres turned off the way, is left out: the feet turned on it and slid)
  const unstub = (P: XZ[]) => { let Q = P.slice(); if (Q.length > 2 && d2(Q[Q.length - 2], Q[Q.length - 1]) < STUB) Q.splice(Q.length - 2, 1); if (Q.length > 2 && d2(Q[0], Q[1]) < STUB) Q.splice(1, 1); return Q; };
  for (const w of dirty) w.target = { ...w.target, path: into.get(w) ? planInto(w.target.path[0], w.target.path[w.target.path.length - 1], into.get(w), campObs(w)) : unstub(planPath(w.target.path[0], w.target.path[w.target.path.length - 1], campObs(w))) };

  // ---- 3. the walks round where the other camper is, in the same time: round a posture held (its ground taken as an
  // obstacle), or, two walking past each other, each keeping to its own right where they meet; with a wide berth of a
  // burning fire where the way had one, else nearer it if only that way is at a walking pace
  for (let it = 0; it < 3; it++) for (const who of ['camperA', 'camperB']) {
    const A = L(who), other = who === 'camperA' ? 'camperB' : 'camperA', O = occ(other);
    for (const w of A) {
      if (w.kind !== 'walk') continue;
      const P0: XZ[] = w.target.path, dur = w.t1 - w.t0;
      const posAt = (P: XZ[], t: number) => along(P, Math.max(0, Math.min(1, (t - w.t0) / dur)));
      const gapOn = (P: XZ[]) => { let g = Infinity, tc = w.t0; for (let t = w.t0; t <= w.t1; t += 0.05) { const x = gapOf([{ centre: posAt(P, t), radius: WALK_R }], circlesAt(O, t)); if (x < g) { g = x; tc = t; } } return { g, tc }; };
      const g0 = gapOn(P0); if (g0.g >= BODY_GAP) continue;
      const vmax = paceFor(w);
      const oseg = O.find(x => g0.tc >= x.t0 && g0.tc < x.t1), walking = !!oseg?.walk;
      // (two walking past each other: each keeps to its own right of where they would have met, through a point KEEP_RIGHT
      // out from its old way there)
      const keepRight = (v: Action, tc: number, ring: boolean) => {
        const Pv: XZ[] = v.target.path, dv = v.t1 - v.t0, at_ = (t: number) => along(Pv, Math.max(0, Math.min(1, (t - v.t0) / dv)));
        // (out to the right over the stretch where they pass: from 0.8 s before to 0.8 s after)
        const ms = [tc - 0.8, tc + 0.8].map(tt => { const t_ = Math.max(v.t0, Math.min(v.t1, tt)), p = at_(t_), q = at_(Math.min(v.t1, t_ + 0.15)), pb = at_(Math.max(v.t0, t_ - 0.15)), d = norm2([q[0] - pb[0], q[1] - pb[1]]); return [r2(p[0] - d[1] * KEEP_RIGHT), r2(p[1] + d[0] * KEEP_RIGHT)] as XZ; });
        const base = ring ? campObs(v) : obstacles, pts = [Pv[0], ...ms, Pv[Pv.length - 1]];
        return pts.slice(1).reduce((acc: XZ[], b, i) => [...acc, ...planPath(pts[i], b, base).slice(i ? 1 : 0)], []);
      };
      if (walking) {
        const v = L(other)[oseg!.i];
        const pairGap = (P: XZ[], Q: XZ[]) => { let g = Infinity; for (let t = Math.max(w.t0, v.t0); t <= Math.min(w.t1, v.t1); t += 0.05) g = Math.min(g, d2(posAt(P, t), along(Q, (t - v.t0) / (v.t1 - v.t0))) - 2 * WALK_R); return g; };
        const P = keepRight(w, g0.tc, true), Q = keepRight(v, g0.tc, true), gp = pairGap(P, Q);
        if (pathLen(P) / dur > vmax || pathLen(Q) / (v.t1 - v.t0) > paceFor(v) || gp < Math.min(BODY_GAP, g0.g + 0.05)) {
          // (crossing rather than passing: this one goes behind the other, round where the other is about then)
          const obs: any[] = campObs(w).slice();
          for (let t = g0.tc - 0.7; t <= g0.tc + 0.7; t += 0.1) for (const c of circlesAt(O, t)) obs.push({ centre: c.centre, radius: c.radius + WALK_R + BODY_GAP - 0.2 });
          const B_ = planInto(P0[0], P0[P0.length - 1], into.get(w), obs), gb = gapOn(B_).g;
          if (pathLen(B_) / dur <= vmax && gb >= Math.min(BODY_GAP, g0.g + 0.1)) { w.target = { ...w.target, path: B_, round: true }; dirty.add(w); log.push(`${who} walk ${w.t0}-${w.t1}: crossing ${other}'s way, behind (gap ${g0.g.toFixed(2)} -> ${gb.toFixed(2)})`); continue; }
          log.push(`${who} walk ${w.t0}-${w.t1}: passing ${other} at ${g0.tc.toFixed(2)}, no way at a walking pace (gap ${gp.toFixed(2)}, ${(pathLen(P) / dur).toFixed(2)} and ${(pathLen(Q) / (v.t1 - v.t0)).toFixed(2)} m/s; behind ${gb.toFixed(2)} at ${(pathLen(B_) / dur).toFixed(2)} m/s)`); continue;
        }
        w.target = { ...w.target, path: P, round: true }; v.target = { ...v.target, path: Q, round: true }; dirty.add(w); dirty.add(v);
        log.push(`${who} walk ${w.t0}-${w.t1} and ${other}'s ${v.t0}-${v.t1}: each to its right as they pass (gap ${g0.g.toFixed(2)} -> ${gp.toFixed(2)})`);
        continue;
      }
      const tryWith = (ring: boolean) => {
        const obs: any[] = (ring ? campObs(w) : obstacles).slice();
        for (let t = w.t0 - 0.2; t <= w.t1 + 0.2; t += 0.1) for (const c of circlesAt(O, t)) if (d2(c.centre, posAt(P0, t)) < 1.6) obs.push({ centre: c.centre, radius: c.radius + WALK_R + BODY_GAP - 0.2 });
        return planInto(P0[0], P0[P0.length - 1], into.get(w), obs);
      };
      let P = tryWith(true), g = gapOn(P).g;
      if (pathLen(P) / dur > vmax && w.target.wide) { const Q = tryWith(false), gq = gapOn(Q).g; if (pathLen(Q) / dur <= vmax && gq >= Math.min(g, BODY_GAP)) { P = Q; g = gq; } }
      const Lp = pathLen(P);
      if ((Lp / dur > vmax || g < BODY_GAP) && oseg?.kind === 'sit' && oseg.chair) {
        // (past someone seated, whose feet are in the way: the old way, the feet drawn back as it passes)
        const sa = L(other)[oseg.i], win = [r2(g0.tc - 1.0), r2(g0.tc + 0.8)], old = sa.target.makeWay ?? [];
        if (!old.some(([a, b]: number[]) => a <= win[0] + 0.3 && b >= win[1] - 0.3)) sa.target = { ...sa.target, makeWay: [...old, win] };
        // (and the way planned again past the feet drawn back)
        const O2 = occ(other), gapIn = (P: XZ[]) => { let m = Infinity; for (let t = w.t0; t <= w.t1; t += 0.05) m = Math.min(m, gapOf([{ centre: posAt(P, t), radius: WALK_R }], circlesAt(O2, t))); return m; };
        const obs: any[] = campObs(w).slice();
        for (let t = w.t0 - 0.2; t <= w.t1 + 0.2; t += 0.1) for (const c of circlesAt(O2, t)) if (d2(c.centre, posAt(P0, t)) < 1.6) obs.push({ centre: c.centre, radius: c.radius + WALK_R + BODY_GAP - 0.2 });
        const P2 = planInto(P0[0], P0[P0.length - 1], into.get(w), obs), g1 = gapIn(P0), g2 = gapIn(P2);
        if (pathLen(P2) / dur <= vmax && g2 > g1 + 0.02) { w.target = { ...w.target, path: P2, round: true }; dirty.add(w); }
        log.push(`${who} walk ${w.t0}-${w.t1}: past ${other} seated, who draws the feet back ${win} (gap ${g0.g.toFixed(2)} -> ${Math.max(g1, pathLen(P2) / dur <= vmax ? g2 : -9).toFixed(2)})`);
        continue;
      }
      if (Lp / dur > vmax || !(g >= BODY_GAP || g > g0.g + 0.05)) { log.push(`${who} walk ${w.t0}-${w.t1}: no way round at a walking pace (${(Lp / dur).toFixed(2)} m/s, gap ${g0.g.toFixed(2)} at ${g0.tc.toFixed(2)}, round ${g.toFixed(2)})`); continue; }
      w.target = { ...w.target, path: P, round: true }; dirty.add(w);
      log.push(`${who} walk ${w.t0}-${w.t1}: round the other (${pathLen(P0).toFixed(2)} -> ${Lp.toFixed(2)} m, gap ${g0.g.toFixed(2)} -> ${g.toFixed(2)})`);
    }
  }
  // (a changed way's pace from its length and its time; one now too short for its time is walked at a walking pace, the
  // time left over spent looking where it goes before setting off, so that it arrives as it was to (arriving early and
  // standing there looking, the body seemed to wait for its cue))
  for (const w of dirty) {
    const Lp = pathLen(w.target.path), slot = w.t1 - w.t0, nat = Math.max(1.0, Lp / pace.walk + pace.startStop);
    w.target = { ...w.target, speed: r2(Lp / slot) };
    if (Lp / slot >= SLOW_PACE || slot <= nat + 0.25) continue;
    const end = w.target.path[w.target.path.length - 1], start = w.target.path[0];
    { const t0 = w.t0; w.t0 = r2(w.t1 - nat); actions.push({ actor: w.actor, t0, t1: w.t0, kind: 'look-at', target: { what: 'ahead', at: [end[0], 0.6, end[1]], standing: true } }); }
    w.target = { ...w.target, speed: r2(Lp / (w.t1 - w.t0)) };
    log.push(`${w.actor} walk from ${start} to ${end}: ${Lp.toFixed(2)} m at a walking pace, the rest of its time looking`);
  }
  actions.sort((a, b) => a.t0 - b.t0 || (a.actor < b.actor ? -1 : 1));
  return log;
}
// a hand-over to one kneeling: the giver this far behind the taker and this far out to the side of the taking hand (m)
export const GIVE_BACK = 0.7, GIVE_SIDE = 0.5;
// two at the cooler at once: the one at its end this far (m) out from it and this far back along it (behind its middle);
// the one in front this far out from its front and
// this far along it toward the other end from its middle
export const COOLER_END = 0.65, COOLER_END_Z = -0.35, COOLER_FRONT = 0.45, COOLER_FRONT_SIDE = 0.4;
// a way walked slower than this (m/s) is walked at a walking pace and the rest of its time spent looking
export const SLOW_PACE = 0.45;
// a way's first or last stretch shorter than this (m) is left out
export const STUB = 0.2;
// the gap the legs' model keeps from the pieces at the kindling heaps (m)
export const HEAP_GAP = 0.05;
// (a way into or out of a pile squat past the other held in a posture: its zones are generous circles; this much into
// them is a brush the bake's own contact check judges)
export const HELD_SLACK = 0.1;
// the last stretch of a way into a squat or a kneel, straight along the way the body will face there (m)
export const APPROACH = 0.3;
// seated, with someone passing in front, the feet are drawn back this far (m; daedala/character/motion's own)
export const MAKE_WAY = 0.2;
