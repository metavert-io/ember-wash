// Build the campers (npm run bake -- people): each one shaped from MakeHuman's CC0 base mesh by its macro and face
// targets, its skeleton fitted to that body, every proxy (eyes, brows, lashes, teeth, hair, garments, boots, hat) fitted
// over it and weighted to the bones, the body hidden where clothes cover it. Writes for each actor
//   web/public/data/people/<id>.json + .bin   parts (positions, normals, uvs, skin indices and weights, triangles, a
//                                             garment id per vertex where a part has several, a suit's crease: how far
//                                             each vertex moves along its normal as the hip bends), the skeleton,
//                                             materials
//   web/public/data/people/tex/*.webp         the textures the parts use (skin, eyes, hair, brows, lashes, the garments'
//                                             folds (normal maps) and occlusion), sized for the fire-side view
//   web/public/data/people/tex/<id>_<suit>_seams.webp   each suit's seam map (daedala/character/tailor's seamMap,
//                                             lossless): its seams' and open edges' distances, read at the pixel
// The assets come from PEOPLE_ASSETS (default local/makehuman: tools/people/fetch-assets.mjs downloads them there):
// <dir>/mh/makehuman/data (base mesh, targets, skeleton, weights) and <dir>/sysassets (the system asset pack).
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import * as MH from 'daedala/character/makehuman';
import { createRig, ROLES_MAKEHUMAN } from 'daedala/character/rig';
import { UNIT_NAMES, faceLandmarks } from 'daedala/character/face';
import { handCoords } from 'daedala/character/skinmap';
import { headBand, hatMesh, capMesh } from 'daedala/character/headwear';
import { hairCards, ponytail, strandAtlas } from 'daedala/character/hair';
import { lineAlong, lineAround, lineThrough, seamField, seamMap } from 'daedala/character/tailor';
import { decodePng, encodePNG, resizeImage } from 'daedala';
import { writePack } from './pack.mjs';
import { CAST } from '../../scenes/people/cast.ts';

const ROOT = new URL('../../', import.meta.url).pathname;
const ASSETS = process.env.PEOPLE_ASSETS || join(ROOT, 'local/makehuman');
const DATA = join(ASSETS, 'mh/makehuman/data'), SYS = join(ASSETS, 'sysassets');
// (PEOPLE_OUT: write the packs somewhere else, to compare before replacing the page's)
const OUT = process.env.PEOPLE_OUT ?? join(ROOT, 'web/public/data/people'), TEX = join(OUT, 'tex');
if (!existsSync(join(DATA, '3dobjs/base.obj'))) throw new Error(`MakeHuman's assets are not at ${ASSETS}: run node tools/people/fetch-assets.mjs (or set PEOPLE_ASSETS)`);
mkdirSync(TEX, { recursive: true });
const read = p => readFileSync(p, 'utf8');
const t0 = performance.now();

// ---- the base mesh, its skeleton and weights (shared)
const base = MH.parseObj(read(join(DATA, '3dobjs/base.obj')));
const skelJson = JSON.parse(read(join(DATA, 'rigs/default.mhskel')));
const weightsJson = JSON.parse(read(join(DATA, 'rigs/default_weights.mhw')));
if (skelJson.license !== 'CC0' || weightsJson.license !== 'CC0') throw new Error('the skeleton or its weights are not CC0');
const NV = base.positions.length / 3, bodyGroup = base.groups.indexOf('body');
const targetCache = new Map();
const target = f => { if (!targetCache.has(f)) targetCache.set(f, MH.parseTarget(read(join(DATA, 'targets', f)))); return targetCache.get(f); };

// ---- textures: decoded, resized, written as WebP (cwebp) or PNG; shared between actors
const texDone = new Map();
function texture(src, name, size, { alpha = false, quality = 86, transform = null } = {}) {
  const key = `${name}@${size}`;
  if (texDone.has(key)) return texDone.get(key);
  let img = decodePng(readFileSync(src));
  if (img.width !== size || img.height !== size) img = resizeImage(img, size, size);
  if (transform) transform(img);
  const tmp = join(TEX, `${name}.tmp.png`), out = `${name}.webp`;
  writeFileSync(tmp, encodePNG(img.data, img.width, img.height));
  execFileSync('cwebp', ['-quiet', '-q', String(quality), ...(alpha ? ['-alpha_q', '100', '-exact'] : []), tmp, '-o', join(TEX, out)]);
  rmSync(tmp);
  texDone.set(key, `tex/${out}`);
  return `tex/${out}`;
}
const checkCC0 = (file, text) => { if (!/CC0/.test(text)) throw new Error(`${file}: no CC0 licence line`); };
// a texture made here (not read from an asset): written as WebP with its alpha kept exactly
function textureOf(img, name, { quality = 92 } = {}) {
  if (texDone.has(name)) return texDone.get(name);
  const tmp = join(TEX, `${name}.tmp.png`), out = `${name}.webp`;
  writeFileSync(tmp, encodePNG(img.data, img.width, img.height));
  execFileSync('cwebp', ['-quiet', '-q', String(quality), '-alpha_q', '100', '-exact', tmp, '-o', join(TEX, out)]);
  rmSync(tmp); texDone.set(name, `tex/${out}`); return `tex/${out}`;
}
// a data texture made here (a garment's seam map): lossless, every byte as computed
function dataTexture(img, name) {
  const tmp = join(TEX, `${name}.tmp.png`), out = `${name}.webp`;
  writeFileSync(tmp, encodePNG(img.data, img.width, img.height));
  execFileSync('cwebp', ['-quiet', '-lossless', '-exact', '-z', '9', tmp, '-o', join(TEX, out)]);
  rmSync(tmp); return `tex/${out}`;
}

