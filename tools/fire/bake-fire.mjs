// The fire (npm run bake -- fire): runs Daedala's campfire solver (daedala/solvers/campfire) on the campers' fuel, match and
// breaths (actions.json) and the camp's breeze and ground (camp.json), and writes what the page plays and the others read:
//   web/public/data/fire/fire.json   the pieces (their segments, poses and falls), the fire as a whole per frame (heat
//                                    release, flames, lean, smoke, light, the bed of coals), events (laid, caught, broke,
//                                    fell, crumbled, sparks), totals, the gates and the hot dogs
//   web/public/data/fire/segs.bin    per frame (1 s) per segment, 8 bytes: surface temperature, char, mass, radius, flame
//                                    height, ash, the heat its flame releases (the gas it gives off, burning), its core's
//                                    temperature (see fire.json's `segs`)
//   web/public/data/fire/heat.bin    the heat at points round the fire every 20 s (radiation kW/m^2 and gas K, 1 byte each)
//   web/public/data/fire/gates.json  when the fire is ready for each next thing (s after the match), and the wood lying in
//                                    the ring when the logs and the late splits go on (for the campers to lay them on)
// Checked by scenes/fire.ts. Needs camp.json and actions.json.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { runCampfire, createCampfire, roastHotdog, blackbodyTable } from 'daedala/solvers/campfire';
import { createRig, ROLES_MAKEHUMAN } from 'daedala/character/rig';
import { unpackClip, createSampler } from 'daedala/character/clip';
import { worldFromLocal } from 'daedala/character/collide';
import { createCollider } from 'daedala/collide';
import { campApi } from '../../web/src/shared/camp.js';

