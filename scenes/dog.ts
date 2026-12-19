// The dog, checked: its body built (tools/dog/bake.mjs), and its evening measured frame by frame as the page plays it
// (web/src/dog/motion.js through Daedala's character/quadruped; the paws read from the rig's own forward kinematics, so
// what is measured is what is drawn):
//   - planted paws do not slide, and stand on the camp's ground (the camp's groundAt, the relief and all);
//   - the trot is diagonal pairs (each fore lands with the hind of the other side), the walk a lateral sequence (hind,
//     then the fore of the same side), with dogs' duty factors;
//   - its eyelids are shut while it dozes and open while it is awake;
//   - going about (to the treat and back, to lie down), its body keeps clear of the seated campers and the fire;
//   - lying, its hind paws are on the ground, no stifle up in the air, its tail down along the ground;
//   - it keeps to its timeline: sits at its spot until the treat, its muzzle at the hand that holds the treat out, back at
//     its spot, lies down by the fire on its side and dozes there to the end;
//   - every pose is a function of the time alone: played in order or jumped to at random, the same;
//   - its head, its tail and its jaw move as a dog's do, at every frame the page draws (60 a second, in real time) from
//     the camp before the campers set to work to the end of the evening at 1x, and over the tour as it plays, each beat at
//     its rate (18x for the camp, 20x for the land: the dog's habits and the turns of its head keep to the viewer's time),
//     with what the page gives it to look at (tools/dog/head.mjs): no frame where a velocity jumps. A pop is a sudden change of velocity, not a fast turn: a head may turn quickly, its speed rising and
//     falling in a bell, as heads do in gaze shifts (the head's main sequence: Zangemeister, Jones & Stark 1981, Exp
//     Neurol 71:76; in cats Guitton, Douglas & Volle 1984, J Neurophysiol 52:1030; in monkeys Freedman & Sparks 1997,
//     J Neurophysiol 77:2328; bell-shaped as a minimum-jerk movement's, Flash & Hogan 1985, J Neurosci 5:1688). The
//     ceilings: the head's angular acceleration 160 rad/s^2, that of a bell-shaped turn reaching 450 deg/s (heads' peak
//     rates in vigorous everyday activity: Carriot et al. 2014, J Neurosci 34:8347; the fastest voluntary turns reach more,
//     Hernandez & Camarillo 2019, J Neurotrauma 36:1125) in 0.15 s, the quickest turn there is (3.08 x 7.85 rad/s / 0.15
//     s); the nose's linear acceleration 40 m/s^2 (4 g, the head's in vigorous activity: Carriot et al. 2014, 2017 PLoS One
//     12:e0178664; and a nose 0.2 m out on a head at the angular ceiling); the tail's tip's 660 m/s^2 (dogs wag at
//     angular speeds averaging up to 16 degrees a frame at 150 frames a second over a bout, Ren et al. 2022, iScience
//     25:104747: such a wag at 4 Hz, its tip 0.4 m out); the jaw's angular acceleration 170 rad/s^2 (a jaw swinging 0.12
//     rad either way at the quickest panting, 6 a second: dogs pant at 5.3 +/- 0.7 a second, Crawford 1962, J Appl Physiol
//     17:249); and no frame's step half as far again from its neighbours' mean as that mean (or a floor of 0.004 rad and 1
//     mm a frame for the head and the nose, 1 mm for the tail's tip, 0.002 rad for the jaw), which a quick turn of a bell
//     never is (at most about 1 at 60 frames a second) and a snap, a flip, a reversal or a time-lapse's flicker always is;
//   - nothing is undefined, and the body stays above the ground;
//   - built from its proportions (coat.js: a German-shepherd-led mix), it measures as a German Shepherd should (Daedala's
//     dogMeasure on its silhouettes and joints, against the breed's targets: the head's length and its skull to muzzle, the
//     skull's breadth, the muzzle's depths, the eye's place and angle, the neck's carriage, the ears, the tail, the trunk).
//
//   npm test           npm run daedala -- inspect scenes/dog.ts evening
import { graph } from 'daedala';
import { readFileSync, existsSync } from 'node:fs';
import { createRig, fk } from 'daedala/character/rig';
import { campApi } from '../web/src/shared/camp.js';
import { createEvening } from '../web/src/dog/motion.js';
import { dogBody, dogSkeleton, dogMeasure, DOG_BREEDS } from 'daedala/character/dog';
import { PROPORTIONS } from '../web/src/dog/coat.js';
import { headTrack, headJerks, loadCampers, tourFrames, HEAD_LIMITS } from '../tools/dog/head.mjs';