function buildPerson(P) {
  // 1. the body's shape
  const list = MH.macroTargets(P.macro).map(({ file, weight }) => ({ target: target(file), weight }));
  for (const [file, weight] of P.details) list.push({ target: target(file), weight });
  const shapedDm = MH.applyTargets(base.positions, list);
  // 2. the proxies (read first: the shoes' soles set the floor)
  const proxyFile = (kind, name) => {
    const dir = join(SYS, kind, name), mhclo = read(join(dir, `${name}.mhclo`));
    checkCC0(`${kind}/${name}`, mhclo);
    const px = MH.parseProxy(mhclo), obj = MH.parseObj(read(join(dir, px.obj)));
    const mat = px.material && existsSync(join(dir, px.material)) ? MH.parseMaterial(read(join(dir, px.material))) : {};
    return { kind, name, dir, px, obj, mat };
  };
  const eyeMat = MH.parseMaterial(read(join(SYS, 'eyes/materials', `${P.eyes}.mhmat`)));
  const proxies = [
    { ...proxyFile('eyes', 'high-poly'), role: 'eyes' },
    { ...proxyFile('eyebrows', P.brows), role: 'brows' },
    { ...proxyFile('eyelashes', P.lashes), role: 'lashes' },
    { ...proxyFile('teeth', 'teeth_base'), role: 'teeth' },
    { ...proxyFile('tongue', 'tongue01'), role: 'tongue' },
    { ...proxyFile('hair', P.hair), role: 'hair' },
    ...P.clothes.map(c => ({ ...proxyFile('clothes', c.asset), role: 'clothes', looks: c.looks, cfg: c })),
    ...(P.hat?.asset ? [{ ...proxyFile('clothes', P.hat.asset), role: 'hat', looks: { hat: P.hat.look } }] : []),
  ];
  // (decimetres to metres; the feet's lowest point, or the shoes' soles, on y = 0)
  const toM = s => s.map(v => v * 0.1);
  let shaped = toM(shapedDm);
  // (the lowest point of the body proper; the helpers hang below it in places)
  let bodyFloor = Infinity; { const { v, start, group } = base.faces; for (let f = 0; f < start.length - 1; f++) if (group[f] === bodyGroup) for (let k = start[f]; k < start[f + 1]; k++) bodyFloor = Math.min(bodyFloor, shaped[v[k] * 3 + 1]); }
  let shoeFloor = Infinity; for (const pr of proxies) if (pr.role === 'clothes' && /shoe/.test(pr.name)) { const fit = MH.fitProxy(pr.px, shaped); for (let i = 1; i < fit.length; i += 3) shoeFloor = Math.min(shoeFloor, fit[i]); }
  const lift = -(Number.isFinite(shoeFloor) ? shoeFloor : bodyFloor);
  shaped = shaped.map((v, i) => (i % 3 === 1 ? v + lift : v));
  // 3. the skeleton on that body, and the weights
  const fitted = MH.fitSkeleton(skelJson, shaped);
  const boneNames = fitted.bones.map(b => b.name);
  const bw = MH.parseWeights(weightsJson, boneNames, NV);
  const rig = createRig(fitted, { roles: ROLES_MAKEHUMAN });
  // 3b. the face: where its features are (for its shading), and MakeHuman's expression units (CC0 morph targets: smiles,
  // squints, brows, mouth shapes) as this face's own displacements, blended by ethnicity like its shape (metres)
  const isBody = (() => { const on = new Uint8Array(NV); const { v, start, group } = base.faces; for (let f = 0; f < start.length - 1; f++) if (group[f] === bodyGroup) for (let k = start[f]; k < start[f + 1]; k++) on[v[k]] = 1; return i => on[i] === 1; })();
  const face = faceLandmarks(fitted.bones, shaped, isBody);
  const eth = { caucasian: P.macro.caucasian ?? 1 / 3, african: P.macro.african ?? 1 / 3, asian: P.macro.asian ?? 1 / 3 };
  const unitDelta = UNIT_NAMES.map(u => {
    const d = new Float32Array(NV * 3);
    for (const [e, w] of Object.entries(eth)) {
      const f = join(DATA, 'targets/expression/units', e, `${u}.target`); if (!w || !existsSync(f)) continue;
      const txt = read(f); checkCC0(`expression/${e}/${u}`, txt);
      const T = MH.parseTarget(txt);
      for (let k = 0; k < T.index.length; k++) for (let a = 0; a < 3; a++) d[T.index[k] * 3 + a] += T.delta[k * 3 + a] * w * 0.1;
    }
    return d;
  });
  // (a part's morphs: its render vertices that any unit moves, and each unit's displacement of them, 0.05 mm steps)
  const MORPH_STEP = 5e-5;
  const morphsFor = (mesh, perVertex) => {
    const n = mesh.positions.length / 3, idx = [];
    const per = UNIT_NAMES.map((_, u) => perVertex(u));
    for (let v = 0; v < n; v++) { let any = false; for (let u = 0; u < per.length && !any; u++) { const d = per[u], s = mesh.source[v]; if (Math.abs(d[s * 3]) + Math.abs(d[s * 3 + 1]) + Math.abs(d[s * 3 + 2]) > 2e-5) any = true; } if (any) idx.push(v); }
    const D = new Int16Array(idx.length * per.length * 3);
    idx.forEach((v, j) => per.forEach((d, u) => { const s = mesh.source[v]; for (let a = 0; a < 3; a++) D[(j * per.length + u) * 3 + a] = Math.max(-32767, Math.min(32767, Math.round(d[s * 3 + a] / MORPH_STEP))); }));
    return idx.length ? { index: Uint32Array.from(idx), delta: D, meta: { units: UNIT_NAMES, count: idx.length, step: MORPH_STEP } } : null;
  };
  // 4. the parts
  const parts = [], entries = [], materials = {};
  let bodySurf = null;
  const del = new Uint8Array(NV);
  for (const pr of proxies) if (pr.px.deleteVerts) pr.px.deleteVerts.forEach((m, i) => { if (m && i < NV) del[i] = 1; });
  // which body faces clothes really cover: five rays out from the face's middle (along its normal and 25 degrees off it
  // four ways); two or more meeting cloth within 6 cm cover it. A face with a deleted corner goes only if covered (an open
  // collar's V keeps its chest; skin at a cuff or under a jacket goes, so it never pokes through)
  let coveredFace;
  {
    const cloth = proxies.filter(pr => pr.role === 'clothes').map(pr => MH.renderMesh(pr.obj, MH.fitProxy(pr.px, shaped)));
    const CP = new Float32Array(cloth.reduce((n, m) => n + m.positions.length, 0)), CI = [];
    let o = 0; for (const m of cloth) { CP.set(m.positions, o * 3); for (const i of m.index) CI.push(i + o); o += m.positions.length / 3; }
    const cast = rayCaster(CP, Uint32Array.from(CI), 0.03);
    const bm = MH.renderMesh(base, shaped, f => base.faces.group[f] === bodyGroup), bn = MH.vertexNormals(bm.positions, bm.index, bm.source);
    const N = new Float32Array(NV * 3); bm.source.forEach((src, i) => N.set(bn.subarray(i * 3, i * 3 + 3), src * 3));
    const { v, start } = base.faces;
    coveredFace = f => {
      const c = [0, 0, 0], n = [0, 0, 0], k = start[f + 1] - start[f];
      for (let j = start[f]; j < start[f + 1]; j++) for (let a = 0; a < 3; a++) { c[a] += shaped[v[j] * 3 + a] / k; n[a] += N[v[j] * 3 + a]; }
      const L = Math.hypot(n[0], n[1], n[2]) || 1; for (let a = 0; a < 3; a++) n[a] /= L;
      const t1 = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], u = normalize3(cross3(n, t1)), w = cross3(n, u), q = c.map((x, a) => x - n[a] * 0.01);
      let hits = 0;
      for (const [a, b] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const d = normalize3([n[0] + 0.47 * (a * u[0] + b * w[0]), n[1] + 0.47 * (a * u[1] + b * w[1]), n[2] + 0.47 * (a * u[2] + b * w[2])]);
        if (cast(q, d, 0.06) !== Infinity) hits++;
      }
      if (hits >= 2 && inCollar(c, n)) return false;
      return hits >= 2;
    };
    // (the front of the chest below the neck, where an open collar's V lies: never hidden; under a shirt it stays behind
    // the cloth, and the rays above cannot tell a V's narrow bottom from a covered chest)
    const neck = fitted.bones.find(b => b.name === 'neck01').head;
    const inCollar = (c, n) => c[1] < neck[1] && c[1] > neck[1] - 0.26 && Math.abs(c[0] - neck[0]) < 0.1 && n[2] > 0.35;
  }
  const addPart = (name, mesh, weights, sourceWeights, material, extra = {}) => {
    const n = mesh.positions.length / 3;
    const normals = extra.normals ?? MH.vertexNormals(mesh.positions, mesh.index, mesh.source);
    const si = new Uint8Array(n * 4), sw = new Uint8Array(n * 4);
    for (let v = 0; v < n; v++) {
      const s = sourceWeights ? mesh.source[v] : v, W = weights;
      let tot = 0; const ws = [];
      for (let k = 0; k < 4; k++) { const w = W.weight[s * 4 + k]; ws.push(w); tot += w; }
      // weights as bytes that add up to 255 exactly
      let acc = 0;
      for (let k = 0; k < 4; k++) { si[v * 4 + k] = W.index[s * 4 + k]; const b = k < 3 ? Math.round(ws[k] / (tot || 1) * 255) : 255 - acc; sw[v * 4 + k] = Math.max(0, b); acc += b; }
    }
    // (uvs flipped to top-row-first, as the textures are written)
    const uv = Float32Array.from(mesh.uvs, (x, i) => (i % 2 ? 1 - x : x));
    const k = parts.length;
    // metres of cloth per uv unit (the median over its triangles), so a weave or a check has its real size
    const ratios = [];
    for (let i = 0; i < mesh.index.length; i += 3) {
      const [a, b, c] = [mesh.index[i], mesh.index[i + 1], mesh.index[i + 2]], P = mesh.positions, U = mesh.uvs;
      const e1 = [P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]], e2 = [P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]];
      const A3 = Math.hypot(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]);
      const A2 = Math.abs((U[b * 2] - U[a * 2]) * (U[c * 2 + 1] - U[a * 2 + 1]) - (U[c * 2] - U[a * 2]) * (U[b * 2 + 1] - U[a * 2 + 1]));
      if (A2 > 1e-12 && A3 > 1e-12) ratios.push(Math.sqrt(A3 / A2));
    }
    ratios.sort((x, y) => x - y);
    const uvScale = ratios.length ? r5(ratios[ratios.length >> 1]) : 1;
    parts.push({ name, material, vertices: n, triangles: mesh.index.length / 3, uvScale, ...extra });
    entries.push([`parts.${k}.position`, mesh.positions], [`parts.${k}.normal`, normals], [`parts.${k}.uv`, uv],
      [`parts.${k}.skinIndex`, si], [`parts.${k}.skinWeight`, sw], [`parts.${k}.index`, mesh.index]);
    if (extra.garmentData) entries.push([`parts.${k}.garment`, extra.garmentData]);
    if (extra.thinData) entries.push([`parts.${k}.thin`, extra.thinData]);
    if (extra.seamData) entries.push([`parts.${k}.seam`, extra.seamData]);
    if (extra.wrinkleData) entries.push([`parts.${k}.wrinkle`, extra.wrinkleData]);
    // (the look's extra per-vertex data: the hands' coordinates, a hat's stain line, hair's strand direction and root)
    for (const [key, name] of [['handData', 'hand'], ['stainData', 'stain'], ['tangentData', 'tangent'], ['alongData', 'along'], ['creaseData', 'crease']]) if (extra[key]) entries.push([`parts.${k}.${name}`, extra[key]]);
    if (extra.seamData) parts[k].seamSize = extra.seamData.length / n;
    for (const key of ['garmentData', 'thinData', 'morph', 'seamData', 'wrinkleData', 'details', 'normals', 'handData', 'stainData', 'tangentData', 'alongData', 'creaseData']) delete parts[k][key];
    if (extra.morph) { entries.push([`parts.${k}.morphIndex`, extra.morph.index], [`parts.${k}.morphDelta`, extra.morph.delta]); parts[k].morph = extra.morph.meta; }
    return k;
  };
  // the body: its own faces, less the ones clothes cover entirely
  {
    const { v, start, group } = base.faces;
    // (a face with any deleted corner goes if clothes cover it: under clothes that bend, skin left at their edges pokes
    // through; one no cloth lies over stays)
    let shown = 0;
    const keep = f => group[f] === bodyGroup && (!(() => { for (let k = start[f]; k < start[f + 1]; k++) if (del[v[k]]) return true; return false; })() || (!coveredFace(f) && ++shown));
    // (and the skin just inside a garment's edge drawn in a few millimetres, so a cuff or a collar never shows skin through it)
    const near = new Uint8Array(NV);
    for (let f = 0; f < start.length - 1; f++) { let any = false; for (let k = start[f]; k < start[f + 1]; k++) if (del[v[k]]) any = true; if (any) for (let k = start[f]; k < start[f + 1]; k++) near[v[k]] = 1; }
    const bodyN = (() => { const m0 = MH.renderMesh(base, shaped, f => group[f] === bodyGroup); const n0 = MH.vertexNormals(m0.positions, m0.index, m0.source); const out = new Float32Array(NV * 3); m0.source.forEach((src, i) => out.set(n0.subarray(i * 3, i * 3 + 3), src * 3)); return out; })();
    const inner = Float32Array.from(shaped);
    for (let i = 0; i < NV; i++) if (near[i]) for (let a = 0; a < 3; a++) inner[i * 3 + a] -= bodyN[i * 3 + a] * 0.006;
    const mesh = MH.renderMesh(base, inner, keep);
    console.log(`  ${P.id}: ${shown} faces of skin kept that no cloth covers`);
    const skinDir = join(SYS, 'skins', P.skin), skinMat = MH.parseMaterial(read(join(skinDir, `${P.skin}.mhmat`)));
    checkCC0(`skins/${P.skin}`, read(join(skinDir, `${P.skin}.mhmat`)));
    materials.skin = { kind: 'skin', map: texture(join(skinDir, skinMat.diffuseTexture), P.skin, 2048, { quality: 90 }), tint: P.skinTint, stubble: P.stubble ?? 0 };
    // how thin the body is at each vertex (ears, the nose's wings, fingers): the distance in along the normal to the
    // skin's other side, for light shining through from behind
    const thin = thinness(mesh);
    materials.skin.face = face ? Object.fromEntries(Object.entries(face).map(([k, v]) => [k, Array.isArray(v) ? v.map(r5) : r5(v)])) : null;
    materials.skin.age = P.macro.age ?? 0.5; materials.skin.male = P.macro.gender ?? 0.5;
    // the close-up look: scattering, freckles, a beard, moles put on the skin nearest where the cast places them; the
    // hands' coordinates (each finger's joints, back and palm) for their nails and creases
    const L = P.skinLook ?? {};
    const nearestSkin = q => { let best = 0, bd = Infinity; for (let i = 0; i < mesh.positions.length / 3; i++) { const d = Math.hypot(mesh.positions[i * 3] - q[0], mesh.positions[i * 3 + 1] - q[1], mesh.positions[i * 3 + 2] - q[2]); if (d < bd) { bd = d; best = i; } } return [0, 1, 2].map(a => r5(mesh.positions[best * 3 + a])); };
    Object.assign(materials.skin, { subsurface: !!L.subsurface, lidsUp: L.lidsUp ?? 0, freckles: L.freckles ?? 0, beard: L.beard ?? null, hands: true,
      marks: (L.moles ?? []).map(M => ({ at: nearestSkin(face[M.from].map((v, a) => v + M.off[a])), r: M.r ?? 0.0012, kind: M.kind ?? 'mole' })) });
    const bodyNormals = MH.vertexNormals(mesh.positions, mesh.index, mesh.source);
    const hand = handCoords(fitted.bones, mesh.positions, bodyNormals);
    bodySurf = { positions: mesh.positions, index: mesh.index, normals: bodyNormals };
    addPart('body', mesh, bw, true, 'skin', { thinData: thin, morph: morphsFor(mesh, u => unitDelta[u]), handData: hand });
  }
  // (a hat's band: the height above which hair would show through its crown)
  let hatTop = null;
  { const hp = proxies.find(pr => pr.role === 'hat');
    if (hp) { const f = MH.fitProxy(hp.px, shaped); let ymin = Infinity; for (let i = 1; i < f.length; i += 3) ymin = Math.min(ymin, f[i]); hatTop = ymin + 0.018; } }
  // a hat or cap built to this head (daedala/character/headwear): its band round the head above the ears, its crown
  // clear of the head's top
  let wear = null;
  if (P.hat?.build) {
    const headKeep = i => isBody(i) && shaped[i * 3 + 1] > face.eyeL[1] - 0.05;
    const band = headBand(shaped, { keep: headKeep, eyeL: face.eyeL, eyeR: face.eyeR, ...(P.hat.band ?? {}) });
    let top = 0; for (let i = 0; i < NV; i++) if (headKeep(i)) top = Math.max(top, (shaped[i * 3] - band.centre[0]) * band.up[0] + (shaped[i * 3 + 1] - band.centre[1]) * band.up[1] + (shaped[i * 3 + 2] - band.centre[2]) * band.up[2]);
    wear = P.hat.build === 'hat' ? hatMesh(band, { ...(P.hat.shape ?? {}), height: Math.max(P.hat.shape?.height ?? 0.115, top + 0.036) })
      : capMesh(band, { ...(P.hat.shape ?? {}), height: top + (P.hat.shape?.crown ?? 0.01) });
    wear.band = band; wear.top = top;
    console.log(`  ${P.id}: ${P.hat.build} on a band ${(band.radius(0) * 2).toFixed(3)} m front to back x ${(band.radius(Math.PI / 2) * 2).toFixed(3)} m, the head's top ${top.toFixed(3)} m above it; ${wear.vertices} vertices`);
  }
  // hair under a hat or cap: the hair's own shell pushed inside the crown (no hair through it), and over the shell below
  // the band strand cards (daedala/character/hair), lying down and back (short hair) or drawn back to a ponytail's tie;
  // sideburns grown from the skin in front of the ears; a ponytail out of a cap's opening, hanging under its own weight
  // down the back of the neck (a chain settled against the skin and the cap)
  const buildHair = (pr, fit, mesh0, pw, W) => {
    const band = W.band, up = band.up, hOf = p => (p[0] - band.centre[0]) * up[0] + (p[1] - band.centre[1]) * up[1] + (p[2] - band.centre[2]) * up[2];
    for (let i = 0; i < fit.length / 3; i++) { const q = W.inside([fit[i * 3], fit[i * 3 + 1], fit[i * 3 + 2]], 0.003); fit[i * 3] = q[0]; fit[i * 3 + 1] = q[1]; fit[i * 3 + 2] = q[2]; }
    const mesh = MH.renderMesh(pr.obj, fit);
    if (P.ponytail) {
      // (the shell's own tail goes: whatever hangs out behind and below the head; the ponytail is built instead)
      // (only what hangs below the tie: the shell's hair gathered above it stays, under the cap and in its opening)
      const tieH = W.opening ? hOf(W.opening.at) : Infinity;
      const outside = v => { const p = [mesh.positions[v * 3], mesh.positions[v * 3 + 1], mesh.positions[v * 3 + 2]], h = hOf(p), hx = p[0] - band.centre[0] - up[0] * h, hz = p[2] - band.centre[2] - up[2] * h, th = Math.atan2(hx, hz); return (Math.hypot(hx, hz) > band.radius(th) + 0.018 && h < tieH - 0.012) || h < -0.11; };
      const keep = []; let cut = 0;
      for (let t = 0; t < mesh.index.length; t += 3) { if ([0, 1, 2].some(c => outside(mesh.index[t + c]))) { cut++; continue; } keep.push(mesh.index[t], mesh.index[t + 1], mesh.index[t + 2]); }
      mesh.index = Uint32Array.from(keep);
      console.log(`  ${P.id}: the hair shell's own tail (${cut} triangles) taken away for the ponytail`);
    }
    const tex = (f, size, o) => texture(join(pr.dir, f), `${pr.name}_${f.replace(/\.png$/, '')}`, size, o);
    materials.hair = { kind: 'hair', map: tex(pr.mat.diffuseTexture, 1024, { alpha: true }), normalMap: null, tint: P.hairTint };
    addPart('hair', mesh, pw, true, 'hair');
    // the cards: rooted on the shell where it has hair (its texture's alpha), below the band
    const img = decodePng(readFileSync(join(pr.dir, pr.mat.diffuseTexture)));
    const alphaAt = v => { const u = mesh.uvs[v * 2], w = mesh.uvs[v * 2 + 1], x = Math.min(img.width - 1, Math.max(0, Math.round(u * (img.width - 1)))), y = Math.min(img.height - 1, Math.max(0, Math.round((1 - w) * (img.height - 1)))); return img.data[(y * img.width + x) * 4 + 3] / 255; };
    const sN = MH.vertexNormals(mesh.positions, mesh.index, mesh.source), head = rig.bones[rig.index.get('head')].head;
    for (let v = 0; v < sN.length / 3; v++) { const d = [mesh.positions[v * 3] - head[0], mesh.positions[v * 3 + 1] - head[1] + 0.05, mesh.positions[v * 3 + 2] - head[2]]; if (d[0] * sN[v * 3] + d[1] * sN[v * 3 + 1] + d[2] * sN[v * 3 + 2] < 0) for (let a = 0; a < 3; a++) sN[v * 3 + a] *= -1; }
    const C = P.hairCards;
    const opening = W.opening ? W.opening.at : null;
    const tie = opening ? (() => { const d = [opening[0] - band.centre[0], 0, opening[2] - band.centre[2]], l = Math.hypot(d[0], d[2]); return [opening[0] + d[0] / l * 0.012, opening[1], opening[2] + d[2] / l * 0.012]; })() : null;
    // (strand edges where the shell's own hair thins out: its hairline at the nape, round the ears, at the temples;
    // and, under a cap, the hair drawn up to the tie in its opening)
    const nVs = mesh.positions.length / 3, aV = Float32Array.from({ length: nVs }, (_, v) => alphaAt(v)), fringe = [], tieFill = [];
    for (let t = 0; t < mesh.index.length; t += 3) {
      const tri = [mesh.index[t], mesh.index[t + 1], mesh.index[t + 2]], as = tri.map(v => aV[v]), mn = Math.min(...as), mx = Math.max(...as);
      const cen = [0, 1, 2].map(a => tri.reduce((acc, v) => acc + mesh.positions[v * 3 + a], 0) / 3);
      if (mx > 0.3 && mn < 0.85) fringe.push(...tri);
    }
    // (the scalp round the tie, where the cap's opening shows it: hair drawn up to the tie over it)
    if (tie && bodySurf) { const BP = bodySurf.positions, BI = bodySurf.index; for (let t = 0; t < BI.length; t += 3) { const cen = [0, 1, 2].map(a => (BP[BI[t] * 3 + a] + BP[BI[t + 1] * 3 + a] + BP[BI[t + 2] * 3 + a]) / 3); if (Math.hypot(cen[0] - tie[0], cen[1] - tie[1], cen[2] - tie[2]) < 0.065 && hOf(cen) > -0.02) tieFill.push(BI[t], BI[t + 1], BI[t + 2]); } }
    const flow = C.flow === 'tie' && tie ? (p => [tie[0] - p[0], tie[1] - p[1] + 0.02, tie[2] - p[2]]) : (() => [0, -1, -0.35]);
    const pieces = [];
    pieces.push({ m: hairCards({ positions: mesh.positions, index: Uint32Array.from(fringe), normals: sN }, { count: C.count, where: p => (hOf(p) < -(C.below ?? 0.004) ? 1 : 0), flow, length: C.length, width: C.width, lift: C.lift ?? 0.1, offset: 0.0008, seed: P.id === 'camperA' ? 11 : 23 }), tail: false });
    if (tieFill.length) pieces.push({ m: hairCards({ positions: bodySurf.positions, index: Uint32Array.from(tieFill), normals: bodySurf.normals }, { count: 700, flow: p => [tie[0] - p[0], tie[1] - p[1], tie[2] - p[2]], length: 0.035, width: 0.007, lift: 0.0, offset: 0.002, bend: 0.085, seed: 41 }), tail: false });
    console.log(`  ${P.id}: hair cards rooted on ${fringe.length / 3} fringe triangles of the shell${tieFill.length ? ` and ${tieFill.length / 3} round the tie` : ''}`);
    if (C.sideburns && bodySurf) {
      // (sideburns: in front of each ear, from the hairline down to the ear's middle)
      const mid = face.mid, eX = Math.abs(face.earL[0] - mid[0]), keep = [];
      const inBurn = (p) => { const ax = Math.abs(p[0] - mid[0]); return ax > eX - 0.022 && ax < eX + 0.003 && p[1] > face.earL[1] - 0.008 && p[1] < face.earL[1] + 0.034 && p[2] > face.earL[2] + 0.004 && p[2] < face.earL[2] + 0.03; };
      const BP = bodySurf.positions, BI = bodySurf.index;
      for (let t = 0; t < BI.length; t += 3) { const c = [0, 1, 2].map(k => [BP[BI[t + k] * 3], BP[BI[t + k] * 3 + 1], BP[BI[t + k] * 3 + 2]]); if (c.every(inBurn)) keep.push(BI[t], BI[t + 1], BI[t + 2]); }
      if (keep.length) pieces.push({ m: hairCards({ positions: BP, index: Uint32Array.from(keep), normals: bodySurf.normals }, { count: C.sideburns.count, flow: () => [0, -1, 0.15], length: C.sideburns.length, width: 0.004, lift: 0.03, offset: 0.0006, seed: 31 }), tail: false });
    }
    let tailMesh = null;
    if (P.ponytail && tie) {
      // the ponytail's line: a chain from the tie, back and down, settled under its weight against the skin and the cap
      // (against the skin, the cap and the clothes as fitted: it lies over the shirt's collar, not under it)
      const worn = proxies.filter(q => q.role === 'clothes').map(q => { const m = MH.renderMesh(q.obj, MH.fitProxy(q.px, shaped)); return { positions: m.positions, normals: MH.vertexNormals(m.positions, m.index, m.source) }; });
      const obs = []; for (const S of [bodySurf, { positions: W.positions, normals: W.normals }, ...worn]) for (let i = 0; i < S.positions.length / 3; i++) obs.push([S.positions[i * 3], S.positions[i * 3 + 1], S.positions[i * 3 + 2], S.normals[i * 3], S.normals[i * 3 + 1], S.normals[i * 3 + 2]]);
      const cell = 0.03, grid = new Map(), gk = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
      for (const o of obs) { const k = gk(o[0], o[1], o[2]); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(o); }
      const nearest = p => { let best = null, bd = Infinity; const c = [Math.floor(p[0] / cell), Math.floor(p[1] / cell), Math.floor(p[2] / cell)]; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) for (const o of grid.get(`${c[0] + i},${c[1] + j},${c[2] + k}`) ?? []) { const d = Math.hypot(o[0] - p[0], o[1] - p[1], o[2] - p[2]); if (d < bd) { bd = d; best = o; } } return best; };
      const L = P.ponytail.length, Nn = 16, seg = L / (Nn - 1), back = band.frame(Math.PI).e, dir0 = normalize3([back[0] * 0.75, -0.66, back[2] * 0.75]);
      const ch = Array.from({ length: Nn }, (_, k) => [tie[0] + dir0[0] * seg * k, tie[1] + dir0[1] * seg * k, tie[2] + dir0[2] * seg * k]);
      for (let it = 0; it < 500; it++) {
        for (let k = 2; k < Nn; k++) ch[k][1] -= 0.0015;
        ch[1] = [tie[0] + dir0[0] * seg, tie[1] + dir0[1] * seg, tie[2] + dir0[2] * seg];
        for (let k = 2; k < Nn; k++) { const d = [ch[k][0] - ch[k - 1][0], ch[k][1] - ch[k - 1][1], ch[k][2] - ch[k - 1][2]], l = Math.hypot(...d) || 1; ch[k] = [ch[k - 1][0] + d[0] / l * seg, ch[k - 1][1] + d[1] / l * seg, ch[k - 1][2] + d[2] / l * seg]; }
        for (let k = 2; k < Nn; k++) { const o = nearest(ch[k]); if (!o) continue; const r = 0.016 + 0.006 * Math.sin(Math.PI * Math.min(1, k / Nn * 1.6)), dd = (ch[k][0] - o[0]) * o[3] + (ch[k][1] - o[1]) * o[4] + (ch[k][2] - o[2]) * o[5]; if (dd < r) for (let a = 0; a < 3; a++) ch[k][a] += o[3 + a] * (r - dd); }
      }
      // (a full tail: cards round it widening below the tie to about 6 cm across, tapering to its ends)
      tailMesh = ponytail({ path: ch, gather: P.ponytail.gather ?? 0.011, seed: 9, cards: 32, segments: 14, radius: t => 0.013 + 0.026 * Math.sin(Math.PI * Math.min(1, t * 1.5)) * (1 - 0.45 * t) });
      pieces.push({ m: tailMesh, tail: true });
      W.extraTie = { positions: tailMesh.tie.positions, normals: tailMesh.tie.normals, index: tailMesh.tie.index };
    }
    // the cards as parts on the head: the short hair's, and the ponytail's own (the page turns it about its tie to hang)
    const atlas = strandAtlas({ width: 1024, height: 512, cards: 8, strands: 70, seed: 7 }), map = textureOf(atlas, 'hair_strands');
    const addCards = (name, list, extraMat = {}) => {
      if (!list.length) return;
      const nv = list.reduce((a, q) => a + q.positions.length / 3, 0), ni = list.reduce((a, q) => a + q.index.length, 0);
      const Pm = new Float32Array(nv * 3), Nm = new Float32Array(nv * 3), Tm = new Float32Array(nv * 4), Um = new Float32Array(nv * 2), Am = new Float32Array(nv), Im = new Uint32Array(ni);
      let ov = 0, oi = 0;
      for (const m of list) {
        Pm.set(m.positions, ov * 3); Nm.set(m.normals, ov * 3); Tm.set(m.tangents, ov * 4); Um.set(m.uvs, ov * 2); Am.set(m.along, ov);
        for (let i = 0; i < m.index.length; i++) Im[oi + i] = m.index[i] + ov;
        ov += m.positions.length / 3; oi += m.index.length;
      }
      // (uvs as the cards have them; addPart flips v, so flip it first)
      for (let i = 1; i < Um.length; i += 2) Um[i] = 1 - Um[i];
      const hb = rig.index.get('head'), WI = new Uint16Array(nv * 4), WW = new Float32Array(nv * 4);
      for (let v = 0; v < nv; v++) { WI[v * 4] = hb; WW[v * 4] = 1; }
      materials[name] = { kind: 'strands', map, tint: P.hairTint, ...extraMat };
      addPart(name, { positions: Pm, uvs: Um, index: Im, source: Int32Array.from({ length: nv }, (_, i) => i) }, { index: WI, weight: WW }, false, name, { normals: Nm, tangentData: Tm, alongData: Am });
    };
    addCards('strands', pieces.filter(q => !q.tail).map(q => q.m));
    if (tailMesh) {
      const c = tailMesh.centre, end = c[c.length - 1], d = normalize3([end[0] - c[0][0], end[1] - c[0][1], end[2] - c[0][2]]);
      // (its far end where it settled, on the upper back: the page keeps it there, carried by the chest, the root by the head)
      addCards('tail', [tailMesh], { hang: { tie: c[0].map(r5), dir: d.map(r5), length: P.ponytail.length, end: end.map(r5), endBone: 'spine01' } });
    }
    console.log(`  ${P.id}: ${pieces.map(q => `${q.m.positions.length / 3 / (q.tail ? 1 : 1) | 0}`).join(' + ')} hair-card vertices${tailMesh ? ` (a ponytail of ${P.ponytail.length} m)` : ''}`);
  };
  // the seams each garment really has: lines the cast designs (daedala/character/tailor), stitched on one side; the uv
  // islands' borders for the garments the cast leaves to them, each stitched on one side only (the island of the lower
  // number's). Returns the per-vertex field (how far along a seam, its rows, the rim) and the designed lines.
  const garmentSeams = (cloth, kinds, stitch, looks) => {
    const M = cloth.mesh, Pp = M.positions, n = Pp.length / 3, G = cloth.garment, Nn = MH.vertexNormals(Pp, M.index, M.source);
    const Bh = nm => rig.bones[rig.index.get(nm)].head;
    const body = { hipY: Bh('upperleg01.L')[1], kneeY: Bh('lowerleg01.L')[1], ankleY: Bh('foot.L')[1], waistY: Bh('spine05')[1] + 0.07, chestY: Bh('spine01')[1], neckZ: Bh('neck01')[2] };
    const val = v => (Array.isArray(v) ? body[v[0]] + v[1] : v);
    const ROWS = { canvas: 2, denim: 2, flannel: 1, twill: 1, leather: 1 };
    const out = new Float32Array(n * 4), edge = new Float32Array(n), designed = [];
    for (let i = 0; i < n; i++) {
      const k = kinds[G[i]], L = looks[k] ?? {};
      out[i * 4] = cloth.seam[i * 3]; out[i * 4 + 1] = cloth.seam[i * 3 + 1]; out[i * 4 + 2] = edge[i] = cloth.seam[i * 3 + 2]; out[i * 4 + 3] = L.rows ?? ROWS[L.look] ?? 1;
    }
    const limbAxis = { legL: ['upperleg01.L', 'lowerleg01.L', 'foot.L'], legR: ['upperleg01.R', 'lowerleg01.R', 'foot.R'], armL: ['upperarm01.L', 'lowerarm01.L', 'wrist.L'], armR: ['upperarm01.R', 'lowerarm01.R', 'wrist.R'] };
    const segDist = (p, a, b) => { const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L2 = e[0] ** 2 + e[1] ** 2 + e[2] ** 2, u = Math.max(0, Math.min(1, ((p[0] - a[0]) * e[0] + (p[1] - a[1]) * e[1] + (p[2] - a[2]) * e[2]) / L2)); return Math.hypot(p[0] - a[0] - e[0] * u, p[1] - a[1] - e[1] * u, p[2] - a[2] - e[2] * u); };
    for (const [kind, spec] of Object.entries(stitch)) {
      const gk = kinds.indexOf(kind); if (gk < 0 || !Array.isArray(spec)) continue;
      const keep = i => G[i] === gk, P3 = i => [Pp[i * 3], Pp[i * 3 + 1], Pp[i * 3 + 2]], lines = [];
      const zAt = y => { let z = 0, c = 0; for (let i = 0; i < n; i++) if (keep(i) && Math.abs(Pp[i * 3 + 1] - y) < 0.012) { z += Pp[i * 3 + 2]; c++; } return c ? z / c : 0; };
      for (const S of spec) {
        if (S.along) {
          const limbs = S.along === 'legs' ? ['legL', 'legR'] : S.along === 'arms' ? ['armL', 'armR'] : [S.along];
          for (const lb of limbs) {
            const sg = lb.endsWith('L') ? 1 : -1, axis = limbAxis[lb].map(Bh), dir = { outer: [sg, 0, 0], inner: [-sg, 0, 0], back: [0, 0, -1], front: [0, 0, 1] }[S.side ?? 'outer'];
            const keepL = i => keep(i) && Math.sign(Pp[i * 3]) === sg && Math.min(segDist(P3(i), axis[0], axis[1]), segDist(P3(i), axis[1], axis[2])) < 0.14;
            lines.push({ points: lineAlong(Pp, { axis, dir, from: S.from ?? 0, to: S.to ?? 1, keep: keepL, index: M.index }), rows: S.rows, flip: (sg < 0) !== !!S.flip });
          }
        } else if (S.around) {
          const y = val(S.around); lines.push({ points: lineAround(Pp, { at: [0, y, zAt(y)], axis: [0, 1, 0], keep, index: M.index }), closed: true, rows: S.rows, flip: !!S.flip });
        } else if (S.through) {
          for (const m of S.mirror ? [1, -1] : [1]) lines.push({ points: lineThrough(Pp, { points: S.points.map(([x, v]) => [x * m, val(v)]), side: S.through, keep, index: M.index }), rows: S.rows, flip: (m < 0) !== !!S.flip });
        } else if (S.sides) {
          const [a, b] = S.sides.map(val), zc = zAt((a + b) / 2), xMax = Bh('upperarm01.L')[0] - 0.025;
          for (const m of [1, -1]) lines.push({ points: lineAlong(Pp, { axis: [[0, a, zc], [0, b, zc]], dir: [m, 0, 0], keep: i => keep(i) && Math.abs(Pp[i * 3]) < xMax, index: M.index }), rows: S.rows, flip: m < 0 });
        }
      }
      const f = seamField(Pp, Nn, lines.filter(l => l.points.length > 1), { reach: 0.05, keep, edge });
      for (let i = 0; i < n; i++) if (keep(i)) for (let a = 0; a < 4; a++) out[i * 4 + a] = f[i * 4 + a];
      for (const l of lines) if (l.points.length > 1) designed.push({ ...l, keep });
      console.log(`    ${kind}: ${lines.length} seams designed (${lines.map(l => l.points.length).join(', ')} points)`);
    }
    return { field: out, lines: designed };
  };
  const garmentSeamMap = (id, mname, cloth, kinds, stitch, looks, lines, uvScale) => {
    const M = cloth.mesh, G = cloth.garment, ROWS = { canvas: 2, denim: 2, flannel: 1, twill: 1, leather: 1 };
    const size = Math.min(2048, 2 ** Math.ceil(Math.log2(uvScale / 0.0015)));
    // (as the page samples them: v down from the top row)
    const uvs = Float32Array.from(M.uvs, (x, i) => (i % 2 ? 1 - x : x));
    const borders = v => { const kind = kinds[G[v]]; if (stitch[kind] !== 'islands') return null; const L = looks[kind] ?? {}; return L.rows ?? ROWS[L.look] ?? 1; };
    const f = seamMap({ positions: M.positions, normals: MH.vertexNormals(M.positions, M.index, M.source), uvs, index: M.index }, { size, lines, borders });
    console.log(`    seam map ${size}x${size}: ${(f.texel * 1000).toFixed(2)} mm a pixel, ${f.covered} pixels on the cloth, ${f.overlap} claimed twice`);
    return { entry: { map: dataTexture({ data: f.data, width: f.width, height: f.height }, `${id}_${mname}_seams`), seam: f.seam, edge: f.edge, below: f.below, texel: r5(f.texel) }, f, uvs };
  };
  // a garment worn under another, where the other covers it well in from its own edges (a shirt under a jacket's
  // fronts): not drawn there. The two are skinned apart, and where the jacket's front lies a few millimetres over the
  // shirt, the shirt pushes through it in some poses as patches of check. Each of the under one's vertices looks out
  // along its normal for the over one within `reach`; covered if it meets it at least `margin` in from that garment's
  // open edges (the seam map's own edge distances, so a pocket's or a lapel's edge lying over it does not count against
  // the panel under them). A triangle goes if all three corners are covered; vertices stay (the motion fits its
  // capsules to them).
  const hideCovered = (cloth, kinds, under, over, sm, { reach = 0.03, margin = 0.03 } = {}) => {
    const M = cloth.mesh, G = cloth.garment, Pp = M.positions, I = M.index, n = Pp.length / 3, N = MH.vertexNormals(Pp, I, M.source);
    const gu = kinds.indexOf(under), go = kinds.indexOf(over); if (gu < 0 || go < 0) return null;
    const cell = 0.03, grid = new Map(), gk = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
    for (let t = 0; t < I.length; t += 3) {
      if (G[I[t]] !== go || G[I[t + 1]] !== go || G[I[t + 2]] !== go) continue;
      const lo = [0, 1, 2].map(a => Math.min(Pp[I[t] * 3 + a], Pp[I[t + 1] * 3 + a], Pp[I[t + 2] * 3 + a])), hi = [0, 1, 2].map(a => Math.max(Pp[I[t] * 3 + a], Pp[I[t + 1] * 3 + a], Pp[I[t + 2] * 3 + a]));
      for (let x = Math.floor(lo[0] / cell); x <= Math.floor(hi[0] / cell); x++) for (let y = Math.floor(lo[1] / cell); y <= Math.floor(hi[1] / cell); y++) for (let z = Math.floor(lo[2] / cell); z <= Math.floor(hi[2] / cell); z++) { const k = `${x},${y},${z}`; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t); }
    }
    const { f, uvs } = sm, E0 = f.below, E = f.edge;
    const edgeAt = (u, v) => {
      // (the map's blue, bilinear, as the page reads it)
      const x = u * f.width - 0.5, y = v * f.height - 0.5, x0 = Math.max(0, Math.min(f.width - 2, Math.floor(x))), y0 = Math.max(0, Math.min(f.height - 2, Math.floor(y))), fx = x - x0, fy = y - y0;
      const b = (X, Y) => f.data[(Y * f.width + X) * 4 + 2] / 255;
      const val = (b(x0, y0) * (1 - fx) + b(x0 + 1, y0) * fx) * (1 - fy) + (b(x0, y0 + 1) * (1 - fx) + b(x0 + 1, y0 + 1) * fx) * fy;
      return val * (E + E0) - E0;
    };
    const covered = new Uint8Array(n);
    for (let v = 0; v < n; v++) {
      if (G[v] !== gu) continue;
      const nv = [N[v * 3], N[v * 3 + 1], N[v * 3 + 2]], o = [Pp[v * 3] + nv[0] * 0.0005, Pp[v * 3 + 1] + nv[1] * 0.0005, Pp[v * 3 + 2] + nv[2] * 0.0005];
      let best = null; const seen = new Set();
      for (let s = 0; s <= reach + cell * 0.5; s += cell * 0.5) for (const t of grid.get(gk(o[0] + nv[0] * s, o[1] + nv[1] * s, o[2] + nv[2] * s)) ?? []) {
        if (seen.has(t)) continue; seen.add(t);
        const A = [Pp[I[t] * 3], Pp[I[t] * 3 + 1], Pp[I[t] * 3 + 2]], e1 = [0, 1, 2].map(a => Pp[I[t + 1] * 3 + a] - A[a]), e2 = [0, 1, 2].map(a => Pp[I[t + 2] * 3 + a] - A[a]);
        const p = cross3(nv, e2), det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2]; if (Math.abs(det) < 1e-14) continue;
        const sv = [o[0] - A[0], o[1] - A[1], o[2] - A[2]], u = (sv[0] * p[0] + sv[1] * p[1] + sv[2] * p[2]) / det; if (u < 0 || u > 1) continue;
        const q = cross3(sv, e1), w = (nv[0] * q[0] + nv[1] * q[1] + nv[2] * q[2]) / det; if (w < 0 || u + w > 1) continue;
        const h = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det; if (h > 0 && h < reach && (!best || h < best.h)) best = { t, h, u, w };
      }
      if (!best) continue;
      const c = [I[best.t], I[best.t + 1], I[best.t + 2]], b = [1 - best.u - best.w, best.u, best.w];
      const uu = b[0] * uvs[c[0] * 2] + b[1] * uvs[c[1] * 2] + b[2] * uvs[c[2] * 2], vv = b[0] * uvs[c[0] * 2 + 1] + b[1] * uvs[c[1] * 2 + 1] + b[2] * uvs[c[2] * 2 + 1];
      if (edgeAt(uu, vv) >= margin) covered[v] = 1;
    }
    const keep = [];
    let gone = 0;
    for (let t = 0; t < I.length; t += 3) { if (covered[I[t]] && covered[I[t + 1]] && covered[I[t + 2]]) { gone++; continue; } keep.push(I[t], I[t + 1], I[t + 2]); }
    console.log(`    ${under} under the ${over}: ${gone} triangles covered well in from its edges, not drawn`);
    return Uint32Array.from(keep);
  };
  // the proxies
  for (const pr of proxies) {
    const fit = MH.fitProxy(pr.px, shaped);
    // a wide-brimmed hat: the asset's brim (its lowest band, out past the crown) drawn out a third wider, a little
    // turned down at the front and back
    if (pr.role === 'hat') {
      let ymin = Infinity, cx = 0, cz = 0; const n = fit.length / 3;
      for (let i = 0; i < n; i++) { ymin = Math.min(ymin, fit[i * 3 + 1]); cx += fit[i * 3]; cz += fit[i * 3 + 2]; }
      cx /= n; cz /= n;
      // (the crown's radius at its foot, with its band: only the brim beyond it is drawn out, so the band stays on the crown)
      let rCrown = 0; for (let i = 0; i < n; i++) if (fit[i * 3 + 1] - ymin > 0.03) rCrown = Math.max(rCrown, Math.hypot(fit[i * 3] - cx, fit[i * 3 + 2] - cz));
      for (let i = 0; i < n; i++) {
        const dx = fit[i * 3] - cx, dz = fit[i * 3 + 2] - cz, r = Math.hypot(dx, dz), h = fit[i * 3 + 1] - ymin;
        // (eased in by height and radius, so the band round the crown's foot stays a smooth ring and the brim's root
        // does not tear into steps)
        const wh = 1 - Math.min(1, Math.max(0, (h - 0.012) / 0.02)), wr = Math.min(1, Math.max(0, (r - rCrown - 0.01) / 0.03));
        const w = wh * wh * (3 - 2 * wh) * wr * wr * (3 - 2 * wr);
        if (w <= 0) continue;
        const k = 1 + 0.38 * Math.min(1, Math.max(0, (r - 0.085) / 0.04)) * w;
        fit[i * 3] = cx + dx * k; fit[i * 3 + 2] = cz + dz * k;
        fit[i * 3 + 1] -= Math.abs(dz) / (r || 1) * (k - 1) * 0.05;
      }
    }
    // (a proxy with its own weights uses them: boots weighted to the ankle and toes; else its reference vertices')
    const pw = pr.px.weights && existsSync(join(pr.dir, pr.px.weights)) ? MH.parseWeights(read(join(pr.dir, pr.px.weights)), boneNames, fit.length / 3) : MH.proxyWeights(pr.px, bw);
    const mesh = MH.renderMesh(pr.obj, fit);
    // (the hat's triangles wound one way all over, facing out: its asset has patches wound backwards, which shaded as
    // dark blotches on the crown)
    if (pr.role === 'hat') orientOutward(mesh);
    const tex = (f, size, o) => texture(join(pr.dir, f), `${pr.name}_${f.replace(/\.png$/, '')}`, size, o);
    // (a proxy's morphs: refitted over the base moved by each expression unit)
    const proxyMorphs = () => { const f0 = fit; return morphsFor(mesh, u => { const moved = Float32Array.from(shaped, (x, i) => x + unitDelta[u][i]); const f1 = MH.fitProxy(pr.px, moved); return f1.map((x, i) => x - f0[i]); }); };
    if (pr.role === 'eyes') {
      // the eyeballs, and the corneas over them as their own clear, glossy part (the texture's transparent corner)
      const img = decodePng(readFileSync(join(SYS, 'eyes/materials', eyeMat.diffuseTexture)));
      const alphaAt = (u, v) => { const x = Math.min(img.width - 1, Math.max(0, Math.round(u * (img.width - 1)))), y = Math.min(img.height - 1, Math.max(0, Math.round((1 - v) * (img.height - 1)))); return img.data[(y * img.width + x) * 4 + 3] / 255; };
      const { v: fv, t: ft, start: fs } = pr.obj.faces;
      const corneaFace = f => { let u = 0, w = 0, k = fs[f + 1] - fs[f]; for (let j = fs[f]; j < fs[f + 1]; j++) { u += pr.obj.uvs[ft[j] * 2] / k; w += pr.obj.uvs[ft[j] * 2 + 1] / k; } return alphaAt(u, w) < 0.5; };
      void fv;
      const ball = MH.renderMesh(pr.obj, fit, f => !corneaFace(f)), cornea = MH.renderMesh(pr.obj, fit, f => corneaFace(f));
      const irises = irisCentres(img);
      materials.eyes = { kind: 'eye', map: texture(join(SYS, 'eyes/materials', eyeMat.diffuseTexture), `eye_${P.eyes}`, 1024), irises };
      addPart('eyes', ball, pw, true, 'eyes');
      if (cornea.index.length) { materials.cornea = { kind: 'cornea' }; addPart('cornea', cornea, pw, true, 'cornea'); }
    } else if (pr.role === 'tongue') {
      materials.tongue = { kind: 'tongue', map: tex(pr.mat.diffuseTexture, 256) };
      addPart('tongue', mesh, pw, true, 'tongue');
    } else if (pr.role === 'brows' || pr.role === 'lashes') {
      materials[pr.role] = { kind: 'cards', map: tex(pr.mat.diffuseTexture, 512, { alpha: true }), tint: P.hairTint, role: pr.role };
      addPart(pr.role, mesh, pw, true, pr.role, { morph: proxyMorphs() });
    } else if (pr.role === 'teeth') {
      materials.teeth = { kind: 'teeth', map: tex(pr.mat.diffuseTexture, 256) };
      addPart('teeth', mesh, pw, true, 'teeth');
    } else if (pr.role === 'hair' && wear) {
      buildHair(pr, fit, mesh, pw, wear);
    } else if (pr.role === 'hair') {
      // (under a hat: the hair that would show through its crown is taken away; what is left ends at the band)
      if (hatTop != null) {
        const keep = new Uint8Array(mesh.index.length / 3).fill(1); let cut = 0;
        for (let t = 0; t < mesh.index.length; t += 3) { let above = 0; for (let c = 0; c < 3; c++) if (mesh.positions[mesh.index[t + c] * 3 + 1] > hatTop) above++; if (above >= 1) { keep[t / 3] = 0; cut++; } }
        mesh.index = Uint32Array.from([...mesh.index].filter((_, i) => keep[Math.floor(i / 3)]));
        console.log(`  ${P.id}: ${cut} hair triangles under the ${P.hat?.asset ?? 'cap'} taken away`);
      }
      materials.hair = { kind: 'hair', map: tex(pr.mat.diffuseTexture, 1024, { alpha: true }), normalMap: pr.mat.normalmapTexture ? tex(pr.mat.normalmapTexture, 1024) : null, tint: P.hairTint };
      addPart('hair', mesh, pw, true, 'hair');
    } else {
      // garments: which garment each vertex belongs to (a suit is a jacket, a shirt and jeans in one mesh), by the colour
      // its uv island has in the asset's own texture
      const diffuse = decodePng(readFileSync(join(pr.dir, pr.mat.diffuseTexture)));
      const kinds = Object.keys(pr.looks);
      const garment = classifyGarments(pr, mesh, diffuse, kinds, rig.bones[rig.roles.pelvis].head[1] + 0.1);
      const mname = pr.name;
      // (a garment, not boots or a hat: its seams, hems and the regions that fold at the joints, and a thin rim of
      // cloth inside each open edge so a cuff or a collar has its thickness)
      const isGarment = pr.role === 'clothes' && !/shoe/.test(pr.name);
      const cloth = isGarment ? clothAttributes(mesh, rig, pw, garment, kinds) : null;
      materials[mname] = {
        kind: 'cloth', looks: kinds.map(k => ({ garment: k, ...pr.looks[k] })),
        map: tex(pr.mat.diffuseTexture, 1024, { quality: 88 }),
        // (not the hat's: the fedora's normal map has inverted patches that show as dark blotches on the crown)
        normalMap: pr.mat.normalmapTexture && pr.role !== 'hat' ? tex(pr.mat.normalmapTexture, 2048, { quality: 90 }) : null,
        aoMap: pr.mat.aomapTexture ? tex(pr.mat.aomapTexture, 512) : null,
        // (how worn and dusty, and its pockets, buttons and loops: the cast's)
        wear: pr.cfg?.wear ?? 0, dust: pr.cfg?.dust ?? 0, knees: pr.cfg?.knees ?? 0, details: pr.cfg?.details ?? null,
      };
      // (the weights smoothed where they jump from one bone to another across a single edge (the armpit, where a sleeve
      // meets the body, and the crotch): else that edge stretches into a fin as the arm or the leg moves)
      // (then, wherever they still change faster than about 0.5 over 10 cm (round the armholes, the shoulders, the crotch),
      // blended over 5.5 cm along the cloth: a sharp change between two near vertices stretches the edge between them into a
      // sliver as the arm lifts)
      // (and the crotch's middle hung from the pelvis, not from both thighs: kneeling or sitting with the legs apart, the
      // cloth between them is a bridge the pelvis carries, not a seam each leg pulls its own way)
      const pws = isGarment ? crotchHang(cloth?.mesh ?? mesh, smoothWeightGradients(cloth?.mesh ?? mesh, smoothSeamWeights(cloth?.mesh ?? mesh, pw)), fitted, boneNames) : pw;
      // (the seams the garments really have: designed lines for the trousers and shirts the cast lists, the uv islands'
      // borders for the others, each stitched on one side only)
      const designed = cloth && pr.cfg?.stitch ? garmentSeams(cloth, kinds, pr.cfg.stitch, pr.looks) : null;
      if (designed) materials[mname].seamStyle = 'designed';
      // (seated: the trousers' front drawn in and the hems over them out at the hip's crease, by the hip's bend)
      const creaseData = cloth && pr.cfg?.seated ? hipCrease(cloth.mesh, cloth.garment, kinds, rig, pr.cfg.seated) : null;
      const k = addPart(mname, cloth?.mesh ?? mesh, pws, true, mname, { garments: kinds, garmentData: cloth?.garment ?? garment, zDepth: pr.px.zDepth, seamData: designed?.field ?? cloth?.seam, wrinkleData: cloth?.wrinkle, details: cloth?.details, creaseData });
      if (cloth) parts[k].clothStats = cloth.stats;
      // (the seams' and the open edges' distances drawn into a texture over the garment's uv layout, read at the pixel: its
      // triangles are centimetres across, a seam's groove, ridge and stitching millimetres wide; pixels of 1.5 mm or less)
      if (designed) {
        const sm = garmentSeamMap(P.id, mname, cloth, kinds, pr.cfg.stitch, pr.looks, designed.lines, parts[k].uvScale);
        materials[mname].seamMap = sm.entry;
        for (const [under, over] of Object.entries(pr.cfg.covered ?? {})) {
          const index = hideCovered(cloth, kinds, under, over, sm); if (!index) continue;
          const e = entries.find(([path]) => path === `parts.${k}.index`); e[1] = index; parts[k].triangles = index.length / 3;
        }
      }
    }
  }
  if (wear) {
    // the hat or cap, all on the head; the ponytail's tie with the cap (its own part)
    const W = wear.extraTie ? joinMeshes(wear, wear.extraTie) : wear, n = W.positions.length / 3, hb = rig.index.get('head');
    const weights = { index: new Uint16Array(n * 4).map((_, i) => (i % 4 === 0 ? hb : 0)), weight: new Float32Array(n * 4).map((_, i) => (i % 4 === 0 ? 1 : 0)) };
    const name = P.hat.build, parts_ = W.parts;
    const mesh = { positions: W.positions, uvs: W.uvs, index: W.index, source: Int32Array.from({ length: n }, (_, i) => i) };
    addPart(name, mesh, weights, false, name, { normals: W.normals, garments: parts_, garmentData: W.part, seamData: W.seam, stainData: W.stain });
    materials[name] = { kind: 'cloth', looks: parts_.map(k => ({ garment: k, ...(P.hat.looks?.[k] ?? { look: 'twill' }) })), map: null, normalMap: null, aoMap: null, seamStyle: 'designed', stain: P.hat.stain ?? 0, shadowOffset: P.hat.build === 'hat' ? 0.02 : 0.008, shadowLift: P.hat.build === 'hat' ? 0.22 : 0.1,
      details: (W.details ?? []).map(D => ({ ...D, at: D.at.map(r5), normal: D.normal.map(r5), garment: D.part, thread: P.hat.looks?.crown?.thread ?? [0.3, 0.3, 0.25] })) };
  }
  // 5. the pack
  const header = {
    id: P.id, what: 'a camper: parts (position f32x3 m, normal f32x3, uv f32x2 top-left origin, skinIndex u8x4, skinWeight u8x4 (sum 255), index u32, garment u8 where a part has several), skeleton, materials',
    licence: "MakeHuman's CC0 assets (base mesh, targets, skeleton, weights, system proxies and skins), fitted and recoloured",
    skeleton: { bones: fitted.bones.map(b => ({ name: b.name, parent: b.parent, head: b.head.map(r5), tail: b.tail.map(r5), normal: b.normal.map(r5) })) },
    height: r5(Math.max(...Array.from({ length: NV }, (_, i) => shaped[i * 3 + 1]))), parts, materials,
    // the headwear and the ponytail as capsules, for keeping hands and arms off them (the motion's self-collision): each
    // on its bone, its ends in the rest space (as every position here); a ponytail (rule 'to-bone') from its tie, carried
    // by the head, to its far end `end`, carried by `endBone` (where it rests on the upper back), as the page draws it
    collision: [
      ...(wear?.proxies ?? []).map(c => ({ name: c.name, bone: 'head', a: c.a.map(r5), b: c.b.map(r5), r: r5(c.r) })),
      ...(materials.tail?.hang ? [{ name: 'ponytail', bone: 'head', a: materials.tail.hang.tie, hang: materials.tail.hang.length, r: 0.03, rule: 'to-bone', end: materials.tail.hang.end, endBone: 'spine01' }] : []),
    ],
  };
  return { header, entries, rig };
}
const r5 = v => Math.round(v * 1e5) / 1e5;

