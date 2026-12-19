// The camp's made things, from data/desert/props.glb (scenes/props.ts and scenes/tent.ts): the chairs at the seats, the
// cooler with the lantern, the hot dogs, the buns and the matches on its lid, the water jug by the tent, the roasting forks
// leaning on the cooler, and the tent turned to face the fire, its rainfly breathing in the breeze (the cloth solver's run,
// played as a vertex animation through daedala/nodes/vat). A prop in a camper's hand is drawn where the campers' layer puts
// it (ctx.propPose[id], a world matrix in its own frame; see POSED).
//   const props = await createProps(ctx) -> { group, update(t), lanternGlow }
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Fn, uniform, vec3, float, sin, positionLocal, normalLocal, transformNormalToView, mix, smoothstep, mx_noise_float, positionWorld, frontFacing, select } from 'three/tsl';
import { loadVat } from 'daedala/nodes/vat';
import { loadPack } from '../shared/pack.js';
import { createTentFabrics } from './tentfabric.js';
import { createPropMaterials } from './propmats.js';

// each material by name: colour (sRGB), roughness, metalness
const MATS = {
  tube: ['#8c9096', 0.4, 0.85], cap: ['#1e1e1e', 0.8, 0], trim: ['#1d2024', 0.85, 0],
  fabric: ['#3c5a46', 0.86, 0], fabric2: ['#33475e', 0.86, 0],
  shell: ['#d9d6cc', 0.55, 0], lid: ['#e6e3da', 0.5, 0], latch: ['#2b2d30', 0.7, 0],
  rubber: ['#2a2b2c', 0.75, 0], globe: ['#e8e4da', 0.35, 0], steel: ['#9ea3a8', 0.35, 0.9],
  jug: ['#2f6fa8', 0.35, 0], jugCap: ['#d8d4ca', 0.5, 0], button: ['#3d7f4a', 0.45, 0], tray: ['#ebe8df', 0.7, 0], tie: ['#b8452f', 0.5, 0], wood: ['#8a6a48', 0.7, 0],
  pack: ['#c98b84', 0.35, 0], bag: ['#e5dcc8', 0.45, 0], card: ['#b58d58', 0.85, 0], striker: ['#4a2d22', 0.9, 0],
  inner: ['#c9c6b6', 0.9, 0], innerIn: ['#b9b5a3', 0.9, 0], floor: ['#3b3e3a', 0.8, 0], pole: ['#8a8f94', 0.4, 0.8],
  pad: ['#2f5f7a', 0.7, 0], pad2: ['#7a6a2f', 0.7, 0], sleepingBag: ['#8a3a28', 0.55, 0], duffel: ['#3a3f32', 0.85, 0], stake: ['#b9bdc0', 0.35, 0.85],
  clip: ['#151617', 0.55, 0], sleeve: ['#3a3d40', 0.8, 0], webbing: ['#1c1d1f', 0.85, 0], flyRoll: ['#9a4a28', 0.62, 0], toggle: ['#202124', 0.5, 0], tensioner: ['#2b2c2e', 0.45, 0],
};
// how a prop's frame here differs from the frame the campers' layer poses it in (their matrix x this)
// (a fork: theirs has its middle at the origin, ours its handle's end; createProps sets each from camp.json's length)
const POSED = {
  matches: new THREE.Matrix4().makeRotationY(Math.PI / 2).premultiply(new THREE.Matrix4().makeTranslation(0, -0.008, 0)),
};

