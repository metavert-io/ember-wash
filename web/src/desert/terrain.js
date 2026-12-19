// The ground, in four nested meshes: the ranges (28.7 km at 32 m), the camp's land (1.28 km at 2 m: the bajada, the wash, the
// knolls), the ground round the camp (140 m at 0.35 m) from the land bake (data/desert/far, land, near), and the camp's bench
// itself (48 m at 8 cm, exactly as web/src/shared/camp.js's groundAt gives it: its mounds, rills and hollows in the mesh).
// Each finer mesh lies over the coarser one, which is sunk a little under it.
// Close up (within about 7 m) the ground has real relief over the mesh (Daedala's pavedGround): packed stones
// (desert/pavement.js), sand grain, ripples and the camp's own marks (desert/groundmaps.js: footprints, dents, drag marks,
// ash), found by marching the view ray through that height field (parallax occlusion, in world space) and shadowed by
// marching toward the key light (the sun, or the fire after dusk). Further off its normals and colour come from the same
// field, and past where a stone is smaller than a pixel, from its mean. What is the camp's own is here: how thick the stones
// lie where (thicker on the crests the wind sweeps, thinner in the hollows and on the mounds, a third of them left on the
// camp's trodden ground pressed flush, none in the worn lanes or right round the ring), the sand's colours, the crust, the
// litter, the stones turned over on the trodden ground, the tent's bare square.
// The ground's look, in one material: desert pavement (tightly packed, varnished pebbles over tan silt) on the bajada, pale
// sand and cobbles in the wash, granite on the knolls and the ranges' steep ground, fine detail (pebbles, sand grains,
// ripples) only near the eye, and distance haze from the sky (desert/sky.js's fog).
//   const terrain = await createTerrain(ctx) -> { group, heightAt(x, z), layersAt(x, z), meshes }
import { gridLod } from './terrain-lod.js';
import * as THREE from 'three/webgpu';
import { Fn, Loop, If, select, texture, fwidth, uniform, vec2, vec3, vec4, float, positionWorld, cameraPosition, normalWorld, mix, smoothstep, max, length, dot, mx_noise_float, mx_worley_noise_vec2, mx_fractal_noise_float, bumpMap, step, sin, floor } from 'three/tsl';
import { loadPack } from '../shared/pack.js';
import { pavedGround, stoneTextures, mapTexture, timeTexture, sampleMap, stoneDensity } from 'daedala/nodes/ground';

const srgb = hex => new THREE.Color(hex);
// integer-free hashes of a cell (TSL): two and one values in 0..1
const hash22 = c => vec2(sin(dot(c, vec2(127.1, 311.7))).mul(43758.5453).fract(), sin(dot(c, vec2(269.5, 183.3))).mul(43758.5453).fract());
const hash12 = c => sin(dot(c, vec2(12.9898, 78.233))).mul(43758.5453).fract();
// gravel: the nearest stone in a Voronoi lattice of `scale` cells a metre, kept where its cell's draw is under `keep`:
// vec4(coverage, draw a, draw b, height 0..1 over the stone)
const gravel = Fn(([xz, scale, keep]) => {
  const q = xz.mul(scale), c = q.floor(), f = q.sub(c);
  const best = vec4(9, 0, 0, 0).toVar();
  Loop({ start: -1, end: 2, name: 'j' }, ({ j }) => {
    Loop({ start: -1, end: 2, name: 'i' }, ({ i }) => {
      const o = vec2(float(i), float(j)), cell = c.add(o);
      const h = hash22(cell), e = o.add(h.mul(0.8).add(0.1)).sub(f);
      // (an angular stone: its distance stretched along a direction of its own, and roughened)
      const ang = h.x.mul(6.283), ax = vec2(ang.cos(), ang.sin()), d = vec2(dot(e, ax), dot(e, vec2(ax.y.negate(), ax.x)).mul(h.y.mul(0.6).add(0.9))).length().mul(float(1).add(sin(e.x.mul(23).add(e.y.mul(17)).add(h.y.mul(40))).mul(0.08)));
      If(d.lessThan(best.x), () => { best.assign(vec4(d, h.x, h.y, hash12(cell.add(17.3)))); });
    });
  });
  const there = step(best.w, keep), r = best.y.mul(0.22).add(0.2), aa = fwidth(best.x).mul(1.2).add(0.004);
  return vec4(float(1).sub(smoothstep(r.sub(aa), r.add(aa), best.x)).mul(there), best.y, best.z, r.sub(best.x).div(r).clamp(0, 1));
});

