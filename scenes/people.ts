// The campers' baked motion, checked (tools/people/bake-motion.mjs measures it over the whole evening, frame by frame):
// planted feet do not slide; the feet never cross and the knees never pass through each other while standing or
// walking; every joint stays inside its limits; the playback stays within its tolerance of what was performed; each piece
// is put down (or, into a fire burning hard, let go for its toss) where it was planned; the walks follow the gait
// laboratories' curves; the body keeps out of itself; the hands are where they are meant to be; tosses fly under gravity,
// clear of what is in the fire; the weight stays over the feet in and out of the chairs; the hands stay out of the fire's
// heat; the two campers never pass into each other, and their feet and shins stay out of the pieces still on the piles
// (tools/people/check-contact.mjs, after both are baked); how much pops from one frame to the next as the page draws it
// is reported, not yet asserted (tools/people/pops.mjs). And the characters: two of them, each a full figure with its
// eyes, hair and clothes.
//
//   npm test           npm run daedala -- inspect scenes/people.ts motion
import { graph } from 'daedala';
import { readFileSync, existsSync } from 'node:fs';

const DATA = new URL('../web/public/data/people/', import.meta.url).pathname;
const read = (f: string) => (existsSync(DATA + f) ? JSON.parse(readFileSync(DATA + f, 'utf8')) : null);