const ROOT = new URL('../', import.meta.url).pathname, DATA = ROOT + 'web/public/data/';
const read = (f: string) => (existsSync(DATA + f) ? JSON.parse(readFileSync(DATA + f, 'utf8')) : null);

async function measure() {
  const dog = read('dog/dog.json'), camp0 = read('camp.json'), actions = read('actions.json'), anim = read('people/anim-camperA.json');
  const out: any = { bones: dog?.skeleton?.bones?.length ?? 0, vertices: dog?.parts?.[0]?.vertices ?? 0, pieces: dog?.parts?.length ?? 0, whiskers: dog?.whiskers?.length ?? 0 };
  if (!dog || !camp0 || !actions) return { ...out, frames: 0 };
  const camp = campApi(camp0), rig = createRig(dog.skeleton);
  const gives = (anim?.gives ?? []).map((g: any) => ({ actor: 'camperA', ...g }));
  const E = createEvening(rig, { actions, camp, gives });
  const Q = E.Q, legs = ['LF', 'RF', 'LH', 'RH'], foot = Object.fromEntries(legs.map(k => [k, Q.legInfo[k].foot])), footY = Object.fromEntries(legs.map(k => [k, Q.legInfo[k].footY]));
  const bi = (n: string) => rig.index.get(n);
  // (each toe tip's height standing: the paw bone's end)
  const W0 = fk(rig, { root: { pos: rig.bones[0].head, rot: [0, 0, 0, 1] }, d: rig.bones.map(() => [0, 0, 0, 1]) });
  const toeY = Object.fromEntries(legs.map(k => { const i = foot[k], q = W0.rot[i], y = [2 * (q[0] * q[1] - q[3] * q[2]), 1 - 2 * (q[0] * q[0] + q[2] * q[2]), 2 * (q[1] * q[2] + q[3] * q[0])]; return [k, W0.pos[i][1] + y[1] * rig.bones[i].length]; }));
  const dogActs = actions.actions.filter((a: any) => a.actor === 'dog');
  const treat = dogActs.find((a: any) => a.kind === 'take-treat'), lie = dogActs.find((a: any) => a.kind === 'lie');
  const give = gives.find((g: any) => g.to === 'dog');
  let frames = 0, nan = 0, slide = 0, slideAt = '', float = 0, floatAt = '', sink = 0, lowBody = 1, asleepFrames = 0, asleepShut = 0, awakeFrames = 0, awakeLids = 0;
  let sitDrift = 0, movedEarly = 0, lieHindPaw = 0, lieStifle = 0, lieTail = 0, fireClear = 99, campClear = 99;
  // where the campers sit at a time: the place of each one's last sit before it (actions.json), else the chairs
  const sits = actions.actions.filter((a: any) => a.actor !== 'dog' && a.kind === 'sit' && a.target?.at);
  const seatsAt = (t: number) => ['camperA', 'camperB'].map((id, k) => { const last = sits.filter((a: any) => a.actor === id && a.t0 <= t).pop(); const at = last?.target?.at ?? camp0.seats[k]?.pos; return [at[0], at[2]]; });
  const prev: any = {};
  const spot = camp0.dogSpot.pos;
  const sample = (t: number, dt: number) => {
    const r = E.at(t, {}); frames++;
    if (r.pose.d.some((q: number[]) => q.some(x => !Number.isFinite(x))) || r.pose.root.pos.some((x: number) => !Number.isFinite(x))) { nan++; return; }
    const W = fk(rig, r.pose);
    for (const f of r.feet) {
      const p = W.pos[foot[f.leg]], g = camp.groundAt(p[0], p[2]);
      sink = Math.max(sink, (g + footY[f.leg] * 0.55) - p[1]);
      if (f.planted) {
        // (in contact: its pad on the ground, or rolled onto its toes as it pushes off, the toes on the ground)
        if (r.state.posture === 'stand') { const e = Math.min(Math.abs(p[1] - g - footY[f.leg]), Math.abs(f.toe[1] - camp.groundAt(f.toe[0], f.toe[2]) - toeY[f.leg])); if (e > float) { float = e; floatAt = `${t.toFixed(2)} ${f.leg} ${r.state.kind}`; } }
        const q = prev[f.leg];
        if (q && q.planted && Math.abs(q.t + dt - t) < 1e-6) { const d = Math.hypot(p[0] - q.p[0], p[2] - q.p[2]); if (d > slide) { slide = d; slideAt = `${t.toFixed(2)} ${f.leg} ${r.state.kind}`; } }
      }
      prev[f.leg] = { p, planted: f.planted, t };
    }
    for (const n of ['root', 'spine2', 'chest']) { const p = W.pos[bi(n)]; lowBody = Math.min(lowBody, p[1] - camp.groundAt(p[0], p[2])); }
    // clear of the campers (each in its seat from actions.json's sits, or its chair) and of the fire, while it goes about
    if (r.state.kind !== 'hold' || r.state.posture !== 'sit') {
      for (const n of ['root', 'spine2', 'chest']) {
        const p = W.pos[bi(n)];
        fireClear = Math.min(fireClear, Math.hypot(p[0], p[2]));
        for (const c of seatsAt(t)) {
          const d = Math.hypot(p[0] - c[0], p[2] - c[1]);
          // (taking the treat its head is at the hand: its body may come near, not into, the camper)
          campClear = Math.min(campClear, d);
        }
      }
    }
    if (r.state.asleep) { asleepFrames++; if (r.face.lids.L >= 0.86 && r.face.lids.R >= 0.86) asleepShut++; }
    // lying: the hind paws on the ground, no stifle up in the air, the tail down along the ground
    if (r.state.posture === 'lie' && r.state.kind === 'hold') {
      for (const n of ['hpawL', 'hpawR']) { const p = W.pos[bi(n)]; lieHindPaw = Math.max(lieHindPaw, p[1] - camp.groundAt(p[0], p[2])); }
      for (const n of ['shinL', 'shinR']) { const p = W.pos[bi(n)]; lieStifle = Math.max(lieStifle, p[1] - camp.groundAt(p[0], p[2])); }
      const tp = W.pos[bi('tail5')]; lieTail = Math.max(lieTail, tp[1] - camp.groundAt(tp[0], tp[2]));
    }
    else if (r.state.mood !== 'sleepy') { awakeFrames++; awakeLids += (r.face.lids.L + r.face.lids.R) / 2; }
    if (treat && t < treat.t0 && t >= 0) {
      const mid = [(W.pos[foot.LF][0] + W.pos[foot.RF][0]) / 2, (W.pos[foot.LF][2] + W.pos[foot.RF][2]) / 2];
      sitDrift = Math.max(sitDrift, Math.hypot(mid[0] - spot[0], mid[1] - spot[2]));
      if (r.state.kind !== 'hold') movedEarly++;
    }
  };
  // the evening: every frame through the treat and the lying down, every tenth of a second the rest
  const T_END = actions.T_END ?? 2280;
  for (let t = 0; t < 1150; t += 0.1) sample(+t.toFixed(3), 0.1);
  for (let k = 0; k < 150 * 60; k++) sample(1150 + k / 60, 1 / 60);
  for (let t = 1300; t < T_END; t += 0.1) sample(+t.toFixed(3), 0.1);
  for (let k = 0; k < 60 * 60; k++) sample(1800 + k / 60, 1 / 60);
  // the gaits' footfalls: diagonal pairs at the trot, a lateral sequence at the walk, and their duty
  let trotPairs = 0, trotPairMiss = 0, walkSeq = 0, walkSeqMiss = 0, dutyTrot = 0, dutyWalk = 0;
  for (const sg of E.plan.segs.filter((s: any) => s.kind === 'move')) {
    // (the steady part: past the first strides as it sets off, before it slows to stop)
    const all = Q.footfalls(E.plan, sg), ff = all.filter((f: any) => f.t - sg.t0 > 0.45 && f.t - sg.t0 < sg.tMove - 0.35);
    if (sg.gait === 'trot') {
      dutyTrot = Math.max(dutyTrot, sg.legs.LF.duty);
      for (const f of ff.filter((f: any) => f.leg[1] === 'F')) {
        // (its partner looked for among all the segment's footfalls: one landing just past the steady part still pairs it)
        const partner = f.leg === 'LF' ? 'RH' : 'LH', near = all.find((g: any) => g.leg === partner && Math.abs(g.t - f.t) < 0.08);
        if (near) trotPairs++; else trotPairMiss++;
      }
    } else {
      dutyWalk = Math.max(dutyWalk, sg.legs.LF.duty);
      const order = ff.map((f: any) => f.leg), cyc = ['LH', 'LF', 'RH', 'RF'];
      for (let i = 1; i < order.length; i++) { const a = cyc.indexOf(order[i - 1]), b = cyc.indexOf(order[i]); if ((a + 1) % 4 === b) walkSeq++; else walkSeqMiss++; }
    }
  }
  // the treat: its muzzle at the hand while the hand holds it out
  let treatMiss = -1;
  if (give) { const t = give.t0 + 0.5 * (give.t1 - give.t0), r = E.at(t, {}), W = fk(rig, r.pose), h = bi('head'); const sn = W.pos[h], dir = Q.rig.bones[h]; const tip = [0, 1, 2].map(i => sn[i]); const tq = W.rot[h]; const y = [2 * (tq[0] * tq[1] - tq[3] * tq[2]), 1 - 2 * (tq[0] * tq[0] + tq[2] * tq[2]), 2 * (tq[1] * tq[2] + tq[3] * tq[0])]; for (let i = 0; i < 3; i++) tip[i] += y[i] * dir.length; treatMiss = Math.hypot(tip[0] - give.at[0], tip[1] - give.at[1], tip[2] - give.at[2]); }
  // lying by the fire: its chest over the place, and when it got there
  let lieMiss = -1, lieBy = -1;
  if (lie) {
    const r = E.at(T_END - 1, {}), W = fk(rig, r.pose), c = W.pos[bi('chest')];
    lieMiss = Math.hypot(c[0] - lie.target.at[0], c[2] - lie.target.at[2]);
    const seg = E.plan.segs.find((s: any) => s.kind === 'hold' && s.posture === 'lie'); lieBy = seg ? +(seg.t0 - lie.t0).toFixed(2) : -1;
  }
  // seekable: the same poses at random times as in order
  let seekDiff = 0;
  { const ts = Array.from({ length: 60 }, (_, i) => 1150 + i * 2.5 + 0.37), a = ts.map(t => E.at(t, {}).pose), order = [...ts.keys()].sort((i, j) => Math.sin(i * 12.9898) - Math.sin(j * 12.9898)); for (const i of order) { const b = E.at(ts[i], {}).pose; b.d.forEach((q: number[], k: number) => q.forEach((x, c) => { seekDiff = Math.max(seekDiff, Math.abs(x - a[i].d[k][c])); })); } }
  // the head over the evening, at every frame the page draws, with what the page gives it to look at
  const campers = await loadCampers(DATA.replace(/\/$/, ''));
  const H = headTrack(E, rig, campers, { t0: -360, t1: T_END, fps: 60 }), J = headJerks(H, HEAD_LIMITS), w = J.places[0];
  // and over the tour as it plays: each beat at its rate, its frames a 60th of a second apart in real time
  const TF = await tourFrames(camp, actions, read('fire/gates.json')), HT = headTrack(E, rig, campers, TF), JT = headJerks(HT, HEAD_LIMITS), wt = JT.places[0];
  const camp18 = TF.beats.findIndex((b: any) => b.name === 'The camp');
  const pk = (k: string) => +Math.max(J[k + 'Peak'], JT[k + 'Peak']).toFixed(2);
  const head = { headFrames: H.t.length, headWatching: campers ? 1 : 0, headPlaces: J.places.length, headFlagged: J.frames.length, headWorst: w ? `${w.t.toFixed(2)} ${w.why.join('+')}` : 'none',
    tourFrames: HT.t.length, tourPlaces: JT.places.length, tourFlagged: JT.frames.length, tourCampFlagged: JT.frames.filter((f: any) => f.beat === camp18).length,
    tourWorst: wt ? `${TF.beats[wt.beat].name} ${TF.beats[wt.beat].rate}x ${wt.t.toFixed(1)} ${wt.why.join('+')}` : 'none',
    alphaPeak: pk('alpha'), accelPeak: pk('accel'), ratioPeak: pk('ratio'), noseRatioPeak: pk('noseRatio'), tailAccelPeak: pk('tailAccel'), tailRatioPeak: pk('tailRatio'), jawAlphaPeak: pk('jawAlpha'), jawRatioPeak: pk('jawRatio'),
    omegaPeak: +Math.max(J.omegaPeak, JT.omegaPeak).toFixed(2) };
  return {
    ...out, ...head, frames, nan, slide: +slide.toFixed(4), slideAt, float: +float.toFixed(4), floatAt, sink: +sink.toFixed(4), lowBody: +lowBody.toFixed(3),
    asleepFrames, asleepShut: asleepFrames ? +(asleepShut / asleepFrames).toFixed(4) : 0, awakeLids: awakeFrames ? +(awakeLids / awakeFrames).toFixed(3) : 1,
    trotPairs, trotPairMiss, walkSeq, walkSeqMiss, dutyTrot: +dutyTrot.toFixed(3), dutyWalk: +dutyWalk.toFixed(3),
    sitDrift: +sitDrift.toFixed(3), movedEarly, fireClear: +fireClear.toFixed(3), campClear: +campClear.toFixed(3), lieHindPaw: +lieHindPaw.toFixed(3), lieStifle: +lieStifle.toFixed(3), lieTail: +lieTail.toFixed(3), treatMiss: +treatMiss.toFixed(3), lieMiss: +lieMiss.toFixed(3), lieBy, seekDiff,
    segments: E.plan.segs.length,
  };
}

