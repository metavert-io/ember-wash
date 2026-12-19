// This dog's evening (plain JavaScript, for the page and the checks alike): the dog's actions in actions.json (sit
// eagerly, beg while the hot dogs cook, take the treat camperA holds out, sit content, lie down by the fire and doze)
// as activities for Daedala's character/quadruped (through character/dog's createDogMotion), on the camp's ground.
//   const M = createEvening(rig, { actions, camp, gives, seed })
//   M.plan, M.activities, M.Q (the motion), M.at(t, { attention, events, rate }) -> the pose and its parts
//     (character/quadruped; rate: the story's rate as the page plays it, its habits kept to the viewer's time)
//   M.attentionFor(t, point(id, part, t)) -> what it may look at at time t ([{ point, weight }]): eager, each camper by
//     what the camper is doing (a working hand, else the head; one at work more than one waiting) and the fire; begging,
//     the roasting forks' tips while there is food and the eaters; content, the fire and the campers
//   M.eventsNear(t, point(id, part, t), rate) -> what it has heard or seen move in the last seconds ([{ t, point, strength }];
//     a camper's point a function of the time, so its head follows the one who got up): the match, the fire lit, a log or
//     a split set on the fire, a camper getting up or setting off. Not every sound turns its head: one soon after another
//     it turned to does not (a turn takes a moment to finish), nor one from where it heard the same a few seconds before
//     (it has got used to the kindling going on, piece after piece), unless it is louder
//   point(id, part, t): where a camper's part is at a time (web/src/dog/campers.js); the dog looks back over the last
//     moments, so it asks for times a little before the frame's
import { createDogMotion } from 'daedala/character/dog';

// what turns its head: not a sound within `refractory` s of the last it turned to, nor one from the same place within
// `habituate` s, unless louder; `recent`: how far back eventsNear reaches (s)
export const HEARD = { refractory: 1.5, habituate: 10, recent: 5 };

export function dogActivities(actions, camp, gives = []) {
  const dog = (actions?.actions ?? []).filter(a => a.actor === 'dog').sort((a, b) => a.t0 - b.t0), out = [];
  const spot = camp.dogSpot, f2 = v => [v[0], v[2]];
  for (const a of dog) {
    const mood = a.target?.mood ?? 'content';
    // (before the campers set to work it sits settled at its place, and is eager from its first action on)
    if (!out.length) { out.push({ t: a.t0 - 1, kind: 'sit', at: f2(a.target?.at ?? spot.pos), facing: f2(a.target?.facing ?? spot.facing), mood: 'content' }, { t: a.t0, kind: 'sit', mood }); continue; }
    if (a.kind === 'sit') out.push({ t: a.t0, kind: 'sit', mood });
    else if (a.kind === 'take-treat') {
      // to where the giver's hand holds the treat out (its baked `gives`), there as the hand arrives (30% into the give),
      // away once it has let go (72%), and back to its place
      const gv = gives.find(g => g.actor === a.target?.from && g.to === 'dog' && Math.abs(g.t0 - a.t0) < 1);
      if (!gv) continue;
      const g0 = gv.t0, gd = gv.t1 - gv.t0;
      out.push({ t: a.t0, kind: 'visit', to: gv.at, arrive: g0 + 0.3 * gd, leave: g0 + 0.72 * gd, back: true, gait: 'trot' });
    } else if (a.kind === 'lie') {
      out.push({ t: a.t0, kind: 'lie', at: f2(a.target.at), facing: f2(a.target.facing ?? spot.facing), mood: 'sleepy', circle: 1, circleDir: 1, doze: true });
    }
  }
  return out;
}

// how it looks about: a glance (a moment it may look at something else) every few seconds by mood, never within a second
// and a fifth of the last, and at a glance as likely as not to keep to what it watches
export const GLANCES = { glanceEvery: { eager: 4, begging: 3.5, content: 12, sleepy: 12 }, glanceMin: 1.2, glanceStay: 0.4 };
// what holds its eye in a camper: what the camper is doing (actions.json's kinds), and which part to watch (a working hand,
// else the head)
const BUSY = { pick: 3, place: 3, strike: 3, shield: 3, give: 3, take: 3, blow: 1.5, walk: 1.5, stand: 1, crouch: 1, kneel: 1, turn: 1, stretch: 1.2 };
const HANDS = new Set(['pick', 'place', 'strike', 'shield', 'give', 'take']);

