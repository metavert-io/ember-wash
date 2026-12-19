// The campers in the page (mounted by main.js): two people built from MakeHuman's CC0 base mesh and proxies
// and shaded with Daedala's materials for people, skinned on the GPU, played from their baked motion
// (daedala/character/clip: every pose a function of the story time, so the page can jump anywhere and fast-forward);
// what they hold drawn in their hands (the wood with the fire layer's own geometry (fire/wood.js), the match, the hot dogs) or
// handed to the desert layer through ctx.propPose (the matches, the roasting forks).
//   export async function mount(scene, ctx)    export function update(t, ctx)
// For the dog (web/src/dog) and anyone else who watches the campers, mount sets ctx.people = { point(id, part, out):
// that camper's head, handL, handR or pelvis in world space as last updated (out: a THREE.Vector3; null if there is no
// such camper), gives: every hand-over in the campers' motion, each { actor, t0, t1, to, item, hand, at } }.
import { createSampler, unpackClip } from 'daedala/character/clip';
import { tossArc } from 'daedala/character/hazard';
import { roastFork } from './roastfork.js';
import { loadActor } from './actor.js';
import { loadPack } from './pack.js';
import { uniform, vec3, vec4, float, mix, floor, positionLocal, fract, sin, dot } from 'three/tsl';

const hashN = p => fract(sin(dot(p, vec3(127.1, 311.7, 74.7))).mul(43758.5453));

let S = null;
const PROPS = new Set(['matches', 'fork1', 'fork2', 'hotdogPack']);
// a thing put away into a pocket goes on in past the fingertips over the last STOW_HIDE s of its hold, STOW_DEPTH (m) along
// the fingers (the hand bone's +Y)
const STOW_HIDE = 0.3, STOW_DEPTH = 0.06;