// its proportions, measured on its body as built (the bake's own skeleton and pieces, coarser)
function proportions() {
  const M: any = dogMeasure(dogBody(dogSkeleton(PROPORTIONS), { detail: 0 })), T: any = DOG_BREEDS['german-shepherd'].targets;
  const off = Object.entries(T).filter(([k, [v, t]]: any) => Math.abs(M[k] - v) > t).map(([k]) => k);
  return { shepherdTargets: Object.keys(T).length, shepherdOff: off.length, off: off.join(',') || 'none', head: M.head, skullMuzzle: M.skullMuzzle, skullWidth: M.skullWidth, eyeAlong: M.eyeAlong, neckCarriage: M.neckCarriage, earTip: M.earTip, trunk: M.trunk };
}

const checks = { ...(await measure()), ...proportions() };
export default graph('dog', g => {
  const m = g.generate('evening', { params: { checks }, code: ({ params, detail }: any) => { detail.dog = params.checks; return { P: [0, 0, 0] }; } });
  const d = 'detail.dog';
  g.assert('the_dog', m, { expect: [`${d}.bones > 40`, `${d}.vertices > 10000`, `${d}.pieces >= 15`, `${d}.whiskers > 30`], values: [`${d}.vertices`, `${d}.pieces`] });
  g.assert('whole_evening_defined', m, { expect: [`${d}.frames > 30000`, `${d}.nan == 0`], values: [`${d}.frames`, `${d}.segments`] });
  g.assert('paws_do_not_slide', m, { expect: [`${d}.slide < 0.004`], values: [`${d}.slide`, `${d}.slideAt`] });
  g.assert('paws_on_the_ground', m, { expect: [`${d}.float < 0.012`, `${d}.sink < 0.01`, `${d}.lowBody > 0.06`], values: [`${d}.float`, `${d}.floatAt`, `${d}.sink`, `${d}.lowBody`] });
  g.assert('trot_in_diagonal_pairs', m, { expect: [`${d}.trotPairs >= 8`, `${d}.trotPairMiss == 0`, `${d}.dutyTrot > 0.4`, `${d}.dutyTrot < 0.62`], values: [`${d}.trotPairs`, `${d}.dutyTrot`] });
  g.assert('walk_in_lateral_sequence', m, { expect: [`${d}.walkSeq >= 12`, `${d}.walkSeqMiss == 0`, `${d}.dutyWalk > 0.58`], values: [`${d}.walkSeq`, `${d}.dutyWalk`] });
  g.assert('eyes_shut_dozing', m, { expect: [`${d}.asleepFrames > 1000`, `${d}.asleepShut > 0.98`, `${d}.awakeLids < 0.3`], values: [`${d}.asleepShut`, `${d}.awakeLids`] });
  g.assert('keeps_its_timeline', m, { expect: [`${d}.sitDrift < 0.1`, `${d}.movedEarly == 0`, `${d}.treatMiss < 0.15`, `${d}.lieMiss < 0.2`, `${d}.lieBy < 30`, `${d}.lieBy > 0`], values: [`${d}.treatMiss`, `${d}.lieMiss`, `${d}.lieBy`] });
  g.assert('clear_of_campers_and_fire', m, { expect: [`${d}.campClear > 0.3`, `${d}.fireClear > 0.8`], values: [`${d}.campClear`, `${d}.fireClear`] });
  g.assert('lying_like_a_dog', m, { expect: [`${d}.lieHindPaw < 0.05`, `${d}.lieStifle < 0.2`, `${d}.lieTail < 0.06`], values: [`${d}.lieHindPaw`, `${d}.lieStifle`, `${d}.lieTail`] });
  g.assert('proportions_of_a_shepherd', m, { expect: [`${d}.shepherdTargets >= 12`, `${d}.shepherdOff == 0`], values: [`${d}.off`, `${d}.head`, `${d}.skullMuzzle`, `${d}.skullWidth`, `${d}.eyeAlong`, `${d}.neckCarriage`, `${d}.earTip`, `${d}.trunk`] });
  g.assert('seekable', m, { expect: [`${d}.seekDiff < 0.000001`], values: [`${d}.seekDiff`] });
  g.assert('dog_head_moves_smoothly', m, { expect: [`${d}.headFrames > 150000`, `${d}.tourFrames > 15000`, `${d}.headWatching == 1`, `${d}.headPlaces == 0`, `${d}.tourPlaces == 0`,
    `${d}.alphaPeak < 160`, `${d}.accelPeak < 40`, `${d}.tailAccelPeak < 660`, `${d}.jawAlphaPeak < 170`, `${d}.ratioPeak < 1.5`, `${d}.noseRatioPeak < 1.5`, `${d}.tailRatioPeak < 1.5`, `${d}.jawRatioPeak < 1.5`],
    values: [`${d}.headPlaces`, `${d}.headWorst`, `${d}.tourPlaces`, `${d}.tourFlagged`, `${d}.tourCampFlagged`, `${d}.tourWorst`, `${d}.alphaPeak`, `${d}.accelPeak`, `${d}.tailAccelPeak`, `${d}.jawAlphaPeak`, `${d}.ratioPeak`, `${d}.noseRatioPeak`, `${d}.tailRatioPeak`, `${d}.jawRatioPeak`, `${d}.omegaPeak`] });
});