export async function createProps(ctx) {
  const { camp } = ctx;
  const group = new THREE.Group(); group.name = 'props';
  // (the fly breathes on the story's clock and its breeze: the vat's own time is the breeze's speed over the mean,
  // integrated over story time from camp.json's wind (so it can be jumped to anywhere), and the breathing grows with the
  // gusts)
  const time = uniform(0), amp = uniform(1); ctx.tentTime = time; ctx.tentAmp = amp;
  const tentWind = { t: uniform(0), gust: uniform(0), speed: uniform(1), dir: uniform(new THREE.Vector2(0.34, 0.94)) }; ctx.tentWind = tentWind;
  const tyawFly = Math.atan2(camp.tent.door[0], camp.tent.door[2]);
  const W = camp.wind, meanW = W.speed.reduce((a, b) => a + b, 0) / W.speed.length, windPhase = new Float64Array(W.speed.length);
  for (let i = 1; i < W.speed.length; i++) windPhase[i] = windPhase[i - 1] + (W.speed[i - 1] + W.speed[i]) / 2 / meanW * W.dt;
  const phaseAt = t => { const u = Math.max(0, Math.min(W.speed.length - 1.000001, (t - W.t0) / W.dt)), i = Math.floor(u); return windPhase[i] + (windPhase[i + 1] - windPhase[i]) * (u - i); };
  const fabrics = createTentFabrics(ctx), propMats = createPropMaterials(ctx, fabrics);
  // ---- each chair's load: how much of a sitter's weight is on it (0..1), from the campers' timeline (a sit onto the seat
  // ramps it up, the stand from sitting ramps it down), or from the campers' layer's own seat contact when it gives one
  // (ctx.seatContact[id].load); seen a little behind, as the cloth takes a moment to relax
  const seatGive = { chairA: { sag: uniform(0.45), back: uniform(0) }, chairB: { sag: uniform(0.45), back: uniform(0) } };
  // (the model's sag at (x, z) in the chair's frame, as scenes/props.ts makes it)
  const sagAt = (x, z) => { const u = Math.min(1, Math.max(0, (x + 0.27) / 0.54)), v = Math.min(1, Math.max(0, (0.22 - z) / 0.44)); return 0.055 * Math.sin(Math.PI * u) * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, v * 1.1))); };
  const sits = { chairA: [], chairB: [] };
  {
    const A = ctx.actions?.actions ?? [], on = {};
    for (const a of [...A].sort((p, q) => p.t0 - q.t0)) {
      if (a.kind === 'sit' && a.target?.seat && sits[a.target.seat]) { on[a.actor] = { seat: a.target.seat, up: [a.t0, a.t1] }; }
      else if (a.kind === 'stand' && a.target?.from === 'sit' && on[a.actor]) { sits[on[a.actor].seat].push({ up: on[a.actor].up, down: [a.t0, a.t1] }); delete on[a.actor]; }
    }
    // (still sitting at the story's end)
    for (const k of Object.keys(on)) sits[on[k].seat].push({ up: on[k].up, down: [1e9, 1e9 + 1] });
  }
  const ease = x => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  const loadAt = (id, t) => { let l = 0; for (const s of sits[id]) l = Math.max(l, Math.min(ease((t - s.up[0]) / Math.max(0.1, s.up[1] - s.up[0])), 1 - ease((t - s.down[0]) / Math.max(0.1, s.down[1] - s.down[0])))); return l; };
  const glow = uniform(0);
  // (a loose end swinging in the breeze: displaced downwind and fluttering by the square of how far below its top it hangs,
  // in its mesh's own frame; the breeze from ctx.tentWind, so it follows the story's clock)
  const strapTop = uniform(0);
  const swingMat = (hex, rough, top, len, TW, frame = null) => {
    const m = new THREE.MeshStandardNodeMaterial({ color: new THREE.Color(hex), roughness: rough });
    const P = positionLocal, w = top.sub(P.y).div(len).clamp(0, 1), w2 = w.mul(w);
    const dir = frame ? frame(TW.dir) : vec3(TW.dir.x, 0, TW.dir.y);
    const ph = TW.t.mul(6.2832), sway = TW.gust.mul(0.025).add(TW.speed.mul(0.008)).mul(sin(ph.mul(0.9).add(P.x.mul(7))).mul(0.4).add(0.6));
    const flut = sin(ph.mul(4.3).add(P.y.mul(40))).mul(0.006).mul(TW.speed.add(TW.gust));
    m.positionNode = P.add(dir.mul(sway.add(flut).mul(w2))).add(vec3(0, sway.mul(w2).mul(0.25), 0));
    return m;
  };
  const gltf = await new GLTFLoader().loadAsync('data/desert/props.glb');
  const parts = new Map();
  const mats = new Map();
  const matFor = name => {
    if (mats.has(name)) return mats.get(name);
    if (name === 'inner' || name === 'innerIn') { const m = fabrics.inner(name); mats.set(name, m); return m; }
    if (name === 'innerMesh') { const m = fabrics.mesh(); mats.set(name, m); return m; }
    if (name === 'floor') { const m = fabrics.floor(); mats.set(name, m); return m; }
    if (name === 'flyRoll') { const m = fabrics.roll(); mats.set(name, m); return m; }
    if (name === 'strapTail') { const m = swingMat('#1c1d1f', 0.85, strapTop, 0.075, tentWind); mats.set(name, m); return m; }
    const made = name === 'jug' ? propMats.jug() : name === 'jugCap' ? propMats.jugCap() : name === 'fabric' || name === 'fabric2' ? propMats.chair(MATS[name][0], seatGive[name === 'fabric' ? 'chairA' : 'chairB']) : name === 'tube' ? propMats.frame()
      : name === 'shell' || name === 'lid' ? propMats.cooler(name) : name === 'globe' ? propMats.globe(glow) : name === 'rubber' ? propMats.rubber() : name === 'film' ? propMats.film() : name === 'bag' ? propMats.bag()
      : name === 'bun' ? propMats.bun() : name === 'frank' ? propMats.frank() : name === 'rope' ? propMats.rope()
      : name === 'forkSteel' ? propMats.forkSteel(camp.props.roastingSticks[0].length) : name === 'forkWood' ? propMats.forkWood() : null;
    if (made) { mats.set(name, made); return made; }
    if (name === 'pad' || name === 'pad2' || name === 'sleepingBag' || name === 'duffel') { const m = fabrics.gear(name, MATS[name][0]); mats.set(name, m); return m; }
    const key = name, [c, r, me] = MATS[key] ?? ['#888888', 0.8, 0];
    const m = new THREE.MeshStandardNodeMaterial({ color: new THREE.Color(c), roughness: r, metalness: me, side: ['fabric', 'fabric2', 'inner', 'innerIn', 'flyRoll'].includes(name) ? THREE.DoubleSide : THREE.FrontSide });
    mats.set(name, m); return m;
  };
  gltf.scene.traverse(o => {
    if (!o.isMesh) return;
    o.material = matFor(o.material?.name || 'default'); o.castShadow = true; o.receiveShadow = true;
  });
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse(o => { if (o.isMesh && o.material === mats.get('strapTail')) { o.geometry.computeBoundingBox(); strapTop.value = o.geometry.boundingBox.max.y; } });
  for (const node of gltf.scene.children) parts.set(node.name, node);
  // (the lantern's globe glows once it is on: propmats.js)
  // (the small things were modelled side by side in one part's frame: their own foot and middle become their origin)
  const FOOT = new Set(['hotdogPack', 'buns', 'matches']);
  const place = (name, pos, yaw = 0) => {
    const src = parts.get(name); if (!src) { console.warn('props: no part', name); return null; }
    const o = src.clone();
    if (FOOT.has(name)) {
      const box = new THREE.Box3().setFromObject(src), c = box.getCenter(new THREE.Vector3()), sp = src.getWorldPosition(new THREE.Vector3());
      o.traverse(k => { if (k.isMesh) { k.geometry = k.geometry.clone(); k.geometry.translate(-(c.x - sp.x), -(box.min.y - sp.y), -(c.z - sp.z)); } });
    }
    o.position.set(pos[0], pos[1], pos[2]); o.rotation.set(0, yaw, 0); group.add(o); return o;
  };
  const yawTo = f => Math.atan2(f[0], f[2]);
  const P = camp.props;
  for (const s of camp.seats) place(s.id === 'chairA' ? 'chairA' : 'chairB', s.pos, yawTo(s.facing));
  place('cooler', P.cooler.pos, P.cooler.yaw * Math.PI / 180);
  place('lantern', P.lantern.pos, 0.4);
  place('waterJug', P.waterJug.pos, 2.2);
  // (the caustic the jug's water throws into its shadow on the sand when the sun is on it)
  const causticK = uniform(0), causticMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.32), propMats.caustic(causticK));
  causticMesh.rotation.x = -Math.PI / 2; causticMesh.renderOrder = 3; group.add(causticMesh);
  const jugAt = new THREE.Vector3(...P.waterJug.pos);
  const rest = {
    // (on the lid itself, the buns beside the hot dogs rather than over them)
    hotdogPack: place('hotdogPack', [P.hotdogPack.pos[0], P.cooler.lidY, P.hotdogPack.pos[2]], 0.2), buns: place('buns', [P.buns.pos[0], P.cooler.lidY, P.buns.pos[2]], -0.05), matches: place('matches', [P.matches.pos[0], P.cooler.lidY, P.matches.pos[2]], 0.6),
  };
  // the forks: from the handle on the sand to the tines over the lid
  for (const f of P.roastingSticks) {
    POSED[f.id] = new THREE.Matrix4().makeTranslation(0, -f.length / 2, 0);
    const o = place('fork', f.handle, 0); if (!o) continue;
    const d = new THREE.Vector3(f.tip[0] - f.handle[0], f.tip[1] - f.handle[1], f.tip[2] - f.handle[2]).normalize();
    o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
    rest[f.id] = o;
  }
  // ---- the hot dogs taken from the pack: each frank a mesh of its own (scenes/props.ts lays five side by side across the
  // pack, 22 mm apart, in one 'frank' primitive), gone from its well the moment the campers' layer has it in a hand (the
  // hold's start in data/people/anim-<actor>.json's attachments, where it sits in that well; else the skewer's start), so
  // a taken frank is never seen twice. Which one: the campers' bake's rule, worked out from the data: the skewers take the
  // pack's outermost franks, each the one nearer where its taker crouches. Between the first skewer's start and the first
  // hold the film is peeled back to the rim away from the takers, crumpled, and set down on the lid beyond that rim, so
  // neither hand reaches through it.
  const hotdogs = await takenFranks(ctx, rest.hotdogPack, matFor('frank'), matFor('film'));
  // ---- the tent: its still parts and the rainfly's cloth
  const T = camp.tent, tyaw = yawTo(T.door);
  const tent = place('tent', T.centre, tyaw);
  const vat = await loadVat('data/desert/tent-fly.json');
  const geo = vat.geometry;
  // (the sheet's weave: metres along its rows and columns, measured over its rest pose, for the ripstop and the stitches)
  {
    const P = geo.getAttribute('position'), n1 = Math.round(Math.sqrt(P.count)), uv = new Float32Array(P.count * 2);
    const d = (a, b) => Math.hypot(P.getX(a) - P.getX(b), P.getY(a) - P.getY(b), P.getZ(a) - P.getZ(b));
    for (let i = 0; i < n1; i++) for (let j = 0; j < n1; j++) { const k = i * n1 + j; uv[k * 2] = j ? uv[(k - 1) * 2] + d(k, k - 1) : 0; uv[k * 2 + 1] = i ? uv[(k - n1) * 2 + 1] + d(k, k - n1) : 0; }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }
  // (the fly's strain where it settled: where it is slack across its pull, it wrinkles along it)
  try { const st = await loadPack('data/desert/tent-fly.strain'); geo.setAttribute('strain', new THREE.BufferAttribute(new Float32Array(st.get('strain')), 4)); }
  catch (e) { console.warn('no tent-fly.strain (npm run bake -- props)', e); geo.setAttribute('strain', new THREE.BufferAttribute(new Float32Array(geo.getAttribute('position').count * 4), 4)); }
  const flyMat = fabrics.fly(vat);
  const fly = new THREE.Mesh(geo, flyMat); fly.castShadow = true; fly.receiveShadow = true; fly.frustumCulled = false;
  fly.position.set(...T.centre); fly.rotation.y = tyaw; group.add(fly);
  const toWorld = (x, y, z) => new THREE.Vector3(x, y, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), tyaw).add(new THREE.Vector3(...T.centre));
  // the zips' sliders, parked at the foot of each door's track, their pulls hanging
  {
    const slider = new THREE.BoxGeometry(0.011, 0.02, 0.007), tab = new THREE.BoxGeometry(0.008, 0.032, 0.0015);
    const metal = matFor('steel'), black = matFor('clip');
    for (const [w, hgt, y0, out] of [[0.52, 1.04, 0.15, 0.06], [0.47, 0.98, 0.13, 0.0]]) for (const sx of [1, -1]) {
      const x = sx * (w * Math.sqrt(Math.max(0, 1 - (y0 / hgt) ** 2)) + 0.009), z = 0.98 + out;
      const s1 = new THREE.Mesh(slider, metal); s1.position.copy(toWorld(x, y0, z)); s1.rotation.y = tyaw; s1.castShadow = true; group.add(s1);
      const t1 = new THREE.Mesh(tab, black); t1.position.copy(toWorld(x, y0 - 0.024, z + 0.004)); t1.rotation.set(0.15, tyaw, 0); t1.castShadow = true; group.add(t1);
    }
  }
  // the guy lines: from the fly's sides and back to hook stakes 2.05 m out, each through a tensioner 18 cm above its stake
  // (the line doubled back through it), the stake driven in at a slant away from the tent
  const guyMat = new THREE.MeshStandardNodeMaterial({ color: new THREE.Color('#d8cfb8'), roughness: 0.7 });
  const stakeMat = matFor('stake'), tensMat = matFor('tensioner');
  // (the guy tails swing in the world frame: the breeze's way turned back from the tent's frame)
  const ty = Math.atan2(camp.tent.door[0], camp.tent.door[2]), cy = Math.cos(ty), sy = Math.sin(ty);
  const guyTailMat = top => swingMat('#d8cfb8', 0.7, uniform(top), 0.09, tentWind, d => vec3(d.x.mul(cy).add(d.y.mul(sy)), 0, d.x.mul(-sy).add(d.y.mul(cy))));
  const line = (a, b, r = 0.0016) => { const d = b.clone().sub(a), L = d.length(), m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, L, 5), guyMat); m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); group.add(m); return m; };
  for (const [lx, lz] of [[1, 0], [-1, 0], [0, -1]]) {
    // (from the guy-out point on the fly, mid-height on its side: scenes/tent.ts's guyAt)
    const at = toWorld(lx * 0.949, 0.849, lz * 0.949), st = toWorld(lx * 2.05, 0, lz * 2.05);
    st.y = ctx.heightAt?.(st.x, st.z) ?? camp.groundAt(st.x, st.z);
    const top = st.clone().add(new THREE.Vector3(0, 0.035, 0)), dir = at.clone().sub(top).normalize(), tens = top.clone().addScaledVector(dir, 0.18);
    // (the cord sags a little between the fly and the tensioner, as a lightly pulled cord does: 1.5 % of its length)
    const chord = tens.clone().sub(at), sagged = new THREE.CatmullRomCurve3(Array.from({ length: 9 }, (_, k) => { const u = k / 8; return at.clone().addScaledVector(chord, u).add(new THREE.Vector3(0, -0.06 * chord.length() * 0.25 * 4 * u * (1 - u), 0)); }));
    const cord = new THREE.Mesh(new THREE.TubeGeometry(sagged, 16, 0.0016, 5, false), guyMat); cord.castShadow = true; group.add(cord);
    line(tens, top); line(tens.clone().add(new THREE.Vector3(0.006, 0, 0)), top.clone().add(new THREE.Vector3(0.006, 0, 0)), 0.0013);
    const tm = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.03, 0.006), tensMat); tm.position.copy(tens); tm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); tm.castShadow = true; group.add(tm);
    // (the cord's tail past the tensioner, 9 cm, hanging loose and swinging)
    {
      const tail = new THREE.CatmullRomCurve3([tens.clone().add(new THREE.Vector3(0.008, -0.012, 0)), tens.clone().add(new THREE.Vector3(0.012, -0.05, 0.004)), tens.clone().add(new THREE.Vector3(0.01, -0.1, 0.006))]);
      const tg = new THREE.TubeGeometry(tail, 10, 0.0015, 4, false);
      tg.translate(-tens.x, -tens.y, -tens.z);
      const c = tens.y - 0.012, tmesh = new THREE.Mesh(tg, guyTailMat(c - tens.y)); tmesh.position.copy(tens); group.add(tmesh);
    }
    // the stake: a round hook stake, driven in leaning away from the line's pull, its hook over the loop
    const away = new THREE.Vector3(st.x - T.centre[0], 0, st.z - T.centre[2]).normalize();
    const path = new THREE.CatmullRomCurve3([st.clone().addScaledVector(away, 0.09).add(new THREE.Vector3(0, -0.17, 0)), st.clone().addScaledVector(away, 0.02), st.clone().add(new THREE.Vector3(0, 0.035, 0)), st.clone().addScaledVector(away, -0.012).add(new THREE.Vector3(0, 0.045, 0)), st.clone().addScaledVector(away, -0.025).add(new THREE.Vector3(0, 0.032, 0))]);
    const stake = new THREE.Mesh(new THREE.TubeGeometry(path, 12, 0.0032, 6, false), stakeMat); stake.castShadow = true; group.add(stake);
  }
  const tmp = new THREE.Matrix4();
  return {
    group, glow,
    update(t, dt = 0.016) {
      time.value = phaseAt(t);
      // (the seat meets the sitter where the campers' layer says their lowest point is; without it, the model's own sag,
      // which the seated poses were made against)
      for (const id of ['chairA', 'chairB']) {
        const c = ctx.seatContact?.[id], load = c ? c.load : (loadAt(id, t) + loadAt(id, t - 0.25) + loadAt(id, t - 0.5)) / 3;
        const full = c && c.at ? Math.min(1.25, Math.max(0.45, (c.depth + 0.005) / Math.max(0.01, sagAt(c.at[0], c.at[1])))) : 1;
        const l = Number.isFinite(load) ? load : 0;
        seatGive[id].sag.value = 0.45 + (full - 0.45) * l; seatGive[id].back.value = l;
      }
      amp.value = Math.min(1.6, Math.max(0.5, (camp.windAt(t).speed / meanW) ** 1.3));
      // (the breeze at the tent for the panels' breathing: story time, the gust's strength over the last second, and the
      // way the air moves in the tent's own frame)
      {
        let g = 0; for (let k = 0; k < 5; k++) g += Math.min(1.4, Math.max(0, (camp.windAt(t - k * 0.25).speed / meanW - 0.85) / 0.6)) / 5;
        const w = camp.windAt(t), br = (w.bearing ?? 160) * Math.PI / 180, wx = Math.sin(br), wz = -Math.cos(br), c = Math.cos(-tyawFly), s2 = Math.sin(-tyawFly);
        tentWind.t.value = t; tentWind.gust.value = g; tentWind.speed.value = w.speed / meanW; tentWind.dir.value.set(wx * c + wz * s2, -wx * s2 + wz * c);
      }
      fabrics.update(ctx.sky);
      {
        // the light the water passes, blued by the wall, in the jug's shadow: the shadow of the water (its top 19 cm up)
        // runs from the jug's far side away from the sun; none when the tent's dome stands between the jug and the sun
        const S = ctx.sky?.state; const el = S ? S.sunAlt : 0;
        let k = 0;
        if (S && el > 0.03) {
          const hx = -S.sunDir.x, hz = -S.sunDir.z, hl = Math.hypot(hx, hz) || 1, ux = hx / hl, uz = hz / hl;
          const len = Math.min(1.6, 0.19 / Math.tan(el)), mid = 0.09 + len * 0.5;
          const cx = jugAt.x + ux * mid, cz = jugAt.z + uz * mid;
          // (at the close-up ground's drawn depth: terrain.js lifts it 32 mm for its relief march, so the sand reads at groundAt)
          causticMesh.position.set(cx, (ctx.heightAt?.(cx, cz) ?? jugAt.y) + 0.035, cz);
          causticMesh.rotation.z = Math.atan2(ux, uz); causticMesh.scale.set(1, len / 0.32, 1);
          // (the tent's dome as an ellipsoid round its centre, its fly reaching 1.3 m out and 1.25 m up)
          const o = [(jugAt.x - T.centre[0]) / 1.3, (jugAt.y + 0.1 - T.centre[1]) / 1.25, (jugAt.z - T.centre[2]) / 1.3], d = [S.sunDir.x / 1.3, S.sunDir.y / 1.25, S.sunDir.z / 1.3];
          const A = d[0] ** 2 + d[1] ** 2 + d[2] ** 2, B = 2 * (o[0] * d[0] + o[1] * d[1] + o[2] * d[2]), C = o[0] ** 2 + o[1] ** 2 + o[2] ** 2 - 1, disc = B * B - 4 * A * C;
          const blocked = disc > 0 && (-B + Math.sqrt(disc)) > 0 && o[1] * 1.25 + T.centre[1] > -1;
          k = blocked ? 0 : S.sunLux * 0.1 * Math.min(1, el * 6);
        }
        causticK.value = k; causticMesh.visible = k > 0;
      }
      hotdogs?.update(t);
      // a prop in hand where the campers' layer says; otherwise at its rest
      for (const [id, o] of Object.entries(rest)) {
        if (!o) continue;
        const M = ctx.propPose?.[id];
        if (M) { o.matrixAutoUpdate = false; tmp.copy(M); if (POSED[id]) tmp.multiply(POSED[id]); o.matrix.copy(tmp); o.matrixWorldNeedsUpdate = true; }
        else if (!o.matrixAutoUpdate) { o.matrixAutoUpdate = true; o.updateMatrix(); }
      }
    },
  };
}