// skin weights smoothed over a garment where they jump between neighbours: the vertices with a neighbour whose weights
// differ by more than `jump` (sum of the differences) and two rings round them, averaged with their neighbours a few
// times (the mesh's vertices welded by position, so a uv seam does not split them)
function smoothSeamWeights(mesh, W, { iters = 6, jump = 0.6, rings = 2 } = {}) {
  const nSrc = W.weight.length / 4, srcPos = new Map();
  for (let v = 0; v < mesh.positions.length / 3; v++) { const s = mesh.source[v]; if (!srcPos.has(s)) srcPos.set(s, [mesh.positions[v * 3], mesh.positions[v * 3 + 1], mesh.positions[v * 3 + 2]]); }
  const weld = new Map(), canon = new Int32Array(nSrc).fill(-1);
  for (const [s, p] of srcPos) { const k = p.map(x => Math.round(x * 1e4)).join(','); if (!weld.has(k)) weld.set(k, s); canon[s] = weld.get(k); }
  const maps = new Map();
  for (const s of new Set(canon)) {
    if (s < 0) continue;
    const m = new Map(); let tot = 0;
    for (let k = 0; k < 4; k++) { const w = W.weight[s * 4 + k]; if (w > 0) { m.set(W.index[s * 4 + k], (m.get(W.index[s * 4 + k]) ?? 0) + w); tot += w; } }
    for (const [b, w] of m) m.set(b, w / (tot || 1)); maps.set(s, m);
  }
  const nb = new Map(); const link = (a, b) => { if (a === b || a < 0 || b < 0) return; if (!nb.has(a)) nb.set(a, new Set()); nb.get(a).add(b); };
  for (let i = 0; i < mesh.index.length; i += 3) for (let e = 0; e < 3; e++) { const a = canon[mesh.source[mesh.index[i + e]]], b = canon[mesh.source[mesh.index[i + (e + 1) % 3]]]; link(a, b); link(b, a); }
  const l1 = (a, b) => { let d = 0; const ks = new Set([...a.keys(), ...b.keys()]); for (const k of ks) d += Math.abs((a.get(k) ?? 0) - (b.get(k) ?? 0)); return d; };
  let mark = new Set();
  for (const [v, ns] of nb) for (const u of ns) if (l1(maps.get(v), maps.get(u)) > jump) { mark.add(v); break; }
  for (let r = 0; r < rings; r++) { const add = []; for (const v of mark) for (const u of nb.get(v) ?? []) add.push(u); for (const u of add) mark.add(u); }
  for (let it = 0; it < iters; it++) {
    const next = new Map();
    for (const v of mark) {
      const ns = [...(nb.get(v) ?? [])]; if (!ns.length) continue;
      const m = new Map(); for (const [b, w] of maps.get(v)) m.set(b, w * 0.5);
      for (const u of ns) for (const [b, w] of maps.get(u)) m.set(b, (m.get(b) ?? 0) + w * 0.5 / ns.length);
      next.set(v, m);
    }
    for (const [v, m] of next) maps.set(v, m);
  }
  // back to four influences a vertex, the strongest
  const out = { index: Uint16Array.from(W.index), weight: Float32Array.from(W.weight) };
  for (let s = 0; s < nSrc; s++) {
    const c = canon[s]; if (c < 0 || !mark.has(c)) continue;
    const top = [...maps.get(c)].sort((a, b) => b[1] - a[1]).slice(0, 4), tot = top.reduce((x, y) => x + y[1], 0) || 1;
    for (let k = 0; k < 4; k++) { out.index[s * 4 + k] = top[k]?.[0] ?? 0; out.weight[s * 4 + k] = (top[k]?.[1] ?? 0) / tot; }
  }
  console.log(`    weights smoothed at ${mark.size} vertices where they jumped between bones`);
  return out;
}

