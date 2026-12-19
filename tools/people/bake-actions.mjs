// Write the campers' timeline (npm run bake -- actions): web/public/data/actions.json, from scenes/people/timeline.ts
// (checked by scenes/actions.ts). Needs camp.json (npm run bake -- camp). Reads the fire's gates
// (web/public/data/fire/gates.json) when they exist, so the campers wait for the fire.
//   actions.json: { version, frame, T_END, door, gates, actors, events: [{ name, t }] (for the page's jump-to control),
//   starts, actions: [{ actor, t0, t1, kind, target }], fuel: [{ id,
//   type, size, length, diameter, tPick, tPlace, pose: { pos, quat }, from: { pile, id }, phase, by }], ignition: { t,
//   point }, roasting: [{ actor, food, fork, tStart, tEnd, dt, columns, tipPath }], attachments: [{ actor, item, hand,
//   hold, t0, t1, stow? ('pocket': put away at t1, not set down) }] }
import { writeFileSync, existsSync, readFileSync } from 'node:fs';
import { cook, recordOutput } from 'daedala';
import G from '../../scenes/actions.ts';
import { buildActions } from '../../scenes/people/timeline.ts';

// (ACTIONS_OUT: written elsewhere, to compare before replacing the page's)
const ROOT = new URL('../../', import.meta.url).pathname, OUT = process.env.ACTIONS_OUT ?? ROOT + 'web/public/data/actions.json';
const t0 = performance.now();
const { S, stats, lay, gates, gatesFrom, camp, events } = buildActions();
const prev = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null;
const doc = {
  version: 1,
  frame: 'metres, y up, +x east, +z south (camp.json); t in story seconds (t = 0 the fire is begun)',
  T_END: camp.T_END,
  door: lay.door, doorAngle: lay.doorAngle,
  gates: { from: gatesFrom, afterIgnition: gates },
  // the actors and how their animation is played: filled in by the people bake (tools/people/bake.mjs)
  actors: prev?.actors ?? {
    camperA: { kind: 'human', playback: 'pending' }, camperB: { kind: 'human', playback: 'pending' }, dog: { kind: 'dog', playback: 'pending' },
  },
  events, starts: S.starts, actions: S.actions, fuel: S.fuel, ignition: S.ignition, roasting: S.roasting, attachments: S.attachments,
  checks: stats,
};
writeFileSync(OUT, JSON.stringify(doc));
// (the checks' graph, cooked so the file is recorded with the node it came from)
await cook(G, { cacheDir: ROOT + '.daedala/cache/' });
recordOutput(OUT, { graph: G, nodes: ['timeline'] }, { note: 'the campers timeline (scenes/people/timeline.ts)' });
console.log(`actions.json: ${S.actions.length} actions, ${S.fuel.length} pieces, ignition t = ${S.ignition.t}, gates from ${gatesFrom}, overlaps ${stats.lay.overlaps} (${(performance.now() - t0).toFixed(0)} ms)`);
