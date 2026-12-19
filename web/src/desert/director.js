// The director: the evening's events on a timeline bar (jump to any, previous and next, fast-forward), the guided tour
// (beat by beat: time-lapse between the beats, slow on the ones that matter, a camera move for each), and the captions that
// name what is simulated and which Daedala op or solver does it.
//
// The events' times come from the data, never typed in: the campers' timeline (actions.json: the fire lay's phases, the
// match, the hot dogs), the fire's gates (fire/gates.json: when the kindling caught, the deepest ember bed) and the story's
// clock (when the sky is dark enough for the Milky Way). Stand-in times are used only while a file is missing.
//   const dir = createDirector(ctx, { gates }) -> { events, beats, update(dt), play(), stop(), jump(i), next(), prev(),
//     setSpeed(x), mode ('explore' | 'tour'), rate (story seconds a real second now: the beat's in the tour, the clock's in
//     explore, 1 when nothing plays) }
// Keys: [ and ] the previous and next event, K play or pause, 1 2 3 4 the speeds 1x 4x 16x 60x.
import { makePath, playPath } from 'daedala/solvers/path';
import { sunAt } from '../shared/astro.js';

const D = Math.PI / 180;
// the local solar time when the sun stands at an altitude (degrees), searched between two hours
function hoursAtAlt(camp, alt, h0 = 17, h1 = 22) {
  const f = h => sunAt(camp.story.lat, camp.story.dayOfYear, h).alt / D - alt;
  let a = h0, b = h1;
  for (let i = 0; i < 50; i++) { const m = (a + b) / 2; if (f(a) * f(m) <= 0) b = m; else a = m; }
  return (a + b) / 2;
}

export function storyEvents(camp, actions, gates) {
  const E = Object.fromEntries((actions?.events ?? []).map(e => [e.name, e.t]));
  const ig = actions?.ignition?.t ?? null, M = gates?.markers ?? {};
  const phase = p => { const f = (actions?.fuel ?? []).filter(x => x.phase === p); return f.length ? Math.min(...f.map(x => x.tPlace)) : null; };
  const after = k => (ig != null && M[k] != null ? ig + M[k] : null);
  const pick = (...v) => v.find(x => Number.isFinite(x));
  const teepee0 = pick(phase('teepee'), E['tinder placed'], 20);
  const list = [
    { key: 'teepee', name: 'Building the teepee', t: pick(E['tinder placed'], teepee0, 14), why: 'tinder bundle, then a teepee of pencil-thick kindling' },
    { key: 'match', name: 'Match struck', t: pick(E['match struck'], ig != null ? ig - 3 : null, 59.5), why: 'struck and shielded from the breeze' },
    { key: 'catches', name: 'Kindling catches', t: pick(after('kindlingCaught'), ig != null ? ig + 15 : null, 77), why: 'the fire’s gate: the kindling burning on its own' },
    { key: 'sticks', name: 'Sticks on', t: pick(E['sticks on'], phase('finger'), 103), why: 'finger-thick sticks, then wrist-thick' },
    { key: 'splits', name: 'Splits on', t: pick(E['splits on'], phase('split'), 272), why: 'quarter splits leaned in once the sticks have caught' },
    { key: 'logs', name: 'Logs on', t: pick(E['logs on'], phase('log'), 438), why: 'logs crossed over the coals' },
    { key: 'blaze', name: 'Full blaze', t: pick(after('fullBlaze'), 540), why: 'the fire’s peak heat release' },
    { key: 'night', name: 'Night falls', t: camp.storyAt(hoursAtAlt(camp, -12)), why: 'the sun 12° down: nautical dusk' },
    { key: 'milkyway', name: 'The Milky Way', t: camp.storyAt(hoursAtAlt(camp, -16)), why: 'the sun 16° down: the core over the south range' },
    { key: 'hotdogs', name: 'Hot dogs', t: pick(E['hot dogs start'], actions?.roasting?.[0]?.tStart, 923), why: 'roasted over the coals, turned' },
    { key: 'treat', name: 'The dog’s treat', t: pick(E["the dog's treat"], 1153), why: '' },
    { key: 'stirred', name: 'The coals stirred', t: pick(E['the coals stirred']), why: 'a stick through the coals: they flare and breathe' },
    { key: 'late', name: 'Late embers', t: pick(after('embers'), Math.max(pick(after('deepestBed'), 0), camp.T_END - 160)), why: 'burned down to a deep ember bed, breathing' },
  ];
  return list.filter(e => Number.isFinite(e.t)).sort((a, b) => a.t - b.t);
}