// skin weights blended along the surface where they change too fast for their distance: a vertex with an edge whose
// weights differ (sum of the differences) by more than `grad` per metre (and `min` at least) takes the Gaussian-weighted
// mean (sigma radius / 2) of every vertex within `radius` of it along the mesh's edges (Dijkstra over the welded mesh;
// along the cloth, never across a gap between a sleeve and the body). One pass, from the weights as they were.
function smoothWeightGradients(mesh, W, { grad = 5, min = 0.08, radius = 0.055 } = {}) {
  const nSrc = W.weight.length / 4, pos = new Map();
  for (let v = 0; v < mesh.positions.length / 3; v++) { const s = mesh.source[v]; if (!pos.has(s)) pos.set(s, [mesh.positions[v * 3], mesh.positions[v * 3 + 1], mesh.positions[v * 3 + 2]]); }
  const weld = new Map(), canon = new Int32Array(nSrc).fill(-1);
  for (const [s, p] of pos) { const k = p.map(x => Math.round(x * 1e4)).join(','); if (!weld.has(k)) weld.set(k, s); canon[s] = weld.get(k); }
  const maps = new Map();
  for (const s of new Set(canon)) {
    if (s < 0) continue;
    const m = new Map(); let tot = 0;
    for (let k = 0; k < 4; k++) { const w = W.weight[s * 4 + k]; if (w > 0) { m.set(W.index[s * 4 + k], (m.get(W.index[s * 4 + k]) ?? 0) + w); tot += w; } }
    for (const [b, w] of m) m.set(b, w / (tot || 1)); maps.set(s, m);
  }
  const nb = new Map(), link = (a, b) => { if (a === b || a < 0 || b < 0) return; if (!nb.has(a)) nb.set(a, new Map()); const p = pos.get(a), q = pos.get(b); nb.get(a).set(b, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])); };
  for (let i = 0; i < mesh.index.length; i += 3) for (let e = 0; e < 3; e++) { const a = canon[mesh.source[mesh.index[i + e]]], b = canon[mesh.source[mesh.index[i + (e + 1) % 3]]]; link(a, b); link(b, a); }
  const l1 = (a, b) => { let d = 0; for (const k of new Set([...a.keys(), ...b.keys()])) d += Math.abs((a.get(k) ?? 0) - (b.get(k) ?? 0)); return d; };
  const mark = [];
  for (const [v, ns] of nb) for (const [u, L] of ns) { const d = l1(maps.get(v), maps.get(u)); if (d > min && d / Math.max(L, 1e-4) > grad) { mark.push(v); break; } }
  const sig2 = 2 * (radius / 2) ** 2, next = new Map();
  for (const v of mark) {
    // (the vertices within the radius along the mesh, nearest first)
    const dist = new Map([[v, 0]]), open = [[0, v]], acc = new Map(); let wsum = 0;
    while (open.length) {
      let bi = 0; for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i;
      const [d, u] = open.splice(bi, 1)[0]; if (d > dist.get(u)) continue;
      const g = Math.exp(-d * d / sig2); wsum += g; for (const [b, w] of maps.get(u)) acc.set(b, (acc.get(b) ?? 0) + w * g);
      for (const [x, L] of nb.get(u) ?? []) { const nd = d + L; if (nd <= radius && nd < (dist.get(x) ?? Infinity)) { dist.set(x, nd); open.push([nd, x]); } }
    }
    for (const [b, w] of acc) acc.set(b, w / wsum); next.set(v, acc);
  }
  const out = { index: Uint16Array.from(W.index), weight: Float32Array.from(W.weight) };
  for (let s = 0; s < nSrc; s++) {
    const m = next.get(canon[s]); if (!m) continue;
    const top = [...m].sort((a, b) => b[1] - a[1]).slice(0, 4), tot = top.reduce((x, y) => x + y[1], 0) || 1;
    for (let k = 0; k < 4; k++) { out.index[s * 4 + k] = top[k]?.[0] ?? 0; out.weight[s * 4 + k] = (top[k]?.[1] ?? 0) / tot; }
  }
  console.log(`    weights blended along the cloth at ${next.size} vertices where they changed too fast`);
  return out;
}

