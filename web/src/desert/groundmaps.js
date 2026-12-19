// The camp's ground as maps the terrain's material reads (made once, at load, in desert/ground-worker.js, from the bench's
// relief (shared/camp.js) and the campers' timeline), by Daedala's ground generators:
//   bench   48 m square at 4 cm round the fire (daedala/ground/relief's reliefMaps): R windblown sand (the coppice mounds
//           and their tails), G a rill's floor, B the crust of a hollow, A how trampled the ground is (round the sites and
//           along the routes)
//   litter  48 m square at 8 cm: R the leaves and twig bits under each shrub (its mound's head, upwind), G the shade of its
//           canopy over the years (the organic soil a little darker)
//   exposure 48 m square at 15 cm: R crests (the ground above a ring 1.2 m round it: the wind leaves the stones), G hollows
//           (below it: sand gathers)
//   camp    15 x 13 m at 1 cm over the camp itself (daedala/ground/marks): R the ground's height change (128 none, a step
//           0.15 mm: footprints, knee and paw marks, the chairs' and the cooler's dents, drag marks), G loose sand (scuffed,
//           kicked, dragged), B ash, A scorch (the ring's soot, the ash blown downwind); and when each cell was first marked
//           (story time, s), so the evening's prints appear as they are made
// What is here is the camp's own: which walks and crouches (actions.json), the afternoon's routes, where the dog lay, the
// chairs, the tent's stakes, the cooler, the dragged log, the scuffs at the piles, the fire ring and the sand banked round
// its stones.
//   const maps = groundMaps(camp, actions, paws?) -> { bench: { data, origin, size, n }, litter: { data, origin, size, n },
//     camp: { data, time (each cell's first-marked story time), origin, size: [w, d], nx, nz, step } }
import { reliefMaps } from 'daedala/ground/relief';
import { createMarks } from 'daedala/ground/marks';
import { relief, DOWNWIND } from '../shared/camp.js';

export const STEP = 0.00015;   // (the camp map's height step, m)
const TURN = 6.283;            // (a mark turned at random: a full turn's range, as the camp's marks were first drawn)

