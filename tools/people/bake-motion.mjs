// Bake the campers' motion (npm run bake -- people, after characters.mjs): each camper's actions from actions.json
// performed by Daedala's performer (daedala/character/motion: walking with planted feet, crouching, kneeling, reaching,
// gripping, carrying, placing, the match, the blowing, sitting, the roasting fork, eating, looking), sampled at 30 fps,
// kept as compact keyframes (daedala/character/clip). Writes web/public/data/people/anim-<id>.json + .bin:
//   the clip (each bone's quaternion at its keys, the root's position) and the attachments: what is in which hand when,
//   as an offset from the hand bone (an item's world pose = the hand bone's world pose x offset).
// The performed frames can be mended where they pop (tools/people/repair.mjs: nothing retimed) before they are kept; then
// measured as they will be played for what the tests assert on (scenes/people.ts reads anim-*.json's `checks`; the pops:
// tools/people/pops.mjs); baking both, then checks the two against each other and against the piles
// (tools/people/check-contact.mjs: people/contact.json). PEOPLE_REPAIR=1 mends the pops after the performance (not yet proved on a full bake against the self-contact floor, so off by default).
//   node --import ./tools/register.mjs tools/people/bake-motion.mjs [camperA|camperB] [t0] [t1]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRig, ROLES_MAKEHUMAN, localQuats, limitExcess } from 'daedala/character/rig';
import { createPerformer, ROAST_OBLIQUE, ROAST_LONG } from 'daedala/character/motion';
import { clipRecorder, packClip } from 'daedala/character/clip';
import { gripOffset, turnInPalm } from 'daedala/character/hand';
import { qframe, qmul, qrot, qaxis, add, sub, scale, normalize, dist, pmul, pinv, lerp, smooth, smoother, clamp, qbetween, qslerp, yawQ } from 'daedala/character/math';
import { campApi } from '../../web/src/shared/camp.js';
import { shapeOf, clearance, apart } from '../../scenes/people/geom.ts';
import { clipPenetration, massCentre, supportHull, insideHull, penetrations, worldFromLocal, posed } from 'daedala/character/collide';
const DBG = { penetrations, worldFromLocal, posed, agg: new Map() };
import { gaitAngles, compareGait } from 'daedala/character/gait';
import { hazardGrid, exposure, tossArc } from 'daedala/character/hazard';
import { unpackClip, createSampler } from 'daedala/character/clip';
import { qconj, qangle } from 'daedala/character/math';
import { writePack } from './pack.mjs';
import { fitCapsules } from './capsules.mjs';
import { roastHold, wristRoll } from './roasthold.mjs';
import { popsOf, lengthsOf, heldOffset } from './pops.mjs';
import { tremorOf } from './tremor.mjs';
import { repairPops } from './repair.mjs';
import { roastFork, wristRollAt } from '../../web/src/people/roastfork.js';

const ROOT = new URL('../../', import.meta.url).pathname, DATA = join(ROOT, 'web/public/data');
const camp = campApi(JSON.parse(readFileSync(join(DATA, 'camp.json'), 'utf8')));
// (ACTIONS_IN: a timeline written elsewhere, for trying a change before it replaces the page's)
const ACT = JSON.parse(readFileSync(process.env.ACTIONS_IN ?? join(DATA, 'actions.json'), 'utf8'));
const only = process.argv[2] && process.argv[2] !== 'all' ? [process.argv[2]] : ['camperA', 'camperB'];
const T0 = process.argv[3] != null ? +process.argv[3] : -30, T1 = process.argv[4] != null ? +process.argv[4] : ACT.T_END;
const FPS = 30;

// ---- the things hands take hold of: the piles' pieces, the props
const objects = {};
for (const p of [...camp.woodpile.pieces, ...camp.kindling.pieces]) objects[p.id] = { pose: { pos: p.pos, quat: p.quat }, length: p.length, diameter: p.diameter, type: p.type };
// (the tinder bundle in the wood's frame (camp.json's: its long axis local +Y), lying along the world's x as the pile draws it:
// 16 cm long, 8 cm high and 13 cm across, a loose bundle about 10 cm thick)
{ const t = camp.kindling.tinder; objects[t.id] = { pose: { pos: t.pos, quat: [0, 0, -Math.SQRT1_2, Math.SQRT1_2] }, length: t.size?.[0] ?? 0.16, diameter: 0.1, type: 'tinder' }; }
{ const m = camp.props.matches; objects.matches = { pose: { pos: [m.pos[0], m.pos[1] + 0.008, m.pos[2]], quat: [0, 0, 0, 1] }, length: 0.055, diameter: 0.028, type: 'prop' }; }
for (const f of camp.props.roastingSticks) {
  const axis = normalize(sub(f.tip, f.handle)), mid = scale(add(f.tip, f.handle), 0.5);
  // (its thickness along it, as scenes/props.ts turns it: the wooden handle about 25 mm across, the ferrule, then the
  // three steel tubes, 9.4, 7.4 and 5.6 mm; from its middle along its local Y, handle end at -length/2)
  const h0 = -f.length / 2;
  const profile = [[h0 + 0.01, 0.02], [h0 + 0.02, 0.0242], [h0 + 0.08, 0.0252], [h0 + 0.115, 0.0236], [h0 + 0.135, 0.0216], [h0 + 0.166, 0.0206], [h0 + 0.176, 0.0094], [h0 + 0.466, 0.0094], [h0 + 0.476, 0.0074], [h0 + 0.751, 0.0074], [h0 + 0.761, 0.0056]].map(([a, d]) => [+a.toFixed(4), d]);
  objects[f.id] = { pose: { pos: mid, quat: qframe(axis, [0, 1, 0]) }, length: f.length, diameter: 0.0094, profile, type: 'prop' };
}
// the hot dogs: two of the franks in their tray on the cooler's lid (scenes/props.ts: five side by side along the pack's x,
// 22 mm apart, their middles 15.5 mm over the pack's foot; the page turns the pack 0.2 rad on the lid): the two outer ones,
// the front row's to the one in front of the cooler and the back row's to the one at its end (the two take them at once:
// side by side, 22 mm apart, their hands met over the pack), each onto its fork (each frank's long axis is its local Y, as
// the page draws it)
{
  const pk = camp.props.hotdogPack, yaw = 0.2, c = Math.cos(yaw), sn = Math.sin(yaw), along = [c, 0, -sn], across = [sn, 0, c];
  const lid = camp.props.cooler.lidY ?? pk.pos[1];
  // (each frank's +Y end, by which the hand takes it and pushes it on, toward the one who takes it)
  const takers = Object.fromEntries(ACT.actions.filter(a => a.kind === 'skewer').map(a => [a.target.food, a.actor]));
  for (const [k, z] of [[1, 0.044], [2, -0.044]]) {
    const who = takers[`hotdog${k}`], at = who ? lastAt(ACT.actions.filter(a => a.actor === who), ACT.actions.find(a => a.kind === 'skewer' && a.target.food === `hotdog${k}`).t0) : null;
    const pos = add([pk.pos[0], lid + 0.0155, pk.pos[2]], scale(across, z)), toward = at && (at[0] - pos[0]) * along[0] + (at[1] - pos[2]) * along[2] < 0 ? -1 : 1;
    objects[`hotdog${k}`] = { pose: { pos, quat: qframe(scale(along, toward), [0, 1, 0]) }, length: 0.14, diameter: 0.023, type: 'food' };
  }
}
// the fuel's own pieces where they are put
const fuelById = new Map(ACT.fuel.map(f => [f.id, f]));