const ROOT = new URL('../../', import.meta.url).pathname, OUT = ROOT + 'web/public/data/fire/';
mkdirSync(OUT, { recursive: true });
const camp = campApi(JSON.parse(readFileSync(ROOT + 'web/public/data/camp.json', 'utf8')));
const actions = JSON.parse(readFileSync(ROOT + 'web/public/data/actions.json', 'utf8'));
const T_END = camp.T_END ?? 1500, EVERY = 0.5, FRAME = 1;
// the ring's stones as the page draws them (the camp's bake: web/public/data/desert/ring.*), for the wood that falls to
// rest against them and not in them: the height of their top surface on a 4 mm grid (rays down through them), read as the
// highest of the four grid points round a place, -Infinity off the stones
function ringSolids() {
  const DATA = ROOT + 'web/public/data/';
  if (!existsSync(DATA + 'desert/ring.json') || !existsSync(DATA + 'desert/ring.bin')) { console.warn('fire: no ring pack (npm run bake -- camp first): the falls do not see the stones'); return null; }
  const head = JSON.parse(readFileSync(DATA + 'desert/ring.json', 'utf8')), bin = readFileSync(DATA + 'desert/ring.bin');
  const T = { f32: Float32Array, u8: Uint8Array, i8: Int8Array, u16: Uint16Array, u32: Uint32Array };
  const get = k => { const o = head[k]; return new T[o.type](bin.buffer.slice(bin.byteOffset + o.offset, bin.byteOffset + o.offset + o.count * T[o.type].BYTES_PER_ELEMENT)); };
  const pos = Float32Array.from(get('position')), who = get('stone'), index = Uint32Array.from(get('index'));
  // (an older ring pack, not yet stretched along the ring: the stones drawn a fifth wider about their middles)
  if (!head.asDrawn) for (let i = 0; i < pos.length / 3; i++) {
    const st = camp.ring.stones[who[i]]; if (!st) continue;
    const cx = st.pos[0], cz = st.pos[2], r = Math.hypot(cx, cz) || 1, tx = -cz / r, tz = cx / r, along = (pos[i * 3] - cx) * tx + (pos[i * 3 + 2] - cz) * tz;
    pos[i * 3] += tx * along * 0.2; pos[i * 3 + 2] += tz * along * 0.2;
  }
  const C = createCollider(); C.add('ring', pos, index); C.buildNow();
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < pos.length; i += 3) { x0 = Math.min(x0, pos[i]); x1 = Math.max(x1, pos[i]); z0 = Math.min(z0, pos[i + 2]); z1 = Math.max(z1, pos[i + 2]); y1 = Math.max(y1, pos[i + 1]); }
  const h = 0.004, nx = Math.ceil((x1 - x0) / h) + 1, nz = Math.ceil((z1 - z0) / h) + 1, top = new Float32Array(nx * nz).fill(-Infinity);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const hit = C.raycast([x0 + i * h, y1 + 0.05, z0 + j * h], [0, -1, 0], y1 + 1); if (hit) top[j * nx + i] = hit.point[1]; }
  const at = (i, j) => (i < 0 || j < 0 || i >= nx || j >= nz ? -Infinity : top[j * nx + i]);
  return (x, z) => { const u = (x - x0) / h, v = (z - z0) / h, i = Math.floor(u), j = Math.floor(v); return Math.max(at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)); };
}
const solids = ringSolids();
// ---- the breaths: each blow's jet runs from the blower's mouth, as the camper's baked motion has it at the out-breath (its
// lips, bone oris05), or failing that from where it kneels (40 cm back along its facing, 14 cm over the point); 6 m/s at the lips
const blowActs = actions.actions.filter(a => a.kind === 'blow');
function mouthsOf(acts) {
  const out = new Map();
  for (const actor of new Set(acts.map(a => a.actor))) {
    try {
      const T = { f32: Float32Array, u8: Uint8Array, u16: Uint16Array, u32: Uint32Array, i16: Int16Array }, dir = ROOT + 'web/public/data/people/';
      const pack = base => { const H = JSON.parse(readFileSync(base + '.json', 'utf8')), bin = readFileSync(base + '.bin'); return { H, get: o => new T[o.type](bin.buffer.slice(bin.byteOffset + o.offset, bin.byteOffset + o.offset + o.count * T[o.type].BYTES_PER_ELEMENT)) }; };
      const C = pack(dir + actor), A = pack(dir + 'anim-' + actor), SK = (C.H.header ?? C.H).skeleton ?? C.H.skeleton;
      const rig = createRig(SK, { roles: ROLES_MAKEHUMAN }), lips = SK.bones.findIndex(b => b.name === 'oris05');
      const pathOf = n => { let o = A.H; for (const k of n.split('.')) o = o?.[k]; return o; };
      const sm = createSampler(unpackClip(A.H.clip, n => A.get(pathOf(`clip.${n}`)))), q = new Float32Array(rig.count * 4), r = new Float32Array(3);
      if (lips < 0) continue;
      for (const a of acts.filter(x => x.actor === actor)) { sm.sample(a.t0 + 0.62 * (a.t1 - a.t0), q, r); const w = worldFromLocal(rig, q, r); out.set(a, { from: [...w.pos[lips]].map(v => +v.toFixed(4)), source: 'anim' }); }
    } catch (e) { console.warn(`fire: ${actor}'s mouth from its anim: ${e.message}; from where it kneels instead`); }
  }
  for (const a of acts) if (!out.has(a)) {
    const k = [...actions.actions].reverse().find(x => x.actor === a.actor && x.kind === 'kneel' && x.t0 <= a.t0), p = a.target?.point ?? actions.ignition.point;
    const f = k?.target?.facing ?? [0, 1], fl = Math.hypot(f[0], f[1]) || 1;
    out.set(a, { from: [p[0] - 0.4 * f[0] / fl, p[1] + 0.14, p[2] - 0.4 * f[1] / fl].map(v => +v.toFixed(4)), source: 'kneel' });
  }
  return out;
}
const mouths = mouthsOf(blowActs);
const blows = blowActs.map(a => ({ t0: a.t0, t1: a.t1, at: a.target?.point ?? actions.ignition.point, speed: 2, ...mouths.get(a) }));
const fireInputs = (fuel = actions.fuel) => ({
  fuel, ignition: actions.ignition,
  blow: blows.map(b => [b.t0, b.t1, b.at, b.speed, b.from]),
  wind: t => camp.windAt(t), groundAt: (x, z) => camp.groundAt(x, z), ring: { centre: [0, 0, 0], innerRadius: camp.ring?.innerRadius ?? 0.45 }, seed: 7,
  ...(solids ? { solids } : {}),
});