export async function mount(scene, ctx) {
  const THREE = ctx.THREE, actions = ctx.actions;
  const root = new THREE.Group(); root.name = 'people'; scene.add(root);
  const actors = {};
  for (const id of ['camperA', 'camperB']) {
    const act = await loadActor(THREE, `data/people/${id}`);
    root.add(act.group);
    let anim = null;
    try {
      const P = await loadPack(`data/people/anim-${id}`);
      const clip = unpackClip(P.header.clip, n => P.get(`clip.${n}`));
      anim = { sampler: createSampler(clip), q: new Float32Array(clip.bones * 4), root: new Float32Array(3), att: P.header.attachments, gives: P.header.gives ?? [], caps: P.header.capsules ?? null, seatsOn: P.header.seatsOn ?? null };
    } catch (e) { console.warn(`people: no motion for ${id} (npm run bake -- people)`, e); }
    actors[id] = { act, anim };
  }
  // the wood: fire/wood.js's geometry, or a plain round or quarter round if it fails to load
  let woodGeometry = null, woodMaterial = null;
  const woodMod = Object.values(import.meta.glob('../fire/wood.js'))[0];
  if (woodMod) try { const W = await woodMod(); woodGeometry = W.woodGeometry; woodMaterial = W.woodMaterial?.(); } catch (e) { console.warn('people: the fire layer\'s wood module did not load', e); }
  const plainWood = new THREE.MeshStandardNodeMaterial({ color: 0x7a5c40, roughness: 0.9 });
  // the tinder: the fire layer's own nest of grass and bark, unburnt (as it draws it in the fire once it is set there)
  let tinderNest = null;
  const tinderMod = Object.values(import.meta.glob('../fire/tinder.js'))[0];
  if (tinderMod) try { tinderNest = (await tinderMod()).tinderNest ?? null; } catch (e) { console.warn('people: the fire layer\'s tinder module did not load', e); }
  const pieceInfo = new Map();
  for (const p of [...(ctx.camp.woodpile?.pieces ?? []), ...(ctx.camp.kindling?.pieces ?? [])]) pieceInfo.set(p.id, p);
  // (the tinder in the wood's frame, as the bake holds it: its long axis local +Y)
  if (ctx.camp.kindling?.tinder) pieceInfo.set('tinder', { ...ctx.camp.kindling.tinder, type: 'tinder', length: ctx.camp.kindling.tinder.size?.[0] ?? 0.16, diameter: 0.1 });
  const held = new Map();   // item -> mesh (made when first needed)
  const meshFor = (item) => {
    if (held.has(item)) return held.get(item);
    let m = null;
    const p = pieceInfo.get(item);
    if (p?.type === 'tinder' && tinderNest) {
      const f = (actions?.fuel ?? []).find(x => x.id === item);
      try { m = tinderNest({ length: f?.length ?? p.length, diameter: f?.diameter ?? p.diameter }); } catch (e) { console.warn('people: tinderNest', e); m = null; }
    }
    if (p && !m) {
      let g = null;
      try { g = woodGeometry?.(p.type, p.length, p.diameter, p.seed ?? 1); } catch { g = null; }
      if (!g) g = p.type === 'tinder' ? new THREE.SphereGeometry(0.06, 12, 8).scale(0.7, 1.3, 1) : p.type === 'split' ? new THREE.CylinderGeometry(p.diameter / 2, p.diameter / 2, p.length, 8, 1, false, -Math.PI / 4, Math.PI / 2) : new THREE.CylinderGeometry(p.diameter / 2, p.diameter / 2, p.length, 10);
      m = new THREE.Mesh(g, p.type === 'tinder' ? new THREE.MeshStandardNodeMaterial({ color: 0xb79b62, roughness: 1 }) : woodMaterial ?? plainWood);
    } else if (item === 'match') {
      // a kitchen match: a pale stick, a red head, its flame while it burns
      const g = new THREE.CylinderGeometry(0.0013, 0.0013, 0.05, 6); g.translate(0, 0.0, 0);
      m = new THREE.Mesh(g, new THREE.MeshStandardNodeMaterial({ color: 0xd9c49a, roughness: 0.8 }));
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.0028, 8, 6), new THREE.MeshStandardNodeMaterial({ color: 0x7a1a12, roughness: 0.6 })); head.position.y = 0.025; m.add(head);
      const flame = new THREE.Mesh(new THREE.SphereGeometry(0.006, 10, 8).scale(0.7, 1.8, 0.7), new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(6, 3.2, 1.1), transparent: true, opacity: 0.85, depthWrite: false }));
      flame.position.y = 0.036; flame.name = 'flame'; m.add(flame);
    } else if (/^hotdog/.test(item)) {
      // a hot dog: its colour from the fire layer's browning (raw pink, brown, then char in spots), glossy as its fat comes up
      const g = new THREE.CapsuleGeometry(0.0115, 0.12, 6, 12);
      const brown = uniform(0), char = uniform(0);
      const mat = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.42, clearcoat: 0.4 });
      const spots = hashN(floor(positionLocal.mul(260)));
      const raw = vec3(0.55, 0.2, 0.15), browned = vec3(0.32, 0.12, 0.05), black = vec3(0.04, 0.03, 0.025);
      const c1 = mix(raw, browned, brown.mul(float(0.85).add(spots.mul(0.3))).clamp(0, 1));
      mat.colorNode = vec4(mix(c1, black, char.mul(spots.mul(1.6)).clamp(0, 1)), 1);
      mat.roughnessNode = float(0.55).sub(brown.mul(0.25));
      m = new THREE.Mesh(g, mat); m.userData.brown = brown; m.userData.char = char;
    }
    if (!m) return null;
    m.castShadow = true; m.visible = false; root.add(m); held.set(item, m);
    return m;
  };
  // the hot dogs' browning, from the fire layer's bake (fire.json's hotdogs: per second along the forks' tips)
  let hotdogs = null;
  try { const doc = await fetch('data/fire/fire.json').then(r => (r.ok ? r.json() : null)); hotdogs = doc?.hotdogs ?? null; } catch { hotdogs = null; }
  // (when each camper's weight goes onto a chair and comes off it: the seat taken when the baked motion takes it (its
  // `seatsOn`; else 72% of the sit-down), left 34% of the way through the stand-up after it)
  const seatSpans = [];
  for (const id of ['camperA', 'camperB']) {
    const L = (actions?.actions ?? []).filter(a => a.actor === id).sort((a, b) => a.t0 - b.t0), on = actors[id]?.anim?.seatsOn;
    L.forEach((a, i) => {
      if (a.kind !== 'sit' || !a.target?.seat) return;
      const up = L.slice(i + 1).find(b => b.kind === 'stand' && b.target?.from === 'sit'), d = a.t1 - a.t0;
      const tOn = on?.find(x => x.t >= a.t0 - 1e-3 && x.t <= a.t1 + 1e-3)?.t ?? a.t0 + 0.72 * d;
      seatSpans.push({ actor: id, chair: a.target.seat, in0: tOn - 0.12, in1: tOn + 0.09, out0: up ? up.t0 : Infinity, out1: up ? up.t0 + 0.34 * (up.t1 - up.t0) : Infinity });
    });
  }
  // (the roasting forks drawn as the bake holds them, turned in the fingers as the fire roasts with them: roastfork.js)
  const roast = new Map((actions?.roasting ?? []).map(r => [r.fork, r]));
  const forkLen = new Map((ctx.camp?.props?.roastingSticks ?? []).map(f => [f.id, f.length]));
  S = { roast, forkLen, fp: new THREE.Vector3(), fq: new THREE.Quaternion(), fs: new THREE.Vector3(), hp: new THREE.Vector3(),
    seatSpans, THREE, root, actors, held, meshFor, hotdogs, fuel: new Map((actions?.fuel ?? []).map(f => [f.id, f])), M: new THREE.Matrix4(), O: new THREE.Matrix4(), p2: new THREE.Vector3(), q2: new THREE.Quaternion(), q: new THREE.Quaternion(), p: new THREE.Vector3(), s: new THREE.Vector3(1, 1, 1), forkM: {} };
  // for the perf tools: the people's own CPU time per frame (median of the last 120), and a switch
  const cpu = [];
  window.__people = {
    ready: true, actors: Object.keys(actors), cpu,
    setVisible(v) { root.visible = !!v; },
    // (for looking into a picture: one part of one camper shown or hidden, e.g. showPart('camperA', 'body', false))
    showPart(id, name, v) { const p = actors[id]?.act.parts[name]; if (p) p.visible = !!v; return !!p; },
    cpuMedian() { const a = [...cpu].sort((x, y) => x - y); return a[a.length >> 1] ?? 0; },
    // (for the film tools: a bone's world position now, e.g. bonePos('camperA', 'root'))
    bonePos(id, name) { const a = actors[id]?.act; const b = a?.bones.find(x => x.name === name); if (!b) return null; b.updateWorldMatrix(true, false); const v = new THREE.Vector3().setFromMatrixPosition(b.matrixWorld); return [v.x, v.y, v.z]; },
  };
  ctx.app?.addPart?.('people', v => { root.visible = !!v; });
  // what the dog (and anyone else) may read of the campers
  const roleOf = { head: r => r.head, handL: r => r.sides.L.hand, handR: r => r.sides.R.hand, pelvis: r => r.pelvis };
  ctx.people = {
    point(id, part, out) { const a = actors[id]?.act, f = roleOf[part]; if (!a || !f) return null; return a.bones[f(a.rig.roles)].getWorldPosition(out); },
    gives: Object.entries(actors).flatMap(([id, { anim }]) => (anim?.gives ?? []).map(g => ({ actor: id, ...g }))),
  };
}

