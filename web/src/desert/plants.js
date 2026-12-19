// The desert's plants in the page: every plant in data/desert/plants.json (bake-plants.mjs: desertscatter over the land
// field), drawn by distance in three ways, all from Daedala's desertplant builder (built here, in workers, with the op's own
// code: 'daedala/desert'):
//   close (lod 0, within a few metres): whole plants with their spines as needles, built on demand;
//   the middle distance (lod 1): instanced meshes, one per variant and material; the cholla's and the barrel's spines as a
//     soft shell that glows against the sun; leaves as cards cut from the desert sprays' atlas (the twig op, baked by bake);
//   far: impostors (daedala/nodes/impostor), baked here from the lod 1 meshes, every one in one draw.
// The breeze (ctx.wind(t)) sways the limber parts: ocotillo canes and palo verde twigs most, saguaros hardly at all. Leaves
// and spines let the sun through when it is behind them. The scene's lights (the sun, the sky, the fire) light them all.
//
//   const plants = await createPlants(ctx)            ctx: main.js's (camera, renderer, wind, lights; heightAt(x, z) if the
//                                                     terrain gives one, else the baked heights)
//   scene.add(plants.group); each frame plants.update(t, camera)
//   plants.stats -> { near, mid, far, variants }; plants.setVisible(species, on)
import * as THREE from 'three/webgpu';
import { mx_noise_float, normalWorld, normalLocal, transformNormalToView, Fn, attribute, uniform, uniformArray, vec2, vec3, vec4, float, int, texture, uv, positionLocal, positionWorld, cameraPosition, normalize, dot, max, min, mix, clamp, pow, fract, abs, sin, smoothstep, fwidth, log2, select, step, sqrt, floor } from 'three/tsl';
import { bakeImpostors, createImpostors, captureMaterials, ditherKeep } from 'daedala/nodes/impostor';

// what each part is coloured (sRGB), species by species; parts as daedala/desert PART
const P = { skin: 0, cork: 1, bark: 2, spine: 3, fruit: 4, flower: 5, cavity: 6, felt: 7, card: 8, fuzz: 9, pad: 10, pod: 11, leaf: 12, dead: 13 };
const PALETTE = {
  saguaro: { skin: '#6d7b52', cork: '#6b5f51', cavity: '#120f0c', felt: '#a8977a', fruit: '#7a2a2a', spine: '#8f897e', dead: '#4a4038', bark: '#6b5f51' },
  teddybear: { skin: '#6f7a48', dead: '#2b241e', spine: '#dcc68e', fuzz: '#cdb57c', cork: '#3a3029', bark: '#3a3029' },
  chainfruit: { skin: '#72805a', dead: '#3c332b', fruit: '#7e9a50', spine: '#b3ad8c', fuzz: '#9fa07e', bark: '#3c332b' },
  pricklypear: { pad: '#6c875c', cork: '#7a6a52', fruit: '#7c1e4c', spine: '#ece4c4', skin: '#6c875c', bark: '#7a6a52' },
  ocotillo: { bark: '#66675a', leaf: '#5f8a2e', spine: '#8a8270', card: '#5f8a2e' },
  barrel: { skin: '#4e6a37', fruit: '#d9b43e', flower: '#e2762a', spine: '#9a5a3e', fuzz: '#9c6a4c', bark: '#4e6a37' },
  paloverde: { bark: '#9ca65a', cork: '#7a786a', card: '#86904a', pod: '#b8a060' },
  mesquite: { bark: '#3a3027', pod: '#c9b06e', card: '#607250', cork: '#3a3027' },
  creosote: { bark: '#625b50', card: '#56613a' },
  brittlebush: { bark: '#7a7264', flower: '#7e6a52', card: '#969b8c' },
};
// spines by kind: 0 the species' own, 1 grey and dead, 2 red-tan (a barrel's hooked centrals), 3 white (its radials)
const SPINES = ['#000000', '#79746b', '#9a5a3e', '#ddd6c8'];
// how far each lasts: lod 0 within near (m), lod 1 within mid, impostors within far; big plants hold their detail further
const SIZE = { saguaro: 'big', paloverde: 'big', mesquite: 'big', ocotillo: 'big', chainfruit: 'mid', teddybear: 'small', creosote: 'small', brittlebush: 'small', barrel: 'small', pricklypear: 'small' };
const RANGE = { big: [9, 70, 1200], mid: [7, 45, 700], small: [6, 30, 420] };
// how much the breeze moves each species' limber parts (m at sway 1, at 2 m/s)
// how much light the leaves let through (felted brittlebush little), and how bright a backlit cactus's spines rim it
const TRANS = { brittlebush: 0.04, creosote: 0.1, paloverde: 0.3, mesquite: 0.25, ocotillo: 0.35 };
const RIM = { saguaro: 1.5, barrel: 1.4, pricklypear: 0.8, teddybear: 0.8, chainfruit: 0.8 };
const SWAY = { saguaro: 0.006, teddybear: 0.01, chainfruit: 0.02, pricklypear: 0.012, ocotillo: 0.16, barrel: 0, paloverde: 0.07, mesquite: 0.06, creosote: 0.05, brittlebush: 0.04 };

