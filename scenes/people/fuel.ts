// The fire lay: where each piece goes, in the order a camper builds it. A helper module (no graph).
//
// What a real camper builds: a tinder bundle in the middle of the pit; a teepee of pencil-thin kindling round it, its door
// (a gap of about 70 degrees) toward the wind so the breeze feeds the flame through it and the match goes in there; more
// pencils, then thumb-thick, then wrist-thick sticks leaned in as the flames climb; splits leaned in once there is a bed;
// later, logs crossed over the coals; late, two more splits laid across the logs.
//
// Every piece is placed the way a hand would set it, so nothing passes through anything else:
//   - the first teepee: twelve sticks as the rulings of one hyperboloid (lines of one family never meet), feet on a circle
//     round the tinder, crossing a little below their tops;
//   - leaned pieces: the foot set on the pit's floor, the piece stood up and let fall inward until it touches what is
//     already there (or reaches its steepest lean);
//   - laid pieces (logs, late splits): lowered from above until they rest on the ground or on what is under them.
// The pieces come from the desert layer's piles (camp.json): the top of each heap first; from the woodpile only pieces nothing
// rests on any more.
import type { V3, Q, Shape, Pose } from './geom.ts';
import { add, sub, sc, dot, cross, norm, len, UP, frameAlong, quatFromBasis, shapeOf, apart, hullPoints, rotate, r4, r4v } from './geom.ts';

export type LayPiece = {
  id: string, type: 'tinder' | 'kindling' | 'stick' | 'split' | 'log', size?: string, length: number, diameter: number,
  from: { pile: 'kindling' | 'woodpile', id: string }, pose: Pose, phase: string, method: string, door?: boolean,
};
export type Phase = { phase: string, pieces: LayPiece[] };

const GAP = 0.0012;          // the least gap left between pieces (m): they rest against each other, never inside
const RING_MARGIN = 0.012;   // kept inside the ring's inner radius

export type Lying = { pieces: { id: string, type: string, length: number, radius: number, pos: number[], quat: number[] }[], bed?: { x: number, y: number, z: number, R: number, h: number } };
// the wood lying in the ring when the logs (and the late split) go on, as the fire layer's run left it: capsules and the bed of coals
export function lyingShapes(L: Lying | null | undefined): Shape[] {
  if (!L) return [];
  // (burnt kindling and sticks are charcoal by then: a log laid on them crushes them into the bed; splits and logs
  // bear it)
  const out: Shape[] = L.pieces.filter(p => p.type === 'split' || p.type === 'log').map(p => { const Y = rotate(p.quat, [0, 1, 0]), h = p.length / 2; return { kind: 'cap', a: add(p.pos as V3, sc(Y, -h)), b: add(p.pos as V3, sc(Y, h)), r: p.radius } as Shape; });
  if (L.bed) out.push({ kind: 'box', c: [L.bed.x, L.bed.y + L.bed.h / 2, L.bed.z], ax: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], h: [L.bed.R, Math.max(0.002, L.bed.h / 2), L.bed.R] } as Shape);
  return out;
}

// the load: a real campfire of 50 to 120 kW, flames under a metre or so, right for roasting
export const LOAD = { teepee: 12, pencil: 8, finger: 10, wrist: 6, split: 4, log: 2, late: 1 };

