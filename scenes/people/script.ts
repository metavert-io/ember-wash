// The evening as the campers live it: who does what, where and when, scheduled step by step and kept in step with the fire.
// A helper module (no graph): scenes/actions.ts checks it and tools/people/bake.mjs writes actions.json from it.
//
// camperA builds the fire: the tinder bundle, the first teepee (its door to the wind), the match, the blowing, then the
// wrist-thick sticks, splits and logs. camperB fetches the matches and hands them over, feeds the teepee its second round of
// pencils and its thumb-thick sticks as the flames climb, and carries splits and logs too. At dusk both sit; once the logs
// are a bed of coals they roast hot dogs on the forks from the cooler, eat, and the dog gets the last bite. Late, two more
// splits go across the logs.
//
// Each actor runs an agenda of steps; a step's length comes from what it is (walking a planned path at a walking pace,
// kneeling, reaching into a heap, setting a stick in) and steps that depend on the fire wait for it (`gate`): a camper
// who arrives before the kindling has caught kneels and blows on it. Hand-overs are met on both sides (`meet`).
// Everything is deterministic.
import type { V3 } from './geom.ts';
import { add, sub, sc, norm, len, cross, r4, r4v, rotate, UP } from './geom.ts';
import type { LayPiece } from './fuel.ts';
import { keepApart } from './apart.ts';

export type Action = { actor: string, t0: number, t1: number, kind: string, target: any };
type XZ = [number, number];
const d2 = (a: XZ, b: XZ) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const r2 = (v: number) => Math.round(v * 100) / 100;
const smooth = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };

// ---- timing (s): measured by eye against people doing these things
export const PACE = {
  walk: 1.15, walkLoaded: 0.95, startStop: 0.55, turnRate: 2.6,
  crouch: 0.9, kneel: 1.2, standFromCrouch: 0.9, standFromKneel: 1.3, sit: 1.5, standFromSit: 1.6,
  grab: 1.1, grabExtra: 0.45, placeStick: 1.9, placeSplit: 2.6, placeLog: 3.0, setTinder: 2.2,
  strike: 1.3, light: 3.2, blowBreath: 2.6, handOver: 1.4,
};

// ---- fire gates: when the fire is ready for the next thing. Stand-ins (seconds after ignition) for when there is no fire
// bake; timeline.ts's fireGates() reads the baked ones from web/public/data/fire/gates.json.
export type Gates = Record<string, number>;
// the hot dogs once it is dark (story seconds), the late split after supper
export const ROAST_AFTER = 905, LATE_AFTER = 1190;
export const STANDIN_GATES = { tinderCaught: 4, kindlingCaught: 22, pencils: 30, fingers: 75, wrists: 150, splits: 255, coals: 700, roast: 850, late: 1150 };

// ---- a path round the obstacles (circles, grown by a body's half width): A* over a 5 cm grid where the inside of a
// grown circle costs twenty times as much (so a path that starts or ends inside one, kneeling at the ring, leaves it by
// the shortest way), then pulled straight wherever a straight line stays out of every circle the ends are not in
export function planPath(from: XZ, to: XZ, obstacles: { centre: XZ, radius: number }[], pad = 0.2): XZ[] {
  const h = 0.05, x0 = Math.min(from[0], to[0]) - 2.5, z0 = Math.min(from[1], to[1]) - 2.5;
  const nx = Math.ceil((Math.max(from[0], to[0]) + 2.5 - x0) / h) + 1, nz = Math.ceil((Math.max(from[1], to[1]) + 2.5 - z0) / h) + 1;
  const inside = (x: number, z: number) => obstacles.some(o => Math.hypot(x - o.centre[0], z - o.centre[1]) < o.radius + pad);
  // circles the ends are in may be crossed near those ends only
  const own = obstacles.filter(o => Math.hypot(from[0] - o.centre[0], from[1] - o.centre[1]) < o.radius + pad || Math.hypot(to[0] - o.centre[0], to[1] - o.centre[1]) < o.radius + pad);
  const cost = new Float32Array(nx * nz);
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) cost[k * nx + i] = inside(x0 + i * h, z0 + k * h) ? 20 : 1;
  const idx = (p: XZ) => Math.max(0, Math.min(nz - 1, Math.round((p[1] - z0) / h))) * nx + Math.max(0, Math.min(nx - 1, Math.round((p[0] - x0) / h)));
  const s0 = idx(from), s1 = idx(to);
  const g = new Float32Array(nx * nz).fill(Infinity), came = new Int32Array(nx * nz).fill(-1), done = new Uint8Array(nx * nz);
  const heap: [number, number][] = []; const hpush = (f: number, c: number) => { heap.push([f, c]); let j = heap.length - 1; while (j > 0) { const p = (j - 1) >> 1; if (heap[p][0] <= heap[j][0]) break; [heap[p], heap[j]] = [heap[j], heap[p]]; j = p; } };
  const hpop = () => { const top = heap[0], last = heap.pop()!; if (heap.length) { heap[0] = last; let j = 0; for (;;) { const l = 2 * j + 1, r = l + 1; let m = j; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === j) break; [heap[m], heap[j]] = [heap[j], heap[m]]; j = m; } } return top; };
  const ti = s1 % nx, tk = Math.floor(s1 / nx);
  g[s0] = 0; hpush(0, s0);
  const nb = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
  while (heap.length) {
    const [, c] = hpop(); if (done[c]) continue; done[c] = 1; if (c === s1) break;
    const ci = c % nx, ck = Math.floor(c / nx);
    for (const [di, dk, w] of nb) {
      const i = ci + di, k = ck + dk; if (i < 0 || k < 0 || i >= nx || k >= nz) continue;
      const n = k * nx + i, ng = g[c] + w * h * (cost[c] + cost[n]) / 2;
      if (ng < g[n]) { g[n] = ng; came[n] = c; hpush(ng + Math.hypot(i - ti, k - tk) * h, n); }
    }
  }
  const cells: XZ[] = [];
  for (let c = s1; c >= 0; c = came[c]) { cells.push([x0 + (c % nx) * h, z0 + Math.floor(c / nx) * h]); if (c === s0) break; }
  cells.reverse(); cells[0] = from; cells[cells.length - 1] = to;
  // pulled straight: from each point, the furthest later point a line reaches without entering a circle it is not
  // already in (sampled every 2 cm)
  const clear = (a: XZ, b: XZ) => {
    const L = d2(a, b), n = Math.max(1, Math.ceil(L / 0.02));
    for (let j = 1; j < n; j++) {
      const x = a[0] + (b[0] - a[0]) * j / n, z = a[1] + (b[1] - a[1]) * j / n;
      for (const o of obstacles) {
        const R = o.radius + pad, d = Math.hypot(x - o.centre[0], z - o.centre[1]);
        if (d >= R) continue;
        // inside: allowed only in a circle one end is in, and only while still getting out of it (or in to that end)
        const da = Math.hypot(a[0] - o.centre[0], a[1] - o.centre[1]), db = Math.hypot(b[0] - o.centre[0], b[1] - o.centre[1]);
        if (!own.includes(o)) return false;
        if (d < Math.min(da, db) - 0.01) return false;
      }
    }
    return true;
  };
  const out: XZ[] = [cells[0]];
  let i = 0;
  while (i < cells.length - 1) {
    let j = cells.length - 1;
    while (j > i + 1 && !clear(cells[i], cells[j])) j--;
    out.push(cells[j]); i = j;
  }
  return out.map(p => [r2(p[0]), r2(p[1])] as XZ);
}
const pathLength = (p: XZ[]) => p.slice(1).reduce((s, q, i) => s + d2(p[i], q), 0);

// ---------------------------------------------------------------- the scheduler
type Hold = { id: string, kind: string, hand: string };
type ActorState = { name: string, t: number, pos: XZ, facing: XZ, posture: string, holding: Hold[], agenda: any[], i: number, waitingFor?: string };