function bake(id) {
  const H = JSON.parse(readFileSync(join(DATA, `people/${id}.json`), 'utf8'));
  const rig = createRig(H.skeleton, { roles: ROLES_MAKEHUMAN });
  // (a prop put back 'rest': where it rests in the camp, so the props layer takes it over just as it was)
  const mine = ACT.actions.filter(a => a.actor === id).map(a => (a.kind === 'place' && a.target?.pose === 'rest' ? { ...a, target: { ...a.target, pose: { pos: objects[a.target.piece].pose.pos.slice(), quat: objects[a.target.piece].pose.quat.slice() } } } : a))
    // (the camp chairs' arm straps, from the chair the props bake builds: half the seat's width and 4 cm out, 0.65 m
    // over the ground, gripped 8 cm ahead of the seat's point)
    .map(a => { const seat = a.kind === 'sit' && a.target?.seat ? camp.seats.find(x => x.id === a.target.seat) : null; return seat ? { ...a, target: { ...a.target, armrest: { out: seat.seat.width / 2 + 0.04, up: seat.pos[1] + seat.seat.height + 0.212 - a.target.at[1], fwd: 0.08 } } } : a; });
  const other = id === 'camperA' ? 'camperB' : 'camperA';
  const theirs = ACT.actions.filter(a => a.actor === other);
  // a hand-over: the item passes at a point between the two, at chest height of the lower one
  const meetFor = (a) => {
    const o = theirs.find(x => (x.kind === 'give' || x.kind === 'take') && Math.abs(x.t0 - a.t0) < 0.5);
    const me = lastAt(mine, a.t0), them = lastAt(theirs, a.t0);
    const pm = me ? [me[0], 0, me[1]] : [0, 0, 0], pt = them ? [them[0], 0, them[1]] : pm;
    const mid = scale(add(pm, pt), 0.5);
    // (at the chest of the lower of the two: squatting 0.62 m up, kneeling 0.9, standing 1.0)
    const postureAt = list => { const p = [...list].reverse().find(x => x.t0 <= a.t0 + 1e-6 && ['crouch', 'kneel', 'stand', 'walk', 'sit'].includes(x.kind) || (x.t0 <= a.t0 + 1e-6 && x.kind === 'wait' && x.target?.at)); return !p ? 'stand' : p.kind === 'crouch' || p.kind === 'kneel' || (p.kind === 'sit' && p.target?.at) ? p.kind : 'stand'; };
    const H = { crouch: 0.62, kneel: 0.9, sit: 0.8, stand: 1.0 }, h = Math.min(H[postureAt(mine)], H[postureAt(theirs)]);
    return [mid[0], camp.groundAt(mid[0], mid[2]) + h, mid[2]];
  };
  // a treat for the dog: held out low ahead of the giver's knee on the hand's side, where the dog's muzzle comes to it
  // (the page's dog trots to this point: the anim's header carries it)
  const treatMeet = (a) => {
    const me = lastAt(mine, a.t0), face = [...mine].reverse().find(x => x.t0 <= a.t0 && x.target?.facing)?.target.facing ?? [0, 1];
    const f = normalize([face[0], 0, face[face.length - 1]]), right = [-f[2], 0, f[0]], s = (a.target.hand ?? 'L') === 'L' ? -1 : 1;
    const p = add([me[0], 0, me[1]], add(scale(f, 0.42), scale(right, s * 0.12)));
    return [r6(p[0]), r6(camp.groundAt(p[0], p[2]) + 0.6), r6(p[2])];
  };
  const gives = mine.filter(a => a.kind === 'give' && a.target?.to === 'dog').map(a => ({ t0: a.t0, t1: a.t1, to: 'dog', item: a.target.item, hand: a.target.hand ?? 'L', at: treatMeet(a) }));
  // the body's capsules, fitted to the camper's own clothed shape (the clothes' and the skin's vertices about each
  // segment; a core a little inside the surface)
  const capsules = fitCapsules(id, rig);
  if (process.env.DEBUG_CAPS) for (const c of capsules.caps.filter(c => c.group === "worn" || c.group === "hair")) console.log("  worn", c.name, JSON.stringify(c.a.at), c.b.hang != null ? "hang " + c.b.hang : JSON.stringify(c.b.at), c.r);
  // the evening grows cold after dark: the campers hold their hands to the fire more as it does
  const ign = ACT.ignition?.t ?? 60, warmthAt = t => (t < ign ? 0 : Math.min(1, Math.max(0, (t - 400) / 900)));
  // (what the schedule puts away rather than sets down: the matchbox into a pocket after the match)
  const stow = ACT.attachments.filter(x => x.actor === id && x.stow && Number.isFinite(x.t1)).map(x => ({ item: x.item, t: x.t1 }));
  const perf = createPerformer(rig, { actor: id, actions: mine, ground: (x, z) => camp.groundAt(x, z), objects, seed: id === 'camperA' ? 3 : 7, start: ACT.starts?.[id], capsules, stow, idle: { warmthAt, fire: [0, camp.groundAt(0, 0) + 0.25, 0] },
    // (hot: 3 kW/m^2, the 5 s average a hand may take: a stick is set down by hand only where the heat at the hand is under
    // it, else tossed from where the hand takes no more than 5 kW/m^2, half the brief peak allowed; let go for a moment
    // straight over its place to drop onto it where the hand takes no more than 8)
    hazard: HEAT ? { at: HEAT, hot: 3, limit: 5, peak: 8, rest: 3, centre: [0, camp.groundAt(0, 0), 0], reach: 0.5,
      // (kindling into the young fire is let go a few centimetres over its place; wrist sticks, splits and logs are tossed)
      mode: piece => { const ph = fuelById.get(piece)?.phase; return ph === 'pencil' || ph === 'finger' ? 'drop' : ph === 'tinder' || ph === 'teepee' ? 'none' : 'toss'; },
      // (a piece let go for a toss is held clear of the pieces already in the fire there, as the fire has them then)
      clear: (piece, pose, t) => { const f = fuelById.get(piece); if (!f) return true; const sh = shapeOf(f.type, f.length, f.diameter, { pos: pose.pos, quat: pose.quat }); return !FIRE_PIECES.some(o => { if (o.id === piece || o.root === piece || !(o.born <= t && t < o.died) || landingOnto(f, o, pose.pos)) return false; let ps = o.poses[0]; for (const q of o.poses) if (q.t <= t) ps = q; return !apart(sh, shapeOf(o.type === 'tinder' ? 'tinder' : o.type, o.length, o.diameter, { pos: ps.pos, quat: ps.quat }), 0); }); } } : null });
  const rec = clipRecorder(rig.count, FPS, T0);
  // tolerances: the body tight, fingers and the face looser (the body's at 1.5e-3: at 3.5e-3 the error down a chain from the
  // spine to the hand moved a hand resting on a thigh by up to a centimetre, into it; tighter than 1.5e-3 gained nothing)
  const tol = rig.bones.map(b => (/finger|metacarpal|toe|oris|levator|risorius|temporalis|oculi|special|tongue|orbicularis|jaw/.test(b.name) ? 0.012 : 0.0015));
  const att = [], open = new Map(), passed = new Map();
  const gaitCur = { L: {}, R: {} }, gaitStrides = [], gaitLoaded = [], contactAt = { L: null, R: null };
  let contactSlide = 0, balanceMin = Infinity, balanceFrames = 0, balanceOut = 0, glideMax = 0, tossSpeedMax = 0;
  const heatSeries = { handL: [], handR: [], wristL: [], wristR: [], forearmL: [], forearmR: [] };
  let handErrAt = null, handErr5 = 0, missWorst = { s: 0 }; const missRun = { L: { on: false }, R: { on: false } };
  let slide = 0, handErr = 0, handErrN = 0, limitMax = 0, frames = 0, placeErr = 0, legMin = Infinity, kneeMin = Infinity, crossFrames = 0;
  const plantedAt = { L: null, R: null }, seatsOn = [];
  let wasSeated = true;
  const actAt = t => mine.find(a => t >= a.t0 && t < a.t1) ?? mine[mine.length - 1];
  // the checks on one frame as it will be played (after mending): planted feet do not slide; hands reach their targets;
  // joints within limits; the gait, the heat, the rolling feet's contacts, the balance, the legs never crossing
  const measureFrame = (t, pose, info) => {
      // checks: planted feet do not slide; hands reach their targets; joints within limits
      for (const h of ['L', 'R']) {
        const F = info.feet[h]; if (!F) continue;
        // (a planted foot whose target has not moved must not move either)
        const footNow = info.world.pos[rig.roles.sides[h].foot];
        if (F.planted && plantedAt[h] && dist(plantedAt[h].target, F.ankle) < 1e-4) { const d = dist(plantedAt[h].pos, footNow); slide = Math.max(slide, d); if (process.env.DEBUG_HANDS && d > 0.005) console.log(`  slide ${t.toFixed(2)} ${info.seg.a.kind} ${h} ${d.toFixed(3)} ${info.state.kind}`); }
        plantedAt[h] = F.planted ? { target: F.ankle, pos: footNow } : null;
        if (process.env.DEBUG_REACH && info.seg.a.kind === 'place' && (info.seg.a.target.hand === h || info.seg.a.target.hand === 'both')) { const u = (t - info.seg.a.t0) / (info.seg.a.t1 - info.seg.a.t0); if (Math.abs(u - 0.7) < 0.017) { const sh = info.world.pos[rig.roles.sides[h].upperarm], T_ = info.hands[h].target.pos; const hr = info.world.rot[rig.roles.sides[h].hand], tr = info.hands[h].target.rot; const ang = 2 * Math.acos(Math.min(1, Math.abs(hr[0] * tr[0] + hr[1] * tr[1] + hr[2] * tr[2] + hr[3] * tr[3]))); const hd_ = info.holds.find(x => x.item === info.seg.a.target.piece && x.hand === h), ax_ = hd_ ? qrot(hd_.offset.rot, [0, 1, 0]) : null, sw_ = ax_ ? Math.acos(Math.min(1, Math.abs(dot3(qrot(hr, ax_), qrot(tr, ax_))))) * 57.3 : -1; console.log(`  reach ${h} swing ${sw_.toFixed(1)} rot ${(ang * 57.3).toFixed(1)}deg ${t.toFixed(2)} ${info.seg.a.target.piece} shoulder ${sh.map(v => v.toFixed(2))} target ${T_.map(v => v.toFixed(2))} d ${dist(sh, T_).toFixed(3)} err ${info.hands[h].error.toFixed(3)} pelvis ${info.world.pos[0].map(v => v.toFixed(2))}`); } }
        if (process.env.DEBUG_FORK && h === 'R' && Math.abs(t - +process.env.DEBUG_FORK) < 0.017) { const hd = info.holds.find(x => /^fork/.test(x.item)); console.log('fork', t.toFixed(2), info.seg.a.kind, 'Rtarget', info.hands.R.target.pos.map(v => v.toFixed(2)), 'Rworld', info.world.pos[rig.roles.sides.R.hand].map(v => v.toFixed(2)), 'pelvis', info.world.pos[0].map(v => v.toFixed(2)), 'hold', hd ? JSON.stringify(hd.offset.pos.map(v => +v.toFixed(3))) : 'none', 'err', info.hands.R.error.toFixed(3)); }
        const T = info.hands[h]; if (T?.target?.w >= 1) { if (T.error > handErr) handErrAt = { t: +t.toFixed(3), hand: h, kind: info.seg.a.kind, posture: info.state.kind }; handErr = Math.max(handErr, T.error); handErrN++; if (T.error > 0.05) handErr5++; if (process.env.DEBUG_HANDS && T.error > 0.03 && Math.round(t * 30) % 6 === 0) console.log(`  ${t.toFixed(2)} ${info.seg.a.kind} ${h} err ${T.error.toFixed(3)} posture ${info.state.kind} idle ${T.target.idle ?? ''}`); }
        // (a hand that misses where it is meant to be by more than 5 cm, and for how long at a stretch)
        { const miss = T?.target?.w >= 1 && T.error > 0.05, r = missRun[h]; if (miss) { if (!r.on) { r.on = true; r.t0 = t; r.kind = info.seg.a.kind; } const d = t - r.t0 + 1 / FPS; if (d > missWorst.s) missWorst = { s: +d.toFixed(3), t0: +r.t0.toFixed(3), hand: h, kind: r.kind, posture: info.state.kind, idle: T.target.idle ?? null }; } else r.on = false; }
      }
      for (let i = 0; i < rig.count; i++) { const e = limitExcess(rig, i, pose.d[i]); if (e > limitMax) { limitMax = e; if (process.env.DEBUG_HANDS && e > 0.001) console.log(`  limit ${t.toFixed(2)} ${rig.bones[i].name} ${e.toFixed(4)} ${info.seg.a.kind}`); } }
      if (process.env.DEBUG_PENKIND) { for (const p of DBG.penetrations(capsules, info.world, { limit: 0.01 })) { const k = `${info.seg.a.kind}${info.seg.a.kind === 'sit' && !info.seg.a.target?.at ? '(hold)' : ''}/${info.hands.L?.target?.idle ?? ''}/${info.hands.R?.target?.idle ?? ''}|${p.a}|${p.b}|${info.state.kind}`, c = DBG.agg.get(k) ?? { n: 0, max: 0, t: 0 }; c.n++; if (p.depth > c.max) { c.max = p.depth; c.t = t; } DBG.agg.set(k, c); } }
      if (process.env.DEBUG_JUMP) { for (const [nm, bi] of [['elbowL', rig.roles.sides.L.forearm], ['elbowR', rig.roles.sides.R.forearm], ['handL', rig.roles.sides.L.hand], ['handR', rig.roles.sides.R.hand], ['kneeL', rig.roles.sides.L.shin], ['kneeR', rig.roles.sides.R.shin]]) { const p = info.world.pos[bi], q = DBG.lastJ?.[nm]; if (q && dist(p, q) > +process.env.DEBUG_JUMP) console.log(`  jump ${t.toFixed(3)} ${nm} ${dist(p, q).toFixed(3)} ${info.seg.a.kind} ${info.state.kind} tgt ${nm.endsWith('L') ? info.hands.L.target.pos.map(v => v.toFixed(2)) : info.hands.R.target.pos.map(v => v.toFixed(2))} idle ${info.hands.L.target.idle ?? ''}/${info.hands.R.target.idle ?? ''}`); (DBG.lastJ ??= {})[nm] = p.slice(); } }
      if (process.env.DEBUG_POSE_AT && Math.abs(t - +process.env.DEBUG_POSE_AT) < 0.017) { const P = (await_posed => await_posed)(DBG.posed(capsules, info.world)); const f = n => P.find(c => c.name === n); const v = a => a.map(x => x.toFixed(2)).join(','); console.log('  pose', t.toFixed(2), info.seg.a.kind, 'yaw', info.state.yaw.toFixed(2), 'pelvis', v(info.world.pos[0])); for (const n of ['abdomenL', 'abdomenR', 'chestL', 'forearmR', 'upperarmR', 'handR', 'forearmL', 'handL', 'thighL', 'thighR']) { const c = f(n); console.log('   ', n.padEnd(10), 'a', v(c.a), 'b', v(c.b), 'r', c.r.toFixed(3)); } console.log('    targetR', v(info.hands.R.target.pos), 'targetL', v(info.hands.L.target.pos), 'errR', info.hands.R.error.toFixed(3)); }
      if (process.env.DEBUG_ROT && Math.abs(t - +process.env.DEBUG_ROT) < 0.017) for (const h of ['L', 'R']) { const hr = info.world.rot[rig.roles.sides[h].hand], tr = info.hands[h].target.rot; const c = Math.abs(hr[0] * tr[0] + hr[1] * tr[1] + hr[2] * tr[2] + hr[3] * tr[3]); const fa = qrot(hr, [0, 1, 0]), ft = qrot(tr, [0, 1, 0]); console.log(`  rot ${t.toFixed(2)} ${h} err ${(2 * Math.acos(Math.min(1, c)) * 57.3).toFixed(1)}deg fingers ${fa.map(v => v.toFixed(2))} want ${ft.map(v => v.toFixed(2))} relaxed ${!!info.hands[h].target.relaxed} idle ${info.hands[h].target.idle ?? ''} w ${info.hands[h].target.w}`); }
      if (process.env.DEBUG_BOTH && t >= +process.env.DEBUG_BOTH.split(',')[0] && t <= +process.env.DEBUG_BOTH.split(',')[1] && Math.round(t * 30) % 3 === 0) { const yaw = info.state.yaw, rt = [-Math.cos(yaw), 0, Math.sin(yaw)], fw = [Math.sin(yaw), 0, Math.cos(yaw)], pel = info.world.pos[0]; const loc = p => [((p[0] - pel[0]) * rt[0] + (p[2] - pel[2]) * rt[2]).toFixed(2), (p[1] - pel[1]).toFixed(2), ((p[0] - pel[0]) * fw[0] + (p[2] - pel[2]) * fw[2]).toFixed(2)].join(','); const hd = info.holds.map(x => `${x.item}:${x.hand}`).join(' '); console.log(`  both ${t.toFixed(2)} ${info.seg.a.kind} L ${loc(info.world.pos[rig.roles.sides.L.hand])} tgt ${loc(info.hands.L.target.pos)} R ${loc(info.world.pos[rig.roles.sides.R.hand])} tgt ${loc(info.hands.R.target.pos)} holds ${hd}`); }
      if (process.env.DEBUG_FEET && Math.abs(t - +process.env.DEBUG_FEET) < 0.5) { const st = info.state; console.log('  feet', t.toFixed(2), info.seg.a.kind, st.kind, ['L', 'R'].map(h => `${h} planted ${info.feet[h]?.planted} err ${info.feet[h]?.error?.toFixed(3)} tgt ${info.feet[h]?.ankle?.map(v => v.toFixed(2))}`).join(' | '), 'pelvis', info.world.pos[0].map(v => v.toFixed(2)).join(',')); }
      if (process.env.DEBUG_PEN_AT && Math.abs(t - +process.env.DEBUG_PEN_AT) < 0.017) { const { penetrations, worldFromLocal } = DBG; const lq = localQuats(rig, pose), fl = new Float32Array(rig.count * 4); lq.forEach((q, i) => fl.set(q, i * 4)); console.log('  solver', t.toFixed(3), info.seg.a.kind, JSON.stringify(penetrations(capsules, info.world).map(p => [p.a, p.b, +p.depth.toFixed(3)]))); console.log('  replay', JSON.stringify(penetrations(capsules, worldFromLocal(rig, fl, pose.root.pos)).map(p => [p.a, p.b, +p.depth.toFixed(3)]))); }
      // the walk against the gait laboratories' curves: every stride from one heel strike to the next of the same foot
      // inside a walk (not the first or the last step)
      if (info.state.phase && info.seg.a.kind === 'walk') {
        const A = gaitAngles(rig, info.world, pose.root.rot);
        for (const s of ['L', 'R']) {
          const ph = info.state.phase[s], g = gaitCur[s];
          if (g.seg !== info.seg || ph < g.last - 0.5) {
            if (g.seg === info.seg && g.rows?.length > 8 && g.started) { gaitStrides.push(g.rows); if (info.seg.a.target?.carry) gaitLoaded.push(g.rows); if (process.env.DEBUG_GAIT) { const c = compareGait([g.rows]); console.log(`  stride ${t.toFixed(2)} ${s} v ${(info.seg.plan?.vAvg ?? 0).toFixed(2)} carry ${info.seg.a.target?.carry ? 1 : 0} knee r ${c.knee.r} load ${JSON.stringify(c.knee.loadingPeak)} swing ${JSON.stringify(c.knee.swingPeak)} hip r ${c.hip.r}`); } }
            g.started = g.seg === info.seg; g.rows = []; g.seg = info.seg;
          }
          g.last = ph; g.rows.push({ phase: ph, ...A[s] });
        }
      }
      // the heat on the hands, wrists and forearms (the fire's own field: radiation and the hot gas)
      if (HEAT && t >= (ACT.ignition?.t ?? 0)) for (const s of ['L', 'R']) {
        const S = rig.roles.sides[s], W = info.world, mid = S.fingers.middle?.[0];
        heatSeries['wrist' + s].push([t, HEAT(W.pos[S.hand], t)]);
        heatSeries['hand' + s].push([t, HEAT(mid >= 0 ? W.pos[mid] : W.pos[S.hand], t)]);
        heatSeries['forearm' + s].push([t, HEAT(lerp(W.pos[S.forearm], W.pos[S.hand], 0.5), t)]);
        if (process.env.DEBUG_HEAT && Math.round(t * 30) % 3 === 0) { const v = heatSeries['hand' + s][heatSeries['hand' + s].length - 1][1]; if (v > 10) { const a = info.seg.a; console.log(`  heat ${t.toFixed(2)} ${s} ${v.toFixed(1)} ${a.kind} u ${((t - a.t0) / (a.t1 - a.t0)).toFixed(2)} ${a.target?.piece ?? ''} ${info.state.kind} r ${Math.hypot(W.pos[S.hand][0], W.pos[S.hand][2]).toFixed(2)}`); } }
      }
      // planted contacts (heel, ball or toes) stay where they touched, in the foot's own frame
      for (const s of ['L', 'R']) {
        const F = info.feet[s], fi = rig.roles.sides[s].foot, fp = info.world.pos[fi], fr = info.world.rot[fi];
        if (F?.contact) {
          const c = contactAt[s];
          if (!c || dist(c.world, F.contact) > 1e-6) contactAt[s] = { world: F.contact.slice(), local: qrot(qconj(fr), sub(F.contact, fp)) };
          else { const d = dist(add(fp, qrot(fr, c.local)), c.world); if (process.env.DEBUG_HANDS && d > 0.01 && d > contactSlide) console.log(`  contact ${t.toFixed(2)} ${s} ${d.toFixed(3)} ${info.seg.a.kind} err ${F.error?.toFixed(3)}`); contactSlide = Math.max(contactSlide, d); }
        } else contactAt[s] = null;
      }
      // into and out of the chairs: while the seat does not carry the body, its centre of mass stays over the feet (and
      // the hands on the armrests when they are on them)
      const ak = info.seg.a.kind;
      // (when the seat is taken: the page's sagging seat follows it)
      if (info.state.seated && !wasSeated && ak === 'sit' && info.seg.chair) seatsOn.push({ chair: info.seg.a.target?.seat ?? null, t: +t.toFixed(3) });
      wasSeated = !!info.state.seated;
      if ((ak === 'sit' && info.seg.chair) || (ak === 'stand' && info.seg.prepared)) {
        if (!info.state.seated) {
          const W = info.world, pts = [];
          for (const s of ['L', 'R']) { const S = rig.roles.sides[s], toes = S.toes.filter(i => i >= 0).map(i => W.pos[i]); if (info.feet[s]?.planted !== false) { pts.push(add(W.pos[S.foot], qrot(W.rot[S.foot], [0, 0, 0])), ...toes); const hf = fwdOf(info.state.yaw); pts.push(sub(W.pos[S.foot], scale(hf, 0.07))); } }
          for (const h of ['L', 'R']) if (info.hands[h]?.target?.noReach && info.hands[h].target.w >= 0.95 && info.seg.useArms) pts.push(W.pos[rig.roles.sides[h].hand]);
          const com = massCentre(rig, W), m = insideHull(supportHull(pts), com);
          balanceMin = Math.min(balanceMin, m); balanceFrames++;
          if (process.env.DEBUG_SIT) { const n = W.pos[rig.roles.neck[0] >= 0 ? rig.roles.neck[0] : rig.roles.head], pv = W.pos[0], d = sub(n, pv), lean = Math.acos(d[1] / Math.hypot(...d)) * 57.3, hf = fwdOf(info.state.yaw), hip = scale(add(W.pos[rig.roles.sides.L.thigh], W.pos[rig.roles.sides.R.thigh]), 0.5), heel = scale(add(W.pos[rig.roles.sides.L.foot], W.pos[rig.roles.sides.R.foot]), 0.5); console.log(`  sit ${t.toFixed(2)} ${ak} ${info.state.phase ?? ''} margin ${m.toFixed(3)} lean ${lean.toFixed(0)} pitch ${(info.state.pelvisPitch * 57.3).toFixed(0)} flex ${(info.state.spine.flex * 57.3).toFixed(0)} hipBehindAnkles ${(-((hip[0] - heel[0]) * hf[0] + (hip[2] - heel[2]) * hf[2])).toFixed(3)} hipY ${hip[1].toFixed(3)}`); }
          if (m < -0.03) { balanceOut++; if (process.env.DEBUG_BALANCE) console.log(`  balance ${t.toFixed(2)} ${ak} ${m.toFixed(3)} ${info.state.phase ?? ''} com ${com.map(v => v.toFixed(2))} pelvis ${W.pos[0].map(v => v.toFixed(2))} yaw ${info.state.yaw.toFixed(2)} pitch ${info.state.pelvisPitch.toFixed(2)} feet ${['L', 'R'].map(h => (info.feet[h]?.planted ? 'P' : 'u') + W.pos[rig.roles.sides[h].foot].map(v => v.toFixed(2)).join(',')).join(' ')} n ${pts.length}${process.env.DEBUG_BALANCE === '2' ? ' pts ' + pts.map(q => q[0].toFixed(3) + ',' + q[2].toFixed(3)).join(' ') : ''}`); }
        }
      }
      // standing and walking: the left foot stays left of the right (relative to the way the pelvis faces), the stance
      // never narrower than 3 cm (a foot passing close to the other in a turning step), the knees never through each other
      if (info.state.kind === 'stand') {
        const S_ = rig.roles.sides, w = info.world, yaw = info.state.yaw, right = [-Math.cos(yaw), 0, Math.sin(yaw)];
        const lat = (a, b) => (a[0] - b[0]) * right[0] + (a[2] - b[2]) * right[2];
        const fl = -lat(w.pos[S_.L.foot], w.pos[S_.R.foot]), kd = dist(w.pos[S_.L.shin], w.pos[S_.R.shin]);
        legMin = Math.min(legMin, fl); kneeMin = Math.min(kneeMin, kd);
        if (fl < 0.03 || kd < 0.07) { crossFrames++; if (process.env.DEBUG_HANDS && crossFrames < 40) console.log(`  cross ${t.toFixed(2)} ${info.seg.a.kind} width ${fl.toFixed(3)} knees ${kd.toFixed(3)}`); }
      }
  };
  const FQ = [], FR = [], FI = [], blows = [];
  perf.run({
    t0: T0, t1: T1, fps: FPS,
    extraAt: (t, seg) => extraFor(t, seg.a, rig, perf, { seg, meetFor: a => (a.target?.to === 'dog' ? gives.find(g => g.t0 === a.t0).at : meetFor(a)), id, capsules }),
    onFrame: (t, pose, info) => {
      // (the frame as performed, and what was meant in it: measured once the motion is mended where it pops, below)
      const lq = localQuats(rig, pose), flat = new Float32Array(rig.count * 4);
      lq.forEach((q, i) => flat.set(q, i * 4));
      if (process.env.DEBUG_HANDAT && t >= +process.env.DEBUG_HANDAT.split(',')[0] && t <= +process.env.DEBUG_HANDAT.split(',')[1]) { const v = a => a.map(x => x.toFixed(4)).join(','); for (const h of ['L', 'R']) { const T_ = info.hands[h]; console.log(`  hand ${t.toFixed(3)} ${h} at ${v(info.world.pos[rig.roles.sides[h].hand])} tgt ${v(T_.target.pos)} err ${T_.error.toFixed(4)} idle ${T_.target.idle ?? ''} relaxed ${!!T_.target.relaxed} carried ${!!T_.target.carried} chest ${v(info.world.pos[rig.roles.spine[4]])}`); } }
      FQ.push(flat); FR.push(Float32Array.from(pose.root.pos)); FI.push({ feet: info.feet, hands: info.hands, state: info.state, seg: info.seg, holds: info.holds });
      frames++;
      // (blowing: where the mouth is and the way the breath goes, ten times a second, for the fire to answer)
      if (info.seg.a.kind === 'blow' && info.seg.a.target?.point && Math.round(t * FPS) % Math.round(FPS / BLOW_RATE) === 0) {
        const a = info.seg.a, m = perf.faceOf?.(info.world)?.mouth;
        if (m) {
          let b = blows[blows.length - 1]; if (!b || b.t0 !== a.t0) blows.push(b = { t0: a.t0, t1: a.t1, point: a.target.point, samples: [] });
          const d = normalize(sub(a.target.point, m)), out = Math.max(0, Math.min(1, ((t - a.t0) / (a.t1 - a.t0) - 0.35) / 0.1));
          b.samples.push([+t.toFixed(3), ...m.map(r6), ...d.map(r6), +out.toFixed(3)]);
        }
      }
      // attachments: an item's hold starts, changes hand or ends
      const now = new Map(info.holds.map(h => [h.item, h]));
      for (const [item, rec_] of open) {
        const h = now.get(item); if (!h || h.hand !== rec_.hand) {
          // (passed to the other hand: where the page draws it in the first hand now, for the other to take it from there)
          if (h) { const hs = rig.roles.sides[rec_.hand].hand, o = heldOffset(rec_, t); passed.set(item, pmul({ pos: info.world.pos[hs], rot: info.world.rot[hs] }, { pos: o.pos, rot: o.rot })); }
          rec_.t1 = +t.toFixed(3); att.push(rec_); open.delete(item);
          if (!h) {
            const f = fuelById.get(item);
            if (f) {
              // (let go where it was planned to be let go: on its place, or (into a burning fire) outside the hot zone,
              // from where it slides or drops the rest of the way by tPlace: the page draws that glide)
              // (let go into its flight: the piece in the hand the frame before, against where its flight, run back, has
              // it then: a hand that throws it moves with it)
              const rel = info.seg.rel, arc = rel?.arc && rel.tRel != null ? rel.arc : null, w = itemPose(rec_), tPrev = t - 1 / FPS;
              const plan = arc ? { pos: arc.at(tPrev - rel.tRel).pos } : rel?.pose ?? f.pose, e = dist(w.pos, plan.pos);
              placeErr = Math.max(placeErr, e); if (process.env.DEBUG_HANDS && e > 0.01) { const hs = rig.roles.sides[rec_.hand], v = a => a.map(x => x.toFixed(2)).join(','); console.log(`  place ${item} ${t.toFixed(2)} err ${e.toFixed(3)} from ${rec_.hand} held since ${rec_.t0} plan ${v(plan.pos)} got ${v(w.pos)} shoulder ${v(info.world.pos[hs.upperarm])} pelvis ${v(info.world.pos[0])} kind ${info.state.kind} hot ${!!info.seg.hot} drop ${!!info.seg.drop} herr ${info.hands[rec_.hand].error.toFixed(3)} toss ${!!rel?.toss}`); }
              if (arc) {
                // (the flight as the performer threw it: let go at its release pose at tRel, landing at tPlace)
                rec_.t1 = +rel.tRel.toFixed(4);
                rec_.glide = { t0: rec_.t1, t1: f.tPlace, from: { pos: rel.pose.pos.map(r6), quat: rel.pose.quat.map(r6) }, v0: arc.v0.map(r6), speed: +arc.speed.toFixed(3), launch: +(arc.launch * 180 / Math.PI).toFixed(1), apex: +arc.apex.toFixed(3), turn: +arc.omega.toFixed(2), drop: !!rel.drop };
                glideMax = Math.max(glideMax, dist(rel.pose.pos, f.pose.pos)); tossSpeedMax = Math.max(tossSpeedMax, arc.speed);
              } else if (f.tPlace - t > 0.02) { rec_.glide = { t0: rec_.t1, t1: f.tPlace, from: { pos: w.pos.map(r6), quat: w.rot.map(r6) }, rest: true }; }
            }
          }
        }
      }
      if (process.env.DEBUG_HANDS) for (const [item, h] of now) if (!open.has(item)) { const T_ = info.hands[h.hand]; console.log(`  grasp ${item} ${t.toFixed(2)} ${h.hand} handErr ${T_?.error?.toFixed(3)} offset ${Math.hypot(...h.offset.pos).toFixed(3)} ${info.seg.a.kind}`); }
      for (const [item, h] of now) if (!open.has(item)) {
        const r = { item, hand: h.hand, bone: rig.roles.sides[h.hand].hand, t0: +t.toFixed(3), t1: null, offset: { pos: h.offset.pos.map(r6), rot: h.offset.rot.map(r6) }, lastWorld: null };
        // a thing passed from the other hand is taken from where that hand had it, and eased into its grip (at GRIP_PACE,
        // GRIP_EASE s at least and at most): taken at its grip at once, it jumped to it in a frame
        const was = passed.get(item); passed.delete(item);
        if (was) {
          const hs = rig.roles.sides[h.hand].hand, from = pmul(pinv({ pos: info.world.pos[hs], rot: info.world.rot[hs] }), was), L = lengthsOf(camp, ACT)(item);
          const ends = o => [-1, 1].map(k => add(o.pos, qrot(o.rot, [0, k * L / 2, 0]))), J = Math.max(...ends(from).map((e, i) => dist(e, ends(h.offset)[i])));
          if (J > 0.002) { const D = clamp(1.875 * J / GRIP_PACE, GRIP_EASE[0], GRIP_EASE[1]); r.offset = { pos: from.pos.map(r6), rot: from.rot.map(r6) }; r.regrips = [{ offset: { pos: h.offset.pos.map(r6), rot: h.offset.rot.map(r6) }, t0: +t.toFixed(4), t1: +(t + D).toFixed(4) }]; }
        }
        open.set(item, r);
      }
      // the hand's hold changing while it holds a thing: turned in the fingers on its way in (a place's regrip), slid down
      // a fork's shaft to its handle as it is lifted (a pick's), drawn together with the others of a grab, up the shaft and
      // back while eating, pivoted in the fingers
      // the last of the way in (a place's settle): the record carries each stage (its offset at the end, and when), the
      // page blends them in turn as the performer did
      for (const [item, h] of now) {
        const r = open.get(item); if (!r) continue;
        const sa = info.seg.a, d = sa.t1 - sa.t0, T = info.hands[h.hand]?.target;
        const st = T?.settle?.id === item ? T.settle : T?.regrip?.id === item && T.regrip.u0 != null ? T.regrip : T?.regrips?.find(g => g.id === item) ?? null;
        if (!st) continue;
        const t0 = +(sa.t0 + st.u0 * d).toFixed(4), t1 = +(sa.t0 + st.u1 * d).toFixed(4), L = (r.regrips ??= []), last = L[L.length - 1];
        const cur = { pos: h.offset.pos.map(r6), rot: h.offset.rot.map(r6) };
        if (last && last.t0 === t0) last.offset = cur;
        else { const prev = last ? last.offset : r.offset; if (dist(cur.pos, prev.pos) > 1e-5 || Math.abs(Math.abs(cur.rot[0] * prev.rot[0] + cur.rot[1] * prev.rot[1] + cur.rot[2] * prev.rot[2] + cur.rot[3] * prev.rot[3]) - 1) > 1e-7) L.push({ offset: cur, t0, t1 }); }
      }
      for (const [item, r] of open) r.lastWorld = { hand: { pos: info.world.pos[rig.roles.sides[r.hand].hand], rot: info.world.rot[rig.roles.sides[r.hand].hand] } };
    },
  });
  for (const r of open.values()) { r.t1 = T1; att.push(r); }
  // what the schedule puts away: the matchbox into a pocket after the match (the performer took it there; the page draws it
  // no more after), a hot dog eaten by the end of the meal
  for (const r of att) {
    const sched = ACT.attachments.find(x => x.actor === id && x.item === r.item && x.hand !== 'fork');
    if (sched?.stow) { r.t1 = Math.min(r.t1, sched.t1); r.stow = sched.stow; }
    if (/^hotdog/.test(r.item) && r.hand) { const eat = mine.find(a => a.kind === 'eat' && a.target?.food === r.item); if (eat) r.t1 = Math.min(r.t1, +(eat.t1 - 1.5).toFixed(3)); }
  }
  // (a change of hold in the fingers too quick for how far it moves the thing (its ends at GRIP_PACE at the middle of the
  // ease): begun earlier, as far as the hold and the change before it allow; it ends when it ended. Not a prop's (a
  // roasting fork's hand sliding along its shaft): the fork is where the performer put it, held over the fire on its
  // path; begun earlier, the fork as drawn left that path by 9 cm and its tip stepped 12 cm a frame as it was sat down)
  for (const r of att) {
    if (!r.hand || !r.regrips?.length || objects[r.item]?.type === 'prop') continue;
    const L = lengthsOf(camp, ACT)(r.item), ends = o => [-1, 1].map(k => add(o.pos, qrot(o.rot, [0, k * L / 2, 0])));
    let base = r.offset, after = r.t0;
    for (const g of r.regrips) {
      const J = Math.max(...ends(base).map((e, i) => dist(e, ends(g.offset)[i]))), need = 1.875 * J / GRIP_PACE;
      if (g.t1 - g.t0 < need) g.t0 = +Math.max(after, Math.min(g.t0, g.t1 - need)).toFixed(4);
      base = g.offset; after = g.t1;
    }
  }
  // the props the schedule puts in hands that the performer does not take hold of itself (the match, the hot dogs on the
  // forks): from actions.json's attachments, at their designed grips
  for (const a of ACT.attachments.filter(x => x.actor === id && (x.item === 'match' || x.hand === 'fork'))) {
    if (a.item === 'match') { const g = gripOffset(rig, 'R', { kind: 'pinch' }); att.push({ item: 'match', hand: 'R', bone: rig.roles.sides.R.hand, t0: a.t0, t1: a.t1, offset: { pos: g.pos.map(r6), rot: g.rot.map(r6) } }); }
    else att.push({ item: a.item, on: a.on, t0: a.t0, t1: a.t1, offset: { pos: [0, objects[a.on].length / 2 - 0.07, 0], rot: [0, 0, 0, 1] } });
  }
  // each toss, along its flight (daedala/character/hazard's tossArc, as the page draws it), against the pieces in the fire
  // as the fire has them at each moment: it must not pass through them on its way down, until it is within its own
  // thickness of where it lands (there it comes down onto the bed: the fire's to settle)
  let tossThrough = 0, tossWorst = null, tossHits = 0, tossN = 0;
  const tosses = [];
  for (const r of att) {
    const g = r.glide, f = g && fuelById.get(r.item); if (!f || g.rest) continue;
    const A = tossArc({ pos: g.from.pos, rot: g.from.quat }, { pos: f.pose.pos, rot: f.pose.quat }, g.t1 - g.t0), near = Math.max(0.04, f.diameter);
    tossN++;
    let hits = 0, worst = null;
    for (let k = 0; k < TOSS_SAMPLES; k++) {
      const tau = A.T * k / TOSS_SAMPLES, q = A.at(tau);
      if (k && dist(q.pos, f.pose.pos) < near) continue;
      const sh = shapeOf(f.type, f.length, f.diameter, { pos: q.pos, quat: q.rot }), tt = g.t0 + tau;
      for (const o of FIRE_PIECES) {
        if (o.id === f.id || o.root === f.id || !(o.born <= tt && tt < o.died) || landingOnto(f, o, q.pos)) continue;
        let ps = o.poses[0]; for (const pp of o.poses) if (pp.t <= tt) ps = pp;
        const os = shapeOf(o.type === 'tinder' ? 'tinder' : o.type, o.length, o.diameter, { pos: ps.pos, quat: ps.quat });
        if (apart(sh, os, 0)) continue;
        const d = sh.kind === 'cap' && os.kind === 'cap' ? -clearance(sh, os) : 0.01;
        hits++; if (!worst || d > worst.depth) worst = { piece: f.id, through: o.id, u: +(tau / A.T).toFixed(2), depth: +d.toFixed(4) };
      }
    }
    tossHits += hits;
    if (worst && worst.depth > tossThrough) { tossThrough = worst.depth; tossWorst = worst; }
    tosses.push({ piece: f.id, t: g.t0, T: +A.T.toFixed(3), speed: g.speed, launch: g.launch, apex: g.apex, turn: g.turn, drop: g.drop, hits });
  }
  // the motion mended where it pops (tools/people/repair.mjs: low-passed round each place, the hands back onto their own
  // ways and the feet where they were, no frame retimed, the body no further into itself), then measured as it will be
  // played, then kept as keys
  const STRICT = Object.fromEntries(['abdomenL', 'abdomenR', 'chestL', 'chestR'].flatMap(a => ['thighL', 'thighR'].map(b => [`${a}|${b}`, 0.03])));
  // (counted from NEAR short of each pair's limit, so a mending that brings a pair up to its limit is not kept either: the
  // packed keys put the body within a millimetre or so of the frames they were made from)
  const selfOver = w => { const m = new Map(); for (const p of penetrations(capsules, w, { limit: 0.005 - SELF_NEAR })) { const key = `${p.a}|${p.b}`, lim = (STRICT[key] ?? STRICT[`${p.b}|${p.a}`] ?? 0.005) - SELF_NEAR; if (p.depth > lim) { const e = m.get(key); if (!e) m.set(key, { n: 1, max: p.depth - lim }); else { e.n++; e.max = Math.max(e.max, p.depth - lim); } } } return m; };
  const FQ0 = FQ.slice(), FR0 = FR.slice();
  // (how far each hand is from where it is meant to be at each frame, as performed; NaN where it is free)
  const handOff = { L: new Float32Array(FI.length).fill(NaN), R: new Float32Array(FI.length).fill(NaN) };
  FI.forEach((I, k) => { for (const h of ['L', 'R']) { const T_ = I.hands?.[h]; if (T_?.target?.w >= 1) handOff[h][k] = T_.error ?? 0; } });
  const repaired = process.env.PEOPLE_REPAIR !== '1' ? { stats: { off: true }, moved: new Float32Array(FQ.length) } : repairPops({ rig, frames: { Q: FQ, R: FR }, t0: T0, fps: FPS, att, gives, actions: mine, fuel: ACT.fuel, ignition: ACT.ignition?.t ?? 0, roasting: ACT.roasting, lengthOf: lengthsOf(camp, ACT), roastFork, selfOver, handErr: handOff, t1: T1 });
  for (let k = 0; k < FQ.length; k++) {
    const t = +(T0 + k / FPS).toFixed(6), world = worldFromLocal(rig, FQ[k], FR[k]), I = FI[k];
    // (a hand moved by the mending is that much further from where it was meant to be, at most)
    let hands = I.hands;
    if (FQ[k] !== FQ0[k]) { const w0 = worldFromLocal(rig, FQ0[k], FR0[k]); hands = {}; for (const h of ['L', 'R']) { const T_ = I.hands[h], hb = rig.roles.sides[h].hand; hands[h] = T_ ? { ...T_, error: (T_.error ?? 0) + dist(world.pos[hb], w0.pos[hb]) } : T_; } }
    const pose = { root: { pos: [FR[k][0], FR[k][1], FR[k][2]], rot: qmul([FQ[k][0], FQ[k][1], FQ[k][2], FQ[k][3]], qconj(rig.bones[0].restRot)) }, d: rig.bones.map((b, i) => (i === 0 ? [0, 0, 0, 1] : qmul(qconj(b.restLocalRot), [FQ[k][i * 4], FQ[k][i * 4 + 1], FQ[k][i * 4 + 2], FQ[k][i * 4 + 3]]))) };
    measureFrame(t, pose, { ...I, world, hands });
    rec.push(FQ[k], FR[k]);
  }
  const clip = rec.finish({ tolerances: tol });
  // the playback, as the page plays it, checked for the body passing into itself (every frame and halfway between)
  const pk0 = packClip(clip), sampler = createSampler(unpackClip(pk0.header, n => pk0.arrays.find(([k]) => k === n)[1]));
  // (the trunk folding onto the thighs, bending low or leaning in, is soft against soft: allowed 3 cm, and reported)
  const SOFT = Object.fromEntries(['abdomenL', 'abdomenR', 'chestL', 'chestR'].flatMap(a => ['thighL', 'thighR'].map(b => [`${a}|${b}`, 0.03])));
  // (so is an upper arm or a forearm pressed on the body's own thigh or chest: a sleeve on a trouser leg or on a jacket's
  // front, where the capsules, round about the bones, are harder than the cloth and flesh they stand for: allowed 1.5 cm,
  // and reported apart (selfPenetrationStrict: the same check without it). Never a hand, the head, what is worn on it, or
  // a held thing)
  const ARM_SOFT = Object.fromEntries(['upperarmL', 'upperarmR', 'forearmL', 'forearmR'].flatMap(a => ['thighL', 'thighR', 'chestL', 'chestR'].map(b => [`${a}|${b}`, ARM_SOFT_LIMIT])));
  const sampleAt = (t, q, r) => sampler.sample(t, q, r);
  const penStrict = clipPenetration(rig, capsules, sampleAt, { t0: T0, t1: T1, step: 1 / FPS, limit: 0.005, allow: SOFT });
  const penExact = clipPenetration(rig, capsules, sampleAt, { t0: T0, t1: T1, step: 1 / FPS, limit: 0.005, allow: { ...SOFT, ...ARM_SOFT } });
  // (and read within the precision of the capsules' fit to the clothed mesh: the 5 mm limit with CAPSULE_FIT more; not
  // the soft allowances, which are already the cloth's)
  const pen = clipPenetration(rig, capsules, sampleAt, { t0: T0, t1: T1, step: 1 / FPS, limit: 0.005 + CAPSULE_FIT, allow: { ...SOFT, ...ARM_SOFT } });
  // the playback, as the page plays it at 60 frames a second and draws what the hands hold, checked for pops
  // (tools/people/pops.mjs): each hand, the ends of what it holds, the head, the shoulders, the pelvis, the pelvis's and the
  // head's turning and the forearms' twist, against a person's accelerations for what the camper is doing and against
  // their own neighbouring steps
  const pops = popsOf({ rig, sample: sampleAt, attachments: att, actions: mine, fuel: ACT.fuel, ignition: ACT.ignition?.t ?? 0, roasting: ACT.roasting, lengthOf: lengthsOf(camp, ACT), roastFork, t0: T0, t1: T1 });
  // (tremor: each part's 3-15 Hz back and forth at rest and in slow work, tools/people/tremor.mjs)
  const tremor = tremorOf({ rig, sample: sampleAt, attachments: att, actions: mine, roasting: ACT.roasting, lengthOf: lengthsOf(camp, ACT), roastFork, t0: T0, t1: T1 });
  const gaitCmp = compareGait(gaitStrides), gaitLoad = gaitLoaded.length ? compareGait(gaitLoaded) : null;
  if (process.env.DEBUG_PEN) for (const w of pen.worst.slice(0, 12)) console.log('  pen', JSON.stringify(w));
  if (process.env.DEBUG_PENKIND) for (const [k, c] of [...DBG.agg].sort((a, b) => b[1].n - a[1].n).slice(0, 40)) console.log('  kind', k.padEnd(46), String(c.n).padStart(5), c.max.toFixed(3), c.t.toFixed(2));
  const packed = packClip(clip);
  const header = {
    id, what: 'baked motion: each bone\'s quaternion (in its parent\'s frame, as three.js bones hold them) at its keys (i16 x 4 / 32767), the root bone\'s position (m) at its keys; frames at fps from t0', clip: packed.header,
    attachments: att.map(({ lastWorld, ...r }) => r).sort((a, b) => a.t0 - b.t0),
    // each blow on the fire: its time, the point blown at, and ten times a second [t, the mouth (m, world), the breath's
    // direction (unit, from the mouth to the point), how hard (0 drawing breath in, 1 blowing out: the breath goes out from
    // 0.35 of each blow, as the face blows)]
    blows,
    // the body's capsule radii (m; the page's seat contact uses the pelvis's and the thighs')
    capsules: Object.fromEntries(capsules.caps.map(c => [c.name, r6(c.r / 0.9)])),
    gives,
    // when each sit-down takes its chair's seat (s): the seat carries the body from then on
    seatsOn,
    checks: {
      frames, stanceWidthMin: r6(legMin), kneeGapMin: r6(kneeMin), crossedFrames: crossFrames, footSlideMax: r6(slide), contactSlideMax: r6(contactSlide), handErrorMax: r6(handErr), handErrorAt: handErrAt, handFrames: handErrN,
      // (the hands where they are meant to be: frames more than 5 cm off, the longest stretch of it)
      handMiss: { over5cm: handErr5, longest: missWorst }, limitExcessMax: r6(limitMax), playbackErrorMax: r6(clip.error.max), placeErrorMax: r6(placeErr),
      gait: { strides: gaitCmp.strides, ...Object.fromEntries(['hip', 'knee', 'ankle'].map(k => { const { curve, ...rest } = gaitCmp[k]; return [k, rest]; })) },
      // (the strides walked carrying something: wood in the arms, a bundle, a fork)
      gaitLoaded: gaitLoad && { strides: gaitLoad.strides, ...Object.fromEntries(['hip', 'knee', 'ankle'].map(k => { const { curve, ...rest } = gaitLoad[k]; return [k, rest]; })) },
      selfPenetration: { samples: pen.samples, limit: 0.005, fit: CAPSULE_FIT, allow: { trunkOnThighs: 0.03, armOnThighOrChest: ARM_SOFT_LIMIT }, overLimit: pen.overLimit, maxOver: pen.maxOver, worst: pen.worst.slice(0, 8), overLimitExact: penExact.overLimit, maxOverExact: penExact.maxOver, worstExact: penExact.worst.slice(0, 8) },
      selfPenetrationStrict: { allow: { trunkOnThighs: 0.03 }, overLimit: penStrict.overLimit, maxOver: penStrict.maxOver, worst: penStrict.worst.slice(0, 8) },
      balance: { frames: balanceFrames, outside: balanceOut, minMargin: r6(balanceMin) },
      // (pops: the frames over, the places they fall in (the first 40 of them), the worst; and what the mending did)
      pops: { fps: pops.fps, frames: pops.frames, over: pops.over, places: pops.places, maxRatio: pops.maxRatio, worst: pops.worst, byPart: pops.byPart, list: pops.list },
      // (tremor: the one-second windows at rest or in slow work, how many go back and forth by more than TREMOR_MM in
      // 3-15 Hz, the worst, and each part's worst and median)
      tremor: { windows: tremor.windows, over: tremor.over, maxMm: tremor.maxMm, worst: tremor.worst, byPart: tremor.byPart },
      repair: { ...repaired.stats, left: (repaired.stats.left ?? []).slice(0, 40), handMovedMax: r6(repaired.moved.reduce((a, b) => Math.max(a, b), 0)) },
      glideMax: r6(glideMax), tossHits, tossThrough: r6(tossThrough), tossWorst, tossCount: tossN, tossSpeedMax: +tossSpeedMax.toFixed(3), tosses,
      heat: HEAT ? Object.fromEntries(Object.entries(heatSeries).map(([k, v]) => { const e = exposure(v, { peak: 10, peakFor: 1, sustained: 3, window: 5 }); return [k, { peak: +e.peak.toFixed(2), peakAt: e.peakAt, longestOver10: +e.longestOverPeak.toFixed(2), longestAt: e.longestAt, sustained5sMax: +e.sustainedMax.toFixed(2), sustainedAt: e.sustainedAt, dose: +e.dose.toFixed(1), ok: e.ok }]; })) : null,
    },
  };
  // (a bake of part of the evening, for looking into something, goes to local/ and never over the page's data)
  const partial = (process.argv[3] != null || process.argv[4] != null) && process.env.PEOPLE_PARTIAL_TO_PAGE !== '1';
  const w = writePack(partial ? (process.env.PEOPLE_PARTIAL_DIR ?? join(ROOT, 'local/people-partial')) : join(DATA, 'people'), `anim-${id}`, header, packed.arrays.map(([n, a]) => [`clip.${n}`, a]));
  console.log(`${id}: ${frames} frames, ${clip.keys.reduce((s, k) => s + k.frames.length, 0)} keys, ${(w.bytes / 1e6).toFixed(2)} MB; checks ${JSON.stringify(header.checks)}`);
}
const r6 = v => Math.round(v * 1e6) / 1e6;
// a thing passed from one hand to the other eases into its new grip at this pace (m/s at the middle of the ease), over
// this long at least and at most (s)
const GRIP_PACE = 0.5, GRIP_EASE = [0.2, 1.0];
// the margin short of a pair's self-contact limit within which a mending may not bring the body (m)
const SELF_NEAR = 0.003;
// the points along a flight checked against what is in the fire (the performer checks the same ones as it chooses it)
const TOSS_SAMPLES = 12;
// an arm pressed on the body's own thigh or chest: soft against soft up to this (m)
const ARM_SOFT_LIMIT = 0.015;
// the precision of the capsules' fit to the clothed mesh (m): a capsule is fitted to the cloth's and the skin's vertices about
// its bone by a percentile, round where the cloth is not, so a contact within this of the 5 mm limit is within the fit
const CAPSULE_FIT = 0.002;
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const fwdOf = yaw => [Math.sin(yaw), 0, Math.cos(yaw)];
function itemPose(r) { const h = r.lastWorld?.hand; return h ? pmul(h, r.regrips?.[r.regrips.length - 1]?.offset ?? r.offset) : { pos: [0, 0, 0], rot: [0, 0, 0, 1] }; }
function lastAt(list, t) {
  let p = null;
  for (const a of list) { if (a.t0 > t) break; if (a.target?.at) p = Array.isArray(a.target.at) && a.target.at.length === 2 ? a.target.at : [a.target.at[0], a.target.at[2]]; if (a.kind === 'walk') p = a.target.path[a.target.path.length - 1]; }
  return p;
}