// ---- gates: when the fire is ready for each next thing (s after the match), judged from a run of the fire
function gatesOf(rec, fuel) {
  const ign = actions.ignition.t, F = rec.fields, S = rec.S, frames = rec.frames;
  const rootOf = s => { const p = rec.pieces[rec.segments.piece[s]]; return rec.pieces[p.root ?? p.index]; };
  const phaseOf = new Map(fuel.map(f => [f.id, f.phase ?? f.type]));
  const segsOf = pred => { const out = []; for (let s = 0; s < S; s++) if (pred(rootOf(s))) out.push(s); return out; };
  const flamingShare = (segs, f) => { let n = 0, a = 0; for (const s of segs) { if (F.mass[f * S + s] > 0) { n++; if (F.flame[f * S + s] > 0) a++; } } return n ? a / n : 0; };
  const firstFrame = (from, pred) => { for (let f = Math.max(0, Math.ceil((from - rec.t0) / EVERY)); f < frames; f++) if (pred(f)) return f; return -1; };
  const at = f => rec.t0 + f * EVERY, rel = f => (f < 0 ? null : Math.round((at(f) - ign) * 10) / 10);
  const typeQ = (segs, f) => segs.reduce((a, s) => a + F.Q[f * S + s], 0);
  const tinder = segsOf(p => p.type === 'tinder'), kindling = segsOf(p => p.type === 'kindling'), teepee = segsOf(p => phaseOf.get(p.id) === 'teepee');
  const fingers = segsOf(p => phaseOf.get(p.id) === 'finger'), wrists = segsOf(p => phaseOf.get(p.id) === 'wrist'), logs = segsOf(p => p.type === 'log');
  const phaseSegs = ph => segsOf(p => phaseOf.get(p.id) === ph);
  const lastLaid = ph => Math.max(-Infinity, ...fuel.filter(f => (f.phase ?? f.type) === ph).map(f => f.tPlace));
  const pencils = phaseSegs('pencil'), splits = phaseSegs('split');
  let peakT = 0; for (let f = 0; f < frames; f++) peakT = Math.max(peakT, typeQ(teepee, f));
  const s = f => rec.series[f];
  // each gate: what the camper waits to see before the next thing, after the last piece of the step before is laid
  const g = {};
  g.tinderCaught = rel(firstFrame(ign, f => flamingShare(tinder, f) >= 0.75));
  g.kindlingCaught = rel(firstFrame(ign, f => kindling.some(x => F.flame[f * S + x] > 0)));
  g.pencils = rel(firstFrame(ign, f => typeQ(teepee, f) >= 0.4 * peakT));
  g.fingers = rel(firstFrame(lastLaid('pencil') + 5, f => flamingShare(pencils, f) >= 0.3));
  g.wrists = rel(firstFrame(lastLaid('finger') + 5, f => flamingShare(fingers, f) >= 0.3));
  g.splits = rel(firstFrame(lastLaid('wrist') + 5, f => flamingShare(wrists, f) >= 0.3 && s(f).bed.mass > 0.02));
  const splitRoots = rec.pieces.filter(p => p.parent < 0 && phaseOf.get(p.id) === 'split');
  const splitsDown = f => { const tt = at(f); return splitRoots.length ? splitRoots.filter(p => (p.died !== null && p.died <= tt) || p.poses.some((q, i) => i > 0 && q.t <= tt)).length / splitRoots.length : 0; };
  g.coals = rel(firstFrame(lastLaid('split') + 90, f => splitsDown(f) >= 0.75 && s(f).bed.mass > 0.08 && s(f).bed.T > 1000 && s(f).flameHeight < 1.2));
  g.roast = rel(firstFrame(lastLaid('log') + 30, f => flamingShare(logs, f) >= 0.5 && s(f).flameHeight < 1.2 && s(f).bed.mass > 0.08));
  const roastF = g.roast == null ? -1 : Math.round((ign + g.roast - rec.t0) / EVERY);
  let post = 0; if (roastF >= 0) for (let f = roastF; f < frames; f++) post = Math.max(post, s(f).hrr);
  g.late = rel(roastF < 0 ? -1 : firstFrame(at(roastF) + 150, f => s(f).hrr <= 0.6 * post));
  // and the moments worth jumping to (markers, not gates the campers wait on)
  const brk = rec.events.find(e => e.kind === 'break' && rec.pieces[rec.pieces[e.piece].root ?? e.piece].type === 'kindling');
  g.teepeeCollapse = brk ? Math.round((brk.t - ign) * 10) / 10 : null;
  g.sticksCaught = rel(firstFrame(lastLaid('finger'), f => flamingShare(fingers, f) >= 0.5));
  g.splitsCaught = rel(firstFrame(lastLaid('split'), f => flamingShare(splits, f) >= 0.5));
  g.logsCaught = rel(firstFrame(lastLaid('log'), f => flamingShare(logs, f) >= 0.5));
  let pk = 0, pkF = -1; for (let f = 0; f < frames; f++) if (s(f).hrr > pk) { pk = s(f).hrr; pkF = f; }
  g.fullBlaze = rel(pkF);
  g.emberBed = rel(firstFrame(ign, f => s(f).bed.mass > 0.1 && s(f).bed.T > 1000));
  let bedMax = 0, bedF = -1; for (let f = 0; f < frames; f++) if (s(f).bed.mass > bedMax) { bedMax = s(f).bed.mass; bedF = f; }
  g.deepestBed = rel(bedF);
  // the fire burned down after its last fuel: under 15 kW, its flames small over a bed of coals still glowing
  const lastFuel = Math.max(lastLaid('late') ?? -1e9, lastLaid('log') ?? -1e9);
  g.embers = rel(firstFrame(lastFuel + 60, f => s(f).hrr <= 15));
  return g;
}
// the campers' fuel re-timed to gates: each phase starts at its gate (its pieces keep their spacing), as the campers would
const PHASE_GATE = { pencil: 'pencils', finger: 'fingers', wrist: 'wrists', split: 'splits', log: 'coals', late: 'late' };
const OFFSET = { wrist: -14, split: -10 };
function retime(fuel, gates) {
  const ign = actions.ignition.t, out = fuel.map(f => ({ ...f })), first = {};
  for (const f of out) { const ph = f.phase ?? f.type; first[ph] = Math.min(first[ph] ?? Infinity, f.tPlace); }
  const ORDER = ['tinder', 'teepee', 'pencil', 'finger', 'wrist', 'split', 'log', 'late'];
  let end = -Infinity;
  for (const ph of ORDER) {
    const list = out.filter(f => (f.phase ?? f.type) === ph);
    if (!list.length) continue;
    const gname = PHASE_GATE[ph], want = gname && gates[gname] != null ? ign + gates[gname] + (OFFSET[ph] ?? 0) : first[ph];
    const start = Math.max(want, end + 3), shift = start - first[ph];
    for (const f of list) { f.tPlace += shift; end = Math.max(end, f.tPlace); }
  }
  return out.sort((a, b) => a.tPlace - b.tPlace);
}