const lin = hex => new THREE.Color(hex);   // three keeps colours linear; a hex string is read as sRGB

export async function createPlants(ctx, { url = 'data/desert/plants.json', workers = 3 } = {}) {
  const { renderer } = ctx, base = url.replace(/[^/]*$/, '');
  const json = await (await fetch(url)).json();
  const group = new THREE.Group(); group.name = 'plants';

  // ---- shared uniforms: time, the breeze (world xz, m/s) and gusts, the sun for light through leaves and spines
  const U = { time: uniform(0), wind: uniform(new THREE.Vector2(0.5, 1.4)), gust: uniform(0), sunDir: uniform(new THREE.Vector3(0, 1, 0)), sunColor: uniform(new THREE.Color(1, 1, 1)), sway: uniform(1) };

  // ---- the sprays' atlas
  const loader = new THREE.TextureLoader();
  const tex = async f => { const t = await loader.loadAsync(base + f); t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true; return t; };
  const [atlasA, atlasB] = await Promise.all([tex(json.atlas.a), tex(json.atlas.b)]);
  const [COLS, ROWS] = json.atlas.cells, texSize = vec2(json.atlas.res[0], json.atlas.res[1]);

  // ---- materials, one set per species
  const a0 = attribute('a0', 'vec4'), a1 = attribute('a1', 'vec4');
  // the breeze: limber parts move with the wind and its gusts, a slow lean and a quicker flutter, phase by place
  const swayNode = amp => Fn(() => {
    const s = a0.w, p = positionLocal, ph = dot(p.xz, vec2(0.37, 0.23)).add(p.y.mul(0.6));
    const w = U.wind, speed = w.length().max(0.01), k = s.mul(s).mul(amp).mul(U.sway).mul(speed.div(2));
    const lean = float(0.55).add(U.gust.mul(0.6)).add(sin(U.time.mul(0.9).add(ph)).mul(0.25));
    const flutter = sin(U.time.mul(3.1).add(ph.mul(2.3))).mul(0.18).add(sin(U.time.mul(7.3).add(ph.mul(5.1))).mul(0.06));
    const d = w.div(speed), off = d.mul(k.mul(lean.add(flutter)));
    return p.add(vec3(off.x, k.mul(lean).mul(-0.15), off.y));
  })();
  const backlit = Fn(() => max(dot(normalize(positionWorld.sub(cameraPosition)), U.sunDir), 0))();
  const pal = sp => {
    const c = PALETTE[sp], col = name => lin(c[name] ?? c.skin ?? c.bark ?? '#808080');
    const arr = Object.keys(P).map(k => col(k));
    return { arr, node: uniformArray(arr, 'color'), col };
  };
  const materials = {};
  for (const sp of Object.keys(PALETTE)) {
    const pl = pal(sp), amp = SWAY[sp];
    const part = int(a0.x.add(0.5)), along = a1.x, crest = a1.y, tone = a1.z;
    // ---- bodies: green skin shaded by the ribs (the grooves darker), areoles as felt dots along the crests close up, cork,
    // bark with its nodes, fruit and flowers
    const body = new THREE.MeshStandardNodeMaterial({ roughness: 0.75, metalness: 0 });
    body.positionNode = amp ? swayNode(amp) : positionLocal;
    body.colorNode = Fn(() => {
      let c = pl.node.element(part).toVar();
      const isCactus = part.equal(P.skin).or(part.equal(P.pad));
      // pleats: the grooves in shade and dustier, the crests catching light
      c.assign(select(isCactus, c.mul(mix(0.72, 1.1, crest)), c));
      c.assign(c.mul(float(0.86).add(tone.mul(0.28))));
      if (sp === 'saguaro' || sp === 'barrel') {
        // areoles: a felt dot every 2.5 to 3 cm along each crest, fading out where they would be smaller than a pixel
        const sp0 = sp === 'saguaro' ? 0.025 : 0.03, f = abs(fract(along.div(sp0)).sub(0.5)), dot0 = smoothstep(0.22, 0.08, f).mul(smoothstep(0.9, 0.97, crest));
        const fade = float(1).sub(smoothstep(0.004, 0.012, fwidth(along)));
        c.assign(mix(c, pl.col('felt').toArray ? vec3(...pl.col('felt').toArray()) : c, dot0.mul(fade).mul(select(isCactus, float(0.85), float(0)))));
        // the old foot weathered grey, the skin paler and dustier low down
        c.assign(mix(c, c.mul(vec3(1.05, 1.0, 0.92)), smoothstep(1.2, 0, along).mul(0.3)));
      }
      if (sp === 'saguaro') {
        const pw = positionWorld, skin = select(part.equal(P.skin), float(1), float(0));
        // streaks where rain runs down the grooves (darker, stretched up and down the stem)
        const streak = mx_noise_float(vec3(pw.x.mul(11), pw.y.mul(0.28), pw.z.mul(11)));
        c.assign(c.mul(float(1).sub(smoothstep(0.05, 0.55, streak).mul(float(1).sub(crest)).mul(0.28).mul(skin))));
        // dust: low down, and settled in the grooves
        const dust = vec3(0.30, 0.27, 0.2);
        c.assign(mix(c, dust, smoothstep(1.6, 0, along).mul(0.32).add(float(1).sub(crest).mul(0.1)).mul(skin)));
        // scars: corky grey-brown patches where frost, birds or a fall have wounded it
        const sc = mx_noise_float(pw.mul(1.9).add(vec3(17, 3, 5))).add(mx_noise_float(pw.mul(7.3)).mul(0.25));
        c.assign(mix(c, pl.node.element(int(P.cork)), smoothstep(0.58, 0.68, sc).mul(0.85).mul(skin).mul(smoothstep(0.4, 1.0, along))));
      }
      if (sp === 'ocotillo') {
        // canes of one plant differ: greener, greyer or browner bark; paler toward the tips' new growth
        c.assign(mix(c, c.mul(vec3(1.12, 0.96, 0.82)), tone).mul(mix(0.85, 1.12, smoothstep(0, 4, along))));
      }
      if (sp === 'creosote') c.assign(c.mul(float(1).sub(smoothstep(0.42, 0.5, abs(fract(along.div(0.08)).sub(0.5))).mul(0.55))));
      return c;
    })();
    if (sp === 'barrel') {
      // the spine cage seen from a few metres on: red-tan along every crest (where the areoles are), the green in the grooves
      const own = body.colorNode;
      body.colorNode = mix(own, pl.node.element(int(P.spine)).mul(0.9), select(part.equal(P.skin), pow(crest, 2.5).mul(0.7), float(0)));
    }
    if (RIM[sp]) {
      // the spines along a cactus's outline catch the sun behind it: a bright rim at grazing angles
      // (only the outline: grazing angles, and only looking nearly into the sun)
      const V = normalize(cameraPosition.sub(positionWorld)), rim = pow(float(1).sub(abs(dot(normalWorld, V))), 4);
      body.emissiveNode = pl.node.element(int(P.spine)).mul(U.sunColor).mul(pow(backlit, 8).mul(rim).mul(RIM[sp] * 0.3)).mul(float(1).sub(smoothstep(12, 50, positionWorld.sub(cameraPosition).length())).mul(0.85).add(0.15)).mul(select(part.equal(P.skin).or(part.equal(P.pad)), float(1), float(0.3)));
    }
    body.roughnessNode = select(part.equal(P.fruit), float(0.45), select(part.equal(P.skin).or(part.equal(P.pad)), float(0.62), float(0.9)));
    // ---- spines: thin and pale, lit from behind
    const spine = new THREE.MeshStandardNodeMaterial({ roughness: 0.55, side: THREE.DoubleSide });
    spine.positionNode = amp ? swayNode(amp) : positionLocal;
    const spCol = Fn(() => {
      const k = int(a0.z.add(0.5));
      const own = pl.node.element(int(P.spine));
      return select(k.equal(0), own, uniformArray(SPINES.map(lin), 'color').element(k)).mul(float(0.85).add(tone.mul(0.3)));
    })();
    spine.colorNode = spCol;
    spine.emissiveNode = spCol.mul(U.sunColor).mul(pow(backlit, 6).mul(1.4).add(0.02));
    // ---- cards: the atlas cell the point names, coverage cut out (kept as the mip-maps thin it), leaf or wood colour
    const card = new THREE.MeshStandardNodeMaterial({ roughness: 0.7, side: THREE.DoubleSide, alphaTest: 0.5 });
    card.positionNode = amp ? swayNode(amp * 1.2) : positionLocal;
    const cell = int(a0.z.add(0.5)), cx = float(cell.mod(int(COLS))), cy = float(cell.div(int(COLS)));
    const auv = vec2(cx.add(clamp(uv().x, 0.004, 0.996)).div(COLS), cy.add(float(1).sub(clamp(uv().y, 0.004, 0.996))).div(ROWS));
    const A = texture(atlasA, auv), B = texture(atlasB, auv);
    const lod = log2(max(fwidth(auv.x).mul(texSize.x), fwidth(auv.y).mul(texSize.y)).max(1));
    card.opacityNode = A.a.mul(float(1).add(clamp(lod, 0, 6).mul(0.4)));
    const leafCol = pl.node.element(int(P.card)), woodCol = pl.node.element(int(P.bark));
    const cardCol = mix(leafCol.mul(float(0.85).add(A.g.mul(0.3))), woodCol, step(0.5, A.b)).mul(A.r.mul(1.45)).mul(mix(1, 0.7, crest));
    card.colorNode = cardCol;
    card.normalNode = normalize(transformNormalToView(normalLocal));
    // light through the leaves: modest (these are small, thick, waxy or felted leaves, not a maple's)
    card.emissiveNode = cardCol.mul(U.sunColor).mul(B.b).mul(pow(backlit, 4).mul(0.6)).mul(float(1).sub(step(0.5, A.b))).mul(TRANS[sp] ?? 0.3);
    // ---- fuzz: a soft halo of spines round a cholla's joints and a barrel's body, glowing gold against the sun
    const fuzz = new THREE.MeshStandardNodeMaterial({ roughness: 0.6, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    fuzz.positionNode = amp ? swayNode(amp) : positionLocal;
    const fk = int(a0.z.add(0.5)), fk0 = fk.mod(4);
    const fz = pl.node.element(int(P.fuzz)).mul(select(fk0.equal(1), float(0.35), float(1)));
    fuzz.colorNode = fz;
    const streak = Fn(() => {
      const u = uv().x.mul(180), v = uv().y.mul(140), cellv = floor(vec2(u, v)), h = fract(sin(dot(cellv, vec2(12.9898, 78.233))).mul(43758.5453));
      return float(0.55).add(h.mul(0.45));
    })();
    const fop = select(fk0.equal(0), float(0.66), select(fk0.equal(1), float(0.22), select(fk0.equal(2), float(0.2), float(0.32))));
    fuzz.opacityNode = streak.mul(fop).mul(select(fk.greaterThan(3), float(0.45), float(1)));
    fuzz.emissiveNode = fz.mul(U.sunColor).mul(pow(backlit, 3).mul(0.75).add(pow(backlit, 12).mul(0.5)).add(0.03));
    // impostors bake the fuzz as a cut-out (blending does not bake)
    const fuzzBake = captureMaterials({ colorNode: fz, opacityNode: streak.mul(0.9), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.6, translucency: 1 });
    const keep = ditherKeep(attribute('iFade', 'float'));
    const lod1 = Object.fromEntries([[0, body], [1, spine], [2, card], [3, fuzz]].map(([k, m]) => { const c = m.clone(); c.maskNode = keep; return [k, c]; }));
    materials[sp] = { 0: body, 1: spine, 2: card, 3: fuzz, fuzzBake, lod1 };
  }

  // ---- building plants in workers (the op's own builder), lod 1 for every variant now, lod 0 when the camera comes close
  const pool = Array.from({ length: workers }, () => new Worker(new URL('./plants-worker.js', import.meta.url), { type: 'module' }));
  let nextId = 0, rr = 0; const waiting = new Map();
  for (const w of pool) w.onmessage = ({ data }) => { const cb = waiting.get(data.id); waiting.delete(data.id); data.error ? cb.reject(new Error(data.error)) : cb.resolve(data); };
  const build = (species, opts) => new Promise((resolve, reject) => { const id = nextId++; waiting.set(id, { resolve, reject }); pool[rr++ % pool.length].postMessage({ id, species, opts }); });
  // one geometry per material from a built plant
  const splitByMat = d => {
    const n = d.P.length / 3, out = {};
    const tris = [[], [], [], []];
    for (let t = 0; t < d.T.length; t += 3) tris[d.A0[d.T[t] * 4 + 1] | 0].push(d.T[t], d.T[t + 1], d.T[t + 2]);
    for (let m = 0; m < 4; m++) {
      if (!tris[m].length) continue;
      // keep only the points this material uses
      const map = new Int32Array(n).fill(-1), T = tris[m], idx = new Uint32Array(T.length); let k = 0;
      for (let i = 0; i < T.length; i++) { const v = T[i]; if (map[v] < 0) map[v] = k++; idx[i] = map[v]; }
      const Pp = new Float32Array(k * 3), Nn = new Float32Array(k * 3), A0 = new Float32Array(k * 4), A1 = new Float32Array(k * 4), UV = new Float32Array(k * 2);
      for (let v = 0; v < n; v++) { const j = map[v]; if (j < 0) continue; Pp.set(d.P.subarray(v * 3, v * 3 + 3), j * 3); Nn.set(d.N.subarray(v * 3, v * 3 + 3), j * 3); A0.set(d.A0.subarray(v * 4, v * 4 + 4), j * 4); A1.set(d.A1.subarray(v * 4, v * 4 + 4), j * 4); UV.set(d.UV.subarray(v * 2, v * 2 + 2), j * 2); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(Pp, 3)); g.setAttribute('normal', new THREE.BufferAttribute(Nn, 3));
      g.setAttribute('a0', new THREE.BufferAttribute(A0, 4)); g.setAttribute('a1', new THREE.BufferAttribute(A1, 4)); g.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
      g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeBoundingSphere();
      out[m] = g;
    }
    return out;
  };

  // ---- the variants and their instances
  const species = Object.keys(json.variants).filter(s => PALETTE[s]);
  const V = [];          // { sp, k, h, geo1, geo0 (lazy), inst1: { mat: InstancedMesh }, inst0, slot, imp }
  const builds = [];
  for (const sp of species) json.variants[sp].forEach((v, k) => {
    const { seed, height, ...rest } = v, rec = { sp, k, height, opts: { seed, height, ...rest } };
    V.push(rec);
    builds.push(build(sp, { ...rec.opts, lod: 1 }).then(d => { rec.geo1 = splitByMat(d); rec.bounds = bbox(d.P); }));
  });
  await Promise.all(builds);
  const vIndex = new Map(V.map((v, i) => [`${v.sp}:${v.k}`, i]));

  // every plant: variant index, position, scale, yaw (typed arrays)
  let N = 0; for (const sp of species) N += json.plants[sp]?.x.length ?? 0;
  const pv = new Int32Array(N), px = new Float32Array(N), py = new Float32Array(N), pz = new Float32Array(N), ps = new Float32Array(N), pyaw = new Float32Array(N), prad = new Float32Array(N);
  {
    let i = 0;
    for (const sp of species) {
      const L = json.plants[sp]; if (!L) continue;
      for (let j = 0; j < L.x.length; j++, i++) {
        const vi = vIndex.get(`${sp}:${Math.min(json.variants[sp].length - 1, L.variant[j])}`), v = V[vi];
        pv[i] = vi; px[i] = L.x[j]; pz[i] = L.z[j]; ps[i] = L.scale[j]; pyaw[i] = L.yaw[j];
        py[i] = (ctx.heightAt ? ctx.heightAt(L.x[j], L.z[j]) : L.y[j]) - 0.03;
        prad[i] = Math.max(v.bounds.max[1], v.bounds.max[0] - v.bounds.min[0]) * ps[i] * 0.6;
      }
    }
  }
  const countOf = new Int32Array(V.length); for (let i = 0; i < N; i++) countOf[pv[i]]++;
  // lod 1: an instanced mesh per variant and material
  for (const [vi, v] of V.entries()) {
    v.inst1 = {};
    const cap = Math.max(1, Math.min(countOf[vi], 6000));
    for (const [m, g0] of Object.entries(v.geo1)) {
      // (its own geometry: the impostor bake draws the plain one; this one carries each instance's hand-off fade)
      const g = g0.clone(); g.setAttribute('iFade', new THREE.InstancedBufferAttribute(new Float32Array(cap), 1));
      const mesh = new THREE.InstancedMesh(g, materials[v.sp].lod1[m], cap);
      mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = m !== '3'; mesh.receiveShadow = true; mesh.name = `${v.sp}_${v.k}_${m}`;
      if (m === '3') mesh.renderOrder = 2;
      group.add(mesh); v.inst1[m] = mesh;
    }
    v.cap1 = cap;
  }

  // ---- impostors: each variant's lod 1 drawn from every side into atlases (two: the big plants finer)
  const impGroups = [{ name: 'big', size: 64, of: v => SIZE[v.sp] !== 'small' }, { name: 'small', size: 48, of: v => SIZE[v.sp] === 'small' }];
  const savedSway = U.sway.value; U.sway.value = 0;
  for (const ig of impGroups) {
    const list = V.filter(ig.of); if (!list.length) continue;
    const items = list.map(v => {
      const o = new THREE.Group();
      for (const [m, g] of Object.entries(v.geo1)) { const mesh = new THREE.Mesh(g, materials[v.sp][m]); if (m === '3') mesh.userData.impostor = { material: materials[v.sp].fuzzBake.material }; if (m === '2') mesh.userData.translucency = TRANS[v.sp] ?? 0.3; o.add(mesh); }
      const b = v.bounds, cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2, hh = b.max[1] / 2, reach = Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2]) / 2 * 1.08;
      const R = Math.hypot(reach, hh) * 1.02;
      return { object: o, center: [cx, hh, cz], radius: R, extent: [Math.max(reach, 0.05), hh * 1.04] };
    });
    const atlas = bakeImpostors(renderer, items, { frames: 6, size: ig.size, hemi: true });
    const cap = list.reduce((a, v) => a + countOf[V.indexOf(v)], 0);
    const imp = createImpostors(atlas, { capacity: Math.max(1, cap), name: `plants_${ig.name}`, sun: { direction: U.sunDir, color: U.sunColor, strength: 0.35 } });
    imp.mesh.castShadow = false; imp.mesh.receiveShadow = false;
    group.add(imp.mesh); ig.imp = imp;
    list.forEach((v, s) => { v.slot = s; v.imp = imp; });
  }
  U.sway.value = savedSway;

  // ---- lod 0: built when wanted; at most a few at once
  const near0 = new Map();   // variant index -> { geo, inst } (building: promise)
  const want0 = vi => {
    const v = V[vi];
    if (v.geo0 || v.building0) return;
    v.building0 = build(v.sp, { ...v.opts, lod: 0 }).then(d => {
      v.geo0 = splitByMat(d); v.inst0 = {};
      for (const [m, g] of Object.entries(v.geo0)) {
        const mesh = new THREE.InstancedMesh(g, materials[v.sp][m], 8); mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = m === '0'; mesh.receiveShadow = true; mesh.name = `${v.sp}_${v.k}_lod0_${m}`;
        if (m === '3') mesh.renderOrder = 2;
        group.add(mesh); v.inst0[m] = mesh;
      }
    });
  };

  // ---- each frame: sort every plant into its level by distance, cull to the view, write the instances
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), T = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  const frustum = new THREE.Frustum(), proj = new THREE.Matrix4(), sph = new THREE.Sphere();
  const lastCam = new THREE.Vector3(1e9, 0, 0), lastQ = new THREE.Quaternion();
  const n1 = new Int32Array(V.length), n0 = new Int32Array(V.length), hidden = new Set();
  const range = V.map(v => RANGE[SIZE[v.sp]]);
  const stats = { near: 0, mid: 0, far: 0, variants: V.length, plants: N };
  let frame = 0, castNow = true;
  const place = (mesh, k, i) => { T.set(px[i], py[i], pz[i]); Q.setFromAxisAngle(Y, pyaw[i]); S.setScalar(ps[i]); M.compose(T, Q, S); mesh.setMatrixAt(k, M); };
  const commit = (mesh, n) => {
    mesh.count = n;
    const a = mesh.instanceMatrix; a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, n) * 16); a.needsUpdate = true;
    const fd = mesh.geometry.attributes.iFade; if (fd) { fd.clearUpdateRanges(); fd.addUpdateRange(0, Math.max(1, n)); fd.needsUpdate = true; }
  };
  function update(t, camera) {
    U.time.value = performance.now() / 1000;
    const w = ctx.wind?.(t);
    if (w) { U.wind.value.set(w.vec[0], w.vec[2]); U.gust.value = Math.max(0, Math.min(1, (w.speed - 1.4) / 1.2)); }
    const sun = ctx.lights?.sun;
    if (sun) { U.sunDir.value.copy(sun.position).sub(sun.target.position).normalize(); U.sunColor.value.copy(sun.color).multiplyScalar(sun.intensity); }
    // plants cast shadows only while the sun is up: at night the fire's point light would draw every one of them six times
    // into its cube of shadow maps for shadows nobody sees beyond the camp's edge
    const sunUp = !!sun && sun.intensity > 0.01 && U.sunDir.value.y > -0.02;
    if (sunUp !== castNow) { castNow = sunUp; for (const v of V) { for (const [m, mesh] of Object.entries(v.inst1)) mesh.castShadow = sunUp && m !== '3'; if (v.inst0) for (const [m, mesh] of Object.entries(v.inst0)) mesh.castShadow = sunUp && m === '0'; } }
    // (re-sort when the camera moved or turned, or every 20 frames)
    frame++;
    const moved = camera.position.distanceToSquared(lastCam) > 0.04 || camera.quaternion.angleTo(lastQ) > 0.01 || frame % 20 === 0;
    if (!moved) return;
    lastCam.copy(camera.position); lastQ.copy(camera.quaternion);
    proj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(proj);
    n1.fill(0); n0.fill(0); stats.near = stats.mid = stats.far = 0;
    const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
    let nImp = new Map(); for (const ig of impGroups) if (ig.imp) nImp.set(ig.imp, 0);
    const close = [];
    for (let i = 0; i < N; i++) {
      const vi = pv[i], v = V[vi]; if (hidden.has(v.sp)) continue;
      const dx = px[i] - cx, dy = py[i] - cy, dz = pz[i] - cz, d = Math.sqrt(dx * dx + dy * dy + dz * dz), [r0, r1, r2] = range[vi];
      if (d > r2) continue;
      sph.center.set(px[i], py[i] + prad[i] * 0.8, pz[i]); sph.radius = prad[i] * 1.3 + 0.5;
      if (!frustum.intersectsSphere(sph)) continue;
      if (d < r0) { close.push([d, i]); continue; }
      // the hand-off: over the last band of the middle distance the mesh gives way to the impostor pixel by pixel
      const band = Math.max(6, r1 * 0.15), f = Math.min(1, Math.max(0, (d - (r1 - band)) / band));
      if (f < 1 && n1[vi] < v.cap1) { for (const mesh of Object.values(v.inst1)) { place(mesh, n1[vi], i); mesh.geometry.attributes.iFade.array[n1[vi]] = f; } n1[vi]++; stats.mid++; if (f === 0) continue; }
      const imp = v.imp; if (!imp) continue;
      const k = nImp.get(imp);
      imp.set(k, px[i], py[i], pz[i], ps[i], pyaw[i], v.slot, f); nImp.set(imp, k + 1); stats.far++;
    }
    // the closest few at full detail (their lod 0 once built; lod 1 until then)
    close.sort((a, b) => a[0] - b[0]);
    for (const [, i] of close) {
      const vi = pv[i], v = V[vi];
      if (stats.near < 6) want0(vi);
      if (v.inst0 && n0[vi] < 8 && stats.near < 6) { for (const mesh of Object.values(v.inst0)) place(mesh, n0[vi], i); n0[vi]++; stats.near++; }
      else if (n1[vi] < v.cap1) { for (const mesh of Object.values(v.inst1)) { place(mesh, n1[vi], i); mesh.geometry.attributes.iFade.array[n1[vi]] = 0; } n1[vi]++; stats.mid++; }
    }
    for (const [vi, v] of V.entries()) {
      for (const mesh of Object.values(v.inst1)) commit(mesh, n1[vi]);
      if (v.inst0) for (const mesh of Object.values(v.inst0)) commit(mesh, n0[vi]);
    }
    for (const [imp, k] of nImp) { imp.count = k; imp.commit(); }
  }
  const api = {
    group, update, stats, uniforms: U,
    // the i-th plant of a species (for views and checks): { x, y, z, height, variant }
    specimen(sp, i = 0, minVariant = 0) {
      let c = 0;
      for (let j = 0; j < N; j++) { const v = V[pv[j]]; if (v.sp !== sp || v.k < minVariant) continue; if (c++ === i) return { x: px[j], y: py[j], z: pz[j], height: v.bounds.max[1] * ps[j], variant: v.k }; }
      return null;
    },
    setVisible(sp, on) { if (on) hidden.delete(sp); else hidden.add(sp); lastCam.set(1e9, 0, 0); },
    dispose() { for (const w of pool) w.terminate(); },
  };
  group.userData.api = api;   // (for tools: scene.getObjectByName('plants').userData.api)
  return api;
}
function bbox(P) { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[i + k]); hi[k] = Math.max(hi[k], P[i + k]); } return { min: lo, max: hi }; }
