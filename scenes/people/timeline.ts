// The whole timeline the campers' layer writes (actions.json): the fire lay, the schedule that carries it out, the
// fuel list the fire layer burns, the ignition, the roasting forks' tips and what is in whose hand when; and the measurements
// scenes/actions.ts asserts on. A helper module (no graph).
import { readFileSync, existsSync } from 'node:fs';
import { planLay, checkLay, lyingShapes } from './fuel.ts';
import { shapeOf, apart, clearance } from './geom.ts';
import { schedule, STANDIN_GATES } from './script.ts';
import { campApi } from '../../web/src/shared/camp.js';

const ROOT = new URL('../../', import.meta.url).pathname;
export const CAMP_JSON = ROOT + 'web/public/data/camp.json';

// the fire layer's state, when its bake is there: the gates (seconds after ignition) at which the fire is ready for the next thing.
// Read from web/public/data/fire/gates.json when the fire has been baked (its own judgement of when the kindling has
// caught, when there is a bed, when the coals are ready), else the stand-ins.
export function fireGates(): { gates: Record<string, number>, source: string, lying: any } {
  const f = ROOT + 'web/public/data/fire/gates.json';
  if (existsSync(f)) {
    try { const j = JSON.parse(readFileSync(f, 'utf8')); if (j.gates) return { gates: { ...STANDIN_GATES, ...j.gates }, source: 'fire/gates.json', lying: j.lying ?? null }; } catch { /* the stand-ins */ }
  }
  return { gates: { ...STANDIN_GATES }, source: 'stand-in', lying: null };
}

const ORDER = ['tinder', 'teepee', 'pencil', 'finger', 'wrist', 'split', 'log', 'late'];
// pieces that stand at the same time: the teepee and everything leaned into it stand together; by the time the logs go in
// it has fallen into the bed (the fire layer's collapse), and the logs and the late splits stand together
const together = (a: any, b: any) => { const ia = ORDER.indexOf(a.phase), ib = ORDER.indexOf(b.phase); return (ia <= 5) === (ib <= 5); };