export function update(t, ctx) {
  if (!S) return;
  const t0 = performance.now();
  updateAll(t, ctx);
  const c = window.__people?.cpu; if (c) { c.push(performance.now() - t0); if (c.length > 120) c.shift(); }
}
function updateAll(t, ctx) {
  const { actors, M, O, q, p, s } = S;
  const shown = new Set();
  for (const [id, { act, anim }] of Object.entries(actors)) {
    if (!anim || !S.root.visible) continue;
    anim.sampler.sample(t, anim.q, anim.root);
    act.setFloats(anim.q, anim.root);
    act.update?.(t, ctx, anim);
    act.group.updateMatrixWorld(true);
    // levels of detail: far off, the small parts (teeth, lashes, brows, eyes) are not drawn
    if (ctx.camera) {
      const d = ctx.camera.position.distanceTo(p.set(anim.root[0], anim.root[1], anim.root[2]));
      const near = d < 9, mid = d < 30;
      for (const n of ['teeth', 'lashes', 'strandsSoft']) if (act.parts[n]) act.parts[n].visible = near;
      for (const n of ['brows', 'eyes']) if (act.parts[n]) act.parts[n].visible = mid;
    }
    // what this camper holds now
    for (const a of anim.att) {
      // (a prop put away in a pocket (`stow`): gone from the scene from then on, not back where it was first taken from)
      if (a.stow && t >= a.t1 && PROPS.has(a.item)) { (ctx.propPose[a.item] ??= new S.THREE.Matrix4()).makeScale(0, 0, 0); shown.add(a.item); continue; }
      if (t < a.t0 || t >= a.t1) continue;
      let parentM = null;
      if (a.hand) { parentM = act.bones[a.bone].matrixWorld; }
      else if (a.on) { parentM = S.forkM[a.on]; if (!parentM) continue; }
      p.set(a.offset.pos[0], a.offset.pos[1], a.offset.pos[2]); q.set(a.offset.rot[0], a.offset.rot[1], a.offset.rot[2], a.offset.rot[3]);
      // (turned in the hand on its way in: from its carrying grip to its setting grip, eased as the bake eased it)
      // (and each later change of hold in turn: slid along a fork's shaft, pivoted in the fingers the last of the way in:
      // `regrips`)
      for (const st of a.regrips ?? []) {
        if (!st || t <= st.t0) continue;
        let u = Math.min(1, (t - st.t0) / (st.t1 - st.t0)); u = u * u * u * (u * (u * 6 - 15) + 10);
        p.lerp(S.p2.set(st.offset.pos[0], st.offset.pos[1], st.offset.pos[2]), u); q.slerp(S.q2.set(st.offset.rot[0], st.offset.rot[1], st.offset.rot[2], st.offset.rot[3]), u);
      }
      // (a thing going into a pocket: the last of the way in, it goes on down past the fingertips into the pocket, under
      // the cloth, a little smaller as the fingers close round it, and is gone when the hold ends)
      let k = 1;
      if (a.stow && a.hand) { const e = Math.min(1, Math.max(0, (t - (a.t1 - STOW_HIDE)) / STOW_HIDE)), w = e * e * (3 - 2 * e); p.y += STOW_DEPTH * w; k = 1 - 0.4 * w; }
      O.compose(p, q, s.set(k, k, k));
      M.multiplyMatrices(parentM, O);
      if (PROPS.has(a.item)) {
        // (a roasting fork, while it roasts: turned in the fingers by its path's spin and aimed the last of the way onto the
        // path's tip from the hand's grip; the hot dog on it follows)
        const r = a.hand && S.roast.get(a.item);
        if (r && S.forkLen.has(a.item)) {
          M.decompose(S.fp, S.fq, S.fs); S.hp.setFromMatrixPosition(parentM);
          const R = roastFork({ pos: S.fp.toArray(), quat: [S.fq.x, S.fq.y, S.fq.z, S.fq.w] }, S.hp.toArray(), r, t, S.forkLen.get(a.item));
          if (R) { S.fp.fromArray(R.pos); S.fq.set(R.quat[0], R.quat[1], R.quat[2], R.quat[3]); M.compose(S.fp, S.fq, S.fs); }
        }
        (ctx.propPose[a.item] ??= new S.THREE.Matrix4()).copy(M);
        if (/^fork/.test(a.item)) (S.forkM[a.item] ??= new S.THREE.Matrix4()).copy(M);
        shown.add(a.item);
        continue;
      }
      const m = S.meshFor(a.item); if (!m) continue;
      M.decompose(m.position, m.quaternion, m.scale); m.visible = true; shown.add(a.item);
      if (/^hotdog/.test(a.item) && S.hotdogs) {
        const h = S.hotdogs.find(x => x.food === a.item), sm = h?.samples;
        if (sm?.length) { let i = 0; while (i < sm.length - 1 && sm[i + 1][0] <= t) i++; const r = t < sm[0][0] ? null : sm[i]; m.userData.brown.value = r ? Math.min(1, r[3]) : 0; m.userData.char.value = r ? Math.min(1, r[4]) : 0; }
      }
      if (a.item === 'match') { const f = m.getObjectByName('flame'); if (f) f.scale.setScalar(0.9 + 0.2 * Math.sin(t * 31) + 0.1 * Math.sin(t * 17)); }
    }
    // a piece let go short of its place into a fire burning hard: its free flight from where it left the hand to where it
    // lies at tPlace (daedala/character/hazard's tossArc, as the bake threw and checked it: gravity alone, turning at a
    // steady rate); one set down by hand a moment early rests where it was let go; the fire layer draws it from tPlace on
    for (const a of anim.att) {
      const g = a.glide; if (!g || t < g.t0 || t >= g.t1) continue;
      const f = S.fuel.get(a.item), m = f && S.meshFor(a.item); if (!m) continue;
      if (g.rest) { m.position.set(g.from.pos[0], g.from.pos[1], g.from.pos[2]); m.quaternion.set(g.from.quat[0], g.from.quat[1], g.from.quat[2], g.from.quat[3]); }
      else {
        const arc = (g.arc ??= tossArc({ pos: g.from.pos, rot: g.from.quat }, { pos: f.pose.pos, rot: f.pose.quat }, g.t1 - g.t0)), at = arc.at(t - g.t0);
        m.position.set(at.pos[0], at.pos[1], at.pos[2]); m.quaternion.set(at.rot[0], at.rot[1], at.rot[2], at.rot[3]);
      }
      m.visible = true; shown.add(a.item);
    }
  }
  for (const [item, m] of S.held) if (!shown.has(item)) m.visible = false;
  seatContact(t, ctx);
  for (const id of Object.keys(ctx.propPose)) if (PROPS.has(id) && !shown.has(id)) delete ctx.propPose[id];
}