// The pack's franks one by one, and its film peeled back as the first is taken: { update(t), franks: [{ mesh, at, hideAt,
// food }] } (story time: any t, in any order). Null when the pack or its franks are not there.
async function takenFranks(ctx, pack, frankMat, filmMat) {
  if (!pack) return null;
  let frankMesh = null, filmMesh = null;
  pack.traverse(o => { if (o.isMesh && o.material === frankMat) frankMesh = o; else if (o.isMesh && o.material === filmMat) filmMesh = o; });
  const g = frankMesh?.geometry, idx = g?.index, P = g?.getAttribute('position');
  if (!idx || !P) return null;
  // (each triangle to the frank whose middle is nearest across the pack: the five lie evenly over the franks' extent in z)
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < idx.count; i++) { const z = P.getZ(idx.getX(i)); lo = Math.min(lo, z); hi = Math.max(hi, z); }
  const N = 5, mid = k => lo + (hi - lo) * (k + 0.5) / N, tris = Array.from({ length: N }, () => []);
  let yTop = -Infinity;
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i), b = idx.getX(i + 1), c = idx.getX(i + 2), z = (P.getZ(a) + P.getZ(b) + P.getZ(c)) / 3;
    tris[Math.max(0, Math.min(N - 1, Math.round((z - lo) / (hi - lo) * N - 0.5)))].push(a, b, c);
    yTop = Math.max(yTop, P.getY(a), P.getY(b), P.getY(c));
  }
  const yMid = yTop / 2;
  pack.updateMatrixWorld(true);
  const franks = tris.map((list, k) => {
    const geo = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(g.attributes)) geo.setAttribute(name, attr);
    geo.setIndex(list); geo.computeBoundingSphere();
    const mesh = frankMesh.clone(); mesh.geometry = geo; frankMesh.parent.add(mesh);
    const at = mesh.localToWorld(new THREE.Vector3(0, yMid, mid(k)));
    return { mesh, at, hideAt: Infinity, food: null };
  });
  frankMesh.parent.remove(frankMesh);
  // ---- who takes which, and when
  const acts = [...(ctx.actions?.actions ?? [])].sort((p, q) => p.t0 - q.t0);
  const skewers = acts.filter(a => a.kind === 'skewer' && a.target?.from === 'hotdogPack' && a.target?.food).sort((p, q) => String(p.target.food).localeCompare(String(q.target.food)));
  if (!skewers.length) return { franks, update() {} };
  // (where each taker is as it skewers: the last place its timeline put it at or before the skewer's start)
  const stance = s => { let at = null; for (const a of acts) { if (a.t0 > s.t0) break; if (a.actor === s.actor && Array.isArray(a.target?.at)) at = a.target.at; } return at; };
  const spots = skewers.map(stance);
  const known = spots.filter(Boolean), cx = known.reduce((a, p) => a + p[0], 0) / Math.max(1, known.length), cz = known.reduce((a, p) => a + p[p.length - 1], 0) / Math.max(1, known.length);
  // (the outermost franks, as many as there are skewers; then each skewer the one of them nearer its taker: the pairing
  // with the least distance in all, tried every way for up to six)
  const outer = franks.map((f, k) => k).sort((p, q) => Math.abs(q - (N - 1) / 2) - Math.abs(p - (N - 1) / 2) || p - q).slice(0, skewers.length);
  const dist = (i, k) => { const at = spots[i] ?? [cx, cz]; return Math.hypot(franks[k].at.x - at[0], franks[k].at.z - at[at.length - 1]); };
  let best = outer, bestD = Infinity;
  const permute = (left, got) => {
    if (!left.length) { const d = got.reduce((a, k, i) => a + dist(i, k), 0); if (d < bestD) { bestD = d; best = got; } return; }
    left.forEach((k, j) => permute([...left.slice(0, j), ...left.slice(j + 1)], [...got, k]));
  };
  if (outer.length <= 6) permute(outer, []);
  const order = best;
  // (the hand holds, from the campers' anim headers: the first hold in a hand of that food is the moment it leaves its well)
  const holds = new Map();
  await Promise.all([...new Set(skewers.map(s => s.actor))].map(async actor => {
    try {
      const h = await fetch(`data/people/anim-${actor}.json`).then(r => (r.ok ? r.json() : null));
      for (const a of h?.attachments ?? []) if (a.hand && /^hotdog/.test(a.item) && !(holds.get(a.item) <= a.t0)) holds.set(a.item, a.t0);
    } catch (e) { console.warn('props: no anim header for', actor, e); }
  }));
  skewers.forEach((s, i) => { const f = franks[order[i]]; if (!f) return; f.food = s.target.food; f.hideAt = holds.get(s.target.food) ?? s.t0; });
  // (the film: peeled back from the near rim toward the far one, where it ends up crumpled in a heap along that rim; its
  // frame's z across the pack)
  let peel = null;
  if (filmMesh) {
    const fp = filmMesh.geometry.getAttribute('position'); let zlo = Infinity, zhi = -Infinity;
    for (let i = 0; i < fp.count; i++) { const z = fp.getZ(i); zlo = Math.min(zlo, z); zhi = Math.max(zhi, z); }
    // (which edge the takers are on, from their middle across the pack: the film and franks share a frame)
    const local = filmMesh.parent.worldToLocal(new THREE.Vector3(cx, franks[0].at.y, cz)), near = local.z > (zlo + zhi) / 2;
    const t0 = Math.min(...skewers.map(s => s.t0)), t1 = Math.max(t0 + 0.3, Math.min(...franks.map(f => f.hideAt)) - 0.1);
    // (peeled over the first seven tenths; then lifted off over the rim and set down on the lid just beyond it: across by
    // the heap's width, the tray's wall and a gap, and down by the rim's height over the pack's foot)
    const keep = 0.18, far = near ? zlo : zhi, away = near ? -1 : 1;
    const off = { z: away * ((zhi - zlo) * keep + 0.012), y: -(yTop * 0.5) };
    peel = { ...crumpledFilm(filmMesh, far, near ? zhi : zlo, keep), t0, t1, tp: t0 + 0.7 * (t1 - t0), off, base: filmMesh.position.clone(), last: -1 };
  }
  return {
    franks,
    update(t) {
      for (const f of franks) f.mesh.visible = t < f.hideAt;
      if (peel) {
        const u = Math.min(1, Math.max(0, (t - peel.t0) / (peel.tp - peel.t0))), e = u * u * (3 - 2 * u);
        if (e !== peel.last) { peel.set(e); peel.last = e; }
        // (lifted over the rim, then down onto the lid)
        const v = Math.min(1, Math.max(0, (t - peel.tp) / (peel.t1 - peel.tp))), across = v * v * (3 - 2 * v), lift = Math.sin(Math.PI * Math.min(1, v * 1.2)) * 0.012;
        peel.mesh.position.set(peel.base.x, peel.base.y + peel.off.y * across + lift, peel.base.z + peel.off.z * across);
      }
    },
  };
}