// the tour's beats: story time from and to, the rate (story seconds a second), the camera's keys over the beat (u 0..1,
// eye, look) and the caption: what is simulated, and by what (exported for the checks that play the tour as it is seen)
export function makeBeats(camp, ev) {
  const T = k => ev.find(e => e.key === k)?.t;
  const B = (name, from, to, rate, keys, cap) => ({ name, from, to, rate, keys, cap });
  const sunset = camp.storyAt(hoursAtAlt(camp, -0.8));
  return [
    B('The land', -2500, -2200, 20, [[0, [-70, 24, -60], [120, 2, 500]], [0.5, [-40, 16, -36], [140, 4, 560]], [1, [-14, 9, -22], [60, 2, 300]]],
      ['The land', 'Ranges raised by uplift and cut by rivers over four million years (streampower); the bajada, the wash and the granite knolls gullied by rain (erode). Every plant is placed by water and competition (desertscatter) and grown (desertplant).']),
    B('The camp', -360, 0, 18, [[0, [-9, 3.2, 7], [0, 0.3, -1]], [0.5, [-6, 2.4, 4.6], [0.5, 0.4, -0.8]], [1, [-3.4, 1.7, 2.6], [0.3, 0.3, -0.4]]],
      ['The camp', 'A dome tent upwind, a ring of granite stones (stone op), the woodpile and the kindling sorted by size, piece by piece: the campers take from them.']),
    B('Building the teepee', 0, T('match') - 1.5, 4, [[0, [1.0, 0.95, 1.9], [0, 0.25, -0.4]], [1, [0.6, 0.75, 1.35], [0, 0.2, -0.3]]],
      ['The campers', 'Rigged and moved by Daedala’s character toolkit (reaching, grasping and placing by inverse kinematics); made from MakeHuman’s CC0 assets.']),
    B('The match', T('match') - 1.5, T('catches') - 6, 0.6, [[0, [0.42, 0.45, 1.0], [-0.05, 0.16, -0.25]], [1, [0.3, 0.38, 0.78], [-0.05, 0.14, -0.2]]],
      ['The match', 'Struck, shielded from the breeze, held to the tinder: the fire begins where the heat meets fuel and air.']),
    B('First flames', T('catches') - 6, T('sticks') + 10, 2, [[0, [0.5, 0.48, 1.05], [0, 0.2, -0.1]], [1, [0.95, 0.8, 1.7], [0, 0.3, -0.2]]],
      ['Fuel, oxygen, heat', 'The campfire solver: each piece heats, gives off gas that burns as flame where it meets air, chars and glows; the flames heat the next pieces.']),
    B('Building it up', T('sticks') + 10, Math.min(sunset, T('splits') - 4), 8, [[0, [2.6, 1.3, -2.6], [0, 0.35, 0]], [0.55, [3.2, 1.1, 0.2], [0, 0.4, 0]], [1, [4.2, 1.0, 1.3], [-60, 5, -10]]],
      ['Golden hour', 'The sun through the air (reddened by its long path), the sky from the Preetham model; saguaros, cholla and palo verde against it, their spines lit from behind.']),
    B('Splits on, the dusk', T('splits') - 4, T('logs') - 6, 8, [[0, [1.8, 1.2, -2.4], [0, 0.4, 0]], [0.45, [1.5, 1.3, -3.2], [0.2, 0.6, 0]], [1, [-3.0, 1.6, -3.8], [400, 12, 60]]],
      ['Dusk', 'The Earth’s shadow rising in the east with the pink belt of Venus over it (daedala/nodes/twilight); the smoke thick and white early, thinning as the fire gets hot.']),
    B('A log goes on', T('logs') - 6, T('logs') + 22, 1.4, [[0, [1.7, 0.95, 1.5], [0.2, 0.35, -0.3]], [1, [1.2, 0.72, 1.05], [0, 0.3, -0.2]]],
      ['Logs', 'Carried from the woodpile and laid crossed on the coals: they catch, char and glow; sparks pop.']),
    B('Night falls', T('logs') + 22, T('milkyway') - 60, 26, [[0, [-5.3, 1.2, -2.95], [0.5, 1.0, 1.6]], [0.55, [-2.6, 1.5, -5.6], [0, 1.0, 4]], [1, [0.6, 1.4, -6.2], [0, 1.6, 12]]],
      ['Night', 'From the tent’s door: the sky’s light falls a millionfold while the eye adapts to the fire.']),
    B('The Milky Way', T('milkyway') - 60, T('hotdogs') - 2, 7, [[0, [0.6, 1.4, -6.2], [0, 1.6, 12]], [1, [0.4, 1.35, -5.8], [0, 6.4, 20]]],
      ['The Milky Way', 'Every star of the Yale Bright Star Catalogue at its place for 32° N, its colour from B−V; the Milky Way’s glow and dust lanes over the south range (daedala/nodes/stars).']),
    B('Hot dogs', T('hotdogs') - 2, T('treat') - 18, 6, [[0, [1.3, 0.72, 1.35], [0, 0.5, -0.9]], [0.5, [0.4, 0.62, 1.25], [0, 0.45, -0.9]], [1, [-0.55, 0.62, 1.55], [0, 0.5, -1.0]]],
      ['Hot dogs', 'Each fork’s tip in the fire’s heat (the campfire solver’s heat at a point): the skins brown and the cores reach about 80 °C. The dog watches every move.']),
    B('The dog’s treat', T('treat') - 18, T('treat') + 10, 1.2, [[0, [-2.6, 0.8, 1.9], [-1.0, 0.35, 0.6]], [1, [-2.2, 0.7, 1.4], [-1.0, 0.35, 0.2]]],
      ['The dog', 'Its body grown from shapes on its bones, its gait from the gait solver; it trots over for a bite.']),
    ...(T('stirred') ? [B('The coals stirred', T('stirred') - 8, T('stirred') + 16, 1.2, [[0, [0.9, 0.7, 1.4], [0, 0.15, -0.3]], [1, [0.6, 0.55, 1.05], [0, 0.1, -0.25]]],
      ['Stirring the coals', 'A camper turns the coals with a stick; under it the bed glows at its own temperature, burning through its depth (the campfire solver).'])] : []),
    B('Late embers', Math.max(T('treat') + 20, T('late') - 30), Math.min(camp.T_END, T('late') + 100), 3.5, [[0, [0.35, 0.38, 0.72], [0, 0.05, -0.1]], [0.65, [0.5, 0.62, 1.35], [0, 0.15, -0.3]], [1, [1.3, 1.9, 7.2], [-3, 8, -14]]],
      ['Late', 'Burned down after its last fuel to under 15 kW: small flames over coals that glow and breathe in the breeze, a thin column of smoke; the stars.']),
  ].filter(b => Number.isFinite(b.from) && Number.isFinite(b.to) && b.to > b.from);
}