// what each chair's seat carries this frame, for the props layer's sagging fabric: ctx.seatContact = { chairA: { load,
// depth, at } }. load 0..1 rises as a camper takes the seat (when the motion does) and falls as it is left (34% of the
// stand-up); depth: how far the lowest point of the pelvis and thighs (their capsules' undersides) sits below the seat's
// unloaded line (0.44 m up in the chair's frame); at: that point in the chair's frame (+z forward, from its foot centre)
function seatContact(t, ctx) {
  const seats = ctx.camp?.seats; if (!seats || !S.seatSpans) return;
  const out = ctx.seatContact ?? (ctx.seatContact = {});
  for (const seat of seats) out[seat.id] = { load: 0, depth: 0, at: [0, -0.02] };
  for (const sp of S.seatSpans) {
    if (t < sp.in0 || t > sp.out1) continue;
    const sm = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
    const load = sm((t - sp.in0) / (sp.in1 - sp.in0)) * (1 - sm((t - sp.out0) / (sp.out1 - sp.out0)));
    const A = S.actors[sp.actor]; if (!A?.anim) continue;
    const act = A.act, R = act.rig.roles, caps = A.anim.caps ?? {}, seat = seats.find(x => x.id === sp.chair);
    // (the lowest underside along the pelvis and the near halves of the thighs)
    const v = S.p, w = S.p2; let low = null;
    const pt = (i, k, j, r) => { act.bones[i].getWorldPosition(v); act.bones[j].getWorldPosition(w); v.lerp(w, k); const y = v.y - r; if (!low || y < low[1]) low = [v.x, y, v.z]; };
    for (const s of ['L', 'R']) for (const k of [0, 0.2, 0.4]) pt(R.sides[s].thigh, k, R.sides[s].shin, caps['thigh' + s] ?? 0.08);
    for (const k of [0.25, 0.5, 0.75]) pt(R.sides.L.thigh, k, R.sides.R.thigh, caps.pelvis ?? 0.1);
    const yaw = Math.atan2(seat.facing[0], seat.facing[2]), dx = low[0] - seat.pos[0], dz = low[2] - seat.pos[2];
    const lx = dx * Math.cos(yaw) - dz * Math.sin(yaw), lz = dx * Math.sin(yaw) + dz * Math.cos(yaw);
    out[sp.chair] = { load: +load.toFixed(3), depth: +Math.max(0, 0.44 - (low[1] - seat.pos[1])).toFixed(4), at: [+lx.toFixed(3), +lz.toFixed(3)] };
  }
}