export function schedule(camp: any, lay: { door: number[], phases: { phase: string, pieces: LayPiece[] }[] }, opts: { gates?: Gates, ignitionDelay?: number, apartPinned?: any } = {}) {
  const actions: Action[] = [], fuelTimes = new Map<string, { tPick: number, tPlace: number, by: string }>(), attachments: any[] = [];
  const all = new Map(lay.phases.flatMap(p => p.pieces).map(p => [p.id, p]));
  const phaseOf = (ph: string) => lay.phases.find(p => p.phase === ph)!.pieces;
  const door: XZ = [lay.door[0], lay.door[2]];
  // (a pile's circle is drawn generously round its pieces: a camper walks closer than that)
  const obstacles = camp.walk.obstacles.map((o: any) => ({ id: o.id, centre: o.centre as XZ, radius: o.radius * (o.id === 'kindling' || o.id === 'woodpile' ? 0.8 : 1) }));
  const groundAt = (x: number, z: number) => camp.ground ? groundFromGrid(camp.ground, x, z) : 0;
  let ignition: { t: number, point: number[] } | null = null;
  const gateRel = { ...STANDIN_GATES, ...(opts.gates ?? {}) };
  const gateAt = (name: string) => (ignition ? ignition.t + (gateRel as any)[name] : Infinity);

  // spots
  const ang = (v: XZ) => Math.atan2(v[1], v[0]);
  const onRing = (a: number, r = 0.8): XZ => [r2(Math.cos(a) * r), r2(Math.sin(a) * r)];
  const facingCentre = (p: XZ): XZ => { const l = Math.hypot(p[0], p[1]); return [-p[0] / l, -p[1] / l]; };
  const doorSpot = onRing(ang(door));
  const eastSpot = onRing(ang(door) + 1.92);
  const kneelFor = (piece: LayPiece) => {
    // the ring spot nearest the piece's top (where the hand sets it), so the reach is short
    const top = add(piece.pose.pos as V3, sc(rotate(piece.pose.quat, [0, 1, 0]), piece.length * 0.25));
    const a = Math.hypot(top[0], top[2]) > 0.05 ? Math.atan2(top[2], top[0]) : ang(door);
    return onRing(a);
  };
  const heapSpot = (ids: string[]): { spot: XZ, face: XZ } => {
    const ps = ids.map(id => camp.kindling.pieces.find((p: any) => p.id === id) ?? camp.woodpile.pieces.find((p: any) => p.id === id) ?? (id === 'tinder' ? camp.kindling.tinder : null));
    const c: XZ = [ps.reduce((s: number, p: any) => s + p.pos[0], 0) / ps.length, ps.reduce((s: number, p: any) => s + p.pos[2], 0) / ps.length];
    // stand outside the pile's circle, on the side toward the fire
    const pile = ps[0].size || ps[0].id === 'tinder' ? camp.kindling.pos : camp.woodpile.pos;
    const o = obstacles.find((q: any) => Math.hypot(q.centre[0] - pile[0], q.centre[1] - pile[2]) < 0.05);
    let dir: XZ = [-c[0], -c[1]]; const l = Math.hypot(dir[0], dir[1]); dir = [dir[0] / l, dir[1] / l];
    // crouch within reach: the feet a forearm's length short of the pieces, on the side toward the fire (or, for a pile
    // whose middle lies between, just outside its other pieces)
    const oc: XZ = o ? o.centre : c;
    let reach = 0.46;
    const spotAt = (k: number): XZ => [c[0] + dir[0] * k, c[1] + dir[1] * k];
    let spot = spotAt(reach);
    // (not standing on the pile: at least 0.3 m from its middle)
    while (Math.hypot(spot[0] - oc[0], spot[1] - oc[1]) < 0.32 && reach < 0.9) { reach += 0.04; spot = spotAt(reach); }
    const face = norm([c[0] - spot[0], 0, c[1] - spot[1]]);
    return { spot: [r2(spot[0]), r2(spot[1])], face: [face[0], face[2]] };
  };

  const A: ActorState = { name: 'camperA', t: 0, pos: [0.95, -0.75], facing: [0.5, 0.86], posture: 'stand', holding: [], agenda: [], i: 0 };
  const B: ActorState = { name: 'camperB', t: 0, pos: [-0.55, -1.55], facing: [0.3, 0.95], posture: 'stand', holding: [], agenda: [], i: 0 };

  // ---- the agendas
  const pencil1 = phaseOf('teepee').map(p => p.id), pencil2 = phaseOf('pencil').map(p => p.id);
  const fingers = phaseOf('finger').map(p => p.id), wrists = phaseOf('wrist').map(p => p.id);
  const splits = phaseOf('split').map(p => p.id), logs = phaseOf('log').map(p => p.id), late = phaseOf('late').map(p => p.id);
  const seats = camp.seats, seatA = seats[0], seatB = seats[1];
  const chunk = (ids: string[], n: number) => { const out: string[][] = []; for (let i = 0; i < ids.length; i += n) out.push(ids.slice(i, i + n)); return out; };
  const cooler = camp.props.cooler, forks = camp.props.roastingSticks, matches = camp.props.matches;
  const coolerSpot: XZ = [r2(cooler.pos[0] + 0.05), r2(cooler.pos[2] + 0.62)];

  // (the fire's gates are the fire layer's: when it is ready for each next thing. The kindling is fed the moment it is ready, the
  // finger sticks within half a minute of theirs and the wrist sticks within a minute, or the fire dies; from the splits
  // on, waiting is fine. The hot dogs wait for the dark.)
  A.agenda = [
    ['look', 'tinder', 0.8],
    ['fetch', ['tinder'], 'R', 'one-hand'],
    ['kneelAt', doorSpot, 'R'],
    ['place', 'tinder', 'R'],
    ['up'],
    ['fetch', pencil1, 'L', 'one-hand', 4],
    ['kneelAt', doorSpot, 'R'],
    ...pencil1.map(id => ['place', id, 'R']),
    ['meet', 'matches', 'take'],
    ['strike'],
    ['light'],
    ['blowUntil', 'kindlingCaught'],
    ['look', 'fire', 1.5],
    // the thumb-thick sticks, fetched while the pencils catch, fed as soon as the fire takes them
    ['up'],
    ['fetch', fingers, 'L', 'one-hand', 4],
    ['kneelAt', doorSpot, 'R'],
    ['gate', 'fingers'],
    ...fingers.map(id => ['place', id, 'R']),
    ['look', 'fire', 3],
    ['up'],
    ['gate', 'splits', -12],
    ...splits.slice(2).flatMap(id => [['fetch', [id], 'both', 'two-hands'], ['crouchAt', '@' + id], ['place', id, 'both'], ['up']]),
    ['sitIn', seatA],
    ['gate', 'coals', -12],
    ['up'],
    ...logs.slice(0, 1).flatMap(id => [['fetch', [id], 'both', 'two-hands'], ['crouchAt', '@' + id], ['place', id, 'both'], ['up']]),
    ['sitIn', seatA],
    ['gate', 'roast', 0, ROAST_AFTER],
    ['up'],
    ['fork', 0],
    ['sitIn', seatA],
    ['roast', 0],
    ['eat', 0],
    // (the dog lies on this side of the fire: camperA, nearer, gives it the last bite)
    ['treatDog'],
    // (the fork back against the cooler before the late split: both hands go to the wood)
    ['returnFork', 0],
    ['sitIn', seatA],
    ['gate', 'late', 0, LATE_AFTER],
    ['up'],
    ...late.flatMap(id => [['fetch', [id], 'both', 'two-hands'], ['crouchAt', '@' + id], ['place', id, 'both'], ['up']]),
    ['sitIn', seatA],
    // the fire burning down: no more wood. Sitting, talking; a stretch; once, the coals stirred with the fork
    ['sitUntil', 1420],
    ['stretch'],
    ['sitUntil', 1735],
    ['stir', 0, seatA],
    ['idleSeated', 'end'],
  ];
  B.agenda = [
    ['go', coolerSpot, [cooler.pos[0], cooler.pos[2]]],
    ['crouch'],
    ['pickProp', 'matches', 'R'],
    ['up'],
    ['go', '@besideA'],
    ['crouch'],
    ['meet', 'matches', 'give'],
    ['look', 'fire', 2],
    ['up'],
    // the second round of pencils: fetched as the match goes in, fed as the tinder takes
    ['fetch', pencil2, 'L', 'one-hand', 4],
    ['kneelAt', eastSpot, 'R'],
    ['gate', 'pencils'],
    ...pencil2.map(id => ['place', id, 'R']),
    ['look', 'fire', 2],
    ['up'],
    // the wrist-thick sticks: an armful, fed within a minute of the fire being ready for them
    ['gate', 'wrists', -24],
    ['fetch', wrists, 'both', 'armful', 3],
    ['kneelAt', eastSpot, 'R'],
    ['gate', 'wrists'],
    ...wrists.map(id => ['place', id, 'R']),
    ['up'],
    ['gate', 'splits', -12],
    ...splits.slice(0, 2).flatMap(id => [['fetch', [id], 'both', 'two-hands'], ['crouchAt', '@' + id], ['place', id, 'both'], ['up']]),
    ['sitIn', seatB],
    ['gate', 'coals', -6],
    ['look', 'camperA', 3],
    ['up'],
    ...logs.slice(1, 2).flatMap(id => [['fetch', [id], 'both', 'two-hands'], ['crouchAt', '@' + id], ['place', id, 'both'], ['up']]),
    ['sitIn', seatB],
    ['gate', 'roast', 0, ROAST_AFTER],
    ['up'],
    ['fork', 1],
    ['sitIn', seatB],
    ['roast', 1],
    ['eat', 1],
    ['sitUntil', 1215],
    ['returnFork', 1],
    ['sitIn', seatB],
    ['sitUntil', 1960],
    ['stretch'],
    ['idleSeated', 'end'],
  ];

  // ---- running the agendas: always step the actor that is furthest behind
  const T_END = camp.T_END ?? 1500;
  const push = (who: ActorState, kind: string, dur: number, target: any) => {
    const t0 = who.t, t1 = who.t + dur;
    actions.push({ actor: who.name, t0: r2(t0), t1: r2(t1), kind, target });
    who.t = t1; return { t0, t1 };
  };
  const turnTime = (a: XZ, b: XZ) => Math.abs(Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1])) / PACE.turnRate;
  const walkTo = (who: ActorState, to: XZ, faceTo?: XZ | null, ignore: string[] = []) => {
    if (who.posture !== 'stand') stand(who);
    const obs = obstacles.filter((o: any) => !ignore.includes(o.id));
    const path = planPath(who.pos, to, obs);
    const L = pathLength(path);
    const loaded = who.holding.length > 0;
    let facing = who.facing;
    if (L > 0.04) {
      const dur = L / (loaded ? PACE.walkLoaded : PACE.walk) + PACE.startStop + turnTime(who.facing, norm2([path[1][0] - path[0][0], path[1][1] - path[0][1]])) * 0.5;
      push(who, 'walk', dur, { path, speed: r2(L / dur), carry: loaded ? who.holding.map(h => h.id) : null });
      const n = path.length; facing = norm2([path[n - 1][0] - path[n - 2][0], path[n - 1][1] - path[n - 2][1]]);
      who.pos = to;
    }
    if (faceTo) {
      const want = norm2([faceTo[0] - who.pos[0], faceTo[1] - who.pos[1]]);
      const tt = turnTime(facing, want);
      if (tt > 0.08) push(who, 'turn', tt + 0.25, { facing: r4v(want) });
      facing = want;
    }
    who.facing = facing;
  };
  const stand = (who: ActorState) => {
    if (who.posture === 'stand') return;
    const dur = who.posture === 'kneel' ? PACE.standFromKneel : who.posture === 'sit' ? PACE.standFromSit : PACE.standFromCrouch;
    push(who, 'stand', dur, { from: who.posture, at: who.pos });
    if (who.posture === 'sit') { const f = who.facing; who.pos = [r2(who.pos[0] + f[0] * 0.3), r2(who.pos[1] + f[1] * 0.3)]; }
    who.posture = 'stand';
  };
  const down = (who: ActorState, posture: 'kneel' | 'crouch', knee: string = 'R') => {
    if (who.posture === posture) return;
    if (who.posture !== 'stand') stand(who);
    push(who, posture, posture === 'kneel' ? PACE.kneel : PACE.crouch, { at: who.pos, facing: r4v(who.facing), knee: posture === 'kneel' ? knee : null });
    who.posture = posture;
  };
  const pieceTarget = (id: string) => {
    const p = all.get(id); if (p) return p;
    return null;
  };
  const resolveSpot = (who: ActorState, s: any): XZ => {
    if (Array.isArray(s)) return s as XZ;
    if (s === '@besideA') return onRing(ang(door) + 0.62, 1.05);
    if (typeof s === 'string' && s.startsWith('@')) return kneelFor(all.get(s.slice(1))!);
    throw new Error(`spot ${s}`);
  };
  const meets: Record<string, { give?: ActorState, take?: ActorState }> = {};

  const stepOne = (who: ActorState): boolean => {
    if (who.i >= who.agenda.length) return false;
    const [op, ...args] = who.agenda[who.i];
    switch (op) {
      case 'look': {
        const [what, dur] = args;
        push(who, 'look-at', dur, { what, at: lookPoint(what) });
        break;
      }
      case 'go': walkTo(who, resolveSpot(who, args[0]), args[1] ?? [0, 0]); break;
      case 'fetch': {
        const [ids, hand, hold, perGrab = 1] = args as [string[], string, string, number];
        const { spot, face } = heapSpot(ids);
        walkTo(who, spot, [spot[0] + face[0], spot[1] + face[1]], []);
        down(who, 'crouch');
        for (const grab of chunk(ids, perGrab)) {
          const dur = PACE.grab + PACE.grabExtra * (grab.length - 1) + (hold === 'two-hands' ? 0.8 : 0);
          const { t0 } = push(who, 'pick', dur, { pieces: grab, hand, hold, from: grab.map(id => all.get(id)!.from) });
          grab.forEach((id, k) => {
            // (the hand closes on the whole grab at once, half way through it)
            const tPick = r2(t0 + dur * 0.5);
            fuelTimes.set(id, { tPick, tPlace: NaN, by: who.name });
            who.holding.push({ id, kind: hold, hand });
            attachments.push({ actor: who.name, item: id, hand, hold, t0: tPick, t1: NaN });
          });
        }
        stand(who);
        break;
      }
      case 'pickProp': {
        const [id, hand] = args;
        const { t0, t1 } = push(who, 'pick', 1.2, { prop: id, hand, hold: 'pinch' });
        who.holding.push({ id, kind: 'prop', hand });
        attachments.push({ actor: who.name, item: id, hand, hold: 'pinch', t0: r2(t0 + 0.6), t1: NaN });
        break;
      }
      case 'kneelAt': case 'crouchAt': {
        let spot = resolveSpot(who, args[0]);
        // (for a piece's own spot: stay where one is kneeling unless the piece is round the other side, beyond about
        // 60 degrees, and then shuffle round the ring to it)
        if (typeof args[0] === 'string' && args[0].startsWith('@') && who.posture !== 'stand') {
          const a0 = Math.atan2(who.pos[1], who.pos[0]), a1 = Math.atan2(spot[1], spot[0]);
          if (Math.abs(Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0))) < 1.4 && Math.hypot(who.pos[0], who.pos[1]) < 1.0) spot = who.pos;
        }
        if (d2(spot, who.pos) > 0.12 || who.posture === 'stand') walkTo(who, spot, [0, 0]);
        else if (who.posture !== 'stand' && d2(spot, who.pos) > 0.05) { stand(who); walkTo(who, spot, [0, 0]); }
        down(who, op === 'kneelAt' ? 'kneel' : 'crouch', args[1] ?? 'R');
        break;
      }
      case 'crouch': down(who, 'crouch'); break;
      case 'up': stand(who); break;
      case 'place': {
        const [id, hand] = args, p = pieceTarget(id)!;
        const dur = p.type === 'tinder' ? PACE.setTinder : p.type === 'split' ? PACE.placeSplit : p.type === 'log' ? PACE.placeLog : PACE.placeStick;
        const { t0 } = push(who, 'place', dur, { piece: id, hand, pose: p.pose, type: p.type });
        const tPlace = r2(t0 + dur * 0.72);
        const f = fuelTimes.get(id)!; f.tPlace = tPlace;
        const att = attachments.find(a => a.item === id && a.actor === who.name && isNaN(a.t1)); if (att) att.t1 = tPlace;
        who.holding = who.holding.filter(h => h.id !== id);
        break;
      }
      case 'meet': {
        const [what, role] = args;
        meets[what] = meets[what] ?? {};
        (meets[what] as any)[role] = who;
        const m = meets[what];
        if (!m.give || !m.take) { who.waitingFor = what; return true; }   // wait for the other one to arrive
        const t = Math.max(m.give.t, m.take.t);
        for (const a of [m.give, m.take]) { if (a.t < t) push(a, 'wait', t - a.t, { for: what }); a.waitingFor = undefined; }
        push(m.give, 'give', PACE.handOver, { item: what, to: m.take.name, hand: 'R' });
        push(m.take, 'take', PACE.handOver, { item: what, from: m.give.name, hand: 'L' });
        const tx = r2(t + PACE.handOver * 0.6);
        const att = attachments.find(a => a.item === what && isNaN(a.t1)); if (att) att.t1 = tx;
        attachments.push({ actor: m.take.name, item: what, hand: 'L', hold: 'box', t0: tx, t1: NaN });
        m.give.holding = m.give.holding.filter(h => h.id !== what); m.take.holding.push({ id: what, kind: 'prop', hand: 'L' });
        // (the other actor's own step pointer moves past its meet too)
        const other = who === m.give ? m.take : m.give; other.i++;
        break;
      }
      case 'strike': {
        const { t0, t1 } = push(who, 'strike', PACE.strike, { hand: 'R', box: 'L', item: 'match' });
        attachments.push({ actor: who.name, item: 'match', hand: 'R', hold: 'pinch', t0: r2(t0 + 0.2), t1: NaN });
        break;
      }
      case 'light': {
        const tinder = all.get('tinder')!;
        const point = r4v([tinder.pose.pos[0] + door[0] * 0.05, tinder.pose.pos[1] - 0.01, tinder.pose.pos[2] + door[1] * 0.05]);
        const { t0 } = push(who, 'shield', PACE.light, { hand: 'L', match: 'R', point, through: 'door' });
        ignition = { t: r2(t0 + 1.6), point };
        const att = attachments.find(a => a.item === 'match' && isNaN(a.t1)); if (att) att.t1 = r2(t0 + PACE.light * 0.92);
        // the matchbox goes into the jacket's pocket
        // (`stow`: put away there, not set down: the performer takes it to the pocket and the page draws it no more)
        const box = attachments.find(a => a.item === 'matches' && a.actor === who.name && isNaN(a.t1)); if (box) { box.t1 = r2(t0 + PACE.light + 0.4); box.stow = 'pocket'; }
        who.holding = who.holding.filter(h => h.id !== 'matches');
        break;
      }
      case 'blowUntil': {
        // gentle breaths at the base through the door until the kindling has caught (at least two)
        const until = gateAt(args[0]); let n = 0;
        while (n < 2 || who.t < until - 0.5) {
          push(who, 'blow', PACE.blowBreath, { point: ignition!.point, gentle: true });
          if (++n > 12) break;
        }
        // (the matchbox, still in the hand braced through the breaths, goes into the pocket once the blowing is done and
        // the body is up off the fire again)
        const box = attachments.find(a => a.item === 'matches' && a.actor === who.name && a.stow && a.t1 < who.t);
        if (box) box.t1 = r2(who.t + 0.7);
        break;
      }
      case 'gate': {
        if (!ignition && args[0] !== 'ignition') { who.waitingFor = 'ignition'; return true; }
        const t = Math.max(gateAt(args[0]) + (args[1] ?? 0), args[2] ?? -Infinity);
        // a long wait standing about: sit down in one's own chair meanwhile
        if (t > who.t + 45 && who.posture === 'stand' && who.holding.length === 0) {
          const seat = who === A ? seatA : seatB;
          const front: XZ = [r2(seat.pos[0] + seat.facing[0] * 0.42), r2(seat.pos[2] + seat.facing[2] * 0.42)];
          walkTo(who, front, [front[0] - seat.facing[0], front[1] - seat.facing[2]], [seat.id]);
          push(who, 'sit', PACE.sit, { seat: seat.id, at: seat.sit, facing: [seat.facing[0], seat.facing[2]], settle: true });
          who.posture = 'sit'; who.pos = [seat.pos[0], seat.pos[2]]; who.facing = [seat.facing[0], seat.facing[2]];
        }
        if (t > who.t + 0.05) {
          // waiting at the fire: kneeling and blowing if the kindling still has not caught, else watching it
          const kneeling = who.posture === 'kneel' || who.posture === 'crouch';
          if (kneeling && ignition && t < gateAt('kindlingCaught') + 1) while (who.t < t - 1) push(who, 'blow', PACE.blowBreath, { point: ignition.point, gentle: true });
          if (t > who.t + 0.05) push(who, who.posture === 'sit' ? 'sit' : 'wait', t - who.t, { for: args[0], watch: 'fire' });
        }
        break;
      }
      case 'sitIn': {
        const seat = args[0];
        const front: XZ = [r2(seat.pos[0] + seat.facing[0] * 0.42), r2(seat.pos[2] + seat.facing[2] * 0.42)];
        walkTo(who, front, [front[0] - seat.facing[0], front[1] - seat.facing[2]], [seat.id]);
        push(who, 'sit', PACE.sit, { seat: seat.id, at: seat.sit, facing: [seat.facing[0], seat.facing[2]], settle: true });
        who.posture = 'sit'; who.pos = [seat.pos[0], seat.pos[2]]; who.facing = [seat.facing[0], seat.facing[2]];
        break;
      }
      case 'fork': {
        const k = args[0], fork = forks[k];
        walkTo(who, [r2(coolerSpot[0] + (k ? 0.3 : -0.3)), coolerSpot[1]], [cooler.pos[0], cooler.pos[2]]);
        down(who, 'crouch');
        const { t0 } = push(who, 'pick', 1.4, { prop: fork.id, hand: 'R', hold: 'stick' });
        attachments.push({ actor: who.name, item: fork.id, hand: 'R', hold: 'stick', t0: r2(t0 + 0.7), t1: NaN });
        // (the frank taken from the pack by the left hand and pushed onto the tines: on the fork once it is let go, at 72% of
        // the loading)
        const s = push(who, 'skewer', 4.5, { prop: fork.id, food: `hotdog${k + 1}`, from: 'hotdogPack', hand: 'L' });
        attachments.push({ actor: who.name, item: `hotdog${k + 1}`, hand: 'fork', on: fork.id, t0: r2(s.t0 + 4.5 * 0.72), t1: NaN });
        stand(who);
        break;
      }
      case 'roast': {
        const k = args[0], seat = k ? seatB : seatA;
        const dur = 190;
        const { t0, t1 } = push(who, 'rotate-stick', dur, { prop: forks[k].id, food: `hotdog${k + 1}`, hand: 'R' });
        roasting.push(roastPath(who.name, `hotdog${k + 1}`, forks[k].id, seat, t0 + 2, t1 - 2, k));
        break;
      }
      case 'eat': {
        const k = args[0];
        const e = push(who, 'eat', 42, { food: `hotdog${k + 1}`, from: forks[k].id, prop: forks[k].id, bites: 4 });
        // (the hot dog leaves the fork for the left hand at 18% of the meal, and the hand's hold is the bake's)
        const att = attachments.find(a => a.item === `hotdog${k + 1}` && isNaN(a.t1)); if (att) att.t1 = r2(e.t0 + 42 * 0.18);
        break;
      }
      case 'treatDog': {
        push(who, 'give', 6, { item: 'treat', to: 'dog', hand: 'L' });
        break;
      }
      case 'idleSeated': {
        if (who.t < T_END) push(who, 'sit', T_END - who.t, { idle: true, watch: 'fire' });
        break;
      }
      case 'sitUntil': {
        // (one sitting run: continues the one before it, so what came before is untouched)
        const last = actions.filter(a => a.actor === who.name).pop();
        if (last && last.kind === 'sit' && last.target?.idle && Math.abs(last.t1 - who.t) < 0.02) { last.t1 = r2(Math.max(last.t1, args[0])); who.t = Math.max(who.t, args[0]); }
        else if (args[0] > who.t + 0.05) push(who, 'sit', args[0] - who.t, { idle: true, watch: 'fire' });
        break;
      }
      case 'stretch': push(who, 'stretch', 6, { seated: true }); break;
      case 'returnFork': {
        // back where it was, leaning on the cooler (its own resting pose: the page hands it back to the props as it was)
        const k = args[0], fork = forks[k];
        walkTo(who, [r2(coolerSpot[0] + (k ? 0.3 : -0.3)), coolerSpot[1]], [cooler.pos[0], cooler.pos[2]]);
        down(who, 'crouch');
        const { t0 } = push(who, 'place', PACE.placeSplit, { piece: fork.id, hand: 'R', pose: 'rest', type: 'prop' });
        const att = attachments.find(a => a.item === fork.id && a.actor === who.name && isNaN(a.t1)); if (att) att.t1 = r2(t0 + PACE.placeSplit * 0.72);
        stand(who);
        break;
      }
      case 'stir': {
        // the fork from the cooler, a crouch at the ring on one's own side, the coals stirred with its tip, the fork back
        const [k, seat] = args, fork = forks[k];
        walkTo(who, [r2(coolerSpot[0] + (k ? 0.3 : -0.3)), coolerSpot[1]], [cooler.pos[0], cooler.pos[2]]);
        down(who, 'crouch');
        const { t0 } = push(who, 'pick', 1.4, { prop: fork.id, hand: 'R', hold: 'stick' });
        attachments.push({ actor: who.name, item: fork.id, hand: 'R', hold: 'stick', t0: r2(t0 + 0.7), t1: NaN });
        const side = norm2([seat.pos[0], seat.pos[2]]), spot: XZ = [r2(side[0] * 0.9), r2(side[1] * 0.9)];
        walkTo(who, spot, [0, 0]);
        down(who, 'crouch');
        push(who, 'rotate-stick', 16, { prop: fork.id, hand: 'R', stir: true, at: [r2(side[0] * 0.18), r2(side[1] * 0.18)] });
        walkTo(who, [r2(coolerSpot[0] + (k ? 0.3 : -0.3)), coolerSpot[1]], [cooler.pos[0], cooler.pos[2]]);
        down(who, 'crouch');
        const pl = push(who, 'place', PACE.placeSplit, { piece: fork.id, hand: 'R', pose: 'rest', type: 'prop' });
        const att = attachments.find(a => a.item === fork.id && a.actor === who.name && isNaN(a.t1)); if (att) att.t1 = r2(pl.t0 + PACE.placeSplit * 0.72);
        stand(who);
        const front: XZ = [r2(seat.pos[0] + seat.facing[0] * 0.42), r2(seat.pos[2] + seat.facing[2] * 0.42)];
        walkTo(who, front, [front[0] - seat.facing[0], front[1] - seat.facing[2]], [seat.id]);
        push(who, 'sit', PACE.sit, { seat: seat.id, at: seat.sit, facing: [seat.facing[0], seat.facing[2]], settle: true });
        who.posture = 'sit'; who.pos = [seat.pos[0], seat.pos[2]]; who.facing = [seat.facing[0], seat.facing[2]];
        break;
      }
      default: throw new Error(`agenda: ${op}`);
    }
    who.i++;
    return true;
  };
  const lookPoint = (what: string) => {
    if (what === 'fire') return [0, 0.2, 0];
    if (what === 'tinder') return camp.kindling.tinder.pos;
    if (what === 'camperA') return [A.pos[0], 1.2, A.pos[1]];
    return [0, 0.2, 0];
  };
  const roasting: any[] = [];
  const roastPath = (actor: string, food: string, fork: string, seat: any, t0: number, t1: number, k: number) => {
    // the tip held in the hot zone over the coals' near edge, not in the flame: about 0.3 m out from the centre on the
    // camper's side and 0.2 m over the bed, wandering a little as an arm does, turned a quarter now and then
    const f: XZ = [seat.facing[0], seat.facing[2]];
    // (the fire layer's swept heat along each fork over the roast: at 0.34 m out, in the hot gas over the coals, not the flame, a
    // good browning in three minutes; camperA, the impatient one, holds his at 0.32 m: well browned, a few blistered spots)
    const out = k === 0 ? 0.32 : 0.34;
    const base = [-f[0] * out, 0.2, -f[1] * out];
    const side: XZ = [-f[1], f[0]];
    const samples: number[][] = [];
    let spin = 0;
    for (let t = t0; t <= t1 + 1e-6; t += 0.5) {
      const u = t - t0;
      const wob = 0.025 * Math.sin(u * 0.37 + k * 2) + 0.012 * Math.sin(u * 1.3 + k);
      const lift = 0.02 * Math.sin(u * 0.23 + k * 1.3);
      // a quarter turn every 25 to 35 seconds, each taking a second and a half
      const cycle = 30 + 5 * Math.sin(k * 3 + Math.floor(u / 30));
      const ph = (u % cycle) / cycle;
      if (ph > 0.95) spin += (Math.PI / 2) * (0.5 / (cycle * 0.05));
      const closer = 0;
      samples.push([r2(t), r4(base[0] + side[0] * wob + f[0] * closer), r4(base[1] + lift), r4(base[2] + side[1] * wob + f[1] * closer), r4(spin)]);
    }
    return { actor, food, fork, tStart: r2(t0), tEnd: r2(t1), dt: 0.5, columns: ['t', 'x', 'y', 'z', 'spin'], tipPath: samples };
  };

  const starts = { camperA: { pos: A.pos.slice(), facing: A.facing.slice() }, camperB: { pos: B.pos.slice(), facing: B.facing.slice() }, dog: { pos: [camp.dogSpot.pos[0], camp.dogSpot.pos[2]], facing: [camp.dogSpot.facing[0], camp.dogSpot.facing[2]] } };
  const actors = [A, B];
  for (let guard = 0; guard < 10000; guard++) {
    for (const a of actors) if (a.waitingFor === 'ignition' && ignition) a.waitingFor = undefined;
    const ready = actors.filter(a => a.i < a.agenda.length && !a.waitingFor);
    if (!ready.length) break;
    const who = ready.reduce((m, a) => (a.t < m.t ? a : m));
    stepOne(who);
  }
  for (const a of actors) if (a.waitingFor) throw new Error(`${a.name} waits for ${a.waitingFor} forever`);
  for (const a of attachments) if (isNaN(a.t1)) a.t1 = T_END;

  // ---- a big fire is tended from further back. Kneeling close is right while the fire is small (the match, the tinder,
  // the kindling); once it burns hard (the wrist sticks on), the camper crouches about a metre out, out of the smoke
  // (never downwind of it), and tosses each piece the last of the way. Only where the body is changes: every action keeps
  // its time, every piece its pick and place.
  standBack(actions, all, obstacles, camp);

  // ---- the tinder bundle picked up from nearer than a stick (a small thing at one's feet: squatting a forearm's length
  // from it folds the body over flat); only where the squat is changes, the walk there keeps its time
  tinderNear(actions, camp);

  // ---- a fork put back: crouched where the hand can set its handle down (the handle in front of the right knee, facing
  // along the fork toward the cooler it leans on), not where it was taken from (the hot-dog pack's reach)
  forkBack(actions, obstacles, camp);

  // ---- the two campers out of each other's way and their feet out of the piles (scenes/people/apart.ts): where they
  // squat, kneel and wait and the ways between move, never when anything is done
  const apartLog = keepApart(actions, camp, obstacles, fuelTimes, starts, { planPath, pace: PACE, pinned: opts.apartPinned });
  if (typeof process !== 'undefined' && process.env?.APART_LOG) console.log(apartLog.join('\n'));

  // ---- the woman down to work and up again at an adult's pace (ADULT_SQUAT), not a gymnast's
  adultSquats(actions, 'camperB');
  // ---- walking past a chair with a split or a log in both hands as the other sits down into it, held to the other side
  for (const who of ['camperA', 'camperB']) passAside(actions, who, camp);

  // ---- the dog: sits eagerly at its spot from the start; watches the builders, then the forks; lies down late
  const dog = dogTimeline(camp, actions, roasting, T_END);
  actions.push(...dog);

  const fuel = lay.phases.flatMap(ph => ph.pieces.map(p => {
    const f = fuelTimes.get(p.id)!;
    return { id: p.id, type: p.type, size: p.size, length: p.length, diameter: p.diameter, tPick: f.tPick, tPlace: f.tPlace, pose: p.pose, from: p.from, phase: ph.phase, by: f.by };
  })).sort((a, b) => a.tPlace - b.tPlace);
  actions.sort((a, b) => a.t0 - b.t0 || (a.actor < b.actor ? -1 : 1));
  return { actions, fuel, ignition, roasting, attachments, end: Math.max(A.t, B.t), starts };
}