export function createEvening(rig, { actions, camp, gives = [], seed = 11, start = -4000 }) {
  const Q = createDogMotion(rig, { habits: GLANCES });
  const activities = dogActivities(actions, camp, gives);
  const plan = Q.plan(activities, { ground: (x, z) => camp.groundAt(x, z), seed, start });
  const roast = actions?.roasting ?? [], fuel = actions?.fuel ?? [], acts = actions?.actions ?? [];
  // (a fork's tip along its path, straight between the path's samples)
  const tipAt = (r, t) => {
    const P = r.tipPath, x = Math.max(0, Math.min(P.length - 1, (t - r.tStart) / r.dt)), i = Math.min(P.length - 2, Math.floor(x)), u = x - i;
    if (P.length < 2) return [P[0][1], P[0][2], P[0][3]];
    return [1, 2, 3].map(k => P[i][k] + (P[i + 1][k] - P[i][k]) * u);
  };
  // (its mood as its motion has it)
  const moodAt = t => Q.segAt(plan, t).mood ?? 'content';
  // each camper's doing at a time: [{ t0, t1, kind, hand }] in order
  const doing = Object.fromEntries(['camperA', 'camperB'].map(id => [id, acts.filter(a => a.actor === id).sort((a, b) => a.t0 - b.t0)]));
  const doingAt = (id, t) => { const L = doing[id]; let lo = 0, hi = L.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (L[m].t0 <= t) { k = m; lo = m + 1; } else hi = m - 1; } const a = L[k]; return a && t < a.t1 ? a : null; };
  const lit = t => actions?.ignition && t >= actions.ignition.t;
  // what it hears: each piece set on the fire (a clatter, sparks), the match, a camper getting up or setting off; those
  // that would turn its head (see above)
  const heard = [
    ...fuel.map(f => ({ t: f.tPlace, at: 'fire', strength: f.type === 'log' || f.type === 'split' ? 1.4 : 0.6 })),
    ...(actions?.ignition ? [{ t: actions.ignition.t, at: 'fire', strength: 1.5 }] : []),
    ...acts.filter(a => a.actor !== 'dog' && (a.kind === 'walk' || a.kind === 'stand' || a.kind === 'stretch' || a.kind === 'strike')).map(a => ({ t: a.t0, at: a.actor, strength: a.kind === 'walk' ? 1.2 : 0.8 })),
  ].sort((a, b) => a.t - b.t);
  const sounds = [], lastFrom = {};
  for (const e of heard) {
    const last = sounds[sounds.length - 1], same = lastFrom[e.at];
    if (last && e.t - last.t < HEARD.refractory && e.strength < last.strength + 0.5) continue;
    if (same && e.t - same.t < HEARD.habituate && e.strength < same.strength + 0.5) continue;
    sounds.push(e); lastFrom[e.at] = e;
  }
  const fire = [0, 0.25, 0];
  return {
    Q, plan, activities, sounds,
    at: (t, o = {}) => Q.pose(plan, t, o),
    attentionFor(t, point) {
      const mood = moodAt(t), out = [];
      const p = (id, part, w) => { const v = point?.(id, part, t); if (v) out.push({ point: v, weight: w }); };
      if (mood === 'begging') {
        // the forks' tips while they roast, the eaters' hands and faces
        for (const r of roast) if (t >= r.tStart && t <= r.tEnd + 20) out.push({ point: tipAt(r, Math.min(t, r.tEnd)), weight: 3 });
        p('camperA', 'handL', 1); p('camperA', 'head', 1); p('camperB', 'head', 0.7);
      } else if (mood === 'eager') {
        // whoever is at work, the hand that works (else the head), as much as there is to see; the fire, more once lit
        for (const id of ['camperA', 'camperB']) { const a = doingAt(id, t), w = BUSY[a?.kind] ?? 0.4; p(id, a && HANDS.has(a.kind) ? `hand${a.target?.hand === 'L' ? 'L' : 'R'}` : 'head', w); }
        out.push({ point: fire, weight: lit(t) ? 1.5 : 0.5 });
      } else if (mood === 'content') { out.push({ point: fire, weight: lit(t) ? 2 : 0.6 }); p('camperA', 'head', 1); p('camperB', 'head', 1); }
      return out;
    },
    eventsNear(t, point, rate = 1) {
      const out = [];
      // (the last few seconds' sounds: enough for a turn heard before the dog's look reaches back over its last moments, a
      // rate's times longer in story time at a rate faster than life)
      const recent = Math.max(HEARD.recent, 0.75 * Math.max(1, rate) + 4);
      let lo = 0, hi = sounds.length; while (lo < hi) { const m = (lo + hi) >> 1; if (sounds[m].t < t - recent) lo = m + 1; else hi = m; }
      for (let i = lo; i < sounds.length && sounds[i].t <= t; i++) {
        const s = sounds[i];
        if (s.at === 'fire') out.push({ t: s.t, point: fire, strength: s.strength });
        else if (point?.(s.at, 'head', s.t)) out.push({ t: s.t, point: tt => point(s.at, 'head', tt), strength: s.strength });
      }
      return out;
    },
  };
}