// the fire's heat round the ring (web/public/data/fire/heat.bin, the fire bake's): radiation on a body facing the fire
// plus what the hot gas gives a hand held in it (h = 25 W/m^2 K), kW/m^2; beyond the grid it falls off as a radiant
// source's would
const HEAT = (() => {
  const F = (() => { try { return JSON.parse(readFileSync(join(DATA, 'fire/fire.json'), 'utf8')).heat; } catch { return null; } })();
  if (!F) return null;
  const raw = readFileSync(join(DATA, 'fire', F.file)), n = F.nx * F.ny * F.nz, frames = Math.floor(raw.length / (2 * n)), values = new Float32Array(frames * n);
  for (let i = 0; i < frames * n; i++) { const rad = (raw[i * 2] / 255) ** 2 * 100, gas = 280 + raw[i * 2 + 1] / 255 * 1000; values[i] = rad + Math.max(0, gas - 310) * 0.025; }
  // (past the grid: blended by 1.2 m into a point source of the fire's own heat release, 35% of it radiated)
  const S = JSON.parse(readFileSync(join(DATA, 'fire/fire.json'), 'utf8')).series, hrr = t => { const i = Math.max(0, Math.min(S.hrr.length - 1, Math.round((t - (S.t?.[0] ?? 0)) / S.every))); return S.hrr[i] ?? 0; };
  return hazardGrid({ dims: [F.nx, F.ny, F.nz], min: F.min, max: F.max, every: F.every, values, order: 'xzy', centre: [0, 0.15, 0], ground: (x, z) => camp.groundAt(x, z),
    far: (p, t, d) => 0.35 * hrr(t) / (4 * Math.PI * d * d), farFrom: 0.6, farBy: 1.2 });
})();