const t0 = performance.now();
// the roasting forks' tips over time, to sample the heat there as the fire runs
const roasts = (actions.roasting ?? []).map(r => ({ ...r, heat: [] }));
const tipAt = (r, t) => {
  const P = r.tipPath; if (t < P[0][0] || t > P[P.length - 1][0]) return null;
  let i = 0; while (i < P.length - 2 && P[i + 1][0] < t) i++;
  const a = P[i], b = P[i + 1] ?? a, f = b[0] > a[0] ? (t - a[0]) / (b[0] - a[0]) : 0;
  return [a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f];
};
// the heat grid: 12 x 10 x 12 points over [-0.6, 0.6] x [0, 1.0] x [-0.6, 0.6] every 20 s
const HG = { nx: 12, ny: 10, nz: 12, min: [-0.6, 0, -0.6], max: [0.6, 1.0, 0.6], every: 20 }, heatFrames = [];
// ---- the gates: one run of the fire tended as a camper would, laying each next step of the campers' fuel the moment the
// fire is ready for it (or, if it never quite is, after a while anyway); when it laid each step is that step's gate
function tendedRun(fuel) {
  const ign = actions.ignition.t, ORDER = ['pencil', 'finger', 'wrist', 'split', 'log', 'late'];
  const phase = f => f.phase ?? f.type, byPhase = ph => fuel.filter(f => phase(f) === ph).sort((a, b) => a.tPlace - b.tPlace);
  const first = fuel.filter(f => !ORDER.includes(phase(f)));   // the tinder and the first teepee, laid before the match
  const fire = createCampfire({ ...fireInputs(first) });
  const F = fire.F, ids = new Map();
  const segsOf = ph => { const want = new Set(byPhase(ph).map(f => f.id)); if (ph === 'teepee') first.filter(f => phase(f) === 'teepee').forEach(f => want.add(f.id)); const out = []; for (let i = 0; i < fire.S; i++) { const p = fire.pieces[F.piece[i]], r = fire.pieces[p.root ?? p.index]; if (want.has(r.id)) out.push(i); } return out; };
  const Q = ph => segsOf(ph).reduce((a, i) => a + (F.alive[i] ? F.Q[i] : 0), 0);
  const share = ph => { let n = 0, a = 0; for (const i of segsOf(ph)) if (F.alive[i]) { n++; if (F.Q[i] > 0) a++; } return n ? a / n : 0; };
  const laidAt = {}, laidEnd = {}, rel = v => Math.round((v - ign) * 10) / 10;
  const laid = [...first];
  const lay = ph => { const list = byPhase(ph); if (!list.length) { laidAt[ph] = laidEnd[ph] = fire.t; return; } const t0 = list[0].tPlace, now = list.map(f => ({ ...f, tPlace: fire.t + (f.tPlace - t0) })); laid.push(...now); fire.lay(now); laidAt[ph] = fire.t; laidEnd[ph] = fire.t + list[list.length - 1].tPlace - t0; };
  const ready = {
    pencil: () => fire.t >= ign + 8 && (Q('teepee') >= 4 || fire.t >= ign + 30),
    finger: () => fire.t >= laidEnd.pencil + 8 && (share('pencil') >= 0.3 || Q('teepee') + Q('pencil') >= 8 || fire.t >= laidEnd.pencil + 30),
    wrist: () => fire.t >= laidEnd.finger + 10 && (share('finger') >= 0.3 || fire.t >= laidEnd.finger + 50),
    split: () => fire.t >= laidEnd.wrist + 15 && ((share('wrist') >= 0.3 && fire.bed.mC > 0.02) || fire.t >= laidEnd.wrist + 90),
    // (logs go on once the split teepee has fallen in over a bed of coals: most of the splits fallen or broken)
    log: () => fire.t >= laidEnd.split + 120 && ((splitsDown() >= 0.75 && fire.bed.mC > 0.08 && fire.bed.T > 1000 && fire.glob.height < 1.2) || fire.t >= laidEnd.split + 600),
  };
  const splitIds = new Set(byPhase('split').map(f => f.id));
  const splitsDown = () => { const roots = fire.pieces.filter(p => p.parent < 0 && splitIds.has(p.id)); if (!roots.length) return 0; return roots.filter(p => p.died !== Infinity || p.poses.length > 1).length / roots.length; };
  let k = 0, roast = null, late = null, post = 0;
  const marks = { kindlingCaught: null, sticksCaught: null, splitsCaught: null, logsCaught: null, emberBed: null };
  while (fire.t < T_END) {
    fire.advance(fire.t + 0.5);
    if (k < 5 && ready[ORDER[k]]()) lay(ORDER[k++]);
    const t = fire.t;
    if (marks.kindlingCaught === null && Q('teepee') > 0) marks.kindlingCaught = rel(t);
    if (marks.sticksCaught === null && laidAt.finger && share('finger') >= 0.5) marks.sticksCaught = rel(t);
    if (marks.splitsCaught === null && laidAt.split && share('split') >= 0.5) marks.splitsCaught = rel(t);
    if (marks.logsCaught === null && laidAt.log && share('log') >= 0.5) marks.logsCaught = rel(t);
    if (marks.emberBed === null && fire.bed.mC > 0.1 && fire.bed.T > 1000) marks.emberBed = rel(t);
    if (laidAt.log && roast === null && t >= laidEnd.log + 30 && ((share('log') >= 0.5 && fire.glob.height < 1.2) || t >= laidEnd.log + 240)) roast = t;
    if (roast !== null) post = Math.max(post, fire.glob.Q);
    if (roast !== null && late === null && t >= roast + 150 && (fire.glob.Q <= 0.6 * post || t >= roast + 420)) { late = t; lay('late'); }
  }
  const g = { kindlingCaught: marks.kindlingCaught };
  for (const [ph, name] of [['pencil', 'pencils'], ['finger', 'fingers'], ['wrist', 'wrists'], ['split', 'splits'], ['log', 'coals']]) if (laidAt[ph] !== undefined) g[name] = rel(laidAt[ph]);
  if (roast !== null) g.roast = rel(roast); if (late !== null) g.late = rel(late);
  return { gates: { ...g, ...Object.fromEntries(Object.entries(marks).filter(([k2, v]) => v !== null && k2 !== 'kindlingCaught')) }, fire, laidAt, fuel: laid };
}
const tended = tendedRun(actions.fuel);
const gates = tended.gates;
const pageFuel = process.env.FIRE_FUEL === 'tended' ? tended.fuel : actions.fuel;
if (pageFuel !== actions.fuel) console.log('(the page\'s frames from the tended run\'s fuel: FIRE_FUEL=tended)');
const rec = runCampfire(fireInputs(pageFuel), {
  until: T_END, every: EVERY,
  onFrame(fire, f) {
    const t = fire.t;
    for (const r of roasts) { const p = tipAt(r, t); if (p) r.heat.push([t, fire.heatAt(p)]); }
    if (Math.abs(t / HG.every - Math.round(t / HG.every)) < 1e-6) {
      const a = new Uint8Array(HG.nx * HG.ny * HG.nz * 2);
      let k = 0;
      for (let j = 0; j < HG.ny; j++) for (let kz = 0; kz < HG.nz; kz++) for (let i = 0; i < HG.nx; i++, k++) {
        const p = [HG.min[0] + (HG.max[0] - HG.min[0]) * i / (HG.nx - 1), HG.min[1] + (HG.max[1] - HG.min[1]) * j / (HG.ny - 1), HG.min[2] + (HG.max[2] - HG.min[2]) * kz / (HG.nz - 1)];
        const q = fire.heatAt([p[0], camp.groundAt(p[0], p[2]) + p[1], p[2]]);
        a[k * 2] = Math.min(255, Math.round(Math.sqrt(q.radiation / 100) * 255)); a[k * 2 + 1] = Math.min(255, Math.round((q.gas - 280) / 1000 * 255));
      }
      heatFrames.push(a);
    }
  },
});
const ms = performance.now() - t0;
const S = rec.S, frames = rec.frames, fields = rec.fields;