export function planLay(camp: any, groundAt: (x: number, z: number) => number, opts: { doorBearing?: number, lying?: { coals?: Lying, late?: Lying }, pinned?: Record<string, Pose> } = {}) {
  const ringR = camp.ring.innerRadius;
  // the door: toward where the wind comes from (the mean over the build's first minutes), as a direction in xz
  const wind = camp.wind, i0 = Math.round((0 - wind.t0) / wind.dt), i1 = Math.round((120 - wind.t0) / wind.dt);
  let bx = 0, bz = 0;
  for (let i = i0; i <= i1; i++) { const b = wind.bearing[i] * Math.PI / 180; bx += Math.sin(b); bz += -Math.cos(b); }
  const toward = Math.atan2(bz, bx);                                     // where the air goes, as an angle in xz
  const doorAng = opts.doorBearing != null ? Math.atan2(-Math.cos(opts.doorBearing * Math.PI / 180), Math.sin(opts.doorBearing * Math.PI / 180)) : toward + Math.PI;
  const door: V3 = [Math.cos(doorAng), 0, Math.sin(doorAng)];
  const angDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

  const floorAt = (x: number, z: number) => groundAt(x, z);
  const placed: { piece: LayPiece, shape: Shape }[] = [];
  const phases: Phase[] = [];
  const ok = (s: Shape, present: Shape[]) => present.every(o => apart(s, o, GAP)) && inRing(s) && aboveGround(s);
  const inRing = (s: Shape) => hullPoints(s).every(({ p, r }) => Math.hypot(p[0], p[2]) + r <= ringR - RING_MARGIN);
  const aboveGround = (s: Shape) => hullPoints(s).every(({ p, r }) => p[1] - r >= floorAt(p[0], p[2]) - 0.006);   // (a stick's end beds into the ash and sand by a few millimetres)

  // ---- the piles, in the order they are taken
  const kind = camp.kindling.pieces as any[];
  const bySize = (size: string) => kind.filter(p => p.size === size).sort((a, b) => (b.layer - a.layer) || (a.id < b.id ? -1 : 1));
  const pencils = bySize('pencil'), fingers = bySize('finger'), wrists = bySize('wrist');
  const wood = camp.woodpile.pieces as any[];
  const taken = new Set<string>();
  const takeWood = (type: string) => {
    // a piece nothing still on the pile rests on (its `under` list: the pieces above it)
    const free = wood.filter(p => p.type === type && !taken.has(p.id) && (p.under ?? []).every((u: string) => taken.has(u)))
      .sort((a, b) => (b.layer - a.layer) || (a.id < b.id ? -1 : 1));
    const p = free[0]; if (!p) throw new Error(`fire lay: no free ${type} left on the woodpile`); taken.add(p.id); return p;
  };
  const fromPile = (p: any, pile: 'kindling' | 'woodpile') => ({ pile, id: p.id });

  // ---- 1. the tinder bundle, in the middle of the pit, lying across the wind
  const tinderSrc = camp.kindling.tinder;
  {
    const sz = tinderSrc.size ?? [0.16, 0.08, 0.13], L = sz[0], D = Math.min(sz[1], sz[2]) * 1.15;
    const y = floorAt(0, 0) + D / 2 + 0.002;
    const across = norm(cross(UP, door));
    const pose: Pose = { pos: [0, y, 0], quat: frameAlong(across, UP) };
    const piece: LayPiece = { id: tinderSrc.id, type: 'tinder', length: r4(L), diameter: r4(D), from: fromPile(tinderSrc, 'kindling'), pose, phase: 'tinder', method: 'set' };
    placed.push({ piece, shape: shapeOf('tinder', L, D, pose) });
    phases.push({ phase: 'tinder', pieces: [piece] });
  }

  // ---- 2. the first teepee: twelve pencils as rulings of a hyperboloid round the tinder, a door toward the wind
  {
    const N = LOAD.teepee, doorHalf = 36 * Math.PI / 180, list: LayPiece[] = [];
    const sticks = pencils.slice(0, N);
    // (the feet spread evenly over the circle less the door)
    const span = 2 * Math.PI - 2 * doorHalf;
    let tries = 0;
    for (let attempt = 0; attempt < 40; attempt++) {
      const rFoot = 0.118 + attempt * 0.002, rCross = 0.03 + attempt * 0.0015, hCross = 0.2, twist = 1.9;
      const trial: { piece: LayPiece, shape: Shape }[] = [];
      let good = true;
      sticks.forEach((src, k) => {
        if (!good) return;
        const th = doorAng + doorHalf + span * (k + 0.5) / N;
        const fx = Math.cos(th) * rFoot, fz = Math.sin(th) * rFoot;
        const foot: V3 = [fx, floorAt(fx, fz) + src.diameter * 0.35, fz];
        const cx = Math.cos(th + twist) * rCross, cz = Math.sin(th + twist) * rCross;
        const cross_: V3 = [cx, floorAt(0, 0) + hCross, cz];
        const u = norm(sub(cross_, foot));
        const pose: Pose = { pos: add(foot, sc(u, src.length / 2)), quat: frameAlong(u, [Math.cos(th), 0, Math.sin(th)]) };
        const piece: LayPiece = { id: src.id, type: src.type, size: src.size, length: src.length, diameter: src.diameter, from: fromPile(src, 'kindling'), pose, phase: 'teepee', method: 'hyperboloid' };
        const shape = shapeOf(src.type, src.length, src.diameter, pose);
        if (!ok(shape, [...placed, ...trial].map(p => p.shape))) good = false;
        trial.push({ piece, shape });
      });
      tries = attempt;
      if (good) { placed.push(...trial); list.push(...trial.map(t => t.piece)); break; }
    }
    if (list.length !== N) throw new Error('fire lay: the first teepee does not fit');
    phases.push({ phase: 'teepee', pieces: list });
  }

  // ---- leaning: a piece's foot on the floor at (angle, radius); stood up, then let fall inward (twisted a little round
  // the teepee) until it touches what is there; returns the pose, or null if it cannot stand there
  const lean = (src: any, type: string, th: number, rFoot: number, twist: number, present: Shape[], maxLean = 1.05) => {
    const radial: V3 = [Math.cos(th), 0, Math.sin(th)], tang: V3 = [-Math.sin(th), 0, Math.cos(th)];
    const fx = radial[0] * rFoot, fz = radial[2] * rFoot;
    const isSplit = type === 'split';
    const lift = isSplit ? 0.006 : src.diameter * 0.48;
    const foot: V3 = [fx, floorAt(fx, fz) + lift, fz];
    let last: { pose: Pose, shape: Shape } | null = null;
    for (let a = 0.08; a <= maxLean; a += 0.006) {
      const u = norm(add(sc(UP, Math.cos(a)), add(sc(radial, -Math.sin(a)), sc(tang, Math.sin(a) * twist))));
      // a split stands with its bark outward: its wedge opens away from the fire (local +Z outward)
      const pose: Pose = { pos: add(foot, sc(u, src.length / 2)), quat: frameAlong(u, isSplit ? radial : add(radial, UP)) };
      const shape = shapeOf(type, src.length, src.diameter, pose);
      if (!present.every(o => apart(shape, o, GAP))) return last;    // touched: it rests at the last lean that was clear
      if (!inRing(shape) || !aboveGround(shape)) return last;
      last = { pose, shape };
    }
    return last;   // it reached its steepest lean without touching (leans on nothing: allowed only at maxLean)
  };
  const leanPhase = (phase: string, srcs: any[], type: string, o: { rFoot: [number, number], twist: number, keepDoor: number, maxLean?: number, start?: number }) => {
    const list: LayPiece[] = [];
    const n = srcs.length;
    srcs.forEach((src, k) => {
      const present = placed.map(p => p.shape);
      // try angles round the circle (avoiding the door), from the preferred one outward, and radii from near to far
      const span = 2 * Math.PI - 2 * o.keepDoor;
      const pref = doorAng + o.keepDoor + span * ((k + (o.start ?? 0.5)) / n);
      let best: { pose: Pose, shape: Shape, th: number } | null = null;
      for (const dth of [0, 0.06, -0.06, 0.12, -0.12, 0.18, -0.18, 0.24, -0.24, 0.3, -0.3, 0.38, -0.38, 0.46, -0.46, 0.56, -0.56]) {
        const th = pref + dth;
        if (Math.abs(angDiff(th, doorAng)) < o.keepDoor) continue;
        for (let r = o.rFoot[0]; r <= o.rFoot[1] + 1e-9; r += 0.01) {
          const got = lean(src, type, th, r, o.twist, present, o.maxLean);
          if (got) { best = { ...got, th }; break; }
        }
        if (best) break;
      }
      if (!best) throw new Error(`fire lay: no room to lean ${src.id} (${phase})`);
      const piece: LayPiece = { id: src.id, type: src.type, size: src.size, length: src.length, diameter: src.diameter, from: fromPile(src, src.size ? 'kindling' : 'woodpile'), pose: best.pose, phase, method: 'lean' };
      placed.push({ piece, shape: best.shape }); list.push(piece);
    });
    phases.push({ phase, pieces: list });
  };

  // ---- 3. more pencils as the flames take, 4. thumb-thick sticks, 5. wrist-thick sticks: leaned in, the door kept open
  leanPhase('pencil', pencils.slice(LOAD.teepee, LOAD.teepee + LOAD.pencil), 'kindling', { rFoot: [0.13, 0.2], twist: 0.35, keepDoor: 30 * Math.PI / 180, start: 0.3 });
  leanPhase('finger', fingers.slice(0, LOAD.finger), 'stick', { rFoot: [0.15, 0.24], twist: 0.3, keepDoor: 26 * Math.PI / 180 });
  leanPhase('wrist', wrists.slice(0, LOAD.wrist), 'stick', { rFoot: [0.19, 0.3], twist: 0.22, keepDoor: 22 * Math.PI / 180, start: 0.2 });
  // ---- 6. splits, once there is a bed: leaned in, bark out, all round (the door closes now: the fire draws for itself)
  const splitSrc = Array.from({ length: LOAD.split }, () => takeWood('split'));
  leanPhase('split', splitSrc, 'split', { rFoot: [0.22, 0.34], twist: 0.12, keepDoor: 0, maxLean: 0.9, start: 0.25 });

  // ---- 7. logs crossed over the coals (the teepee has fallen in by then: the bed is in the pit), and 8. late splits
  // across the logs. Lowered from above until they rest.
  const lowered: { piece: LayPiece, shape: Shape }[] = [];
  const lower = (src: any, type: string, centre: [number, number], dir: V3, present: Shape[]) => {
    const D = src.diameter, L = src.length;
    const u = norm(dir), side = norm(cross(UP, u));
    for (let y = floorAt(centre[0], centre[1]) + 1.4; y > floorAt(centre[0], centre[1]) - 0.1; y -= 0.002) {
      const pos: V3 = [centre[0], y, centre[1]];
      // a split lies on one of its split faces: its wedge opening sideways-down, one flat face on the logs
      const quat: Q = type === 'split' ? quatFromBasis(...splitLying(u, side)) : frameAlong(u, UP);
      const shape = shapeOf(type, L, D, { pos, quat });
      const blocked = !present.every(o => apart(shape, o, GAP)) || !aboveGround(shape);
      if (blocked) {
        const y2 = y + 0.002, pos2: V3 = [centre[0], y2, centre[1]];
        const q2: Q = quat, s2 = shapeOf(type, L, D, { pos: pos2, quat: q2 });
        return { pose: { pos: pos2, quat: q2 } as Pose, shape: s2 };
      }
    }
    throw new Error(`fire lay: ${src.id} fell through`);
  };
  function splitLying(u: V3, side: V3): [V3, V3, V3] {
    // one split face down: the face directions e1 = (X + Z)/sqrt2 and e2 = (Z - X)/sqrt2; lay e1 along `side` (flat
    // on the logs) and e2 up, so the wedge rises from its flat face
    // (the frame must be right-handed: Z bisects the two faces, X = Y x Z)
    const Z = norm(add(side, UP)), X = norm(cross(u, Z));
    return [X, u, Z];
  }
  {
    // two logs crossed over the coals: the first along the wind (the draft runs along it), the second across it; each
    // lowered onto what the fire layer's run has lying in the ring then (and the first log); then the late split across them,
    // lowered onto what lies there later
    const along: V3 = norm([door[0], 0, door[2]]), across = norm(cross(UP, along));
    const onCoals = lyingShapes(opts.lying?.coals), onLate = lyingShapes(opts.lying?.late);
    const logs = Array.from({ length: LOAD.log }, () => takeWood('log'));
    const spots: { c: [number, number], dir: V3 }[] = [{ c: [0, 0], dir: along }, { c: [0, 0], dir: across }, { c: [across[0] * 0.1, across[2] * 0.1], dir: along }, { c: [along[0] * 0.1, along[2] * 0.1], dir: across }];
    const list: LayPiece[] = [];
    // (each laid where it comes to rest lowest near its spot: a camper sets a log down among what still stands, not on
    // top of it)
    const lowest = (src: any, type: string, c0: [number, number], dir0: V3, under: Shape[]) => {
      let best: any = null;
      for (const dx of [0, -0.05, 0.05, -0.1, 0.1]) for (const dz of [0, -0.05, 0.05, -0.1, 0.1]) for (const da of [0, -0.25, 0.25]) {
        const c: [number, number] = [c0[0] + dx, c0[1] + dz];
        const dir = norm([dir0[0] * Math.cos(da) - dir0[2] * Math.sin(da), 0, dir0[0] * Math.sin(da) + dir0[2] * Math.cos(da)]);
        let got; try { got = lower(src, type, c, dir, under); } catch { continue; }
        if (!inRing(got.shape)) continue;
        const score = got.pose.pos[1] + 0.15 * Math.hypot(dx, dz) + 0.02 * Math.abs(da);
        if (!best || score < best.score) best = { ...got, score };
      }
      if (!best) throw new Error(`fire lay: no place to lay ${src.id}`);
      return best;
    };
    // (a pinned piece keeps the pose the fire was baked on)
    const pinnedAt = (src: any, type: string) => { const pose = opts.pinned?.[src.id]; return pose ? { pose, shape: shapeOf(type, src.length, src.diameter, pose) } : null; };
    logs.forEach((src, k) => {
      const got = pinnedAt(src, 'log') ?? lowest(src, 'log', spots[k].c, spots[k].dir, [...onCoals, ...lowered.map(p => p.shape)]);
      if (!inRing(got.shape)) throw new Error(`fire lay: ${src.id} sticks out of the ring`);
      const piece: LayPiece = { id: src.id, type: 'log', length: src.length, diameter: src.diameter, from: fromPile(src, 'woodpile'), pose: got.pose, phase: 'log', method: 'lowered' };
      lowered.push({ piece, shape: got.shape }); list.push(piece);
    });
    phases.push({ phase: 'log', pieces: list });
    const late = Array.from({ length: LOAD.late }, () => takeWood('split')), ll: LayPiece[] = [];
    const diag = norm(add(along, across));
    late.forEach((src, k) => {
      const c: [number, number] = [across[0] * 0.04 * (k ? -1 : 1), across[2] * 0.04 * (k ? -1 : 1)];
      // (on what the fire layer's run has lying there then, and on the logs as laid)
      const under = [...onLate, ...lowered.map(p => p.shape)];
      const got = pinnedAt(src, 'split') ?? lowest(src, 'split', c, diag, under);
      if (!inRing(got.shape)) throw new Error(`fire lay: ${src.id} sticks out of the ring`);
      const piece: LayPiece = { id: src.id, type: 'split', length: src.length, diameter: src.diameter, from: fromPile(src, 'woodpile'), pose: got.pose, phase: 'late', method: 'lowered' };
      lowered.push({ piece, shape: got.shape }); ll.push(piece);
    });
    phases.push({ phase: 'late', pieces: ll });
  }
  const round = (p: LayPiece): LayPiece => ({ ...p, pose: { pos: r4v(p.pose.pos) as V3, quat: r4v(p.pose.quat) as Q } });
  return { door: r4v(door), doorAngle: r4(doorAng), phases: phases.map(ph => ({ ...ph, pieces: ph.pieces.map(round) })) };
}