export function createDirector(ctx, { gates = null } = {}) {
  const { camp, clock, app, actions } = ctx;
  const { ui } = app;
  const events = storyEvents(camp, actions, gates);
  const beats = makeBeats(camp, events);
  for (const b of beats) {
    b.dur = (b.to - b.from) / b.rate;
    b.path = makePath({ keys: b.keys.map(([u, e, l]) => [u * b.dur, e, l]), clearance: null, spacing: 0.3, iterations: 20, passes: 4, hz: 30, gaze: 2.2 });
    b.play = playPath(b.path);
  }
  const st = { mode: 'explore', speed: 1, beat: -1, tb: 0, playing: true, captions: true, fade: 0 };
  const SPEEDS = [1, 4, 16, 60];

  // ---- the timeline bar
  const bar = document.createElement('div'); bar.id = 'timeline';
  const T0 = Math.min(-60, ...events.map(e => e.t)) , T1 = camp.T_END;
  const frac = t => Math.max(0, Math.min(1, (t - T0) / (T1 - T0)));
  bar.innerHTML = `<div class="tl-row"><button class="tl-b" data-a="prev" title="Previous event ( [ )">◀</button><button class="tl-b tl-play" data-a="play" title="Play or pause (K)">❚❚</button><button class="tl-b" data-a="next" title="Next event ( ] )">▶</button>
    <div class="tl-track"><div class="tl-fill"></div><div class="tl-head"></div></div>
    <div class="tl-speeds">${SPEEDS.map((s, i) => `<button class="tl-s${i === 0 ? ' on' : ''}" data-s="${s}" title="${s}× (${i + 1})">${s}×</button>`).join('')}</div></div>
    <div class="tl-label"></div>`;
  document.body.appendChild(bar);
  const track = bar.querySelector('.tl-track'), fill = bar.querySelector('.tl-fill'), head = bar.querySelector('.tl-head'), label = bar.querySelector('.tl-label'), playBtn = bar.querySelector('.tl-play');
  const ticks = events.map((e, i) => {
    const d = document.createElement('div'); d.className = 'tl-tick'; d.style.left = `${frac(e.t) * 100}%`; d.title = e.name;
    const s = document.createElement('span'); s.textContent = e.name; d.appendChild(s);
    d.onclick = ev => { ev.stopPropagation(); api.jump(i); };
    track.appendChild(d); return d;
  });
  track.onclick = ev => { const r = track.getBoundingClientRect(); api.seek(T0 + (ev.clientX - r.left) / r.width * (T1 - T0)); };
  bar.querySelector('[data-a=prev]').onclick = () => api.prev();
  bar.querySelector('[data-a=next]').onclick = () => api.next();
  playBtn.onclick = () => api.toggle();
  bar.querySelectorAll('[data-s]').forEach(b => { b.onclick = () => api.setSpeed(+b.dataset.s); });
  addEventListener('keydown', e => {
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target?.tagName)) return;
    if (e.key === '[') api.prev(); else if (e.key === ']') api.next(); else if (e.code === 'KeyK') api.toggle();
    else if (['Digit1', 'Digit2', 'Digit3', 'Digit4'].includes(e.code)) api.setSpeed(SPEEDS[+e.code.slice(5) - 1]);
  });
  const fader = document.createElement('div'); fader.id = 'fader'; document.body.appendChild(fader);

  const beatAt = t => { let k = beats.findIndex(b => t >= b.from && t < b.to); if (k < 0) k = beats.findIndex(b => b.from >= t); return k < 0 ? beats.length - 1 : k; };
  const showCaption = () => {
    if (!st.captions) { ui.caption(null); return; }
    const b = st.mode === 'tour' ? beats[st.beat] : beats[beatAt(clock.t)];
    if (b && (st.mode === 'tour' || (clock.t >= b.from - 30 && clock.t <= b.to + 30))) ui.caption(b.cap[0], b.cap[1]); else ui.caption(null);
  };
  const enterBeat = (k, tb = 0, cut = true) => {
    st.beat = k; st.tb = tb;
    if (cut) { st.fade = 1; fader.classList.add('on'); setTimeout(() => fader.classList.remove('on'), 60); }
    showCaption();
  };
  const api = {
    events, beats,
    get mode() { return st.mode; }, get speed() { return st.speed; }, get beat() { return beats[st.beat]?.name ?? null; },
    // (story seconds a real second now: what moves live with the story, a dog's habits, keep to the viewer's time by it)
    get rate() { if (st.mode === 'tour') return st.playing ? (beats[st.beat]?.rate ?? 1) * st.speed : 1; return clock.playing ? clock.rate : 1; },
    get captions() { return st.captions; }, set captions(v) { st.captions = !!v; showCaption(); },
    play(from = 0) { st.mode = 'tour'; app.fly.enabled = false; clock.playing = false; st.playing = true; document.body.classList.add('touring'); enterBeat(from, 0, true); },
    stop() { if (st.mode !== 'tour') return; st.mode = 'explore'; app.fly.enabled = true; clock.playing = st.playing; clock.rate = st.speed; document.body.classList.remove('touring'); showCaption(); },
    toggle() { st.playing = !st.playing; if (st.mode === 'explore') clock.playing = st.playing; playBtn.textContent = st.playing ? '❚❚' : '▶︎'; },
    setSpeed(s) { st.speed = s; if (st.mode === 'explore') { clock.rate = s; clock.playing = st.playing = true; playBtn.textContent = '❚❚'; } bar.querySelectorAll('[data-s]').forEach(b => b.classList.toggle('on', +b.dataset.s === s)); },
    // jump to an event: in the tour, to the beat that shows it (and its shot); otherwise the time alone
    jump(i) {
      const e = events[Math.max(0, Math.min(events.length - 1, i))]; if (!e) return;
      if (st.mode === 'tour') { const k = beatAt(e.t), b = beats[k]; enterBeat(k, Math.max(0, (e.t - b.from) / b.rate), true); clock.set(Math.max(b.from, e.t)); }
      else clock.set(e.t);
      ui.toast(`${e.name} · ${fmt(camp.clockAt(e.t))}`);
      showCaption();
    },
    seek(t) {
      if (st.mode === 'tour') { const k = beatAt(t), b = beats[k]; enterBeat(k, Math.max(0, (t - b.from) / b.rate), true); clock.set(Math.max(b.from, t)); }
      else clock.set(t);
    },
    next() { const t = clock.t + 0.5, i = events.findIndex(e => e.t > t); if (i >= 0) api.jump(i); },
    prev() { const t = clock.t - 3, k = events.map(e => e.t < t).lastIndexOf(true); api.jump(Math.max(0, k)); },
    // each frame
    update(dt) {
      if (st.mode === 'tour' && st.beat >= 0) {
        const b = beats[st.beat];
        if (st.playing) st.tb += dt * st.speed;
        if (st.tb >= b.dur) { if (st.beat + 1 < beats.length) enterBeat(st.beat + 1, st.tb - b.dur, true); else { st.tb = b.dur; api.stop(); } }
        const B = beats[st.beat];
        clock.set(B.from + Math.min(st.tb, B.dur) * B.rate);
        const { eye, look } = B.play(Math.min(st.tb, B.dur));
        app.fly.pose(eye, look);
      }
      // the bar: the playhead, the passed events lit
      const f = frac(clock.t); fill.style.width = `${f * 100}%`; head.style.left = `${f * 100}%`;
      let cur = -1; events.forEach((e, i) => { const on = clock.t >= e.t - 0.25; ticks[i].classList.toggle('past', on); if (on) cur = i; });
      label.textContent = `${fmt(clock.hours)}${cur >= 0 ? ' · ' + events[cur].name : ''}${st.mode === 'tour' && beats[st.beat] ? ' · ' + beats[st.beat].name : ''}`;
      if (st.mode === 'explore' && Math.random() < 0.05) showCaption();
    },
  };
  return api;
}
const fmt = h => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