// ---- the segments, per frame of FRAME seconds: 8 bytes (the page draws each piece's own flames from Q, the gas it gives off
// as it burns, and its broken ends and burnt-through stretches from Tc, the heat inside it)
const step = Math.round(FRAME / EVERY), NF = Math.floor((frames - 1) / step) + 1;
const Q_MAX = 12, DTB_MAX = 400;   // kW (a segment's flame: a few tenths of a kW on a twig, a few kW on a log's length)
const enc = {
  Ts: v => (v - 280) / 1220 * 255, char: v => v * 255, mass: v => v * 255, r: v => v * 255, flame: v => v / 1.6 * 255, ash: v => v * 255,
  Q: v => Math.sqrt(Math.max(v, 0) / Q_MAX) * 255, Tc: v => (v - 280) / 1220 * 255,
  dTb: v => Math.min(v, DTB_MAX) / DTB_MAX * 255,
};
const CH = Object.keys(enc), segBytes = new Uint8Array(NF * S * CH.length);
for (let f = 0; f < NF; f++) for (let s = 0; s < S; s++) for (let c = 0; c < CH.length; c++) {
  const v = fields[CH[c]][f * step * S + s];
  segBytes[(f * S + s) * CH.length + c] = Math.max(0, Math.min(255, Math.round(enc[CH[c]](v))));
}
writeFileSync(OUT + 'segs.bin', segBytes);
{ let qm = 0; for (const v of fields.Q) qm = Math.max(qm, v); if (qm > Q_MAX) console.warn(`fire: a segment's flame reached ${qm.toFixed(1)} kW, over Q_MAX ${Q_MAX} (clipped in segs.bin)`); }
const heat = new Uint8Array(heatFrames.length * HG.nx * HG.ny * HG.nz * 2); heatFrames.forEach((a, i) => heat.set(a, i * a.length));
writeFileSync(OUT + 'heat.bin', heat);