// a garment's crotch hung from the pelvis: within `rx` of the body's midline and `ry` above the trouser's crotch (the
// lowest point of its midline between the hips), the weights mixed toward the lowest spine bone by up to `k` (falling
// off to none at the zone's edges)
function crotchHang(mesh, W, fitted, boneNames, { rx = 0.065, ry = 0.08, k = 0.6 } = {}) {
  const B = n => fitted.bones.find(b => b.name === n), hl = B('upperleg01.L'), hr = B('upperleg01.R'), sp = boneNames.indexOf('spine05');
  if (!hl || !hr || sp < 0) return W;
  const cx = (hl.head[0] + hr.head[0]) / 2, hipY = (hl.head[1] + hr.head[1]) / 2;
  let crotchY = Infinity;
  for (let v = 0; v < mesh.positions.length / 3; v++) { const x = mesh.positions[v * 3], y = mesh.positions[v * 3 + 1]; if (Math.abs(x - cx) < 0.008 && y < hipY && y > hipY - 0.3) crotchY = Math.min(crotchY, y); }
  if (!Number.isFinite(crotchY)) return W;
  const out = { index: Uint16Array.from(W.index), weight: Float32Array.from(W.weight) }, done = new Set(); let n = 0;
  for (let v = 0; v < mesh.positions.length / 3; v++) {
    const s = mesh.source[v]; if (done.has(s)) continue; done.add(s);
    const x = mesh.positions[v * 3], y = mesh.positions[v * 3 + 1], ax = Math.abs(x - cx) / rx, ay = (y - crotchY) / ry;
    if (ax >= 1 || ay >= 1 || ay < -0.25) continue;
    const m = k * (1 - ax) ** 2 * (1 - Math.max(0, ay)), map = new Map();
    for (let j = 0; j < 4; j++) { const w = W.weight[s * 4 + j]; if (w > 0) map.set(W.index[s * 4 + j], (map.get(W.index[s * 4 + j]) ?? 0) + w * (1 - m)); }
    map.set(sp, (map.get(sp) ?? 0) + m);
    const top = [...map].sort((a, b) => b[1] - a[1]).slice(0, 4), tot = top.reduce((a, b) => a + b[1], 0) || 1;
    for (let j = 0; j < 4; j++) { out.index[s * 4 + j] = top[j]?.[0] ?? 0; out.weight[s * 4 + j] = (top[j]?.[1] ?? 0) / tot; }
    n++;
  }
  console.log(`    the crotch hung from the pelvis at ${n} vertices (its lowest point ${crotchY.toFixed(3)} m)`);
  return out;
}