export function buildActions(campJson = JSON.parse(readFileSync(CAMP_JSON, 'utf8'))) {
  const camp = campApi(campJson);
  const { gates, source, lying } = fireGates();
  // (the logs and the late split as the fire burned them, when pinned: scenes/people/fuel-pinned.json)
  const pinFile = ROOT + 'scenes/people/fuel-pinned.json';
  const pinned = existsSync(pinFile) ? JSON.parse(readFileSync(pinFile, 'utf8')).pieces : undefined;
  const lay = planLay(campJson, camp.groundAt, { lying: lying ?? undefined, pinned });
  // (where the baked motion showed a foot or a shin going into a pile's piece: a squat moved back from it, a way round it,
  // pinned from the bake's contact check: scenes/people/apart-pinned.json, written by tools/people/pin-contacts.mjs)
  const apartFile = ROOT + 'scenes/people/apart-pinned.json';
  const apartPinned = existsSync(apartFile) ? JSON.parse(readFileSync(apartFile, 'utf8')) : null;
  const S = schedule(campJson, lay, { gates, apartPinned });
  const pieces = lay.phases.flatMap(p => p.pieces);
  const check = checkLay(pieces, campJson, camp.groundAt, together);
  // the logs and the late split rest on what the fire layer's run has lying in the ring, never in it
  // (a pinned piece was lowered onto the run the fire had then; the fire's later runs char and settle what lies under it
  // a little differently: within 2.5 cm of resting on the current run passes, and the depth is reported)
  let restOverlaps = 0, pinnedDepth = 0;
  for (const [ph, L] of [['log', lying?.coals], ['late', lying?.late]] as const) {
    const under = lyingShapes(L); if (!under.length) continue;
    for (const p of pieces.filter(p => p.phase === ph)) {
      const sh = shapeOf(p.type, p.length, p.diameter, p.pose);
      if (pinned?.[p.id]) { const d = Math.max(0, ...under.map(u => -clearance(sh, u))); pinnedDepth = Math.max(pinnedDepth, d); if (d > 0.025) restOverlaps++; }
      else if (!under.every(u => apart(sh, u, 0))) restOverlaps++;
    }
  }
  (check as any).restOverlaps = restOverlaps; (check as any).pinnedRestDepth = Math.round(pinnedDepth * 1e4) / 1e4;
  // ---- measurements
  const wind = camp.windAt(30), up = [-wind.toward[0], -wind.toward[1]];
  const doorToWind = Math.acos(Math.max(-1, Math.min(1, lay.door[0] * up[0] + lay.door[2] * up[1]))) * 180 / Math.PI;
  const fuel = S.fuel;
  const rank = (f: any) => ORDER.indexOf(f.phase);
  let orderBreaks = 0; for (let i = 1; i < fuel.length; i++) if (rank(fuel[i]) < rank(fuel[i - 1])) orderBreaks++;
  const pickBeforePlace = fuel.every((f: any) => f.tPick < f.tPlace);
  const teepeeDone = Math.max(...fuel.filter((f: any) => f.phase === 'teepee' || f.phase === 'tinder').map((f: any) => f.tPlace));
  const firstAfter = Math.min(...fuel.filter((f: any) => rank(f) > 1).map((f: any) => f.tPlace));
  // the walks never pass over the ring (only the steps in to kneel there and out again)
  let ringCuts = 0;
  for (const a of S.actions.filter((a: any) => a.kind === 'walk')) {
    const p = a.target.path;
    for (let i = 0; i < p.length - 1; i++) {
      const [ax, az] = p[i], [bx, bz] = p[i + 1];
      if ((i === 0 && Math.hypot(ax, az) < 1.0) || (i === p.length - 2 && Math.hypot(bx, bz) < 1.0)) continue;
      const dx = bx - ax, dz = bz - az, u = Math.max(0, Math.min(1, -(ax * dx + az * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(ax + dx * u, az + dz * u) < 0.92) ringCuts++;
    }
  }
  // an actor never does two things at once (its actions follow one another)
  let overlapsInTime = 0;
  for (const who of ['camperA', 'camperB', 'dog']) {
    const list = S.actions.filter((a: any) => a.actor === who).sort((a: any, b: any) => a.t0 - b.t0);
    for (let i = 1; i < list.length; i++) if (list[i].t0 < list[i - 1].t1 - 0.011) overlapsInTime++;
  }
  // the forks' tips in the hot zone: out of the flames, in the hot gas over the coals (the fire layer: 0.30 to 0.36 m out browns a
  // hot dog in three minutes; nearer chars it), 0.12 to 0.35 m over the pit's floor
  const floor = camp.groundAt(0, 0);
  let tipOut = 0, tipSamples = 0;
  for (const r of S.roasting) for (const [, x, y, z] of r.tipPath) {
    tipSamples++;
    const rr = Math.hypot(x, z), h = y - floor;
    if (rr < 0.29 || rr > 0.37 || h < 0.12 || h > 0.38) tipOut++;
  }
  const stats = {
    lay: check, doorToWind: Math.round(doorToWind * 10) / 10, orderBreaks, pickBeforePlace: pickBeforePlace ? 1 : 0,
    ignition: S.ignition?.t ?? -1, teepeeDone, firstAfterIgnition: firstAfter, ringCuts, overlapsInTime,
    tipOut, tipSamples, gatesFrom: source, fuelCount: fuel.length, end: S.end,
  };
  return { lay, S, stats, gates, gatesFrom: source, camp, events: eventsOf(S) };
}

// the evening's events, for the page's jump-to control: when each part of the build is done, the match, the hot dogs
export function eventsOf(S: any) {
  const by = (ph: string) => S.fuel.filter((f: any) => f.phase === ph);
  const first = (ph: string) => Math.min(...by(ph).map((f: any) => f.tPlace)), last = (ph: string) => Math.max(...by(ph).map((f: any) => f.tPlace));
  const act = (kind: string, pred = (a: any) => true) => S.actions.filter((a: any) => a.kind === kind && pred(a));
  const strike = act('strike')[0], eat = act('eat'), treat = act('give', (a: any) => a.target?.to === 'dog')[0];
  const ev = [
    { name: 'tinder placed', t: first('tinder') },
    { name: 'teepee built', t: last('teepee') },
    { name: 'match struck', t: strike?.t0 },
    { name: 'tinder lit', t: S.ignition?.t },
    { name: 'pencils on', t: first('pencil') },
    { name: 'sticks on', t: first('finger') },
    { name: 'wrist sticks on', t: first('wrist') },
    { name: 'splits on', t: first('split') },
    { name: 'logs on', t: first('log') },
    { name: 'hot dogs start', t: Math.min(...S.roasting.map((r: any) => r.tStart)) },
    { name: 'hot dogs eaten', t: eat.length ? Math.max(...eat.map((a: any) => a.t1)) : null },
    { name: "the dog's treat", t: treat?.t0 },
    { name: 'late splits on', t: first('late') },
    { name: 'the coals stirred', t: act('rotate-stick', (a: any) => a.target?.stir)[0]?.t0 + 6 },
    { name: 'the dog lies down', t: act('lie')[0]?.t0 },
  ];
  return ev.filter(e => Number.isFinite(e.t)).map(e => ({ name: e.name, t: Math.round(e.t * 10) / 10 })).sort((a, b) => a.t - b.t);
}