// ---- the fire as a whole, per frame (EVERY s)
const r3 = v => Math.round(v * 1000) / 1000, r1 = v => Math.round(v * 10) / 10;
const col = (fn, r = r3) => rec.series.map(s => r(fn(s)));
const series = {
  every: EVERY, t: col(s => s.t, r1), hrr: col(s => s.hrr, r1), hrrFlame: col(s => s.hrrFlame, r1), hrrGlow: col(s => s.hrrGlow, r1),
  flameHeight: col(s => s.flameHeight), flameBase: col(s => s.flameBase), D: col(s => s.D), tilt: col(s => s.tilt),
  lean: rec.series.map(s => s.lean.map(r3)), colourTemp: col(s => s.colourTemp, Math.round), flameTemp: col(s => s.flameTemp, Math.round),
  lumens: col(s => s.light.lumens, Math.round), watts: col(s => s.light.watts, Math.round), flickerFreq: col(s => s.flicker.freq, r3), flickerAmp: col(s => s.flicker.amp, r3),
  blow: col(s => s.blow ?? 0, r3), blowDir: rec.series.map(s => (s.blowDir ?? [0, 0]).map(r3)), smokeRate: col(s => s.smoke.rate * 1000, r3), smokeRGB: rec.series.map(s => s.smoke.rgb.map(r3)), smokeOpacity: col(s => s.smoke.opacity), smokeSteam: col(s => s.smoke.steam * 1000, r3), smokeSoot: col(s => s.smoke.soot * 1000, r3),
  air: col(s => Math.min(s.air.phi, 10), r3), draft: col(s => s.air.draft), wind: col(s => s.wind),
  bed: { mass: col(s => s.bed.mass), wood: col(s => s.bed.wood), ash: col(s => s.bed.ash), T: col(s => s.bed.T, Math.round), R: col(s => s.bed.R), h: col(s => s.bed.h), x: col(s => s.bed.x), y: col(s => s.bed.y), z: col(s => s.bed.z), Qgas: col(s => s.bed.Qgas, r1) },
  lights: rec.lights.map(l => [...l.flame.map(r3), ...l.glow.map(r3), ...l.top.map(r3)]),
};