const norm2 = (v: XZ): XZ => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };

// an adult going down onto a knee or into a squat, and up again, deliberately: the weight shifted over the feet first, the
// trunk leaning, a hand to the thigh (s). Healthy adults of 50 to 90 take about 4 s to get up off the floor (Bohannon &
// Lusardi 2004, Getting up from the floor: determinants and techniques among healthy older adults, Physiotherapy Theory
// and Practice 20:233-241); a kneel or a squat is about half that way down. PACE's 0.9-1.3 s were a gymnast's.
export const ADULT_SQUAT = { down: 2.0, up: 2.1 };
// (only the time a wait or a look before it (going down) or after it (going up) can give, beyond what it keeps (s): it
// starts earlier or ends later into the idle time, never moving anything done: no pick, place, blow or roast moves)
const IDLE_KEEP = 0.35;
// (nor while the other camper comes within this of where it squats (m): slower, the two met there, an elbow out with a log
// in both hands against the other's swinging arm)
const SQUAT_APART = 1.3;
function adultSquats(actions: Action[], who: string) {
  const L = actions.filter(a => a.actor === who).sort((a, b) => a.t0 - b.t0), idle = (a?: Action) => !!a && (a.kind === 'wait' || a.kind === 'look-at');
  const others = actions.filter(a => a.actor !== who && (a.actor === 'camperA' || a.actor === 'camperB'));
  // (where the other camper is at t, roughly: along its walk at an even pace, else where it last stood)
  const otherAt = (t: number): XZ | null => {
    let last: XZ | null = null;
    for (const o of others) {
      if (o.t0 > t) break;
      const T = o.target ?? {};
      if (o.kind === 'walk' && T.path?.length) { const P = T.path as XZ[]; if (t >= o.t1) { last = P[P.length - 1]; continue; } const u = (t - o.t0) / (o.t1 - o.t0), seg = Math.min(P.length - 2, Math.floor(u * (P.length - 1))), k = u * (P.length - 1) - seg; return [P[seg][0] + (P[seg + 1][0] - P[seg][0]) * k, P[seg][1] + (P[seg + 1][1] - P[seg][1]) * k]; }
      if (Array.isArray(T.at) && T.at.length === 2) last = T.at as XZ;
    }
    return last;
  };
  const clear = (t0: number, t1: number, at: XZ) => { for (let t = t0; t <= t1; t += 0.1) { const p = otherAt(t); if (p && Math.hypot(p[0] - at[0], p[1] - at[1]) < SQUAT_APART) return false; } return true; };
  others.sort((a, b) => a.t0 - b.t0);
  for (let i = 0; i < L.length; i++) {
    const a = L[i], down = a.kind === 'crouch' || a.kind === 'kneel', up = a.kind === 'stand' && (a.target?.from === 'crouch' || a.target?.from === 'kneel');
    if (!down && !up) continue;
    const want = (down ? ADULT_SQUAT.down : ADULT_SQUAT.up) - (a.t1 - a.t0); if (want <= 0.05) continue;
    const prev = L[i - 1], next = L[i + 1], at = (a.target?.at ?? null) as XZ | null;
    // (earlier from the idle time before it, then later into the idle time after it)
    let more = want;
    if (idle(prev) && prev.t1 === a.t0) { const g = Math.min(more, prev.t1 - prev.t0 - IDLE_KEEP); if (g > 0.05 && (!at || clear(a.t0 - g, a.t0, at))) { prev.t1 = r2(prev.t1 - g); a.t0 = prev.t1; more -= g; } }
    if (more > 0.05 && idle(next) && next.t0 === a.t1) { const g = Math.min(more, next.t1 - next.t0 - IDLE_KEEP); if (g > 0.05 && (!at || clear(a.t1, a.t1 + g, at))) { next.t0 = r2(next.t0 + g); a.t1 = next.t0; } }
  }
}

