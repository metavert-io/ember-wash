// Tremor: a small, fast back-and-forth a viewer sees as a shiver. The campers' motion as the page draws it (60 frames a
// second, blending between the baked frames), each part (the head, the trunk, the shoulders, the hands, the pelvis and the
// ends of what the hands hold) band-passed to 3-15 Hz, where a tremor lives and a person's own movements at rest and in
// slow work do not; its amplitude (the band's RMS displacement over each second, mm) and its frequency (from the band's
// zero crossings), at rest and in slow work only: seated, waiting, eating, warming, roasting, the first and last half
// second of each action left out (a posture changing is not a tremor), and never walking.
// Physiological tremor is about 8-12 Hz and far below a millimetre, invisible (McAuley & Marsden 2000, Physiological
// and pathological tremors and rhythmic central motor control, Brain 123:1545-1567): what reaches a millimetre in this
// band is visible, and wrong (TREMOR_MM).
//   tremorOf({ rig, sample, attachments, actions, roasting, lengthOf, roastFork, t0, t1 })
//     -> { fps, windows, maxMm, worst: { part, t, mm, hz, kind }, byPart: { part: { maxMm, t, hz, kind, medianMm } },
//          byKind: { kind: { maxMm, part, t } }, over: windows over TREMOR_MM }
import { add, sub, scale, length } from 'daedala/character/math';
import { worldFromLocal } from 'daedala/character/collide';
import { popFrame } from './pops.mjs';

export const TREMOR_FPS = 60, TREMOR_BAND = [3, 15], TREMOR_MM = 1;
// (the actions a body is at rest or in slow work in)
const QUIET = new Set(['sit', 'wait', 'eat', 'look-at', 'roast', 'stretch']);
const kindAt = (actions, t) => { const a = actions.find(x => x.t0 <= t && t < x.t1); if (!a) return null; return t - a.t0 < 0.5 || a.t1 - t < 0.5 ? null : a.kind; };

// a moving average over n samples (centred), per component
function movingAverage(xs, n) {
  const out = new Array(xs.length), h = Math.floor(n / 2);
  for (let i = 0; i < xs.length; i++) {
    const a = Math.max(0, i - h), b = Math.min(xs.length - 1, i + h); let s = [0, 0, 0];
    for (let k = a; k <= b; k++) s = add(s, xs[k]);
    out[i] = scale(s, 1 / (b - a + 1));
  }
  return out;
}

export function tremorOf({ rig, sample, attachments = [], actions, roasting = [], lengthOf = () => 0, roastFork = null, t0, t1, fps = TREMOR_FPS }) {
  const n = Math.floor((t1 - t0) * fps) + 1, q = new Float32Array(rig.count * 4), r = new Float32Array(3);
  const roast = new Map(), H = attachments.filter(a => a.hand), series = new Map(), kinds = new Array(n);
  for (const R_ of roasting ?? []) roast.set(R_.fork ?? R_.item, R_);
  const chest = rig.roles.spine[rig.roles.spine.length - 1];
  for (let k = 0; k < n; k++) {
    const t = t0 + k / fps; sample(t, q, r);
    const w = worldFromLocal(rig, q, r), { P } = popFrame(rig, w, q, t, H, roast, lengthOf, roastFork);
    P.trunk = w.pos[chest];
    for (const [name, p] of Object.entries(P)) { let s = series.get(name); if (!s) series.set(name, s = new Array(n).fill(null)); s[k] = p; }
    kinds[k] = kindAt(actions, t);
  }
  // (3-15 Hz: what a 15 Hz average keeps less what a 3 Hz one does)
  const nHi = Math.max(1, Math.round(fps / TREMOR_BAND[1])), nLo = Math.round(fps / TREMOR_BAND[0]), win = fps;
  const byPart = {}, byKind = {}; let worst = null, windows = 0, over = 0;
  for (const [name, s] of series) {
    // (a held thing's ends only while it is held: the runs where it is)
    let i = 0;
    while (i < n) {
      if (!s[i]) { i++; continue; }
      let j = i; while (j < n && s[j]) j++;
      const xs = s.slice(i, j), hi = movingAverage(xs, nHi), lo = movingAverage(xs, nLo), bp = hi.map((v, k) => sub(v, lo[k]));
      for (let a = 0; a + win <= bp.length; a += win / 2) {
        const mid = i + a + win / 2, kind = kinds[mid]; if (!QUIET.has(kind)) continue;
        let ok = true; for (let k = a; k < a + win; k++) if (!QUIET.has(kinds[i + k])) { ok = false; break; }
        if (!ok) continue;
        let ss = 0; for (let k = a; k < a + win; k++) ss += length(bp[k]) ** 2;
        const mm = Math.sqrt(ss / win) * 1000;
        // (its frequency: the band's crossings of zero along its largest direction)
        let m = [0, 0, 0]; for (let k = a; k < a + win; k++) m = add(m, bp[k].map(Math.abs));
        const ax = m.indexOf(Math.max(...m)); let zc = 0; for (let k = a + 1; k < a + win; k++) if (Math.sign(bp[k][ax]) !== Math.sign(bp[k - 1][ax])) zc++;
        const hz = zc / 2, t = +(t0 + mid / fps).toFixed(2);
        // (a slow movement's edges leak into the band: what does not go back and forth at 3 Hz or more is not a tremor)
        if (hz < TREMOR_BAND[0]) continue;
        windows++; if (mm > TREMOR_MM) over++;
        const P_ = (byPart[name] ??= { maxMm: 0, t: null, hz: 0, kind: null, all: [] }); P_.all.push(mm);
        if (mm > P_.maxMm) Object.assign(P_, { maxMm: +mm.toFixed(3), t, hz, kind });
        const K = (byKind[kind] ??= { maxMm: 0, part: null, t: null }); if (mm > K.maxMm) Object.assign(K, { maxMm: +mm.toFixed(3), part: name, t });
        if (!worst || mm > worst.mm) worst = { part: name, t, mm: +mm.toFixed(3), hz, kind };
      }
      i = j;
    }
  }
  for (const P_ of Object.values(byPart)) { const a = P_.all.sort((x, y) => x - y); P_.medianMm = +(a[Math.floor(a.length / 2)] ?? 0).toFixed(3); delete P_.all; }
  return { fps, windows, over, maxMm: worst?.mm ?? 0, worst, byPart, byKind };
}