export default graph('people', g => {
  const checks: Record<string, any> = {};
  for (const id of ['camperA', 'camperB']) {
    const a = read(`anim-${id}.json`), c = read(`${id}.json`);
    checks[id] = { ...(a?.checks ?? { frames: 0 }), parts: c?.parts?.length ?? 0, bones: c?.skeleton?.bones?.length ?? 0, partNames: (c?.parts ?? []).map((p: any) => p.name).join(' ') };
  }
  // (the two campers against each other and against the piles: contact.json, written once both are baked)
  checks.contact = read('contact.json') ?? { campersApart: { samples: 0 }, piles: {} };
  const m = g.generate('motion', { params: { checks }, code: ({ params, detail }: any) => { detail.people = params.checks; return { P: [0, 0, 0] }; } });
  // the two campers never pass into each other: every capsule of one body against every capsule of the other (the clothed
  // body, the hat, the cap, the ponytail), every frame and halfway between, as the page plays them. No allowance but the
  // capsules' 2 mm fit to the clothed mesh (contact.fit)
  const c = 'detail.people.contact';
  g.assert('campers_keep_apart', m, { expect: [`${c}.campersApart.samples > 80000`, `${c}.campersApart.overLimit == 0`], values: [`${c}.campersApart.overLimit`, `${c}.campersApart.maxOver`, `${c}.campersApart.samples`] });
  for (const id of ['camperA', 'camperB']) {
    const p = `detail.people.${id}`;
    g.assert(`${id}_whole_evening`, m, { expect: [`${p}.frames > 40000`], values: [`${p}.frames`] });
    g.assert(`${id}_feet_planted`, m, { expect: [`${p}.footSlideMax < 0.01`], values: [`${p}.footSlideMax`] });
    g.assert(`${id}_legs_never_cross`, m, { expect: [`${p}.crossedFrames == 0`, `${p}.stanceWidthMin > 0.03`, `${p}.kneeGapMin > 0.07`], values: [`${p}.stanceWidthMin`, `${p}.kneeGapMin`] });
    g.assert(`${id}_joints_in_limits`, m, { expect: [`${p}.limitExcessMax < 0.000001`], values: [`${p}.limitExcessMax`] });
    g.assert(`${id}_playback_true`, m, { expect: [`${p}.playbackErrorMax < 0.0125`], values: [`${p}.playbackErrorMax`] });
    g.assert(`${id}_pieces_set_down`, m, { expect: [`${p}.placeErrorMax < 0.1`], values: [`${p}.placeErrorMax`] });
    g.assert(`${id}_a_whole_figure`, m, { expect: [`${p}.bones == 163`, `${p}.parts >= 8`], values: [`${p}.partNames`] });
    // the walks against the gait laboratories' curves (every stride of the evening but each walk's first and last)
    g.assert(`${id}_walks_like_a_person`, m, { expect: [`${p}.gait.strides >= 10`, `${p}.gait.hip.r > 0.9`, `${p}.gait.knee.r > 0.9`, `${p}.gait.ankle.r > 0.8`, `${p}.gait.hip.rmse < 9`, `${p}.gait.knee.rmse < 10`, `${p}.gait.ankle.rmse < 8`], values: [`${p}.gait.strides`, `${p}.gait.hip.r`, `${p}.gait.knee.r`, `${p}.gait.ankle.r`, `${p}.gait.hip.rmse`, `${p}.gait.knee.rmse`, `${p}.gait.ankle.rmse`] });
    // a rolling foot's contact (heel, ball, toes) stays where it touched
    g.assert(`${id}_contacts_hold`, m, { expect: [`${p}.contactSlideMax < 0.01`], values: [`${p}.contactSlideMax`] });
    // the body never passes into itself beyond 5 mm, at every frame and halfway between, as the page plays it; soft against
    // soft, cloth and flesh over the capsules' cores, a little more: the trunk folding onto the thighs 3 cm, an upper arm or
    // a forearm pressed on the body's own thigh or chest 1.5 cm (never a hand, the head, a hat or cap, or a held thing).
    // The 5 mm is read within the precision of the capsules' fit to the clothed mesh, 2 mm (selfPenetration.fit: each
    // capsule is fitted to its segment's cloth and skin vertices by a percentile, round where the cloth is not), not on top
    // of the soft allowances. Without the fit's 2 mm: overLimitExact, reported; without the arms' allowance either:
    // selfPenetrationStrict, reported
    g.assert(`${id}_body_keeps_out_of_itself`, m, { expect: [`${p}.selfPenetration.overLimit == 0`], values: [`${p}.selfPenetration.maxOver`, `${p}.selfPenetration.overLimit`, `${p}.selfPenetration.overLimitExact`, `${p}.selfPenetration.maxOverExact`, `${p}.selfPenetrationStrict.overLimit`, `${p}.selfPenetrationStrict.maxOver`] });
    // the hands where the motion means them to be (on what they hold, rest on or reach for): never more than 5 cm off it for
    // longer than a second and a half at a stretch (a hand held short of a rest out of its reach, a fidget's hands
    // stopping short of the fire, hung there for minutes)
    g.assert(`${id}_hands_where_they_go`, m, { expect: [`${p}.handMiss.longest.s < 1.5`], values: [`${p}.handMiss.longest.s`, `${p}.handMiss.over5cm`, `${p}.handErrorMax`] });
    // a toss into the fire passes over the pieces already there, not through them, until it is within its own thickness
    // of where it lands
    g.assert(`${id}_tosses_clear`, m, { expect: [`${p}.tossHits == 0`], values: [`${p}.tossHits`, `${p}.tossThrough`] });
    // every toss a free flight under gravity (drawn by daedala/character/hazard's tossArc from where it left the hand to
    // its place at tPlace), at a speed a hand gives a lob: at most 4.5 m/s
    g.assert(`${id}_tosses_fly`, m, { expect: [`${p}.tossCount > 0`, `${p}.tossSpeedMax <= 4.5`], values: [`${p}.tossCount`, `${p}.tossSpeedMax`] });
    // into and out of the chairs, the weight over the feet (or the armrests) whenever the seat does not carry it
    // the feet, the shins and the knees stay out of every piece still lying on the woodpile and the kindling heaps (a stick
    // or a log as a capsule along it, a split as its wedge's box), within the capsules' 2 mm fit
    g.assert(`${id}_feet_clear_of_the_piles`, m, { expect: [`${c}.piles.${id}.overLimit == 0`], values: [`${c}.piles.${id}.overLimit`, `${c}.piles.${id}.maxOver`] });
    g.assert(`${id}_balanced`, m, { expect: [`${p}.balance.outside == 0`], values: [`${p}.balance.minMargin`, `${p}.balance.outside`] });
    // pops, reported, not yet asserted: causes remaining: balance rate limit, gait yaw steps, reach adjustment. Measured over
    // the whole evening at 60 frames a second as the page draws it (blending between the baked frames): each hand, both
    // ends of each thing held, the head, the shoulders, the pelvis, the pelvis's and the head's turning and each forearm's
    // twist, a frame whose velocity changes faster than a person's part does at what the camper is doing (fast smooth
    // motion is not a pop: a toss's hand 50 m/s^2, a reach's 25, at work 13; the head 6 to 12; the pelvis 3 to 8), or that
    // steps further from its neighbours' steps than they step (a step twice theirs, stopped or turned back between them;
    // over 2.5 mm a frame) (tools/people/pops.mjs, with the sources of the ceilings). The count and the places are printed;
    // only that the whole evening was measured is checked, until no frame pops (then: `${p}.pops.over == 0`)
    // tremor, reported, not yet asserted: each part's back and forth in 3-15 Hz at rest and in slow work (seated,
    // waiting, eating, warming, roasting), its RMS over each second; physiological tremor is far under a millimetre and
    // invisible, so a second over TREMOR_MM (1 mm) shivers visibly (tools/people/tremor.mjs, with its source). Asserted
    // (`${p}.tremor.over == 0`) once both campers are under it
    g.assert(`${id}_tremor_reported`, m, { expect: [`${p}.tremor.windows > 1000`], values: [`${p}.tremor.over`, `${p}.tremor.windows`, `${p}.tremor.maxMm`, `${p}.tremor.worst.part`, `${p}.tremor.worst.t`, `${p}.tremor.worst.hz`] });
    g.assert(`${id}_pops_reported`, m, { expect: [`${p}.pops.frames > 100000`], values: [`${p}.pops.over`, `${p}.pops.places`, `${p}.pops.maxRatio`, `${p}.pops.worst.t`, `${p}.pops.worst.part`, `${p}.pops.worst.test`] });
    // the fire's heat on the hands, wrists and forearms: peaks under 10 kW/m^2 for less than a second, 5 s averages
    // under 3 kW/m^2
    for (const part of ['handL', 'handR', 'wristL', 'wristR', 'forearmL', 'forearmR'])
      g.assert(`${id}_${part}_out_of_the_heat`, m, { expect: [`${p}.heat.${part}.longestOver10 < 1`, `${p}.heat.${part}.sustained5sMax <= 3`], values: [`${p}.heat.${part}.peak`, `${p}.heat.${part}.longestOver10`, `${p}.heat.${part}.sustained5sMax`] });
  }
});