// ---- events: laid, caught (the first segment of a piece), broke, fell, crumbled into the bed, sparks; pops by the frame
const firstCatch = new Set(), events = [], pops = [];
for (const e of rec.events) {
  if (e.kind === 'pop') { pops.push([r1(e.t), ...e.at.map(r3), e.n, e.speed]); continue; }
  if (e.kind === 'catch') { if (firstCatch.has(e.piece)) continue; firstCatch.add(e.piece); }
  const o = { t: r1(e.t), kind: e.kind, piece: e.piece };
  if (e.at) o.at = e.at.map(r3); if (e.n) o.n = e.n; if (e.speed) o.speed = e.speed; if (e.children) o.children = e.children; if (e.drop) o.drop = e.drop;
  events.push(o);
}

// the wood lying in the ring at a time: what the campers lay the logs and the late splits on
const lyingAt = t => {
  const out = [];
  for (const p of rec.pieces) {
    if (p.born > t || (p.died !== null && p.died <= t)) continue;
    let pose = p.poses[0]; for (const q of p.poses) if (q.t <= t) pose = q;
    const f = Math.min(frames - 1, Math.round((t - rec.t0) / EVERY));
    const live = p.segs.filter(s => F.mass[f * S + s] > 0);
    if (!live.length) continue;
    const r = Math.max(...live.map(s => F.r[f * S + s] * rec.segments.r0[s]));
    // (a split: a capsule round its quarter round's centroid, 0.6 R from the pith edge toward local +Z, as thick as the
    // circle inscribed in the quarter round, 0.414 R; R its log's radius, shrunk as it has burned)
    let pos = pose.pos, radius = r;
    if (p.shape === 'split') {
      const R = 2 * r, [qx, qy, qz, qw] = pose.quat, v = [0, 0, 0.6 * R];
      const tx = 2 * (qy * v[2] - qz * v[1]), ty = 2 * (qz * v[0] - qx * v[2]), tz = 2 * (qx * v[1] - qy * v[0]);
      const off = [v[0] + qw * tx + (qy * tz - qz * ty), v[1] + qw * ty + (qz * tx - qx * tz), v[2] + qw * tz + (qx * ty - qy * tx)];
      pos = pos.map((c, i) => c + off[i]); radius = 0.414 * R;
    }
    out.push({ id: p.id, type: p.type, length: p.length, diameter: p.diameter, radius: r3(radius), pos: pos.map(r3), quat: pose.quat.map(v => Math.round(v * 1e4) / 1e4), ...(p.shape === 'split' ? { capsule: 'centroid' } : {}) });
  }
  const f = Math.min(frames - 1, Math.round((t - rec.t0) / EVERY)), b = rec.series[f].bed;
  return { t: r1(t), bed: { x: r3(b.x), y: r3(b.y), z: r3(b.z), R: r3(b.R), h: r3(b.h) }, pieces: out };
};
const ign = actions.ignition.t, F = fields;
const onActions = gatesOf(rec, actions.fuel);
const gatesDoc = {
  note: 'Seconds after the match (actions.ignition.t). gates: when the fire is ready for each next step, from a run of the fire tended as a camper would (each step of actions.json\'s fuel laid the moment the fire was ready for it). markers: moments of the fire as the page plays it (actions.json as it is), for the timeline\'s jumps. lying: the wood in the ring (pieces as capsules: a split round its quarter round\'s centroid, as thick as the circle inscribed in it) and the bed of coals when the logs and the late splits go on.',
  ignition: ign, from: `actions.json fuel ${actions.fuel.length} pieces`,
  gates,
  markers: Object.fromEntries(Object.entries(onActions).filter(([, v]) => v !== null)),
  lying: { coals: lyingAt(ign + (onActions.coals ?? gates.coals ?? 470)), late: lyingAt(ign + (onActions.late ?? gates.late ?? 1150)) },
};
writeFileSync(OUT + 'gates.json', JSON.stringify(gatesDoc, null, 1));