// the hip's crease seated: how far each vertex of a suit moves along its normal (m, out +, in -) with the hip on its side
// bent (the page scales it by that hip's bend, 0 standing, 1 from about 80 degrees: seated, squatting, kneeling). The
// garments are skinned apart, each from the body, and as the thigh comes up the front of the trousers below the hip turns
// up through the hems lying over it (a shirt's, a jacket's) and, leaning forward, into the belly's: the trousers' front
// (`under`) drawn in by `dip`, full from `hi` below the hip joint up and none from `lo` below it; every garment over it out
// by `lift`, full up to `up0` above the hip joint, none past `up1`; only where the cloth faces forward and within a hand's
// width outside the hips.
function hipCrease(mesh, garment, kinds, rig, { under = 'jeans', dip = 0.02, lift = 0.015, lo = 0.3, hi = 0.16, up0 = 0.1, up1 = 0.3 } = {}) {
  const P = mesh.positions, n = P.length / 3, N = MH.vertexNormals(P, mesh.index, mesh.source), out = new Float32Array(n);
  const hip = rig.bones[rig.index.get('upperleg01.L')].head, hipY = hip[1], hipX = Math.abs(hip[0]), gu = kinds.indexOf(under);
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  let moved = 0;
  for (let v = 0; v < n; v++) {
    const y = P[v * 3 + 1], w = ss(0.1, 0.4, N[v * 3 + 2]) * (1 - ss(hipX + 0.06, hipX + 0.12, Math.abs(P[v * 3])));
    out[v] = garment[v] === gu ? -dip * w * ss(hipY - lo, hipY - hi, y) : lift * w * (1 - ss(hipY + up0, hipY + up1, y));
    if (out[v]) moved++;
  }
  console.log(`    the hip's crease seated: ${under} in by up to ${dip * 1000} mm, the hems over it out by up to ${lift * 1000} mm (${moved} vertices)`);
  return out;
}

