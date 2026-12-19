// The fire as a graph with its checks: Daedala's campfire op on the campers' first minutes (actions.json's tinder, teepee
// and kindling, the match and the breaths), and the whole evening as tools/fire/bake-fire.mjs baked it
// (web/public/data/fire/fire.json, gates.json). The bake writes the page's data; these checks say it is sound.
//   npm test                                          (every scene's checks)
//   npm run daedala -- inspect scenes/fire.ts first_minutes
import { graph, registry } from 'daedala';
import { readFileSync, existsSync } from 'node:fs';
import { campApi } from '../web/src/shared/camp.js';

const ROOT = new URL('../', import.meta.url).pathname;
const read = (f: string) => (existsSync(ROOT + f) ? JSON.parse(readFileSync(ROOT + f, 'utf8')) : null);
const actions = read('web/public/data/actions.json'), camp = campApi(read('web/public/data/camp.json'));
const baked = read('web/public/data/fire/fire.json'), gates = read('web/public/data/fire/gates.json');

export default graph('fire', g => {
  // the evening as baked: it burns all evening, its flames a campfire's, its gates in order, the hot dogs cooked
  const evening = g.generate('evening', { params: { baked: baked ? { hrr: baked.series.hrr, flame: baked.series.flameHeight, bed: baked.series.bed.T, totals: baked.totals, hotdogs: baked.hotdogs.map((h: any) => h.done), every: baked.series.every, t0: baked.t0 } : null, gates: gates?.gates ?? null, embers: gates?.markers?.embers != null && actions ? actions.ignition.t + gates.markers.embers : null }, code: ({ params, detail }: any) => {
    const b = params.baked, gt = params.gates;
    if (!b) { detail.fire = { baked: 0 }; return { P: [0, 0, 0] }; }
    // (the evening ends burning down: 'late' is from the hot dogs' end to two minutes past the embers marker, when the
    // fire has fallen under 15 kW after its last fuel; the bed is read at that marker, where the tour's last beat looks)
    const at = (t: number) => Math.min(b.hrr.length - 1, Math.round((t - b.t0) / b.every)), tEmb = params.embers ?? (b.t0 + (b.hrr.length - 1) * b.every), late = b.hrr.slice(at(1300), at(tEmb + 120) + 1);
    const order = ['pencils', 'fingers', 'wrists', 'splits', 'coals', 'roast', 'late'].map(k => gt?.[k]).filter((v: any) => v != null);
    detail.fire = {
      baked: 1, peak: Math.max(...b.hrr), tallest: Math.max(...b.flame), lateMin: Math.min(...late), bedLate: b.bed[at(tEmb)], embersAt: Math.round(tEmb),
      heatOfCombustion: b.totals.energy / b.totals.dryLost / 1e6, gatesInOrder: order.every((v: number, i: number) => i === 0 || v >= order[i - 1]) ? 1 : 0, gates: order.length,
      hotdogs: b.hotdogs.length, browned: b.hotdogs.filter((h: any) => h.browning >= 0.5 && h.char < 0.5).length,
    };
    return { P: [0, 0, 0] };
  } });
  g.assert('baked', evening, { expect: 'detail.fire.baked == 1', values: ['detail.fire.baked'] });
  g.assert('gates_in_order', evening, { expect: ['detail.fire.gatesInOrder == 1', 'detail.fire.gates >= 6'], values: ['detail.fire.gates'] });
  g.assert('burns_all_evening', evening, { expect: ['detail.fire.lateMin > 5', 'detail.fire.bedLate > 820'], values: ['detail.fire.lateMin', 'detail.fire.bedLate', 'detail.fire.embersAt', 'detail.fire.peak'] });
  g.assert('a_campfire_not_a_bonfire', evening, { expect: ['detail.fire.tallest < 2.2', 'detail.fire.heatOfCombustion > 12', 'detail.fire.heatOfCombustion < 19'], values: ['detail.fire.tallest', 'detail.fire.peak', 'detail.fire.heatOfCombustion'] });
  g.assert('hot_dogs_cooked', evening, { expect: 'detail.fire.browned == detail.fire.hotdogs', values: ['detail.fire.hotdogs', 'detail.fire.browned'] });
  // the first minutes, by the op: the tinder takes the match, the kindling catches from it
  const ign = actions.ignition.t;
  const early = actions.fuel.filter((f: any) => f.tPlace < ign + 40);
  const wind = Array.from({ length: 41 }, (_, k) => { const t = ign - 40 + k * 3; const w = camp.windAt(t); return [t, w.vec[0], w.vec[2]]; });
  const blow = actions.actions.filter((a: any) => a.kind === 'blow').map((a: any) => [a.t0, a.t1, a.target?.point ?? actions.ignition.point]);
  // (skipped when the installed Daedala has no campfire op)
  if (!registry.has('campfire')) return;
  const first = (g as any).campfire('first_minutes', { fuel: early, ignition: actions.ignition, blow, wind, start: 0, seconds: ign + 60, every: 5, seed: 7 });
  g.assert('the_match_lights_the_tinder', first, { expect: [`detail.campfire.firstCatch >= ${ign}`, `detail.campfire.firstCatch < ${ign + 2}`], values: ['detail.campfire.firstCatch'] });
  g.assert('the_kindling_catches', first, { expect: ['detail.campfire.peak.hrr > 8', 'detail.campfire.peak.hrr < 60', 'approx(detail.campfire.accounting, 1, 1e-6)', 'approx(detail.campfire.massBalance, 1, 0.005)'], values: ['detail.campfire.peak', 'detail.campfire.events'] });

});