export function groundMaps(camp, actions, paws = null) {
  // ---------------------------------------------------------------- the bench and the litter
  const routes = [[[0, 0], [-6.5, -3.5]], [[0, 0], [2.6, -1.2]], [[0, 0], [1.5, 1.0]], [[0, 0], [-0.55, -2.75]], [[-5.0, -2.2], [-6.5, -3.5]], [[-1.2, 1.3], [0, 0]]];
  const { features: bench, litter, exposure } = reliefMaps(relief, {
    origin: [-24, -24], size: 48, n: 1200,
    trample: { routes, weight: 0.75, reach: 0.9, inner: 0.3, routeWeight: 0.85, routeEdge: [0.25, 1.1], bySite: { ring: [1, 1.9] } },
    litter: { n: 600, upwind: 0.18, spread: 1.1 }, exposure: { n: 320, scale: 1.2, depth: 0.03 },
  });

  // ---------------------------------------------------------------- the camp at 1 cm
  // (with time: each cell keeps the story time it was first marked, and the page shows only what has been made by now;
  // what was made in the afternoon, before the story's t = 0, has always been there)
  const M = createMarks({ origin: [-10, -7.5], size: [15, 13], cell: 0.01, step: STEP, seed: 5151, time: true }), R = M.random;
  // the afternoon's trampling along the routes (setting up: the tent, the cooler, the chairs, the wood): older prints,
  // softened by the wind
  const older = [[[-6.2, -2.5], [-0.9, -0.95]], [[-5.2, -2.4], [-0.7, -2.4]], [[3.5, -3.8], [2.5, -1.4]], [[2.3, -0.9], [0.4, -0.5]], [[-1.8, -2.9], [-0.9, -1.6]], [[1.0, 2.6], [1.4, 1.1]], [[-6.8, -2.3], [-5.1, -2.0]]];
  for (const [a, b] of older) for (let pass = 0; pass < 5; pass++) { const j = () => (R() - 0.5) * 0.5; M.walk(pass % 2 ? [[b[0] + j(), b[1] + j()], [a[0] + j(), a[1] + j()]] : [[a[0] + j(), a[1] + j()], [b[0] + j(), b[1] + j()]], { speed: 0.9, depth: 0.006, fresh: 0.55 + 0.2 * R() }); }
  // the evening's walks and crouches as the campers' timeline has them, each print when its foot came down: camperA
  // (1.88 m) in hiking boots with deep lugs, camperB (1.64 m) in trail shoes with a fine tread, lighter
  const SOLE = { camperA: { length: 0.3, width: 0.108, lugs: 0.017 }, camperB: { length: 0.262, width: 0.093, lugs: 0.008, rim: 0.02 } }, DEPTH = { camperA: 0.009, camperB: 0.0075 };
  const acts = [...(actions?.actions ?? [])].sort((a, b) => a.t0 - b.t0);
  for (const act of acts) {
    const boot = SOLE[act.actor], depth = DEPTH[act.actor] ?? 0.0085;
    if (act.kind === 'walk' && act.target?.path?.length > 1) M.walk(act.target.path, { speed: act.target.speed ?? 0.8, depth, fresh: 1, t0: act.t0, t1: act.t1, boot });
    else if ((act.kind === 'crouch' || act.kind === 'kneel') && act.target?.at) {
      // (the toes dig in as the body comes down; a knee's oval at a kneel)
      M.when(act.t0 + 0.6 * Math.max(0, (act.t1 ?? act.t0) - act.t0));
      if (act.kind === 'kneel') M.kneel(act.target.at, act.target.facing ?? [0, 1], { depth: depth * 1.25, knee: act.target.knee, boot });
      else M.crouch(act.target.at, act.target.facing ?? [0, 1], { depth: depth * 1.25, boot });
    }
  }
  M.when(-Infinity);
  // the dog: its afternoon round its spot (older paw prints, fore and hind), its evening's steps as it moves (the page's
  // dog layer gives them: paws [{ t, at: [x, z], leg }]), and where it lay down by the fire: a shallow, smoothed hollow
  {
    const [dx0, dz0] = [-1.2, 1.3];
    for (let k = 0; k < 30; k++) { const a = R() * TURN, r = 0.25 + R() ** 0.7 * 1.5, yaw = R() * TURN; const x = dx0 + Math.cos(a) * r, z = dz0 + Math.sin(a) * r; M.paw(x, z, yaw, { depth: 0.0036 }); M.paw(x + Math.cos(yaw) * 0.1 + Math.sin(yaw) * 0.07, z + Math.sin(yaw) * 0.1 - Math.cos(yaw) * 0.07, yaw, { depth: 0.0033, size: 0.92 }); }
    // (each step pointing the way that foot went on to next)
    const legs = {}; for (const f of paws ?? []) (legs[f.leg] ??= []).push(f);
    for (const list of Object.values(legs)) list.sort((a, b) => a.t - b.t).forEach((f, i) => {
      const n = list[i + 1] ?? list[i - 1], dir = n ? Math.atan2((n.at[1] - f.at[1]) * (n === list[i + 1] ? 1 : -1), (n.at[0] - f.at[0]) * (n === list[i + 1] ? 1 : -1)) : 0;
      M.when(f.t); M.paw(f.at[0], f.at[1], dir, { size: /H$/.test(f.leg) ? 0.92 : 1, depth: 0.0045 });
    });
    const lie = acts.find(a => a.actor === 'dog' && a.kind === 'lie'), at = lie?.target?.at ?? [dx0 + 0.1, 0, dz0 + 0.05], fc = lie?.target?.facing ?? [0.68, 0, -0.73];
    M.when(lie ? lie.t0 + 6 : -Infinity); M.lie(at[0], at[2], Math.atan2(fc[2], fc[0]), { length: 0.42, width: 0.24, depth: 0.006 });
    M.when(-Infinity);
  }
  // the chairs' feet (four, pressed in) and the scrapes behind the back ones where they were set and shifted
  for (const s of camp.seats ?? []) {
    const yaw = Math.atan2(s.facing[2], s.facing[0]), c = Math.cos(yaw), sn = Math.sin(yaw);
    for (const [fu, fv] of [[0.25, 0.27], [0.25, -0.27], [-0.25, 0.27], [-0.25, -0.27]]) {
      const x = s.pos[0] + fu * c - fv * sn, z = s.pos[2] + fu * sn + fv * c;
      M.dent(x, z, { yaw, radius: 0.022, depth: 0.008, rim: 1.4, lift: 0.002, reach: 0.03 });
      if (fu < 0) M.scrape(x - c * 0.12, z - sn * 0.12, yaw, { length: 0.14, width: 0.008, depth: 0.003 });
    }
  }
  // the tent's stakes: each driven in through a little heap of loosened sand, a dimple where it went in; the guy lines'
  // stakes 2.05 m out on its sides and back, the floor's at its corners (as desert/props.js and scenes/tent.ts set them);
  // the floor's footprint pressed flat, and the scuffs at the door where they crawl in and out
  if (camp.tent) {
    const T = camp.tent, yaw = Math.atan2(T.door[0], T.door[2]), c = Math.cos(yaw), sn = Math.sin(yaw);
    const world = (lx, lz) => [T.centre[0] + lx * c + lz * sn, T.centre[2] - lx * sn + lz * c];
    const stakes = [[2.05, 0], [-2.05, 0], [0, -2.05], [1.15, 1.15], [1.15, -1.15], [-1.15, 1.15], [-1.15, -1.15]].map(([lx, lz]) => world(lx, lz));
    for (const [x, z] of stakes) M.stake(x, z, { yaw: R() * TURN, hole: 0.012, heap: 0.07, depth: 0.006, lift: 0.0035 });
    M.press(...world(0, 0), -yaw, { half: [1.1, 1.1], depth: 0.001, loose: 0.3 });
    for (let k = 0; k < 18; k++) { const [x, z] = world((R() - 0.5) * 0.9, 1.25 + R() * 0.5); M.scuff(x, z, { yaw: R() * TURN, length: 0.09, width: 0.05, depth: 0.004 }); }
  }
  // the cooler's footprint and the sand pushed at its sides
  {
    const P = camp.props?.cooler; if (P) { const yaw = (P.yaw ?? 0) * Math.PI / 180; M.footprint(P.pos[0], P.pos[2], -yaw, { half: [0.33, 0.21], depth: 0.004, rim: 0.12, lift: 0.003, reach: [0.36, 0.24] }); }
  }
  // a log dragged to the woodpile in the afternoon: a furrow, its edges raised, and the steps of whoever dragged it
  {
    const a = [5.8, -3.4], b = [2.85, -1.35], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    M.drag(a, b, { width: 0.04, wobble: 0.01, wander: 0.012, depth: 0.007, rim: 0.6, lift: 0.0025, reach: [L / 2 + 0.05, 0.08] });
    M.walk([[5.6, -3.0], [3.0, -1.0]], { speed: 0.7, depth: 0.008, fresh: 0.8 });
  }
  // the woodpile's scuffs: bark crumbs and loose sand round it; the kindling heap's the same
  for (const [x, z, r] of [[2.6, -1.2, 0.75], [1.5, 1.0, 0.8]]) for (let k = 0; k < 40; k++) { const a = R() * TURN, d = r * (0.6 + 0.6 * R()); M.scuff(x + Math.cos(a) * d, z + Math.sin(a) * d, { yaw: R() * TURN, length: 0.08, width: 0.04, depth: 0.003 }); }
  // the ring: ash on its floor, spilling between the stones and blown downwind (SSE) in a fading streak; the sand round it
  // scorched and sooted, most just outside the stones
  M.fire([0, 0], { downwind: DOWNWIND, reach: 2.6, floor: [0.42, 0.6], spill: [0.55, 0.95, 0.55], streak: [0.35, 0.25, 1.1, 0.55], scorch: [0.5, 1.0, 0.85, 0.9, 0.25], raked: [0.6, 1.3] });
  // the ring's stones bedded in the sand: a fillet of sand banked against each stone's foot, highest where it meets the
  // stone and loosened (the feet as the camp bake measured them on the stones as drawn: ring.json's header)
  for (const f of camp.ringFeet ?? []) {
    const n = f.r.length, rmax = Math.max(...f.r), reach = 0.055, top = 0.01, ph = R() * 6.283;
    const rAt = a => { const u = ((a / (2 * Math.PI)) * n % n + n) % n, i = Math.floor(u), t = u - i; return f.r[i] * (1 - t) + f.r[(i + 1) % n] * t; };
    M.stamp(f.c[0], f.c[1], 0, [rmax + reach, rmax + reach], (u, v) => {
      // (banked more on some sides than others: the wind's and the feet's doing)
      const a = Math.atan2(v, u), d = Math.hypot(u, v) - rAt(a), k = 0.65 + 0.35 * Math.sin(a * 3 + ph) * Math.cos(a * 2 - ph * 0.7);
      return d < -0.006 || d > reach * k ? null : [top * k * (1 - Math.max(0, d) / (reach * k)) ** 1.6, 0.85];
    });
  }
  const cm = M.bake();
  return { bench, litter, exposure, camp: { data: cm.data, time: cm.time, origin: cm.origin, size: cm.size, nx: cm.nx, nz: cm.nz, step: cm.step } };
}