// ---- a garment's seams, hems and folding regions (per render vertex), and a rim strip inside its open edges
// seam: [distance to the nearest seam (m, a uv island's edge that meets another island's), how far along that seam (m),
//        distance to the nearest open edge (a hem, a cuff, a collar, the front's opening)]; on the rim strip the third is -1
// wrinkle: [region (1 elbow L, 2 elbow R, 3 knee L, 4 knee R, 5 hip L, 6 hip R, 7 shoulder L, 8 shoulder R, 9 waist; 0
//        none), weight 0..1, along the limb from the joint (m), side (+1 on the side that folds, -1 the side that stretches)]
const WRINKLE_REGIONS = [
  // name, the joint, the axis measured along (from, to), the side that folds in the rest pose, reach (m), the bones
  ['elbowL', 'lowerarm01.L', 'upperarm01.L', 'lowerarm01.L', [0, 0, 1], 0.11, ['upperarm02.L', 'lowerarm01.L', 'lowerarm02.L', 'upperarm01.L']],
  ['elbowR', 'lowerarm01.R', 'upperarm01.R', 'lowerarm01.R', [0, 0, 1], 0.11, ['upperarm02.R', 'lowerarm01.R', 'lowerarm02.R', 'upperarm01.R']],
  ['kneeL', 'lowerleg01.L', 'upperleg01.L', 'lowerleg01.L', [0, 0, -1], 0.13, ['upperleg02.L', 'lowerleg01.L', 'lowerleg02.L']],
  ['kneeR', 'lowerleg01.R', 'upperleg01.R', 'lowerleg01.R', [0, 0, -1], 0.13, ['upperleg02.R', 'lowerleg01.R', 'lowerleg02.R']],
  ['hipL', 'upperleg01.L', 'upperleg01.L', 'lowerleg01.L', [0, 0, 1], 0.15, ['upperleg01.L', 'pelvis.L', 'root', 'upperleg02.L']],
  ['hipR', 'upperleg01.R', 'upperleg01.R', 'lowerleg01.R', [0, 0, 1], 0.15, ['upperleg01.R', 'pelvis.R', 'root', 'upperleg02.R']],
  ['shoulderL', 'upperarm01.L', 'upperarm01.L', 'lowerarm01.L', [0, -1, 0], 0.1, ['upperarm01.L', 'shoulder01.L', 'clavicle.L']],
  ['shoulderR', 'upperarm01.R', 'upperarm01.R', 'lowerarm01.R', [0, -1, 0], 0.1, ['upperarm01.R', 'shoulder01.R', 'clavicle.R']],
  ['waist', 'spine04', 'spine05', 'spine03', [0, 0, 1], 0.12, ['spine05', 'spine04', 'spine03', 'root']],
];
function clothAttributes(mesh0, rig, weights, garment0, kinds) {
  const P = mesh0.positions, I = mesh0.index, n = P.length / 3;
  const key = i => `${Math.round(P[i * 3] * 1e5)},${Math.round(P[i * 3 + 1] * 1e5)},${Math.round(P[i * 3 + 2] * 1e5)}`;
  // boundary edges (used by one triangle), each with the triangle's third corner (for which side is the cloth)
  const edges = new Map();
  for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = I[t + e], b = I[t + (e + 1) % 3], c = I[t + (e + 2) % 3], k = a < b ? `${a}_${b}` : `${b}_${a}`;
    const r = edges.get(k); if (r) r.n++; else edges.set(k, { a, b, c, n: 1 });
  }
  const bnd = [...edges.values()].filter(e => e.n === 1);
  const pk = new Map(); for (const e of bnd) { const k = [key(e.a), key(e.b)].sort().join('|'); pk.set(k, (pk.get(k) ?? 0) + 1); }
  const seams = [], opens = [];
  for (const e of bnd) (pk.get([key(e.a), key(e.b)].sort().join('|')) > 1 ? seams : opens).push(e);
  // (each uv island, and the islands each seam joins: a vertex near a seam is on the + side if its island is the lower
  // numbered of the two, so a seam's stitching can lie on one side of it only)
  const par = Int32Array.from({ length: n }, (_, i) => i), find = x => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  for (let t = 0; t < I.length; t += 3) { const a = find(I[t]); par[find(I[t + 1])] = a; par[find(I[t + 2])] = a; }
  const pairKey = e => [key(e.a), key(e.b)].sort().join('|'), islandsAt = new Map();
  for (const e of seams) { const k = pairKey(e), s0 = islandsAt.get(k) ?? new Set(); s0.add(find(e.a)); islandsAt.set(k, s0); }
  // a seam's length along it: its edges chained by position
  const arcOf = new Map();
  { const adj = new Map(); for (const e of seams) for (const v of [e.a, e.b]) { const k = key(v); if (!adj.has(k)) adj.set(k, []); adj.get(k).push(e); }
    const seen = new Set();
    for (const e0 of seams) {
      if (seen.has(e0)) continue;
      let acc = 0, cur = e0, from = e0.a;
      const walk = [];
      while (cur && !seen.has(cur)) { seen.add(cur); const to = cur.a === from ? cur.b : cur.a; walk.push([cur, from, acc]); acc += dist3(P, from, to); const nx = (adj.get(key(to)) ?? []).find(x => !seen.has(x)); if (!nx) break; from = nx.a !== undefined && key(nx.a) === key(to) ? nx.a : nx.b; cur = nx; }
      for (const [e, f, a0] of walk) arcOf.set(e, { from: f, a0 });
    }
  }
  // distances from each vertex to the nearest seam and open edge (a grid of the edges, 4 cm cells)
  const cell = 0.04, grid = new Map(), gk = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  const put = (e, kind) => { const m = [0, 1, 2].map(a => (P[e.a * 3 + a] + P[e.b * 3 + a]) / 2); const k = gk(...m); if (!grid.has(k)) grid.set(k, []); grid.get(k).push([e, kind]); };
  seams.forEach(e => put(e, 0)); opens.forEach(e => put(e, 1));
  const seam = new Float32Array(n * 3);
  for (let v = 0; v < n; v++) {
    const p = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]], c0 = [0, 1, 2].map(a => Math.floor(p[a] / cell));
    let ds = 0.05, arc = 0, dh = 0.05, sideOf = null;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) for (const [e, kind] of grid.get(`${c0[0] + i},${c0[1] + j},${c0[2] + k}`) ?? []) {
      const q = segPoint(P, e.a, e.b, p);
      if (kind === 0 && q.d < ds) { ds = q.d; const A = arcOf.get(e); arc = A ? A.a0 + (A.from === e.a ? q.u : 1 - q.u) * dist3(P, e.a, e.b) : 0; sideOf = e; }
      if (kind === 1 && q.d < dh) dh = q.d;
    }
    const isl = sideOf ? islandsAt.get(pairKey(sideOf)) : null, sgn = isl && find(v) !== Math.min(...isl) ? -1 : 1;
    seam[v * 3] = ds * sgn; seam[v * 3 + 1] = arc; seam[v * 3 + 2] = dh;
  }
  // the folding regions, from the rest pose's joints and each vertex's strongest bone
  const B = rig.bones, bi = nm => rig.index.get(nm) ?? -1, W = { index: weights.index, weight: weights.weight };
  const N = MH.vertexNormals(P, I, mesh0.source), wr = new Float32Array(n * 4);
  const regs = WRINKLE_REGIONS.map(([name, j, from, to, side, reach, bones]) => {
    const J = B[bi(j)]?.head, A0 = B[bi(from)]?.head, A1 = B[bi(to)]?.head; if (!J || !A0 || !A1) return null;
    const axis = norm3([A1[0] - A0[0], A1[1] - A0[1], A1[2] - A0[2]]);
    return { name, J, axis, side, reach, bones: new Set(bones.map(bi)) };
  });
  for (let v = 0; v < n; v++) {
    const s = mesh0.source[v]; let top = -1, tw = 0;
    for (let k = 0; k < 4; k++) { const w = W.weight[s * 4 + k]; if (w > tw) { tw = w; top = W.index[s * 4 + k]; } }
    let best = null;
    regs.forEach((r, ri) => {
      if (!r || !r.bones.has(top)) return;
      const d = [P[v * 3] - r.J[0], P[v * 3 + 1] - r.J[1], P[v * 3 + 2] - r.J[2]], along = d[0] * r.axis[0] + d[1] * r.axis[1] + d[2] * r.axis[2];
      const w = 1 - Math.min(1, Math.abs(along) / r.reach); if (w <= 0 || (best && best.w >= w)) return;
      const nv = [N[v * 3], N[v * 3 + 1], N[v * 3 + 2]], sd = nv[0] * r.side[0] + nv[1] * r.side[1] + nv[2] * r.side[2];
      best = { ri, w: w * w * (3 - 2 * w), along, sd };
    });
    if (best) { wr[v * 4] = best.ri + 1; wr[v * 4 + 1] = best.w; wr[v * 4 + 2] = best.along; wr[v * 4 + 3] = best.sd; }
  }
  // the rim: inside each open edge, a strip turned in 2 mm (a hem's or a cuff's thickness)
  const rimP = [], rimUV = [], rimSrc = [], rimIdx = [], rimSeam = [], rimWr = [], rimG = [];
  const base0 = n, dupe = new Map(), th = 0.0022;
  const dupOf = v => {
    if (dupe.has(v)) return dupe.get(v);
    const k = base0 + rimP.length / 3; dupe.set(v, k);
    rimP.push(P[v * 3] - N[v * 3] * th, P[v * 3 + 1] - N[v * 3 + 1] * th, P[v * 3 + 2] - N[v * 3 + 2] * th);
    rimUV.push(mesh0.uvs[v * 2], mesh0.uvs[v * 2 + 1]); rimSrc.push(mesh0.source[v]);
    rimSeam.push(seam[v * 3], seam[v * 3 + 1], -1); rimWr.push(wr[v * 4], wr[v * 4 + 1], wr[v * 4 + 2], wr[v * 4 + 3]); rimG.push(garment0[v]);
    return k;
  };
  for (const e of opens) {
    const a2 = dupOf(e.a), b2 = dupOf(e.b);
    // (wound so the strip faces out of the cloth's edge, away from the triangle's third corner)
    const ea = [0, 1, 2].map(i => P[e.b * 3 + i] - P[e.a * 3 + i]), nA = [N[e.a * 3], N[e.a * 3 + 1], N[e.a * 3 + 2]], o = [0, 1, 2].map(i => P[e.a * 3 + i] - P[e.c * 3 + i]);
    const f = [nA[1] * ea[2] - nA[2] * ea[1], nA[2] * ea[0] - nA[0] * ea[2], nA[0] * ea[1] - nA[1] * ea[0]];
    if (f[0] * o[0] + f[1] * o[1] + f[2] * o[2] > 0) rimIdx.push(e.a, e.b, b2, e.a, b2, a2); else rimIdx.push(e.b, e.a, a2, e.b, a2, b2);
  }
  const m = rimP.length / 3;
  const mesh = {
    positions: Float32Array.from([...P, ...rimP]), uvs: Float32Array.from([...mesh0.uvs, ...rimUV]), index: Uint32Array.from([...I, ...rimIdx]), source: Int32Array.from([...mesh0.source, ...rimSrc]),
  };
  const seamAll = new Float32Array((n + m) * 3); seamAll.set(seam); seamAll.set(rimSeam, n * 3);
  const wrAll = new Float32Array((n + m) * 4); wrAll.set(wr); wrAll.set(rimWr, n * 4);
  const gAll = new Uint8Array(n + m); gAll.set(garment0); gAll.set(rimG, n);
  return { mesh, seam: seamAll, wrinkle: wrAll, garment: gAll, stats: { seamEdges: seams.length, openEdges: opens.length, rimVertices: m, regions: WRINKLE_REGIONS.map(r => r[0]) }, details: null };
}
// make a mesh's triangles wind consistently (spread from a seed across shared edges), then all face away from its centre
function orientOutward(mesh) {
  const I = mesh.index, P = mesh.positions, nT = I.length / 3, key = i => `${Math.round(P[i * 3] * 1e5)},${Math.round(P[i * 3 + 1] * 1e5)},${Math.round(P[i * 3 + 2] * 1e5)}`;
  const vk = Array.from({ length: P.length / 3 }, (_, i) => key(i)), edges = new Map();
  for (let t = 0; t < nT; t++) for (let e = 0; e < 3; e++) { const a = vk[I[t * 3 + e]], b = vk[I[t * 3 + (e + 1) % 3]], k = a < b ? a + '|' + b : b + '|' + a; if (!edges.has(k)) edges.set(k, []); edges.get(k).push(t); }
  const flip = new Int8Array(nT), seen = new Uint8Array(nT);
  const dirOf = (t, a, b) => { for (let e = 0; e < 3; e++) { const x = vk[I[t * 3 + e]], y = vk[I[t * 3 + (e + 1) % 3]]; if (x === a && y === b) return 1; if (x === b && y === a) return -1; } return 0; };
  for (let s0 = 0; s0 < nT; s0++) {
    if (seen[s0]) continue; seen[s0] = 1; const q = [s0];
    while (q.length) {
      const t = q.pop();
      for (let e = 0; e < 3; e++) {
        const a = vk[I[t * 3 + e]], b = vk[I[t * 3 + (e + 1) % 3]], k = a < b ? a + '|' + b : b + '|' + a, here = dirOf(t, a, b) * (flip[t] ? -1 : 1);
        for (const u of edges.get(k)) { if (u === t || seen[u]) continue; seen[u] = 1; flip[u] = dirOf(u, a, b) * 1 === here ? 1 : 0; q.push(u); }
      }
    }
  }
  for (let t = 0; t < nT; t++) if (flip[t]) { const x = I[t * 3 + 1]; I[t * 3 + 1] = I[t * 3 + 2]; I[t * 3 + 2] = x; }
  // (then all of it outward: most of its area facing away from its centre)
  let c = [0, 0, 0]; for (let i = 0; i < P.length; i += 3) for (let a = 0; a < 3; a++) c[a] += P[i + a] * 3 / P.length;
  let out = 0;
  for (let t = 0; t < nT; t++) {
    const A = I[t * 3] * 3, B = I[t * 3 + 1] * 3, C = I[t * 3 + 2] * 3;
    const e1 = [P[B] - P[A], P[B + 1] - P[A + 1], P[B + 2] - P[A + 2]], e2 = [P[C] - P[A], P[C + 1] - P[A + 1], P[C + 2] - P[A + 2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    out += n[0] * (P[A] - c[0]) + n[1] * (P[A + 1] - c[1]) + n[2] * (P[A + 2] - c[2]);
  }
  if (out < 0) for (let t = 0; t < nT; t++) { const x = I[t * 3 + 1]; I[t * 3 + 1] = I[t * 3 + 2]; I[t * 3 + 2] = x; }
}
function dist3(P, a, b) { return Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]); }
function norm3(a) { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
function segPoint(P, a, b, p) {
  const A = [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]], e = [P[b * 3] - A[0], P[b * 3 + 1] - A[1], P[b * 3 + 2] - A[2]], L = e[0] * e[0] + e[1] * e[1] + e[2] * e[2] || 1;
  const u = Math.max(0, Math.min(1, ((p[0] - A[0]) * e[0] + (p[1] - A[1]) * e[1] + (p[2] - A[2]) * e[2]) / L));
  return { u, d: Math.hypot(p[0] - A[0] - e[0] * u, p[1] - A[1] - e[1] * u, p[2] - A[2] - e[2] * u) };
}
// the irises' centres and radii in an eye texture (uv, top row first): the dark, red-brown discs of its two eyeballs
function irisCentres(img) {
  const W = img.width, H = img.height, ch = img.data.length / (W * H);
  const isIris = (x, y) => { const o = (y * W + x) * ch, r = img.data[o] / 255, g = img.data[o + 1] / 255, b = img.data[o + 2] / 255, l = 0.3 * r + 0.59 * g + 0.11 * b, sat = Math.max(r, g, b) - Math.min(r, g, b); return (l < 0.3 && sat > 0.12) || l < 0.05; };
  // (two passes: the coloured pixels of each half, then only those near the first centre)
  const pass = (keep) => { const acc = [{ x: 0, y: 0, n: 0 }, { x: 0, y: 0, n: 0 }];
    for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) { if (!isIris(x, y)) continue; const k = x / W > y / H ? 0 : 1; if (!keep(k, x / W, y / H)) continue; acc[k].x += x; acc[k].y += y; acc[k].n++; }
    return acc.map(c => ({ u: c.x / Math.max(1, c.n) / W, v: c.y / Math.max(1, c.n) / H, n: c.n })); };
  const c0 = pass(() => true);
  const c1 = pass((k, u, v) => Math.hypot(u - c0[k].u, v - c0[k].v) < 0.16);
  const c2 = pass((k, u, v) => Math.hypot(u - c1[k].u, v - c1[k].v) < 0.13);
  return c2.filter(c => c.n > 50).map(c => ({ c: [r5(c.u), r5(c.v)], r: r5(Math.sqrt(c.n * 4 / Math.PI) / W) }));
}