// (sitting down, the hands go back to the armrests; walking past the chair then with a split or a log in both hands in
// front, an elbow out, the two arms met: carried CARRY_ASIDE to the side away from the chair, as one does passing someone)
const SIT_PASS = 1.2, CARRY_ASIDE = 0.16;
function passAside(actions: Action[], who: string, camp: any) {
  const sits = actions.filter(a => a.actor !== who && (a.actor === 'camperA' || a.actor === 'camperB') && a.kind === 'sit' && a.target?.seat);
  for (const w of actions.filter(a => a.actor === who && a.kind === 'walk')) {
    if (!Array.isArray(w.target?.carry) || !w.target.carry.some((id: string) => /^(log|split)/.test(id))) continue;
    const P = w.target.path as XZ[];
    const posOn = (t: number): [XZ, XZ] => { const u = Math.max(0, Math.min(1, (t - w.t0) / (w.t1 - w.t0))), seg = Math.min(P.length - 2, Math.floor(u * (P.length - 1))), k = u * (P.length - 1) - seg; return [[P[seg][0] + (P[seg + 1][0] - P[seg][0]) * k, P[seg][1] + (P[seg + 1][1] - P[seg][1]) * k], [P[seg + 1][0] - P[seg][0], P[seg + 1][1] - P[seg][1]]]; };
    let best: { d: number, side: number } | null = null;
    for (const a of sits) {
      const chair = camp.seats.find((x: any) => x.id === a.target.seat); if (!chair) continue;
      for (let t = Math.max(a.t0, w.t0); t <= Math.min(a.t1, w.t1); t += 0.05) {
        const [p, dir] = posOn(t), v: XZ = [chair.pos[0] - p[0], chair.pos[2] - p[1]], d = Math.hypot(v[0], v[1]);
        // (the walker's right, its way (fx, fz) turned: (-fz, fx))
        if (d < SIT_PASS && (!best || d < best.d)) best = { d, side: v[0] * -dir[1] + v[1] * dir[0] > 0 ? -1 : 1 };
      }
    }
    if (best) w.target.carryAside = best.side * CARRY_ASIDE;
  }
}