// The pack's film from flat over the franks (e = 0) to peeled back and crumpled along one rim (e = 1): a copy of the film's
// own triangles (its geometry is shared with the pack's other parts) whose every point has a place in each state. Crumpled:
// the film drawn in toward the far rim to `keep` of its width, its slack thrown up into folds across it, irregular in
// spacing and height and leaning, crinkled finely in every direction, and laid over what is under it there (the last
// frank, the tray's rim), so it never sinks into it. Between the two the film slides back over the franks, its folds rising
// as it gathers. Deterministic (a seeded noise), so the page lands on the same heap at any time.
function crumpledFilm(mesh, far, nearEdge, keep) {
  const src = mesh.geometry, P = src.getAttribute('position'), N = src.getAttribute('normal'), idx = src.index;
  // (its own vertices: the ones its triangles use)
  const map = new Map(), used = [];
  const tri = new Uint32Array(idx.count);
  for (let i = 0; i < idx.count; i++) { const v = idx.getX(i); let k = map.get(v); if (k === undefined) { k = used.length; map.set(v, k); used.push(v); } tri[i] = k; }
  const n = used.length, flat = new Float32Array(n * 3), flatN = new Float32Array(n * 3), uvs = src.getAttribute('uv') ? new Float32Array(n * 2) : null;
  used.forEach((v, k) => { flat.set([P.getX(v), P.getY(v), P.getZ(v)], k * 3); if (N) flatN.set([N.getX(v), N.getY(v), N.getZ(v)], k * 3); if (uvs) uvs.set([src.getAttribute('uv').getX(v), src.getAttribute('uv').getY(v)], k * 2); });
  // (the film's top as laid: its highest point over a fine grid, what the heap must lie on)
  let x0 = Infinity, x1 = -Infinity; for (let k = 0; k < n; k++) { x0 = Math.min(x0, flat[k * 3]); x1 = Math.max(x1, flat[k * 3]); }
  const z0 = Math.min(far, nearEdge), z1 = Math.max(far, nearEdge), GX = 96, GZ = 48, top = new Float32Array(GX * GZ).fill(-Infinity);
  const cell = (x, z) => [Math.max(0, Math.min(GX - 1, Math.floor((x - x0) / (x1 - x0 + 1e-9) * GX))), Math.max(0, Math.min(GZ - 1, Math.floor((z - z0) / (z1 - z0 + 1e-9) * GZ)))];
  for (let k = 0; k < n; k++) { const [i, j] = cell(flat[k * 3], flat[k * 3 + 2]); top[j * GX + i] = Math.max(top[j * GX + i], flat[k * 3 + 1]); }
  for (let j = 0; j < GZ; j++) for (let i = 0; i < GX; i++) if (!Number.isFinite(top[j * GX + i])) { let b = -Infinity; for (let d = 1; d < 6 && !Number.isFinite(b); d++) for (let a = -d; a <= d; a++) for (let c = -d; c <= d; c++) { const ii = i + a, jj = j + c; if (ii >= 0 && jj >= 0 && ii < GX && jj < GZ) b = Math.max(b, top[jj * GX + ii]); } top[j * GX + i] = b; }
  const topAt = (x, z) => { const [i, j] = cell(x, z); let m = top[j * GX + i]; for (const [a, c] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ii = i + a, jj = j + c; if (ii >= 0 && jj >= 0 && ii < GX && jj < GZ) m = Math.max(m, top[jj * GX + ii]); } return m; };
  // (a smooth seeded value noise, -1..1)
  const H = (a, b, c) => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return (s - Math.floor(s)) * 2 - 1; };
  const vn = (x, y, z) => {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), fx = x - ix, fy = y - iy, fz = z - iz;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), sz = fz * fz * (3 - 2 * fz), L = (a, b, t) => a + (b - a) * t;
    const c = (a, b, d) => H(ix + a, iy + b, iz + d);
    return L(L(L(c(0, 0, 0), c(1, 0, 0), sx), L(c(0, 1, 0), c(1, 1, 0), sx), sy), L(L(c(0, 0, 1), c(1, 0, 1), sx), L(c(0, 1, 1), c(1, 1, 1), sx), sy), sz);
  };
  const W = z1 - z0, dir = Math.sign(nearEdge - far);
  const crumpled = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) {
    const x = flat[k * 3], y = flat[k * 3 + 1], z = flat[k * 3 + 2], w = Math.abs(z - far) / W;   // (0 at the far rim, 1 at the near)
    // drawn in toward the far rim, the slack in folds: their phase wanders along the pack, so they are not parallel
    const zc = far + dir * W * keep * (w + 0.12 * vn(x * 30, w * 4, 1.3));
    const ph = w * 7.5 + 1.4 * vn(x * 18, w * 3, 5.1) + 0.6 * vn(x * 45, w * 9, 2.2);
    const fold = Math.pow(0.5 + 0.5 * Math.sin(ph * Math.PI * 2), 1.6) * (0.55 + 0.45 * vn(x * 22, w * 5, 8.4));
    // (the heap highest a little in from the rim, lower along its ends; leaning one way and another)
    const heap = Math.sin(Math.PI * Math.min(1, w * 1.15 + 0.05)) * (0.75 + 0.25 * vn(x * 9, 0.5, 3.3));
    const lift = 0.002 + 0.011 * fold * heap + 0.0025 * Math.abs(vn(x * 70, w * 40, 9.9));
    const xc = x + 0.004 * vn(x * 40, w * 25, 4.4) * (0.4 + w);
    const lean = 0.004 * vn(x * 12, w * 2, 6.6) * fold;
    const zz = zc + lean + 0.0025 * vn(x * 60, w * 30, 7.7);
    crumpled[k * 3] = xc; crumpled[k * 3 + 1] = Math.max(y, topAt(xc, zz)) + lift; crumpled[k * 3 + 2] = zz;
  }
  // its normals, crumpled, from its own triangles
  const geo = new THREE.BufferGeometry();
  geo.setIndex(new THREE.BufferAttribute(tri, 1));
  const pos = new THREE.BufferAttribute(Float32Array.from(crumpled), 3); geo.setAttribute('position', pos);
  geo.computeVertexNormals(); const crumN = Float32Array.from(geo.getAttribute('normal').array);
  pos.array.set(flat); geo.getAttribute('normal').array.set(flatN.some(v => v) ? flatN : crumN);
  if (uvs) geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.computeBoundingSphere();
  mesh.geometry = geo;
  const nrm = geo.getAttribute('normal');
  return {
    mesh,
    set(e) {
      // (sliding back first, the folds rising as it gathers)
      const a = pos.array, b = nrm.array, ez = Math.min(1, e * 1.25), ey = Math.max(0, (e - 0.2) / 0.8);
      for (let k = 0; k < n; k++) {
        const o = k * 3;
        a[o] = flat[o] + (crumpled[o] - flat[o]) * ez; a[o + 2] = flat[o + 2] + (crumpled[o + 2] - flat[o + 2]) * ez;
        a[o + 1] = Math.max(flat[o + 1], topAt(a[o], a[o + 2])) * (1 - ey) + crumpled[o + 1] * ey;
        let nx = flatN[o] + (crumN[o] - flatN[o]) * e, ny = flatN[o + 1] + (crumN[o + 1] - flatN[o + 1]) * e, nz = flatN[o + 2] + (crumN[o + 2] - flatN[o + 2]) * e;
        const l = Math.hypot(nx, ny, nz) || 1; b[o] = nx / l; b[o + 1] = ny / l; b[o + 2] = nz / l;
      }
      pos.needsUpdate = true; nrm.needsUpdate = true; geo.computeBoundingSphere();
    },
  };
}