// the fire's pieces over time (burnt, broken, fallen: the fire bake's), for checking the tosses
const FIRE_PIECES = (() => { try { return JSON.parse(readFileSync(join(DATA, 'fire/fire.json'), 'utf8')).pieces; } catch { return []; } })();
// what a piece rests on where it lands: the fire's pieces its landing pose touches (within a centimetre) as the fire has
// them at tPlace. Coming down onto them, the last of its flight meets them: within half its length and its thickness of
// where it lands, touching one of them is its landing, not a toss through the fire
const SUPPORTS = new Map();
function landingOnto(f, o, pos) {
  let set = SUPPORTS.get(f.id);
  if (!set) {
    set = new Set(); const sh = shapeOf(f.type, f.length, f.diameter, { pos: f.pose.pos, quat: f.pose.quat });
    for (const q of FIRE_PIECES) {
      if (q.id === f.id || q.root === f.id || !(q.born <= f.tPlace && f.tPlace < q.died)) continue;
      let ps = q.poses[0]; for (const pp of q.poses) if (pp.t <= f.tPlace) ps = pp;
      if (!apart(sh, shapeOf(q.type === 'tinder' ? 'tinder' : q.type, q.length, q.diameter, { pos: ps.pos, quat: ps.quat }), 0.01)) set.add(q.id);
    }
    SUPPORTS.set(f.id, set);
  }
  return set.has(o.id) && dist(pos, f.pose.pos) < f.length / 2 + f.diameter;
}