// the checks the scene asserts on: no two pieces that stand at the same time pass into each other, none crosses the ring
// or sinks into the ground. `present(a, b)` says whether two pieces stand together (the logs go in after the teepee has
// fallen in).
export function checkLay(pieces: LayPiece[], camp: any, groundAt: (x: number, z: number) => number, together: (a: LayPiece, b: LayPiece) => boolean) {
  const shapes = pieces.map(p => shapeOf(p.type, p.length, p.diameter, p.pose));
  let overlaps = 0, pairs = 0, outOfRing = 0, underGround = 0, worst = Infinity;
  const ringR = camp.ring.innerRadius;
  const list: string[] = [];
  for (let i = 0; i < pieces.length; i++) {
    for (let j = 0; j < i; j++) {
      if (!together(pieces[i], pieces[j])) continue;
      pairs++;
      if (!apart(shapes[i], shapes[j], 0)) { overlaps++; list.push(`${pieces[i].id}/${pieces[j].id}`); }
      if (shapes[i].kind === 'cap' && shapes[j].kind === 'cap') {
        const a = shapes[i] as any, b = shapes[j] as any;
        const d = segDistExport(a.a, a.b, b.a, b.b) - a.r - b.r; worst = Math.min(worst, d);
      }
    }
    for (const { p, r } of hullPoints(shapes[i])) {
      if (Math.hypot(p[0], p[2]) + r > ringR) outOfRing++;
      if (p[1] - r < groundAt(p[0], p[2]) - 0.006) underGround++;
    }
  }
  // (and none of them touches a ring stone: the stones stand outside the inner radius)
  return { pieces: pieces.length, pairs, overlaps, outOfRing, underGround, closest: r4(worst), list };
}
import { segDist as segDistExport } from './geom.ts';