// the pieces fed to a fire burning hard: tended from about a metre out, crouching
// (the wrist sticks, the splits and the logs onto a fire of 60-160 kW: standing well back, bending to toss each one the
// last of the way)
// (and the kindling fed to the young fire once it has caught, the pencils and the thumb-thick sticks: from a squat a metre
// out, each one set or tossed the last of the way, the hands out of the heat between them)
// (`turn`: degrees round from the nearest bearing out of the smoke, where the pieces' ways in are clearer from there: the
// wrist sticks from a little north of east, where the last one comes in past the one before it rather than through it)
export const STAND_BACK: Record<string, { r: number, stand: boolean, keep?: boolean, turn?: number }> = { pencil: { r: 1.0, stand: false, keep: true }, finger: { r: 1.0, stand: false, keep: true }, wrist: { r: 1.3, stand: true, turn: -35 }, split: { r: 1.45, stand: true }, log: { r: 1.45, stand: true }, late: { r: 1.4, stand: true }, stir: { r: 1.3, stand: false } };
function standBack(actions: Action[], all: Map<string, LayPiece>, obstacles: any[], camp: any) {
  // the smoke's side: downwind of the fire, within 50 degrees either side of where the breeze blows (bearing b is the
  // direction [sin b, -cos b] in x, z)
  // (where the breeze blows over the evening's fire: the circular mean of camp.json's bearings from t = 0 on)
  const toward = (() => {
    const W = camp.wind; if (!W?.bearing?.length) return 160;
    let sx = 0, sz = 0; for (let k = Math.max(0, Math.round(-W.t0 / W.dt)); k < W.bearing.length; k++) { sx += Math.sin(W.bearing[k] * Math.PI / 180); sz += Math.cos(W.bearing[k] * Math.PI / 180); }
    return (Math.atan2(sx, sz) * 180 / Math.PI + 360) % 360;
  })();
  const bearing = (p: XZ) => (Math.atan2(p[0], -p[1]) * 180 / Math.PI + 360) % 360;
  const at = (b: number, r: number): XZ => [r2(Math.sin(b * Math.PI / 180) * r), r2(-Math.cos(b * Math.PI / 180) * r)];
  const off = (b: number) => { const d = ((b - toward + 540) % 360) - 180; return Math.abs(d) < 50 ? toward + Math.sign(d || 1) * 50 : b; };
  for (const who of ['camperA', 'camperB']) {
    const L = actions.filter(a => a.actor === who).sort((a, b) => a.t0 - b.t0);
    for (let i = 0; i < L.length; i++) {
      const a = L[i]; if (a.kind !== 'place' && !(a.kind === 'rotate-stick' && a.target?.stir)) continue;
      // (stirring the coals: crouched well back, the fork's length doing the reaching)
      const p = a.kind === 'place' ? all.get(a.target.piece) as any : { phase: 'stir' }, SB = p && STAND_BACK[p.phase]; if (!SB) continue;
      const R = SB.r;
      // the stance this run of placings is made from, and the first and last of the run
      let j = i - 1; while (j >= 0 && !['crouch', 'kneel'].includes(L[j].kind)) { if (L[j].kind === 'place' || L[j].kind === 'walk') break; j--; }
      if (j < 0 || !['crouch', 'kneel'].includes(L[j].kind) || L[j].target.standBack) continue;
      let k = i; while (k + 1 < L.length && L[k + 1].kind === a.kind) k++;
      const st = L[j], old: XZ = [st.target.at[0], st.target.at[1]];
      // (out of the smoke, and clear of the dog, the chairs, the piles and the cooler: the nearest bearing that is)
      const dog: XZ[] = [[camp.dogSpot.pos[0], camp.dogSpot.pos[2]]];
      const clearOf = (q: XZ) => dog.every(d => d2(q, d) > 0.9) && obstacles.every((o: any) => o.id === 'ring' || Math.hypot(q[0] - o.centre[0], q[1] - o.centre[1]) > o.radius + 0.25);
      const b0 = off(bearing(old) + (SB.turn ?? 0));
      let S = at(b0, R);
      for (const db of [0, 15, -15, 30, -30, 45, -45, 60, -60, 75, -75, 90, -90]) { const b = off(b0 + db), q = at(b, R); if (clearOf(q)) { S = q; break; } }
      const face = norm2([-S[0], -S[1]]);
      // (standing back: the crouch becomes a moment's pause there, standing, facing the fire)
      // (kneeling stays kneeling, on the knee it was on: the placing arm reaches past the knee that is down)
      if (!SB.keep) st.kind = SB.stand ? 'wait' : 'crouch';
      st.target = SB.stand ? { at: S, facing: [r4(face[0]), r4(face[1])], for: 'toss', standBack: true } : { ...st.target, at: S, facing: [r4(face[0]), r4(face[1])], knee: st.kind === 'kneel' ? st.target.knee : null, standBack: true };
      // (the walk there ends at the new spot, in the same time; a turn after it faces the fire from there)
      for (let m = j - 1; m >= 0 && m >= j - 3; m--) {
        const b = L[m];
        if (b.kind === 'turn') b.target = { ...b.target, facing: [r4(face[0]), r4(face[1])] };
        if (b.kind === 'walk') { const path = planPath(b.target.path[0], S, obstacles); b.target = { ...b.target, path, speed: r2(pathLength(path) / (b.t1 - b.t0)) }; break; }
        if (b.kind !== 'turn') break;
      }
      // (waiting there, and getting up again, from the new spot; the next walk sets off from it)
      for (let m = j + 1; m < L.length && m <= k + 3; m++) {
        const b = L[m];
        if (SB.stand && b.kind === 'stand') { b.kind = 'wait'; b.target = { at: S, for: 'step away', standBack: true }; }
        else if ((b.kind === 'stand' || b.kind === 'wait') && b.target?.at) b.target = { ...b.target, at: S, from: 'crouch' };
        else if (b.kind === 'stand') b.target = { ...b.target, from: 'crouch' };
        if (b.kind === 'walk') { const path = planPath(S, b.target.path[b.target.path.length - 1], obstacles); b.target = { ...b.target, path, speed: r2(pathLength(path) / (b.t1 - b.t0)) }; break; }
      }
      i = k;
    }
  }
  // (and once it burns hard, every walk gives it a wide berth: round it at 1.2 m where the walk's time allows a natural
  // pace, else as close as before)
  const big = Math.min(...[...all.values()].filter((p: any) => p.phase === 'split').map((p: any) => p.tPick ?? Infinity), Infinity);
  const tBig = Number.isFinite(big) ? big : (actions.find(a => a.kind === 'place' && (all.get(a.target?.piece) as any)?.phase === 'split')?.t0 ?? Infinity) - 20;
  const wide = obstacles.map((o: any) => (o.id === 'ring' ? { ...o, radius: 1.2 } : o));
  for (const a of actions) {
    if (a.kind !== 'walk' || a.t0 < tBig || (a.actor !== 'camperA' && a.actor !== 'camperB')) continue;
    const P = a.target.path, from = P[0], to = P[P.length - 1];
    const path = planPath(from, to, wide);
    // (the time a walk that sets off in another direction spends turning first: the performer's pivot)
    // (facing as the last action that set it left the body: a turn, a squat or a kneel, or the last stretch of a walk)
    const before = actions.filter(b => b.actor === a.actor && b.t1 <= a.t0 + 1e-6).sort((x, y) => y.t1 - x.t1);
    const setter = before.find(b => b.target?.facing || b.kind === 'walk');
    const f0 = setter?.kind === 'walk' ? (() => { const q = setter.target.path, n = q.length; return norm2([q[n - 1][0] - q[n - 2][0], q[n - 1][1] - q[n - 2][1]]); })() : setter?.target?.facing;
    const d0 = norm2([path[1][0] - path[0][0], path[1][1] - path[0][1]]);
    const turn = f0 ? Math.abs(Math.atan2(f0[0] * d0[1] - f0[1] * d0[0], f0[0] * d0[0] + f0[1] * d0[1])) : 0;
    const pivot = turn > 0.7 ? Math.min((a.t1 - a.t0) * 0.35, 0.25 + turn * 0.22) : 0;
    const v = pathLength(path) / (a.t1 - a.t0 - pivot);
    // (no faster than an easy walk, slower with wood in the arms: a hurried walk with a split round a corner overreaches
    // the trailing leg)
    const vMax = a.target.carry?.length ? PACE.walkLoaded + 0.05 : PACE.walk;
    if (v <= vMax && pathLength(path) > pathLength(P) + 0.02) a.target = { ...a.target, path, speed: r2(pathLength(path) / (a.t1 - a.t0)), wide: true };
  }
}