// late in the evening, the stretches of talk (seconds); the campers' heads, seated, for looking at each other
const TALK = [[1262, 1330], [1446, 1540], [1610, 1702], [1800, 1885], [1990, 2065], [2140, 2215]];
const HEADS = Object.fromEntries(['camperA', 'camperB'].map(who => {
  const s = ACT.actions.find(a => a.actor === who && a.kind === 'sit' && a.target?.seat);
  const at = s ? s.target.at : [0, 0, 0], f = s ? s.target.facing : [0, 1];
  return [who, [at[0] - f[0] * 0.05, at[1] + (who === 'camperA' ? 0.75 : 0.64), at[2] - f[f.length - 1] * 0.05]];
}));
// (and the way each faces, seated: [x, z])
const SEATED_FACING = Object.fromEntries(['camperA', 'camperB'].map(who => {
  const f = ACT.actions.find(a => a.actor === who && a.kind === 'sit' && a.target?.seat)?.target.facing ?? [0, 1];
  return [who, [f[0], f[f.length - 1]]];
}));
// a yawn (with a seated stretch): how wide (the face's yawn cue at its height: 0.8 opens the jaw to about 0.34 rad, the
// lips some 35 mm apart) and how far the head tips back at its height (the gaze this far over the horizon, rad; no less:
// the hands go up past the hat's brim and the cap's bill, and at 0.35 met the bill)
const YAWN = 0.8, YAWN_TIP = 0.52;
// eating, each bite (the food's end at the lips from 0.4 to 0.48 of the bite's cycle, daedala/character/motion's eat):
// the jaw opening as the food comes up to it (BITE_JAW rad), closing onto it and held open by its thickness (BITE_HOLD:
// a frank 23 mm across), then chewing; the trunk pitched BITE_LEAN forward to meet it
const BITE_JAW = 0.27, BITE_HOLD = 0.22, CHEW = 0.65, BITE_LEAN = 0.04;
// talking late by the fire, quietly: the face's talking cue (its syllables open the jaw to 0.16 rad at full voice; at this,
// about 0.1, the lips at most some 12 mm apart on an open vowel)
const TALK_VOICE = 0.65;