// ---- the hot dogs, along the forks' tips
const hotdogs = roasts.map(r => {
  const H = r.heat, heatAt = t => { let i = 0; while (i < H.length - 2 && H[i + 1][0] < t) i++; return H[i]?.[1] ?? { gas: 300, velocity: 0, radiation: 0 }; };
  const samples = H.length ? roastHotdog({ heat: (t) => heatAt(t), path: r.tipPath.map(p => [p[0], p[1], p[2], p[3]]), every: 1 }) : [];
  const last = samples[samples.length - 1] ?? [0, 0, 0, 0, 0];
  return { actor: r.actor, food: r.food, fork: r.fork, tStart: r.tStart, tEnd: r.tEnd, columns: ['t', 'skinK', 'coreK', 'browning', 'char'], samples, done: { skin: last[1], core: last[2], browning: last[3], char: last[4] } };
});

// ---- fire.json
const pieces = rec.pieces.map(p => ({ i: p.index, id: p.id, fuel: p.fuel, type: p.type, shape: p.shape, length: p.length, diameter: p.diameter, born: r1(p.born), died: p.died === null ? null : r1(p.died),
  parent: p.parent, root: p.root, y0: r3(p.y0), y1: r3(p.y1), segs: p.segs, poses: p.poses.map(q => ({ t: r1(q.t), pos: q.pos.map(r3), quat: q.quat.map(v => Math.round(v * 1e4) / 1e4), fall: q.fall })) }));
const doc = {
  version: 1, frame: 'camp.json frame (metres, y up, +x east, +z south); t in story seconds', made: 'daedala/solvers/campfire',
  t0: rec.t0, T_END, every: EVERY,
  segs: { count: S, frames: NF, frame: FRAME, channels: CH, qMax: Q_MAX, dTbMax: DTB_MAX, encode: { Ts: 'K = 280 + v / 255 * 1220', char: 'v / 255 of its radius charred (tinder: share alight)', mass: 'v / 255 of its dry mass left', r: 'v / 255: its outer radius over its first', flame: 'm = v / 255 * 1.6', ash: 'v / 255 ash cover', Q: `kW = (v / 255)^2 * ${Q_MAX}, its flame's heat release`, Tc: 'K = 280 + v / 255 * 1220, its core', dTb: `K = v / 255 * ${DTB_MAX}: a breath's quick heating of its char at the out-breath's height (fire.json blows)` },
    piece: Array.from(rec.segments.piece), y0: Array.from(rec.segments.y0, r3), y1: Array.from(rec.segments.y1, r3), r0: Array.from(rec.segments.r0, v => Math.round(v * 1e5) / 1e5), kind: Array.from(rec.segments.kind) },
  pieces, series, events, pops, blows: blows.map(b => ({ t0: b.t0, t1: b.t1, at: b.at, from: b.from, speed: b.speed, source: b.source })),
  heat: { file: 'heat.bin', ...HG, frames: heatFrames.length, encode: 'per point 2 bytes: radiation kW/m^2 = (v / 255)^2 * 100 on a body facing the fire; gas K = 280 + v / 255 * 1000; points x fastest, then z, then y (height above the ground there)' },
  blackbody: (() => { const b = blackbodyTable(500, 2500, 64); return { T0: b.T0, T1: b.T1, n: b.n, rgb: Array.from(b.rgb, r3) }; })(),
  hotdogs, gates: gatesDoc.gates,
  totals: Object.fromEntries(Object.entries(rec.totals).map(([k, v]) => [k, +v.toPrecision(5)])),
  peak: (() => { let b = rec.series[0]; for (const s of rec.series) if (s.hrr > b.hrr) b = s; return { t: r1(b.t), hrr: r1(b.hrr), flameHeight: r3(b.flameHeight) }; })(),
};
writeFileSync(OUT + 'fire.json', JSON.stringify(doc));
const kb = f => (readFileSync(OUT + f).length / 1024).toFixed(0) + ' KB';
console.log(`fire: ${(ms / 1000).toFixed(1)} s to burn ${T_END} s; ${rec.pieces.length} pieces, ${S} segments; peak ${doc.peak.hrr} kW at ${doc.peak.t} s; fire.json ${kb('fire.json')}, segs.bin ${kb('segs.bin')}, heat.bin ${kb('heat.bin')}`);
console.log('gates (s after the match):', JSON.stringify(gatesDoc.gates));
console.log('hot dogs:', hotdogs.map(h => `${h.food} browning ${h.done.browning.toFixed(2)} char ${h.done.char.toFixed(2)} core ${(h.done.core - 273.15).toFixed(0)} C`).join('; '));