// the tinder taken from TINDER_REACH in front of it, facing it, not from a stick's distance (the walk there and the walk away
// end and start at the new spot, in the same time), and TINDER_SIDE to the side of the hand that takes it: squatting, a
// thing straight ahead on the ground is under the knees, reached only by folding the chest down onto the thighs; beside
// the knee the hand goes straight down to it
export const TINDER_REACH = 0.3, TINDER_SIDE = 0.1;
function tinderNear(actions: Action[], camp: any) {
  const t = camp.kindling?.tinder; if (!t) return;
  for (const who of ['camperA', 'camperB']) {
    const L = actions.filter(a => a.actor === who).sort((a, b) => a.t0 - b.t0);
    const i = L.findIndex(a => a.kind === 'pick' && a.target?.pieces?.length === 1 && a.target.pieces[0] === 'tinder'); if (i < 1 || L[i - 1].kind !== 'crouch') continue;
    const cr = L[i - 1], old: XZ = [cr.target.at[0], cr.target.at[1]], d = norm2([t.pos[0] - old[0], t.pos[2] - old[1]]);
    // (the figure's right, facing d: [-d.z, d.x])
    const side = (L[i].target.hand === 'L' ? -1 : 1) * TINDER_SIDE, rt: XZ = [-d[1], d[0]];
    const S: XZ = [r2(t.pos[0] - d[0] * TINDER_REACH - rt[0] * side), r2(t.pos[2] - d[1] * TINDER_REACH - rt[1] * side)];
    cr.target = { ...cr.target, at: S };
    for (let m = i - 2; m >= 0 && m >= i - 4; m--) { const b = L[m]; if (b.kind === 'walk') { const P = b.target.path.slice(); P[P.length - 1] = S; b.target = { ...b.target, path: P, speed: r2(pathLength(P) / (b.t1 - b.t0)) }; break; } if (b.kind !== 'turn') break; }
    for (let m = i + 1; m < L.length && m <= i + 3; m++) { const b = L[m]; if (b.kind === 'stand' && b.target?.at) b.target = { ...b.target, at: S }; if (b.kind === 'walk') { const P = b.target.path.slice(); P[0] = S; b.target = { ...b.target, path: P, speed: r2(pathLength(P) / (b.t1 - b.t0)) }; break; } }
  }
}