// seated at rest: the fire, now and then the other camper, the dog, and after dark the sky (a few seconds at each)
function idleLook(id, t) {
  const k = Math.floor(t / 11), h = Math.sin(k * 91.7 + (id === 'camperA' ? 1 : 2)) * 43758.5453, g = h - Math.floor(h);
  return g > 0.82 ? [0, 1.3, -1.6] : g > 0.7 && t > 950 ? [Math.sin(t * 0.01) * 3, 8, 6] : g > 0.6 ? [-1.2, 0.4, 1.3] : [0, 0.12, 0];
}
// a standing wait longer than this (s) looks round (waitLook); shorter ones look where they are told
const WAIT_LOOK = 12;
// where the other is at work at t: the piece being taken or set, else where the other is, low
function workOf(other, t) {
  const a = ACT.actions.find(x => x.actor === other && t >= x.t0 && t < x.t1); if (!a) return [0, 0.2, 0];
  const T = a.target ?? {}, at = T.at ? [T.at[0], 0.3, T.at[T.at.length - 1]] : null;
  if (a.kind === 'place' && T.pose?.pos) return T.pose.pos;
  if (a.kind === 'pick') { const id = T.pieces?.[0] ?? T.prop, p = [...camp.woodpile.pieces, ...camp.kindling.pieces].find(q => q.id === id) ?? (id === 'tinder' ? camp.kindling.tinder : null); if (p?.pos) return p.pos; }
  if (a.kind === 'walk' && T.path?.length) { const q = T.path[T.path.length - 1]; return [q[0], 0.4, q[1]]; }
  if (['strike', 'shield', 'blow', 'light'].includes(a.kind) || !at) return T.point ?? [0, 0.15, 0];
  return at;
}
// one waiting looks round: blocks of 2.5-6 s, each at the other's work (most), the other's face, the desert out to the
// left or the right (within a turn of the head and the shoulders from facing the fire), or the dog
function waitLook(id, t) {
  const other = id === 'camperA' ? 'camperB' : 'camperA', hs = x => { const v = Math.sin(x * 12.9898 + (id === 'camperA' ? 3.1 : 5.7)) * 43758.5453; return v - Math.floor(v); };
  let t0 = 0, k = 0; while (t0 + 2.5 + 3.5 * hs(k) <= t % 600) { t0 += 2.5 + 3.5 * hs(k); k++; }
  const r = hs(k + 0.5), view = [[-7, 1.6, 5], [7, 1.6, 6], [-8, 1.4, -1], [8, 1.5, 0]][Math.floor(hs(k + 0.25) * 4)];
  const oh = ACT.actions.find(x => x.actor === other && t >= x.t0 && t < x.t1);
  return r < 0.45 ? workOf(other, t) : r < 0.6 ? (oh?.target?.at ? [oh.target.at[0], 1.2, oh.target.at[oh.target.at.length - 1]] : [0, 1.2, 0]) : r < 0.9 ? view : [-1.2, 0.3, 1.3];
}

// the roasting forks' holds (roasthold.mjs), one per camper and fork, and how each fork was carried as its roasting
// began (in the body's frame: the pelvis and its facing), for the swing into the hold over ROAST_SWING s (the whole wait
// from sitting down to the roasting window: swung in a second, the tines swept 6-7 cm a frame)
// (the hand a little higher half way through the swing, ROAST_LIFT, the handle over the thigh; and EAT_LIFT on its way up
// to eat)
// (roasting with a long fork the hand turns its handle diagonally across the palm as the swing begins (daedala's
// ROAST_OBLIQUE): the hold is searched for the grip it turns to, kept per roasting in ROAST_GRIP)
const ROAST_HOLDS = new Map(), ROAST_FROM = new Map(), ROAST_GRIP = new Map(), ROAST_SWING = 2.0, ROAST_LIFT = 0.04, EAT_LIFT = 0.1;
// (eating: the fork up from the roasting hold over the first EAT_UP of the meal (a smooth step: its tines no faster than
// 2 cm a frame), the trunk leaning in EAT_LEAN (pitch, flex: rad) for the food to be taken off the tines, what the
// roasting's reach left bent easing back at EAT_EASE rad/s meanwhile)
const EAT_UP = 0.13, EAT_LEAN = [0.14, 0.12], EAT_EASE = 0.12;
// (eating, the fork's roll about its shaft held up, per camper and meal; the search for it, per camper)
const EAT_ROLL = new Map(), WRIST_ROLL = new Map();
const bodyLocal = (P, st) => { const iq = yawQ(-st.yaw); return { pos: qrot(iq, sub(P.pos, st.pelvis)), rot: qmul(iq, P.rot) }; };
const bodyWorld = (P, st) => { const q = yawQ(st.yaw); return { pos: add(st.pelvis, qrot(q, P.pos)), rot: qmul(q, P.rot) }; };
// (between two poses of a held fork turned about where the hand holds it, `at` along it from its middle: the hand going
// from the one place to the other, `lift` (m) higher half way, the fork turning in it; blended by its middle, its handle
// swept through the thigh under the hand)
const aboutGrip = (A, B, w, at, lift = 0) => {
  const g = add(lerp(add(A.pos, qrot(A.rot, [0, at, 0])), add(B.pos, qrot(B.rot, [0, at, 0])), w), [0, lift * Math.sin(Math.PI * w), 0]), rot = qslerp(A.rot, B.rot, w);
  return { pos: sub(g, qrot(rot, [0, at, 0])), rot };
};