export async function createTerrain(ctx) {
  // (the close-up tile and the camp's maps are made in a worker while the land's packs load)
  // (with the ring stones' feet from their pack's header, for the sand banked round them)
  const feet = fetch('data/desert/ring.json').then(r => r.json()).then(h => h.feet ?? null).catch(() => null);
  let lastFeet = null;
  const made = feet.then(ringFeet => new Promise((res, rej) => {
    lastFeet = ringFeet;
    const w = new Worker(new URL('./ground-worker.js', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }) => { w.terminate(); data.error ? rej(new Error(data.error)) : res(data); };
    w.onerror = e => { w.terminate(); rej(e); };
    w.postMessage({ camp: { seats: ctx.camp.seats, props: ctx.camp.props, tent: ctx.camp.tent, ringFeet }, actions: ctx.actions ? { actions: ctx.actions.actions } : null });
  }));
  const [far, land, near] = await Promise.all(['far', 'land', 'near'].map(n => loadPack(`data/desert/${n}`)));
  const grids = { far: far.header.grid, land: land.header.grid, near: near.header.grid };
  const H = { far: far.get('layers.height'), land: land.get('layers.height'), near: near.get('layers.height') };
  const sampler = (g, a) => (x, z) => {
    const u = (x - g.origin[0]) / g.dx, v = (z - g.origin[1]) / g.dx;
    if (u < 0 || v < 0 || u > g.nx - 1 || v > g.nz - 1) return null;
    const i = Math.min(g.nx - 2, Math.floor(u)), j = Math.min(g.nz - 2, Math.floor(v)), f = u - i, h = v - j, k = j * g.nx + i;
    return (a[k] * (1 - f) + a[k + 1] * f) * (1 - h) + (a[k + g.nx] * (1 - f) + a[k + g.nx + 1] * f) * h;
  };
  const at = { far: sampler(grids.far, H.far), land: sampler(grids.land, H.land), near: sampler(grids.near, H.near) };
  const inside = (g, x, z, m) => x > g.origin[0] + m && z > g.origin[1] + m && x < g.origin[0] + (g.nx - 1) * g.dx - m && z < g.origin[1] + (g.nz - 1) * g.dx - m;
  const heightAt = (x, z) => {
    if (Math.hypot(x, z) < 24) return ctx.camp.groundAt(x, z);
    if (inside(grids.near, x, z, 0.5)) return at.near(x, z);
    if (inside(grids.land, x, z, 1)) return at.land(x, z);
    return at.far(x, z) ?? 0;
  };

  // ---- the layers as a texture over the land (r rock, g wash, b water, a gully), for the material
  const lg = grids.land, NL = lg.nx * lg.nz, lay = new Uint8Array(NL * 4);
  const rock = land.get('layers.rock'), wash = land.get('layers.wash'), water = land.get('layers.water'), gully = land.get('layers.gully');
  for (let i = 0; i < NL; i++) { lay[i * 4] = rock[i]; lay[i * 4 + 1] = wash[i]; lay[i * 4 + 2] = water[i]; lay[i * 4 + 3] = gully[i]; }
  const layTex = new THREE.DataTexture(lay, lg.nx, lg.nz, THREE.RGBAFormat); layTex.magFilter = THREE.LinearFilter; layTex.minFilter = THREE.LinearFilter; layTex.needsUpdate = true;
  const layersAt = (x, z) => {
    const i = Math.round((x - lg.origin[0]) / lg.dx), j = Math.round((z - lg.origin[1]) / lg.dx);
    if (i < 0 || j < 0 || i >= lg.nx || j >= lg.nz) return { rock: 0, wash: 0, water: 0, gully: 0 };
    const k = j * lg.nx + i; return { rock: rock[k] / 255, wash: wash[k] / 255, water: water[k] / 255, gully: gully[k] / 255 };
  };

  // ---- the ranges' horizon (8 azimuths, quarter degrees) as two textures, for their own shadows at a low sun
  const HZ = far.header.horizon, hzA = far.get('layers.horizon'), nH = HZ.nx * HZ.nz;
  const hzTex = [0, 1].map(k => { const d = new Uint8Array(nH * 4); for (let i = 0; i < nH; i++) for (let c = 0; c < 4; c++) d[i * 4 + c] = hzA[i * 8 + k * 4 + c]; const t = new THREE.DataTexture(d, HZ.nx, HZ.nz, THREE.RGBAFormat); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t; });
  // ---- the material
  const U = { landO: uniform(new THREE.Vector2(lg.origin[0], lg.origin[1])), landS: uniform(new THREE.Vector2((lg.nx - 1) * lg.dx, (lg.nz - 1) * lg.dx)), detail: uniform(1),
    hzO: uniform(new THREE.Vector2(HZ.origin[0], HZ.origin[1])), hzS: uniform(new THREE.Vector2((HZ.nx - 1) * HZ.dx, (HZ.nz - 1) * HZ.dx)), sunAz: uniform(4.8), sunEl: uniform(0.5) };
  const C = {
    pave: srgb('#9c7f62'), paveDark: srgb('#5a4536'), silt: srgb('#b69a7c'), sand: srgb('#c8b394'), sandWet: srgb('#a99273'),
    granite: srgb('#a3958a'), graniteDark: srgb('#5e5048'), varnish: srgb('#3e2f27'), range: srgb('#94806c'), rangeVeg: srgb('#545a40'), scree: srgb('#b09c84'),
  };
  const makeMaterial = (kind) => {
    // (diffuse only: dry sand and stone have no sheen to speak of, and a rough specular lobe at a grazing sun draws a
    // false glint path across the ground toward it)
    const m = new THREE.MeshLambertNodeMaterial();
    const p = positionWorld, xz = p.xz, dist = length(p.sub(cameraPosition));
    const luv = xz.sub(U.landO).div(U.landS);
    const inLand = step(0, luv.x).mul(step(0, luv.y)).mul(step(luv.x, 1)).mul(step(luv.y, 1));
    const L = texture(layTex, luv.clamp(0, 1));
    const slope = float(1).sub(normalWorld.y);
    const rockL = max(L.r.mul(inLand), smoothstep(0.18, 0.4, slope)), washL = L.g.mul(inLand), gullyL = L.a.mul(inLand);
    // fine detail fades out with distance (no sparkle), at three scales
    const fNear = float(1).sub(smoothstep(4, 22, dist)).mul(U.detail), fMid = float(1).sub(smoothstep(60, 400, dist)), fFar = float(1).sub(smoothstep(1500, 9000, dist));
    // the ground's grains: gravel in Voronoi cells (each stone its own size, colour and whether it is there at all), in two
    // sizes, over sand whose grain shows close up; the bajada's pavement packs it close, the camp's bench is sandier
    const blot = mx_fractal_noise_float(vec3(xz.x.mul(0.08), 0.3, xz.y.mul(0.08)), 4, 2, 0.5).mul(0.5).add(0.5);
    const blot2 = mx_fractal_noise_float(vec3(xz.x.mul(0.9), 3.1, xz.y.mul(0.9)), 3, 2, 0.5).mul(0.5).add(0.5);
    const tone = mx_noise_float(vec3(xz.x.mul(2.3), 5.3, xz.y.mul(2.3))).mul(0.5).add(0.5);
    const grain = mx_noise_float(vec3(xz.x.mul(260), 0.7, xz.y.mul(260))).mul(0.5).add(0.5);
    const packed = float(0.25).add(smoothstep(14, 40, length(xz)).mul(0.45)).add(blot.mul(0.25));
    const g1 = gravel(xz, float(55), packed.mul(1.1)), g2 = gravel(xz, float(13), packed.mul(0.3));
    // (the stones' colours: tan and grey granite grit, reddish volcanic pebbles, a few dark varnished ones, white quartz)
    const stoneCol = h => {
      const a = mix(srgb('#9a8b76'), srgb('#7d6f62'), smoothstep(0.3, 0.5, h.y)), b = mix(srgb('#8e5f48'), srgb('#4b3b31'), smoothstep(0.7, 0.85, h.y));
      return mix(mix(a, b, smoothstep(0.55, 0.62, h.y)), srgb('#cfc6b6'), smoothstep(0.9, 0.97, h.z)).mul(h.z.mul(0.35).add(0.8));
    };
    const near1 = fNear, near2 = float(1).sub(smoothstep(10, 60, dist));
    const sandBase = mix(mix(C.silt, C.pave, blot.mul(0.7)), C.sand, blot2.mul(0.25)).mul(grain.mul(0.14).mul(near1).add(0.93));
    // (far off, where the stones are under a pixel, their mean colour)
    const pavement = mix(mix(sandBase, stoneCol(g2), g2.x.mul(near2).mul(0.6)), stoneCol(g1), g1.x.mul(near1).mul(0.75)).mul(mix(1, blot2.mul(0.3).add(0.85), fMid))
      .mul(mix(float(1), mix(1, 0.82, packed), float(1).sub(near1)));
    const stones = g1.x.mul(near1).max(g2.x.mul(near2));
    const peb2 = g2.x;
    // the wash: pale sand, ripples, cobbles where the flow was strongest
    const ripple = sin(xz.x.mul(9).add(xz.y.mul(3.1)).add(mx_noise_float(vec3(xz.x.mul(0.7), 8, xz.y.mul(0.7))).mul(4))).mul(0.5).add(0.5);
    const cob = peb2.mul(smoothstep(0.45, 0.7, blot2));
    const sand = mix(mix(C.sand, C.sandWet, blot.mul(0.5)), mix(C.granite, C.graniteDark, tone), cob.mul(fNear.add(fMid.mul(0.4)).clamp(0, 1)).mul(0.7)).mul(ripple.mul(0.06).mul(fNear).add(0.97));
    // granite: pinkish grey, crusted dark with varnish and lichen in blotches, crystals close up
    const xtal = mx_noise_float(vec3(xz.x.mul(140), p.y.mul(140), xz.y.mul(140))).mul(0.5).add(0.5);
    const granite = mix(C.granite, C.graniteDark, blot2.mul(0.7)).mul(xtal.mul(0.18).mul(fNear).add(0.92));
    let col = mix(pavement, sand, washL);
    col = mix(col, mix(col, C.silt, 0.35), gullyL.mul(0.6));
    col = mix(col, granite, rockL.mul(0.85));
    if (kind === 'far') {
      // the ranges: rock and scree, darker in their gullies, speckled with shrubs on the gentler slopes, alluvium on the bajadas
      const n1 = mx_fractal_noise_float(vec3(xz.x.mul(0.004), 0.1, xz.y.mul(0.004)), 4, 2, 0.5).mul(0.5).add(0.5);
      const veg = smoothstep(0.55, 0.8, mx_noise_float(vec3(xz.x.mul(0.05), 2, xz.y.mul(0.05))).mul(0.5).add(0.5)).mul(float(1).sub(smoothstep(0.25, 0.5, slope)));
      // (crags: ridged noise darkens and roughens the steep rock; scree pales the slopes under it; desert varnish streaks)
      const crag = float(1).sub(mx_noise_float(vec3(xz.x.mul(0.012), p.y.mul(0.02), xz.y.mul(0.012))).abs()).pow(3);
      const scree = smoothstep(0.12, 0.3, slope).mul(float(1).sub(smoothstep(0.45, 0.7, slope)));
      const rangeCol = mix(mix(mix(C.range, C.scree, scree.mul(0.6)), C.graniteDark, n1.mul(0.5).add(smoothstep(0.35, 0.8, slope).mul(0.7)).add(crag.mul(0.35)).clamp(0, 1)), C.rangeVeg, veg.mul(0.5).mul(fFar.add(0.3).clamp(0, 1)));
      col = mix(rangeCol, col, inLand);
    }
    m.colorNode = col;
    if (kind !== 'near') {
      // the ground's own horizon toward the sun: the ranges shadow each other and the bajada at a low sun
      const huv = xz.sub(U.hzO).div(U.hzS).clamp(0, 1), hA = texture(hzTex[0], huv), hB = texture(hzTex[1], huv);
      const a8 = U.sunAz.mul(4 / Math.PI), i0 = a8.floor(), f = a8.sub(i0);
      const pick = k => { const kk = k.mod(8); return select(kk.lessThan(1), hA.r, select(kk.lessThan(2), hA.g, select(kk.lessThan(3), hA.b, select(kk.lessThan(4), hA.a, select(kk.lessThan(5), hB.r, select(kk.lessThan(6), hB.g, select(kk.lessThan(7), hB.b, hB.a))))))); };
      const hDeg = mix(pick(i0), pick(i0.add(1)), f).mul(255 / 4);
      const lit = smoothstep(hDeg.sub(0.6), hDeg.add(0.6), U.sunEl.mul(180 / Math.PI));
      m.receivedShadowNode = Fn(([shadow]) => shadow.mul(lit));
    }
    // relief too small for the mesh: pebbles and ripples close up, lumps further off (bump from the same noises)
    const farBump = kind === 'far' ? mx_fractal_noise_float(vec3(xz.x.mul(0.01), p.y.mul(0.01), xz.y.mul(0.01)), 5, 2.1, 0.55).mul(22).mul(fFar.add(0.15)) : float(0);
    const bump = farBump.add(g1.w.mul(g1.x).mul(0.012).mul(near1)).add(g2.w.mul(g2.x).mul(0.03).mul(near2)).add(ripple.mul(washL).mul(0.004).mul(fNear)).add(blot2.mul(0.05).mul(fMid)).add(xtal.mul(rockL).mul(0.003).mul(fNear));
    m.normalNode = bumpMap(bump, 1);
    return m;
  };

  // ---- close up: the packed stones (a tile of them, turned off the world's axes), the camp's maps, and the material
  const { pave: PAVE, maps } = await made;
  const stoneTex = stoneTextures(PAVE), benchTex = mapTexture(maps.bench.data, maps.bench.n, maps.bench.n), litterTex = mapTexture(maps.litter.data, maps.litter.n, maps.litter.n), campTex = mapTexture(maps.camp.data, maps.camp.nx, maps.camp.nz), campTime = timeTexture(maps.camp.time, maps.camp.nx, maps.camp.nz), expTex = mapTexture(maps.exposure.data, maps.exposure.n, maps.exposure.n);
  const T0 = ctx.camp.tent, tYaw = Math.atan2(T0.door[0], T0.door[2]);
  Object.assign(U, { now: uniform(-1e9), tentC: uniform(new THREE.Vector2(T0.centre[0], T0.centre[2])), tentCS: uniform(new THREE.Vector2(Math.cos(tYaw), Math.sin(tYaw))), pom: uniform(+(new URLSearchParams(location.search).get('pom') ?? 1)), keyDir: uniform(new THREE.Vector3(0, 1, 0)), firePos: uniform(new THREE.Vector3(0, 0.3, 0)), keyFire: uniform(0), wind: uniform(new THREE.Vector2(0.34, 0.94)) });
  const MB = maps.bench, MC = maps.camp;
  // ---- the fire's burn on the ground: char and ash where its wood burned out, white-grey over the spent heart late, the sand
  // round the inside of the ring scorched; a map the fire fills when it is laid (fire/bed.js burnMap: R, G the times by which
  // a tenth and nine tenths of what fell on a cell had fallen, B how much, A the scorch), shown as the story's time reaches
  // it, in the ground's colour where the march lands (on the relief, whatever its height). ctx.groundBurn: { origin, size,
  // n, set(rgba Float32Array), heat (a uniform: the share of the fire's heat given out by now, which the scorch follows) }
  const BURN = { origin: [-1.6, -1.6], size: 3.2, n: 256 };
  const burnTex = new THREE.DataTexture(new Uint16Array(BURN.n * BURN.n * 4), BURN.n, BURN.n, THREE.RGBAFormat, THREE.HalfFloatType);
  burnTex.magFilter = burnTex.minFilter = THREE.LinearFilter; burnTex.colorSpace = THREE.NoColorSpace; burnTex.needsUpdate = true;
  U.burnHeat = uniform(0);
  ctx.groundBurn = { ...BURN, heat: U.burnHeat, set(rgba) { const d = burnTex.image.data; for (let i = 0; i < d.length; i++) d[i] = THREE.DataUtils.toHalfFloat(Math.min(65000, rgba[i])); burnTex.needsUpdate = true; } };
  // (the routes worn into lanes; a stone's pale underside)
  const LANES = [[[0, 0], [-6.5, -3.5]], [[0, 0], [2.6, -1.2]], [[0, 0], [1.5, 1.0]], [[0, 0], [-0.55, -2.75]], [[-5.0, -2.2], [-6.5, -3.5]]], UNDERSIDE = srgb('#bba98f');
  const C2 = { sandPale: srgb('#d4c19d'), sandGrey: srgb('#aa9d89'), silt: srgb('#b5a083'), siltDark: srgb('#937c62'), sand: srgb('#c4ad8d'), sandPink: srgb('#c9a688'), crust: srgb('#9a8a74'), crustDark: srgb('#5e5245'), trodden: srgb('#bca587'), litter: srgb('#6e604f'), litterDark: srgb('#3f362d'), ash: srgb('#a9a49c'), ashDark: srgb('#5f5b56'), soot: srgb('#1c1916'), char: srgb('#0c0b0a'), charGrey: srgb('#57544f'), whiteAsh: srgb('#a9a8a4') };
  // (under the tent's floor the ground is smooth and bare: its own square, 1.12 m each way from its middle, turned with it)
  const underTent = xz => { const d = xz.sub(U.tentC), u = d.x.mul(U.tentCS.x).sub(d.y.mul(U.tentCS.y)).abs(), v = d.x.mul(U.tentCS.y).add(d.y.mul(U.tentCS.x)).abs(); return float(1).sub(smoothstep(1.06, 1.16, max(u, v))); };
  const makeNear = () => {
    const m = new THREE.MeshLambertNodeMaterial();
    // ---- the ground's kind at the mesh's point (constant over the few centimetres the parallax march travels)
    const xz0 = positionWorld.xz, r = length(xz0);
    const B = sampleMap(benchTex, MB, xz0), Lt = sampleMap(litterTex, MB, xz0), Ex = sampleMap(expTex, maps.exposure, xz0);
    const luv = xz0.sub(U.landO).div(U.landS), L = texture(layTex, luv.clamp(0, 1));
    const washL = L.g, rockL = max(L.r, smoothstep(0.18, 0.4, float(1).sub(normalWorld.y)));
    const blot = mx_fractal_noise_float(vec3(xz0.x.mul(0.11), 0.3, xz0.y.mul(0.11)), 3, 2, 0.5).mul(0.5).add(0.5);
    const blot2 = mx_noise_float(vec3(xz0.x.mul(0.7), 3.1, xz0.y.mul(0.7))).mul(0.5).add(0.5);
    const sandy = max(B.r, washL.mul(0.85)), rill = B.g, crust = B.b, trod = B.a;
    const patch = mx_fractal_noise_float(vec3(xz0.x.mul(0.38), 7.7, xz0.y.mul(0.38)), 2, 2, 0.5).mul(0.5).add(0.5);
    // (a mound's own: four slow noises at about a mound's size (2.5 m): tint, saturation, greyness, crust)
    const mvAt = k => mx_noise_float(vec3(xz0.x.mul(0.4), k, xz0.y.mul(0.4))).mul(0.5).add(0.5).mul(1.4).sub(0.2).clamp(0, 1);
    const mv = vec4(mvAt(11.3), mvAt(23.9), mvAt(37.1), mvAt(51.7));
    // (the lee: the windblown sand falling off downwind of here, so this is a mound's downwind foot)
    const lee = smoothstep(0.0, 0.12, B.r.sub(sampleMap(benchTex, MB, xz0.add(U.wind.mul(0.35))).r)).add(smoothstep(0.0, 0.1, sampleMap(benchTex, MB, xz0.sub(U.wind.mul(0.35))).r.sub(B.r)).mul(0.5)).clamp(0, 1);
    // the worn lanes (the routes the campers walk: bare along their middles) and the kicked band round the ring's stones
    const lanes = xz => { let l = float(0); for (const [[ax, az], [bx, bz]] of LANES) { const a = vec2(ax, az), d = vec2(bx - ax, bz - az), u = xz.sub(a).dot(d).div(d.dot(d)).clamp(0, 1); l = max(l, float(1).sub(smoothstep(0.12, 0.4, length(xz.sub(a.add(d.mul(u))))))); } return l; };
    const ringBand = float(1).sub(smoothstep(0.95, 1.2, r));
    const dbg = new URLSearchParams(location.search).get('gdebug');
    let litterAmt = float(0);
    const G = pavedGround({
      stones: { data: stoneTex.data, albedo: stoneTex.albedo, tile: PAVE.tile, height: PAVE.height, grain: PAVE.grain, size: PAVE.size, cover: PAVE.coverTable, mean: PAVE.mean, turn: 0.37, occlusion: PAVE.occlusion },
      occlusion: 0.6, tintChroma: 0.3, shadow: { bias: 0.0008 },
      // (past the march: the ripples and their shadows carried on, and hummocks and scours a few millimetres high on the
      // sand and silt (none on rock or under the tent, less on the crust), so nothing changes where the march ends)
      distant: { ripples: true, undulate: S0 => float(1).sub(rockL).mul(float(1).sub(S0.flat)).mul(float(1).sub(crust.mul(0.6))) },
      // (the marks made by now: the story time is U.now, set each frame)
      marks: { texture: campTex, time: campTime, now: U.now, origin: MC.origin, size: MC.size, step: MC.step },
      uniforms: { enabled: U.pom, wind: U.wind, lightDir: U.keyDir, lightPoint: U.firePos, pointLight: U.keyFire },
      flat: underTent,
      // the stones kept: a pavement thickening away from the camp and on the crests the wind sweeps, varying at every scale,
      // thinner where sand lies (the hollows, the mounds, the wash), washed, crusted, trodden (the routes, every print and
      // scuff) or ashy, none under the tent
      density: S0 => stoneDensity({ base: mix(0.42, 0.74, smoothstep(6, 26, r)).add(Ex.r.mul(0.2)), vary: [[blot, 0.45], [patch, 0.5], [blot2, 0.12]], thin: [[sandy, 0.9], [rill, 0.75], [crust, 0.85], [Ex.g, 0.6], [trod, 0.25], [lanes(xz0), 0.85], [ringBand, 0.9], [S0.loose, 0.15], [S0.ash, 0.9], [S0.flat, 1]], max: 0.98 }),
      // (trodden ground presses its stones in: they sink, flush with the sand, rather than vanish)
      press: S0 => float(1).sub(max(trod.mul(0.6), S0.loose.mul(0.6))),
      // (stones turned over by feet on the trodden ground show their pale undersides, not their varnished tops)
      stone: (c, S) => mix(c, UNDERSIDE, step(S.stoneHash, trod.mul(0.5)).mul(0.75)),
      rippleAmount: S0 => max(B.r.mul(0.35), washL.mul(0.9), rill.mul(0.3)).mul(float(1).sub(S0.loose.mul(0.8))),
      // the sand: silt and windblown sand, with grit; crust in the hollows; leaf litter under the shrubs; the trodden ground
      sand: S => {
        const xz = S.at, grain = S.grain, tone = S.tone;
        // (each coppice mound its own sand: over a couple of metres the windblown sand runs paler and yellower, pinker, or
        // greyer)
        const windSand = mix(mix(C2.sand, C2.sandPale, mv.x), mix(C2.sandPink, C2.sandGrey, mv.z), mv.y);
        let sand = mix(mix(C2.silt, C2.siltDark, blot.mul(0.5).add(tone.mul(0.25))), windSand, sandy.mul(0.55).add(rill.mul(0.18)).clamp(0, 1));
        sand = S.grit(sand);
        // crust in the hollows: grey-brown, lumpy with dark crust, cracked into small curled plates
        const wv = mx_worley_noise_vec2(xz.mul(14)), crack = float(1).sub(smoothstep(0.015, 0.05, wv.y.sub(wv.x)));
        const lumps = smoothstep(0.5, 0.85, mx_noise_float(vec3(xz.x.mul(23), 1.7, xz.y.mul(23))).mul(0.5).add(0.5));
        // (and some mounds' flanks crusted too: the sand held by a skin of dried silt and algae)
        const flank = smoothstep(0.12, 0.35, sandy).mul(float(1).sub(smoothstep(0.6, 0.9, sandy))), moundCrust = smoothstep(0.55, 0.8, mv.w).mul(flank).mul(0.75);
        sand = mix(sand, mix(mix(C2.crust, C2.crustDark, lumps.mul(0.45)), C2.crustDark, crack.mul(0.3)), max(crust.mul(0.5), moundCrust.mul(0.55)));
        // (the leaves and twig bits the wind sweeps off a mound gather at its foot, most on its lee side)
        const foot = smoothstep(0.02, 0.1, sandy).mul(float(1).sub(smoothstep(0.14, 0.3, sandy))).mul(lee.mul(0.65).add(0.35));
        const footLitter = foot.mul(smoothstep(0.45, 0.75, mx_noise_float(vec3(xz.x.mul(9), 3.3, xz.y.mul(9))).mul(0.5).add(0.5))).mul(0.8);
        // litter under the shrubs (their mounds' cores): leaves and twig bits, grey-brown and patchy
        const leaves = smoothstep(0.55, 0.8, mx_noise_float(vec3(xz.x.mul(55), 4.4, xz.y.mul(55))).mul(0.5).add(0.5)).mul(0.8).add(smoothstep(0.5, 0.7, mx_noise_float(vec3(xz.x.mul(13), 9.1, xz.y.mul(13))).mul(0.5).add(0.5)).mul(0.35));
        const litter = max(Lt.r.mul(leaves), footLitter.mul(leaves.mul(0.6).add(0.4))).clamp(0, 1); litterAmt = litter;
        // (under the canopies the sand stays damp longer and takes the leaves' tannins: darker and a little redder, its edge a
        // faint drip line)
        const drip = smoothstep(0.2, 0.4, Lt.g).mul(float(1).sub(smoothstep(0.45, 0.75, Lt.g)));
        sand = mix(sand, sand.mul(vec3(0.76, 0.71, 0.66)), Lt.g.mul(0.7)); sand = sand.mul(float(1).sub(drip.mul(0.08)));
        sand = mix(sand, mix(C2.litter, C2.litterDark, smoothstep(0.4, 0.6, grain)), litter.mul(0.75));
        return mix(sand, C2.trodden, trod.mul(0.3).add(S.loose.mul(0.4)).clamp(0, 0.6));
      },
      colours: { ash: C2.ash, ashDark: C2.ashDark, soot: C2.soot },
      // granite on the rocky ground; the debug views
      finish: (col, S) => {
        col = mix(col, mix(C.granite, C.graniteDark, blot2.mul(0.7)), rockL.mul(0.85));
        // the fire's burn (above): what has fallen here by now, spreading over a few minutes after it fell, its edge broken
        // by the sand's grain and tone; thick, black charcoal; thin, a grey dusting; late, the spent heart white-grey ash
        // (?burn=0 leaves it out, to see what it costs)
        if (new URLSearchParams(location.search).get('burn') !== '0') {
          const buv = S.at.sub(vec2(BURN.origin[0], BURN.origin[1])).div(BURN.size), Bn = texture(burnTex, buv.clamp(0, 1));
          const bIn = step(0, buv.x).mul(step(buv.x, 1)).mul(step(0, buv.y)).mul(step(buv.y, 1));
          const fallen = smoothstep(Bn.x, Bn.y.add(240.0), U.now).mul(Bn.z).mul(bIn);
          const cover = smoothstep(0.02, 0.3, fallen.mul(S.grain.mul(0.6).add(0.7)).mul(S.tone.mul(0.5).add(0.75)));
          const charC = mix(C2.char, C2.charGrey, smoothstep(0.75, 0.2, fallen).mul(0.7).add(S.grain.mul(0.3)).min(1));
          const tW = Bn.y.add(300.0).add(float(1).sub(Bn.z).mul(900.0));
          const white = smoothstep(tW, tW.add(600.0), U.now).mul(smoothstep(0.45, 0.85, Bn.z)).mul(S.tone.mul(0.6).add(0.6)).min(1);
          const scorch = Bn.w.mul(U.burnHeat).mul(bIn);
          col = mix(col, C2.soot, scorch.mul(S.grain.mul(0.25).add(0.75)).mul(S.tone.mul(0.8).add(0.55)).min(0.97));
          col = mix(col, mix(charC, C2.whiteAsh, white), cover.mul(0.985));
          // (and its flecks, at the sand's grain: bits of charcoal, and of ash burned through to white, in the ash and, fewer,
          // in the scorched sand between it and the stones)
          const fleckD = smoothstep(0.8, 0.9, S.grain), fleckW = smoothstep(0.14, 0.06, S.grain);
          col = mix(col, C2.char, fleckD.mul(max(cover, scorch.mul(0.6))).mul(0.9));
          col = mix(col, C2.whiteAsh, fleckW.mul(cover).mul(0.7));
          if (dbg === 'burn') col = vec3(fallen, Bn.w.mul(U.burnHeat).mul(bIn), white);
        }
        if (dbg === 'litter') col = vec3(litterAmt);
        if (dbg === 'sand') col = vec3(sandy); if (dbg === 'crust') col = vec3(crust); if (dbg === 'shadow') col = vec3(S.shadow); if (dbg === 'trod') col = vec3(trod);
        return col;
      },
    });
    m.positionNode = G.positionNode; m.normalNode = G.normalNode; m.receivedShadowNode = G.receivedShadowNode; m.colorNode = G.colorNode;
    return m;
  };
  const nearMat = makeNear();

  // ---- the meshes
  const build = (g, h, { sink = null, kind, shadows = false }) => {
    const n = g.nx * g.nz, pos = new Float32Array(n * 3);
    for (let j = 0; j < g.nz; j++) for (let i = 0; i < g.nx; i++) {
      const k = j * g.nx + i, x = g.origin[0] + i * g.dx, z = g.origin[1] + j * g.dx;
      let y = h[k];
      if (sink && sink(x, z)) y -= sink(x, z);
      pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
    }
    const idx = new Uint32Array((g.nx - 1) * (g.nz - 1) * 6); let t = 0;
    for (let j = 0; j < g.nz - 1; j++) for (let i = 0; i < g.nx - 1; i++) {
      const a = j * g.nx + i, b = a + 1, c = a + g.nx, d = c + 1;
      if ((i + j) % 2) { idx[t++] = a; idx[t++] = c; idx[t++] = b; idx[t++] = b; idx[t++] = c; idx[t++] = d; }
      else { idx[t++] = a; idx[t++] = c; idx[t++] = d; idx[t++] = a; idx[t++] = d; idx[t++] = b; }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals(); geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, kind === 'near' || kind === 'camp' ? nearMat : makeMaterial(kind)); mesh.receiveShadow = true; mesh.castShadow = shadows; mesh.name = `ground-${kind}`;
    return mesh;
  };
  const ln = grids.land, nr = grids.near;
  const inLandSq = (x, z, m) => Math.abs(x) < (ln.nx - 1) * ln.dx / 2 - m && Math.abs(z) < (ln.nz - 1) * ln.dx / 2 - m;
  const inNearSq = (x, z, m) => Math.abs(x) < (nr.nx - 1) * nr.dx / 2 - m && Math.abs(z) < (nr.nz - 1) * nr.dx / 2 - m;
  // (the near mesh's ground from the camp's own groundAt within 24 m: exact under the fire, the tent and the people)
  const nh = Float32Array.from(H.near);
  for (let j = 0; j < nr.nz; j++) for (let i = 0; i < nr.nx; i++) { const x = nr.origin[0] + i * nr.dx, z = nr.origin[1] + j * nr.dx; if (Math.hypot(x, z) < 24) nh[j * nr.nx + i] = ctx.camp.groundAt(x, z); }
  // (the camp's bench at 8 cm: groundAt exactly, its mounds, rills and hollows in the mesh; the near mesh sunk 5 cm under it,
  // and its rim dropped as a skirt)
  const cg = { origin: [-24, -24], dx: 0.08, nx: 601, nz: 601 }, ch = new Float32Array(cg.nx * cg.nz);
  for (let j = 0; j < cg.nz; j++) for (let i = 0; i < cg.nx; i++) { const x = cg.origin[0] + i * cg.dx, z = cg.origin[1] + j * cg.dx, rim = i === 0 || j === 0 || i === cg.nx - 1 || j === cg.nz - 1; ch[j * cg.nx + i] = heightAt(x, z) - (rim ? 0.12 : 0); }
  const inCampSq = (x, z, m) => Math.abs(x) < 24 - m && Math.abs(z) < 24 - m;
  const meshes = {
    far: build(grids.far, H.far, { kind: 'far', sink: (x, z) => (inLandSq(x, z, 70) ? 6 : 0) }),
    land: build(grids.land, H.land, { kind: 'land', sink: (x, z) => (inNearSq(x, z, 3) ? 0.6 : 0) }),
    near: build(nr, nh, { kind: 'near', shadows: false, sink: (x, z) => (inCampSq(x, z, 0.3) ? 0.05 : 0) }),   // (it receives; casting would draw 0.3 M triangles into every shadow pass for nothing)
    camp: build(cg, ch, { kind: 'camp', shadows: false }),
  };
  meshes.far.renderOrder = 2;
  const group = new THREE.Group(); group.name = 'terrain';
  group.add(meshes.far, meshes.land, meshes.near, meshes.camp);
  // the key light the stones' shadows are cast from: the sun while it is up, the fire after
  // ---- levels of detail by triangles alone (desert/terrain-lod.js; the vertices and their normals stay full): the ranges
  // and the land coarser the farther they are from the camera, within about half a pixel, made again when the camera has
  // moved half its margin (at most twice a second); the camp's bench everywhere within 2 mm of itself.
  // ?lod=0: the full grids.
  const lods = [];
  if ((new URLSearchParams(location.search).get('lod') ?? '1') !== '0') {
    const mk = (mesh, g, o) => { const L = gridLod(mesh.geometry.getAttribute('position').array, g.nx, g.nz, o); lods.push({ mesh, L, o }); return L; };
    // (the ranges seen through tens of km of haze: about 0.6 px; the land half a pixel; the near ground is left whole: it
    // lies within 70 m and would save a sixth of its triangles for a rebuild every few metres)
    mk(meshes.far, grids.far, { chunk: 32, perMetre: 0.0006, margin: 200 });
    mk(meshes.land, grids.land, { chunk: 32, perMetre: 0.0005, margin: 80 });
    const camp = mk(meshes.camp, cg, { chunk: 24, perMetre: 0, floor: 0.002, margin: Infinity });
    meshes.camp.geometry.setIndex(new THREE.BufferAttribute(camp.indices({ x: 0, y: 1.6, z: 0 }), 1));
  }
  let lodAt = -Infinity;
  const relod = cam => {
    const now = performance.now(); if (now - lodAt < 500) return; lodAt = now;
    for (const { mesh, L, o } of lods) if (o.margin !== Infinity && L.stale(cam.position)) mesh.geometry.setIndex(new THREE.BufferAttribute(L.indices(cam.position), 1));
  };
  const lodStats = () => Object.fromEntries(lods.map(({ mesh, L }) => [mesh.name, { triangles: L.stats.triangles, full: L.stats.full, steps: L.stats.steps }]));
  const update = (sunDir, sunAlt, camera = null, t = null) => {
    if (t !== null) U.now.value = t;
    U.keyDir.value.copy(sunDir);
    U.keyFire.value = sunAlt > 0.01 ? 0 : 1;
    const F = ctx.fireLight?.points?.[0]; if (F) U.firePos.value.set(F[0], F[1], F[2]);
    if (camera && lods.length) relod(camera);
  };
  // the dog's steps (its layer knows them once it is mounted: [{ t, at: [x, z], leg }]): the camp's map made again with
  // them, in the worker, and put in place of the first
  const addPaws = paws => new Promise((res, rej) => {
    const w = new Worker(new URL('./ground-worker.js', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }) => {
      w.terminate(); if (data.error) return rej(new Error(data.error));
      const C = data.maps.camp; campTex.image.data.set(C.data); campTex.needsUpdate = true; campTime.image.data.set(C.time); campTime.needsUpdate = true; maps.camp = C; res(paws.length);
    };
    w.onerror = e => { w.terminate(); rej(e); };
    w.postMessage({ campOnly: true, camp: { seats: ctx.camp.seats, props: ctx.camp.props, tent: ctx.camp.tent, ringFeet: lastFeet }, actions: ctx.actions ? { actions: ctx.actions.actions } : null, paws });
  });
  return { group, heightAt, layersAt, meshes, U, grids, update, maps, pave: PAVE, lodStats, addPaws };
}