// rays against triangles (a uniform grid of them): cast(origin, dir, maxT) -> the nearest hit's distance or Infinity
function rayCaster(P, I, cell) {
  const grid = new Map(), key = (x, y, z) => `${x},${y},${z}`;
  for (let t = 0; t < I.length; t += 3) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let c = 0; c < 3; c++) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], P[I[t + c] * 3 + a]); hi[a] = Math.max(hi[a], P[I[t + c] * 3 + a]); }
    for (let x = Math.floor(lo[0] / cell); x <= Math.floor(hi[0] / cell); x++) for (let y = Math.floor(lo[1] / cell); y <= Math.floor(hi[1] / cell); y++) for (let z = Math.floor(lo[2] / cell); z <= Math.floor(hi[2] / cell); z++) { const k = key(x, y, z); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t); }
  }
  const hit = (o, d, t) => {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const e1 = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], e2 = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
    const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]], det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
    if (Math.abs(det) < 1e-12) return Infinity;
    const s = [o[0] - P[a], o[1] - P[a + 1], o[2] - P[a + 2]], u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) / det; if (u < 0 || u > 1) return Infinity;
    const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]], v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det; if (v < 0 || u + v > 1) return Infinity;
    const tt = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det; return tt > 0.002 ? tt : Infinity;
  };
  return (o, d, maxT) => {
    let best = Infinity; const seen = new Set();
    for (let s = 0; s <= maxT + cell * 0.5; s += cell * 0.5) {
      const k = key(Math.floor((o[0] + d[0] * s) / cell), Math.floor((o[1] + d[1] * s) / cell), Math.floor((o[2] + d[2] * s) / cell));
      for (const t of grid.get(k) ?? []) { if (seen.has(t)) continue; seen.add(t); const h = hit(o, d, t); if (h < best) best = h; }
    }
    return best <= maxT ? best : Infinity;
  };
}

// thinness 0..1 per vertex: 1 where the skin's other side is within 8 mm inward, 0 past 45 mm (a uniform grid of the
// triangles, a ray in along the inverted normal)
function thinness(mesh) {
  const P = mesh.positions, I = mesh.index, n = P.length / 3, N = MH.vertexNormals(P, I, mesh.source), out = new Uint8Array(n);
  const cell = 0.03, grid = new Map(), key = (x, y, z) => `${x},${y},${z}`;
  for (let t = 0; t < I.length; t += 3) {
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let c = 0; c < 3; c++) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], P[I[t + c] * 3 + a]); hi[a] = Math.max(hi[a], P[I[t + c] * 3 + a]); }
    for (let x = Math.floor(lo[0] / cell); x <= Math.floor(hi[0] / cell); x++) for (let y = Math.floor(lo[1] / cell); y <= Math.floor(hi[1] / cell); y++) for (let z = Math.floor(lo[2] / cell); z <= Math.floor(hi[2] / cell); z++) { const k = key(x, y, z); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t); }
  }
  const hit = (o, d, t) => {   // Moller-Trumbore, returns distance or Infinity
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const e1 = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], e2 = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
    const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]], det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
    if (Math.abs(det) < 1e-12) return Infinity;
    const s = [o[0] - P[a], o[1] - P[a + 1], o[2] - P[a + 2]], u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) / det; if (u < 0 || u > 1) return Infinity;
    const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]], v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det; if (v < 0 || u + v > 1) return Infinity;
    const tt = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det; return tt > 0.002 ? tt : Infinity;
  };
  for (let i = 0; i < n; i++) {
    const o = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], d = [-N[i * 3], -N[i * 3 + 1], -N[i * 3 + 2]];
    let best = Infinity; const seen = new Set();
    for (let s = 0; s <= 0.05; s += cell * 0.5) {
      const x = Math.floor((o[0] + d[0] * s) / cell), y = Math.floor((o[1] + d[1] * s) / cell), z = Math.floor((o[2] + d[2] * s) / cell);
      for (const t of grid.get(key(x, y, z)) ?? []) { if (seen.has(t)) continue; seen.add(t); const h = hit(o, d, t); if (h < best) best = h; }
    }
    out[i] = Math.round(255 * Math.max(0, Math.min(1, 1 - (best - 0.008) / 0.037)));
  }
  return out;
}

// each uv island's garment, by the mean colour of the asset's texture over it
function classifyGarments(pr, mesh, img, kinds, waist = Infinity) {
  const n = mesh.positions.length / 3, out = new Uint8Array(n);
  if (kinds.length === 1) return out;
  // islands: vertices joined by triangles (render vertices are split at uv seams, so islands are uv islands)
  const parent = Int32Array.from({ length: n }, (_, i) => i), find = x => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  for (let i = 0; i < mesh.index.length; i += 3) { const a = find(mesh.index[i]), b = find(mesh.index[i + 1]), c = find(mesh.index[i + 2]); parent[b] = a; parent[find(c)] = a; }
  const sums = new Map();
  for (let v = 0; v < n; v++) {
    const u = mesh.uvs[v * 2], w = mesh.uvs[v * 2 + 1];
    const x = Math.min(img.width - 1, Math.max(0, Math.round(u * (img.width - 1)))), y = Math.min(img.height - 1, Math.max(0, Math.round((1 - w) * (img.height - 1))));
    const o = (y * img.width + x) * 4, r = img.data[o] / 255, g = img.data[o + 1] / 255, b = img.data[o + 2] / 255;
    const k = find(v), s = sums.get(k) ?? { blue: 0, red: 0, dark: 0, olive: 0, n: 0, y: 0 };
    if (b > r + 0.06 && b >= g) s.blue++; else if (r > g + 0.12) s.red++; else if (Math.max(r, g, b) < 0.16) s.dark++; else s.olive++;
    s.n++; s.y += mesh.positions[v * 3 + 1]; sums.set(k, s);
  }
  const labelOf = s => {
    const has = k => kinds.includes(k);
    // (well below the waist it is the trousers, whatever its colour: a faded seat is grey, not blue; blue below the
    // waist is the jeans; blue above it, the undershirt in an open collar's V: the shirt's own cloth)
    if (has('jeans') && s.y / s.n < waist - 0.2) return 'jeans';
    if (s.blue > s.n * 0.4 && has('jeans') && s.y / s.n < waist) return 'jeans';
    if (s.blue > s.n * 0.4 && has('shirt')) return 'shirt';
    if ((s.red + s.dark) > s.n * 0.45 && has('shirt')) return 'shirt';
    if (has('jacket')) return 'jacket';
    if (has('shirt')) return 'shirt';
    return kinds[0];
  };
  for (let v = 0; v < n; v++) out[v] = kinds.indexOf(labelOf(sums.get(find(v))));
  return out;
}

// two meshes of parts as one: b's triangles as its own last part ('tie')
function joinMeshes(a, b) {
  const na = a.positions.length / 3, nb = b.positions.length / 3, n = na + nb;
  const cat = (x, y, T) => { const o = new T(x.length + y.length); o.set(x); o.set(y, x.length); return o; };
  return {
    positions: cat(a.positions, b.positions, Float32Array), normals: cat(a.normals, b.normals, Float32Array), uvs: cat(a.uvs, new Float32Array(nb * 2), Float32Array),
    index: cat(a.index, b.index.map(i => i + na), Uint32Array), part: cat(a.part, new Uint8Array(nb).fill(a.parts.length), Uint8Array),
    seam: cat(a.seam, Float32Array.from({ length: nb * 4 }, (_, i) => [0.05, 0, 0.05, 0][i % 4]), Float32Array), stain: cat(a.stain, new Float32Array(nb).fill(1), Float32Array),
    parts: [...a.parts, 'tie'], details: a.details, vertices: n,
  };
}

for (const P of CAST) {
  const { header, entries } = buildPerson(P);
  const w = writePack(OUT, P.id, header, entries);
  console.log(`${P.id}: ${header.parts.map(p => `${p.name} ${p.vertices}`).join(', ')}; ${(w.bytes / 1e6).toFixed(2)} MB; height ${header.height} m`);
}
console.log(`characters built in ${((performance.now() - t0) / 1000).toFixed(1)} s`);

function cross3(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function normalize3(a) { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