// roasting, the trunk sat back from the heat, the arm out at the fork's length; now and then leaning further back a while,
// as the face and the hand feel it (into the lean and out of it over a second each, from its own start and to its own end:
// eased from fixed times within a window that started later, it came on in a frame, and the trunk jumped back, the hand
// with it)
function roastLean(a, t, id) {
  const k = Math.floor((t - a.t0) / 37), ph = (t - a.t0) - k * 37, h = Math.sin(k * 12.9898 + (id === 'camperA' ? 1 : 2)) * 43758.5453;
  const b0 = 20 + 8 * (h - Math.floor(h)), b1 = 29 + 6 * (h - Math.floor(h)), e = smooth(Math.min(ph - b0, b1 - ph));
  // (and the weight shifting a little as the minutes go, forward and back, slowly: never held still for three minutes)
  const sd = id === 'camperA' ? 1 : 2, sway = ROAST_SWAY * (0.6 * Math.sin(2 * Math.PI * t / 13 + sd) + 0.4 * Math.sin(2 * Math.PI * t / 23 + 2 * sd));
  return { pitch: -0.1 - 0.12 * e + sway, flex: -0.03 * e + 0.5 * sway };
}
// (the roasting trunk's slow shift of weight, rad)
const ROAST_SWAY = 0.035;
// (a blow's mouth and direction written this many times a second)
const BLOW_RATE = 10;