// the forks put back against the cooler: each 'rest' place of a fork from a crouch whose spot puts the fork's grip (9 cm
// up its handle, where it is carried) FORK_REACH in front of the crouch and FORK_SIDE to the right, facing along the fork
// from its handle toward its tip; the walk there, the turn and the getting up again move with it, in the same time
export const FORK_REACH = 0.32, FORK_SIDE = 0.12;
const lookAhead = (path: XZ[]): V3 => { const p = path[path.length - 1]; return [p[0], 0.6, p[1]]; };
function forkBack(actions: Action[], obstacles: any[], camp: any) {
  for (const who of ['camperA', 'camperB']) {
    const L = actions.filter(a => a.actor === who).sort((a, b) => a.t0 - b.t0);
    for (let i = 0; i < L.length; i++) {
      const a = L[i]; if (a.kind !== 'place' || a.target?.pose !== 'rest' || a.target?.type !== 'prop') continue;
      const f = (camp.props.roastingSticks ?? []).find((x: any) => x.id === a.target.piece); if (!f) continue;
      let j = i - 1; while (j >= 0 && L[j].kind !== 'crouch') { if (L[j].kind === 'walk' || L[j].kind === 'place') break; j--; }
      if (j < 0 || L[j].kind !== 'crouch') continue;
      const ax = norm(sub(f.tip as V3, f.handle as V3)), G = add(f.handle as V3, sc(ax, 0.09));
      const fw = norm2([ax[0], ax[2]]), rt: XZ = [-fw[1], fw[0]];
      const S: XZ = [r2(G[0] - fw[0] * FORK_REACH - rt[0] * FORK_SIDE), r2(G[2] - fw[1] * FORK_REACH - rt[1] * FORK_SIDE)];
      const face: XZ = [r4(fw[0]), r4(fw[1])];
      L[j].target = { ...L[j].target, at: S, facing: face, forkBack: true };
      // (a walk that is now shorter goes at a walking pace and the time left over is spent looking: at the cooler before
      // crouching, at the chair before setting off back to it)
      const lid: V3 = [f.restsOn[0], f.restsOn[1], f.restsOn[2]];
      const paced = (b: Action, path: XZ[], lookAt: V3, first: boolean) => {
        const Lp = pathLength(path), nat = Math.max(1.0, Lp / PACE.walk + PACE.startStop), slot = b.t1 - b.t0;
        b.target = { ...b.target, path, speed: r2(Lp / Math.min(slot, nat)) };
        if (slot <= nat + 0.25) return;
        if (first) { const t1 = b.t1; b.t1 = r2(b.t0 + nat); actions.push({ actor: who, t0: b.t1, t1, kind: 'look-at', target: { what: 'cooler', at: lid, standing: true } }); }
        else { const t0 = b.t0; b.t0 = r2(b.t1 - nat); actions.push({ actor: who, t0, t1: b.t0, kind: 'look-at', target: { what: 'chair', at: lookAhead(path), standing: true } }); }
      };
      for (let m = j - 1; m >= 0 && m >= j - 3; m--) {
        const b = L[m];
        if (b.kind === 'turn') b.target = { ...b.target, facing: face };
        if (b.kind === 'walk') { paced(b, planPath(b.target.path[0], S, obstacles), lid, true); break; }
        if (b.kind !== 'turn') break;
      }
      for (let m = i + 1; m < L.length && m <= i + 3; m++) {
        const b = L[m];
        if (b.kind === 'stand' && b.target?.at) b.target = { ...b.target, at: S };
        if (b.kind === 'walk') { paced(b, planPath(S, b.target.path[b.target.path.length - 1], obstacles), lid, false); break; }
      }
    }
  }
}

