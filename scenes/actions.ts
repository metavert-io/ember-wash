// The campers' timeline as a graph with its checks: the fire lay (what a real camper builds, piece by piece, from the desert layer's
// piles), the schedule that carries it out (walks round the ring, kneeling, gathering, the match through the door, the
// blowing, the feeding as the flames climb, the hot dogs), and the fuel list the fire layer burns. tools/people/bake-actions.mjs
// writes it to web/public/data/actions.json.
//
//   npm test                                            (every scene's checks)
//   npm run daedala -- inspect scenes/actions.ts timeline
import { graph } from 'daedala';
import { buildActions } from './people/timeline.ts';

export default graph('actions', g => {
  const { stats } = buildActions();
  const tl = g.generate('timeline', { params: { stats }, code: ({ params, detail }: any) => { detail.actions = params.stats; return { P: [0, 0, 0] }; } });
  // the lay: no two pieces standing at the same time pass into each other, none crosses the ring or sinks into the ground
  g.assert('pieces_do_not_intersect', tl, { expect: ['detail.actions.lay.overlaps == 0', 'detail.actions.lay.restOverlaps == 0', 'detail.actions.lay.pairs > 400'], values: ['detail.actions.lay.pairs', 'detail.actions.lay.closest', 'detail.actions.lay.pinnedRestDepth'] });
  g.assert('pieces_inside_the_ring', tl, { expect: ['detail.actions.lay.outOfRing == 0', 'detail.actions.lay.underGround == 0'], values: ['detail.actions.lay.pieces'] });
  // what a real camper builds: tinder, teepee, then each size in turn; the door faces the wind
  g.assert('built_small_to_large', tl, { expect: ['detail.actions.orderBreaks == 0', 'detail.actions.pickBeforePlace == 1', 'detail.actions.fuelCount >= 40'], values: ['detail.actions.fuelCount'] });
  g.assert('door_to_windward', tl, { expect: 'detail.actions.doorToWind < 30', values: ['detail.actions.doorToWind'] });
  g.assert('lit_once_the_teepee_stands', tl, { expect: ['detail.actions.ignition > detail.actions.teepeeDone', 'detail.actions.firstAfterIgnition > detail.actions.ignition + 10'], values: ['detail.actions.ignition', 'detail.actions.teepeeDone', 'detail.actions.firstAfterIgnition'] });
  // the campers: walk round the ring, never over it; one thing at a time
  g.assert('walks_round_the_ring', tl, { expect: ['detail.actions.ringCuts == 0', 'detail.actions.overlapsInTime == 0'], values: ['detail.actions.ringCuts'] });
  // the hot dogs held in the hot zone over the coals, not in the flame
  g.assert('forks_in_the_hot_zone', tl, { expect: ['detail.actions.tipOut == 0', 'detail.actions.tipSamples > 300'], values: ['detail.actions.tipSamples'] });
});