// what the head looks at, the jaw, the fork, the hand-over point: per action
function extraFor(t, a, rig, perf, { meetFor, id, seg, capsules }) {
  const T = a.target ?? {}, u = clamp((t - a.t0) / Math.max(1e-3, a.t1 - a.t0), 0, 1);
  // (before the match the builder may get his face down near the teepee; over a fire, no lower than 0.42 m)
  const ex = { lookW: 1, jaw: 0.02, headFloor: t < (ACT.ignition?.t ?? 0) ? 0.3 : 0.42 };
  // the face's cues (daedala/character/face): a squint near the burning fire, a resting half-smile late in the evening
  const base = seg?.start?.base ?? [9, 0, 9], near = Math.hypot(base[0], base[2]);
  const burning = t > (ACT.ignition?.t ?? 1e9) + 40;
  ex.face = { squint: burning ? Math.max(0, Math.min(0.3, (1.5 - near) / 1.5)) : 0, mood: t > 1150 ? 0.25 : 0.1 };
  const fire = [0, 0.12, 0];
  switch (a.kind) {
    case 'walk': {
      // where they are going: the ground a couple of metres ahead along the path (the eyes there, the head following),
      // the path's end as it comes near
      const P = seg?.plan, end = T.path[T.path.length - 1];
      if (P?.sAt) {
        // (three metres on, past the end along the last stretch's direction: the eyes about 20 degrees down)
        const s = P.sAt(t), ahead = 3, q0 = P.at(Math.min(P.L, s + ahead)), over = Math.max(0, s + ahead - P.L);
        const q = [q0.p[0] + q0.dir[0] * over, 0, q0.p[2] + q0.dir[2] * over];
        // (carrying wood in front, the eyes over it rather than down past it: the head bowed to the path brought a hat's
        // brim down onto the arms holding it)
        ex.look = [q[0], camp.groundAt(q[0], q[2]) + (T.carry?.length ? 1.0 : 0.55), q[2]];
      } else ex.look = [end[0], 0.6, end[1]];
      ex.lookW = 0.8;
      // (setting off with wood held in front, often turning about to do it: the head stays more with the body for the first
      // second, or a hat's brim swings round into the arms holding it)
      if (T.carry?.length && t - a.t0 < 1.2) ex.lookW = 0.15;
      break;
    }
    case 'turn': {
      // turning: the eyes and the head lead toward the new facing; turning to back into a chair, toward where the sitting
      // down will look, over the fire (looking 2.5 m along the turn's facing, the head's gaze swung from behind to the fire
      // in front as the sitting down began, and on its straight way between them it looked down at the feet)
      const nx = seg?.next?.a;
      if (nx?.kind === 'sit' && nx.target?.at) { ex.look = [fire[0], 0.9, fire[2]]; ex.lookW = 0.3; break; }
      const b = seg?.start?.base ?? [0, 0, 0], f = T.facing;
      ex.look = [b[0] + f[0] * 2.5, b[1] + 0.9, b[2] + f[f.length - 1] * 2.5]; ex.lookW = 0.85; break;
    }
    case 'pick': { const o = perf.objPose(T.pieces?.[0] ?? T.prop); ex.look = o ? o.pos : fire; break; }
    case 'place': ex.look = T.pose.pos; break;
    case 'give': case 'take': ex.meet = meetFor(a); ex.look = T.to === 'dog' ? ex.meet : u < 0.7 ? ex.meet : add(ex.meet, [0, 0.9, 0]); break;
    case 'strike': ex.look = seg?.start?.base ? [seg.start.base[0] + Math.sin(seg.start.yaw) * 0.35, seg.start.base[1] + 0.55, seg.start.base[2] + Math.cos(seg.start.yaw) * 0.35] : undefined; ex.lookW = 0.9; break;
    case 'shield': ex.look = T.point; ex.squint = 0.4; break;
    case 'blow': {
      ex.look = T.point; ex.squint = 0.6; ex.face = { ...ex.face, blow: u > 0.35 ? 1 : 0, squint: 0.6 };
      // a slow breath in through the nose, then out gently through pursed lips
      const ph = u;
      ex.jaw = ph > 0.35 ? 0.07 : 0.02; ex.breathPeriod = 2.6;
      break;
    }
    case 'stretch': {
      // a yawn with the stretch: the jaw opening slowly with the breath drawn in (about two seconds), held a moment at its
      // widest while the arms are up, closing quicker with the breath out; the eyes narrowed, the head tipped back a
      // little, its gaze a little over the horizon ahead (thrown back to the sky with the jaw at its widest, the face
      // gaped upward)
      const k = smoother(clamp((u - 0.1) / 0.35, 0, 1)) * (1 - smoother(clamp((u - 0.58) / 0.2, 0, 1)));
      // (the head with the arms: tipped back as they go up past the hat's brim, level again as they come down past it)
      const kh = smoother(clamp(u / 0.2, 0, 1)) * (1 - smoother(clamp((u - 0.65) / 0.3, 0, 1)));
      // (from where the seated one was looking as it began, to where it looks on once it is done)
      const h = HEADS[id], f = SEATED_FACING[id], up = [h[0] + f[0] * 3, h[1] + 3 * Math.tan(YAWN_TIP), h[2] + f[1] * 3];
      ex.look = lerp(idleLook(id, u < 0.5 ? a.t0 : a.t1), up, kh); ex.lookW = 0.85; ex.squint = 0.8 * k;
      ex.face = { ...ex.face, yawn: YAWN * k, squint: 0.8 * k };
      break;
    }
    case 'sit': case 'wait': {
      // (seated, the feet drawn back while the other camper passes in front: the sit's makeWay windows, eased over 0.5 s)
      for (const [w0, w1] of T.makeWay ?? []) ex.makeWay = Math.max(ex.makeWay ?? 0, clamp(Math.min((t - w0) / 0.5, (w1 - t) / 0.5), 0, 1));
      // (sitting down into a chair, the eyes level over the fire ahead, the head kept still: a glance aside or down while the
      // arms reached back for the armrests brought a cap's bill onto the upper arm; and while the body turns round with
      // the step back, the head stays more with it, turning to the fire as the body does (leading it round, the brim
      // came over the shoulder onto the upper arm))
      if (a.kind === 'sit' && T.at) { ex.look = [fire[0], 0.9, fire[2]]; ex.lookW = u < 0.55 ? 0.3 + 0.2 * clamp((u - 0.35) / 0.2, 0, 1) : 0.5; break; }
      // (standing a long while waiting (B behind A until he wants the matches): now A's hands at his work, now his face,
      // now out at the desert to either side, now the dog, a few seconds at each, as one waiting looks round)
      if (a.kind === 'wait' && !T.idle && !T.watch && a.t1 - a.t0 > WAIT_LOOK && (seg?.start?.kind ?? 'stand') === 'stand') { ex.look = waitLook(id, t); ex.lookW = 0.8; break; }
      // late in the evening, the two talk now and then: the listener looks at the one speaking, who looks back or into
      // the fire, the jaw moving with the words
      const talk = T.idle && TALK.find(([a0, a1]) => t >= a0 && t < a1);
      if (talk) {
        const blk = Math.floor(t / 4.7), hsh = x => { const v = Math.sin(x * 12.9898 + 4.1) * 43758.5453; return v - Math.floor(v); };
        const speaker = hsh(blk) < 0.5 ? 'camperA' : 'camperB', otherHead = HEADS[id === 'camperA' ? 'camperB' : 'camperA'];
        if (speaker === id) {
          ex.look = hsh(blk + 0.37) < 0.6 ? otherHead : fire;
          // (the jaw and the lips with the words: daedala/character/face's syllables, at a quiet fireside voice)
          ex.face = { ...ex.face, talking: t - blk * 4.7 < 4.0 ? TALK_VOICE : 0, mood: 0.35 };
        } else { ex.look = otherHead; ex.face = { ...ex.face, listening: 1, mood: 0.3 }; }
        ex.lookW = 0.9;
        break;
      }
      // the fire, now and then the other camper, the dog, and after dark the sky
      ex.look = idleLook(id, t);
      ex.lookW = 0.85;
      break;
    }
    case 'rotate-stick': case 'eat': {
      // the fork: roasting, its tip on the path the fire layer browns the hot dog along, held along the fist's grip line with
      // the hand by the camper's right knee, turned in the hand for the wrist (the page turns it in the fingers by the path's
      // spin); eating, swung up in front so the left hand can pull the hot dog off, then laid down to rest on the ground
      // ahead
      if (T.stir) {
        // stirring the coals: the tip down into the bed on this side, a few slow turns through it, and out again
        const L = objects[T.prop].length, c = [T.at[0], camp.groundAt(T.at[0], T.at[1]) + 0.04, T.at[1]];
        const into = smoother(clamp(u / 0.15, 0, 1)) * (1 - smoother(clamp((u - 0.85) / 0.15, 0, 1)));
        const ph = (t - a.t0) * 2 * Math.PI / 3.2;
        const tip = [c[0] + Math.cos(ph) * 0.06 * into, c[1] + (1 - into) * 0.3, c[2] + Math.sin(ph) * 0.06 * into];
        ex.forkPose = frame => {
          const f = [Math.sin(frame.state.yaw), 0, Math.cos(frame.state.yaw)];
          const hand = add(frame.shoulder.R, add(scale(f, 0.3), [0, -0.25, 0])), d = normalize(sub(tip, hand));
          // (turned about its own shaft as the hand holds it now: of the fork's turns about its length, the one that leaves
          // the hand nearest how it was a frame ago. Turned by a fixed up, the fork asked the hand round past what the
          // forearm twists, and the hand and the fork turned over in a frame)
          const base = qframe(d, [0, 1, 0]), hd = perf.holds.get(T.prop), was = hd && frame.handNow?.[hd.hand];
          if (!was) return { pos: sub(tip, scale(d, L / 2)), rot: base };
          const handFor = phi => qmul(qmul(qaxis(d, phi), base), qconj(hd.offset.rot));
          let best = null;
          for (let k = 0; k < 72; k++) { const phi = k * Math.PI / 36, e = qangle(handFor(phi), was.rot); if (!best || e < best.e) best = { phi, e }; }
          for (const st of [Math.PI / 72, Math.PI / 144, Math.PI / 288]) for (const sg of [-1, 1]) { const phi = best.phi + sg * st, e = qangle(handFor(phi), was.rot); if (e < best.e) best = { phi, e }; }
          return { pos: sub(tip, scale(d, L / 2)), rot: qmul(qaxis(d, best.phi), base) };
        };
        ex.look = tip; ex.headFloor = 0.5;
        break;
      }
      const r = ACT.roasting.find(x => x.fork === T.prop), L = objects[T.prop].length;
      // (the tip's path between its samples, as the page and the fire read it)
      const tipAt = tt => { const P = r.tipPath, v = clamp((tt - P[0][0]) / r.dt, 0, P.length - 1), i = Math.min(P.length - 2, Math.floor(v)), k = v - i; return P[i].map((x, j) => x + (P[i + 1][j] - x) * k); };
      // (held as a person holds a long fork: roasthold.mjs; the hold for this fork kept from the roasting into the eating)
      const holdKey = `${id}:${T.prop}`, hold = ROAST_HOLDS.get(holdKey) ?? ROAST_HOLDS.set(holdKey, roastHold({ rig, caps: capsules, L, side: perf.holds.get(T.prop)?.hand ?? 'R', seed: id === 'camperA' ? 1 : 2 })).get(holdKey);
      const gripKey = `${holdKey}:${a.t0}`;
      const gripOf = hd => {
        if (a.kind !== 'rotate-stick' || !(L > ROAST_LONG && ROAST_OBLIQUE > 0)) return hd.offset;
        if (!ROAST_GRIP.has(gripKey)) ROAST_GRIP.set(gripKey, turnInPalm(rig, hd.hand, hd.offset, ROAST_OBLIQUE));
        return ROAST_GRIP.get(gripKey);
      };
      const held = (frame, p) => { const hd = perf.holds.get(T.prop); if (!hd) return along(frame, [p[1], p[2], p[3]], p[4]); const now = perf.objNow?.(T.prop); return hold(frame, [p[1], p[2], p[3]], gripOf(hd), frame.t ?? t, now ? pmul(now, pinv(hd.offset)) : null); };
      const along = (frame, tip, spin) => {
        const f = [Math.sin(frame.state.yaw), 0, Math.cos(frame.state.yaw)], rt = [-Math.cos(frame.state.yaw), 0, Math.sin(frame.state.yaw)];
        // (the fork held along the line from the right shoulder to its tip, dropped a touch toward the knee (the forearm off
        // the thigh): at arm's length, the hand as near the shoulder as the fork's length allows)
        const knee = add(frame.state.pelvis, add(scale(f, 0.42), add(scale(rt, 0.12), [0, 0.12, 0])));
        const toward = normalize(add(scale(normalize(sub(frame.shoulder.R, tip)), 0.9), scale(normalize(sub(knee, tip)), 0.1)));
        const d = scale(toward, -1);
        const rot = qmul(qframe(d, [0, 1, 0]), qaxis([0, 1, 0], spin));
        return { pos: sub(tip, scale(d, L / 2)), rot };
      };
      if (a.kind === 'rotate-stick') {
        ex.trunk = roastLean(a, t, id);
        // (swung from how it was carried into the hold over ROAST_SWING s, the hand and the fork together)
        const sw = smooth((t - a.t0) / ROAST_SWING), fromKey = `${holdKey}:${a.t0}`;
        // (turned about its shaft by the wrist with each of the spin's turns, its share of the turn: the page turns it in the
        // fingers by the rest, roastfork.js)
        const roll = wristRollAt(r, t);
        ex.forkPose = frame => {
          const p = tipAt(t), H0 = held(frame, p), H = roll ? { pos: H0.pos, rot: qmul(H0.rot, qaxis([0, 1, 0], roll)) } : H0;
          if (sw >= 1) return H;
          if (!ROAST_FROM.has(fromKey)) { const fk = perf.objNow?.(T.prop); if (!fk) return H; ROAST_FROM.set(fromKey, bodyLocal(fk, frame.state)); }
          return aboutGrip(bodyWorld(ROAST_FROM.get(fromKey), frame.state), H, sw, frame.gripAlong?.(T.prop) ?? -(L / 2 - 0.09), ROAST_LIFT);
        };
        ex.look = (() => { const p = tipAt(t); return [p[1], p[2], p[3]]; })();
      } else {
        const p = tipAt(r.tEnd);
        // (raised from the roasting hold up and to the left across the body, its tines up by the other shoulder, where the
        // other hand reaches them with a little lean (a 0.95 m fork held upright puts its tip over the head; held out
        // forward, its tines were past the other hand's reach without the trunk reaching for them); the food taken off it,
        // the performer carries it from there)
        // (the hand at g: the fork placed by where along it the hand holds it now (at its handle, or slid up the shaft))
        // (turned about its shaft as the wrist takes it best (wristRoll), found once and kept: turned only by the least turn
        // from the roasting hold, the hand was asked for more than its wrist gives, and the fork's tines flicked back and
        // forth by 3-20 cm a frame)
        const turned = (frame, dir, at, which) => {
          const f = [Math.sin(frame.state.yaw), 0, Math.cos(frame.state.yaw)], rt = [-Math.cos(frame.state.yaw), 0, Math.sin(frame.state.yaw)];
          const g = add(frame.state.pelvis, add(scale(f, at[0]), add(scale(rt, at[1]), [0, at[2], 0]))), d1 = normalize(dir);
          const poseAt = roll => ({ pos: add(g, scale(d1, -(frame.gripAlong?.(T.prop) ?? -(L / 2 - 0.09)))), rot: qmul(qframe(d1, [0, 1, 0]), qaxis([0, 1, 0], roll)) });
          const key = `${eatKey}:${which}`, hd = perf.holds.get(T.prop);
          if (!EAT_ROLL.has(key) && hd) { const search = WRIST_ROLL.get(id) ?? WRIST_ROLL.set(id, wristRoll({ rig, side: hd.hand })).get(id); EAT_ROLL.set(key, search(frame, poseAt, hd.offset)); }
          return poseAt(EAT_ROLL.get(key) ?? 0);
        };
        const up = frame => { const f = [Math.sin(frame.state.yaw), 0, Math.cos(frame.state.yaw)], rt = [-Math.cos(frame.state.yaw), 0, Math.sin(frame.state.yaw)];
          return turned(frame, add(scale(f, 0.3), add(scale(rt, -0.6), [0, 0.7, 0])), [0.26, 0.12, 0.3], 'up'); };
        // (from the hand as it was when the eating began, in the body's frame)
        const eatKey = `${holdKey}:${a.t0}`;
        const roastHand = (frame, hd) => { if (!ROAST_FROM.has(eatKey)) { const fk = perf.objNow?.(T.prop); if (!fk) return null; ROAST_FROM.set(eatKey, bodyLocal(pmul(fk, pinv(hd.offset)), frame.state)); } return bodyWorld(ROAST_FROM.get(eatKey), frame.state); };
        // (lifted on its way up from the roasting hold, the handle over the chair's arm as the hand slides up the shaft: the
        // hand going from where it was to where it holds the fork up, over EAT_UP of the meal, EAT_LIFT higher half way, the fork with it as the hand
        // holds it (blended as two poses of the fork instead, the hand was asked for turns past its wrist on the way, and the
        // tines flicked with every shift of the trunk); the food taken off it, the performer carries it on from there as a
        // long thing is carried)
        // (the trunk: sat back as the roasting left it, coming up out of that while the fork comes up (dropped at once, the
        // shoulders jumped 5 cm and the hand on the fork with them); leaning in to the fork's tip while the other hand takes
        // the food off it, and back by the time the first bite comes up (the performer holds both hands where the body has
        // them while eating: reaching for them
        // with the trunk, it bent and straightened by steps, several centimetres a frame); what the roasting's reach left
        // bent eases back slowly, EAT_EASE rad/s, while the fork comes up)
        const roasting = ACT.actions.find(x => x.actor === id && x.kind === 'rotate-stick' && x.target?.prop === T.prop && Math.abs(x.t1 - a.t0) < 1e-6);
        const L0 = roasting ? roastLean(roasting, roasting.t1, id) : { pitch: 0, flex: 0 }, k0 = 1 - smooth(u / EAT_UP);
        const lean = smoother(clamp((u - 0.07) / 0.08, 0, 1)) * (1 - smoother(clamp((u - 0.175) / 0.045, 0, 1)));
        ex.trunk = { pitch: L0.pitch * k0 + EAT_LEAN[0] * lean, flex: L0.flex * k0 + EAT_LEAN[1] * lean };
        if (u < EAT_UP) ex.easeBack = EAT_EASE;
        ex.forkPose = frame => {
          const U = up(frame), hd = perf.holds.get(T.prop), H0 = u < EAT_UP && hd ? roastHand(frame, hd) : null;
          if (!H0) return U;
          const w = smooth(u / EAT_UP), H1 = pmul(U, pinv(hd.offset));
          return pmul({ pos: add(lerp(H0.pos, H1.pos, w), [0, EAT_LIFT * Math.sin(Math.PI * w), 0]), rot: qslerp(H0.rot, H1.rot, w) }, hd.offset);
        };
        ex.foodPose = frame => pmul(ex.forkPose(frame), { pos: [0, L / 2 - 0.07, 0], rot: [0, 0, 0, 1] });
        // each bite (the bite's cycle as the performer's: the food's end at the lips from 0.4 to 0.48 of it, the mouth where
        // the performer has it, between the lips' bones): the jaw opening as the food comes up (0.8 s), closing onto it
        // (0.3 s) and holding it, open by its thickness, while it is at the lips, then shut as the hand draws it away and
        // chewing, the lips nearly closed, until the next comes up (held open for the whole of the hand's stay and its way back
        // down, snapped open and shut, it gaped; shut while the food was still at the lips, the lips closed through it)
        const k = Math.min(3, Math.floor((u - 0.22) / 0.19)), v = ((u - 0.22) - k * 0.19) / 0.19;
        const open = smoother(clamp((v - 0.3) / 0.1, 0, 1)), onIt = smoother(clamp((v - 0.42) / 0.04, 0, 1)), off = smoother(clamp((v - 0.48) / 0.05, 0, 1));
        const jawB = (BITE_JAW * open * (1 - onIt) + BITE_HOLD * onIt) * (1 - off);
        // (chewing from just after a bite (0.5-0.58 of its cycle) until the next comes up (out by 0.3 of the next cycle))
        const chew = u <= 0.22 ? 0 : v < 0.3 ? (k > 0 ? smoother(clamp((0.3 - v) / 0.05, 0, 1)) : 0) : smoother(clamp((v - 0.5) / 0.08, 0, 1));
        ex.face = { ...ex.face, chew: CHEW * chew, jaw: u > 0.22 ? jawB : 0 };
        // (the head forward a little to meet each bite, BITE_LEAN of the trunk's pitch, as the food comes up and while it is at
        // the lips)
        if (u > 0.22) { const m_ = smoother(clamp((v - 0.22) / 0.18, 0, 1)) * (1 - smoother(clamp((v - 0.48) / 0.2, 0, 1))); ex.trunk = { pitch: (ex.trunk?.pitch ?? 0) + BITE_LEAN * m_, flex: ex.trunk?.flex ?? 0 }; }
        // (the fork's tines while the food is taken off them, then the fire: turned to the fire before the first bite comes
        // up, so the mouth the food goes to holds still)
        ex.look = u < 0.2 ? [p[1], p[2] + 0.5, p[3]] : [0, 0.25, 0];
      }
      break;
    }
    case 'skewer': {
      // (the frank in its tray, then the fork's tines as it goes on)
      const fo = objects[T.food]?.pose?.pos, fk_ = perf.objNow?.(T.prop), tip = fk_ ? add(fk_.pos, qrot(fk_.rot, [0, objects[T.prop].length / 2 - 0.05, 0])) : null;
      ex.look = u < 0.38 && fo ? fo : tip ?? fo; ex.lookW = 0.9; ex.headFloor = 0.5; break;
    }
    case 'look-at': ex.look = T.at; break;
    default: ex.look = fire; ex.lookW = 0.6;
  }
  return ex;
}

// (both campers: each in its own process, side by side; one named: here)
if (only.length > 1) {
  const { spawn } = await import('node:child_process');
  const runs = only.map(id => new Promise((done, fail) => {
    const c = spawn(process.execPath, ['--import', './tools/register.mjs', 'tools/people/bake-motion.mjs', id], { cwd: ROOT, stdio: 'inherit', env: process.env });
    c.on('exit', code => (code === 0 ? done() : fail(new Error(`bake-motion ${id} exited with ${code}`))));
  }));
  await Promise.all(runs);
  // (the two against each other and against the piles, once both are baked)
  await new Promise((done, fail) => spawn(process.execPath, ['--import', './tools/register.mjs', 'tools/people/check-contact.mjs'], { cwd: ROOT, stdio: 'inherit', env: process.env }).on('exit', code => (code === 0 ? done() : fail(new Error(`check-contact exited with ${code}`)))));
} else for (const id of only) bake(id);