// the dog's evening, as actions: sit (eager), look-at, wag, shift, stand/walk for the treat, lie down
function dogTimeline(camp: any, actions: Action[], roasting: any[], T_END: number): Action[] {
  const out: Action[] = [], spot = camp.dogSpot;
  const at = [spot.pos[0], spot.pos[1], spot.pos[2]];
  const tRoast = roasting.length ? Math.min(...roasting.map(r => r.tStart)) : 900;
  const treat = actions.find(a => a.kind === 'give' && a.target?.to === 'dog');
  const tLie = Math.min(T_END - 120, (treat ? treat.t1 : 1250) + 110);
  out.push({ actor: 'dog', t0: 0, t1: r2(tRoast - 30), kind: 'sit', target: { at, facing: spot.facing, mood: 'eager', watch: 'builders' } });
  out.push({ actor: 'dog', t0: r2(tRoast - 30), t1: r2(treat ? treat.t0 : tRoast + 260), kind: 'sit', target: { at, facing: spot.facing, mood: 'begging', watch: 'hotdogs' } });
  if (treat) {
    out.push({ actor: 'dog', t0: r2(treat.t0), t1: r2(treat.t1 + 8), kind: 'take-treat', target: { from: treat.actor, back: at } });
    out.push({ actor: 'dog', t0: r2(treat.t1 + 8), t1: r2(tLie), kind: 'sit', target: { at, facing: spot.facing, mood: 'content', watch: 'fire' } });
  }
  // (late, it gets up, goes to the fire's side and lies down there facing it, and dozes)
  const d = norm2([spot.pos[0], spot.pos[2]]), near = [r2(d[0] * 1.3), spot.pos[1], r2(d[1] * 1.3)];
  out.push({ actor: 'dog', t0: r2(tLie), t1: T_END, kind: 'lie', target: { at: near, from: at, facing: [r4(-d[0]), 0, r4(-d[1])], mood: 'sleepy' } });
  return out;
}

// (the lay is planned on flat ground: the ring's floor is level)
function groundFromGrid(g: any, x: number, z: number) {
  if (!g?.heights) return 0;
  return 0;
}
