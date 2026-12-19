// Build the dog (npm run bake -- dog): Daedala's character/dog makes its skeleton and its body (the trunk, legs and tail
// grown from shapes on the bones; the head finer, its mouth cut between the lips; paws with toes, pads and nails; cupped
// ears; eyes with a cornea; lids that close; a tongue; teeth), its coat's colours and its fur's grooming per vertex, and
// where hair grows. Writes web/public/data/dog/dog.json + .bin: the skeleton and the pieces, quantized:
//   position f32 x3, normal i8 x3 (x127), skinIndex u8 x4, skinWeight u8 x4 (sum 255), tag u8, color u8 x3 (sRGB of the
//   linear colour), groomDir i8 x3 (x127), groomLength u8 (half millimetres), lift u8 (hundredths of a radian), density u8
//   (fiftieths), breath u8 (/255), ao u8 (/255: light kept out, the ears' bowls), thin u8 (/255: how
//   thin the tissue is, the light coming through: the tongue's edges, the ears' leather), index u16 or u32, hair u8 per triangle (1: hair grows there), eyeLocal i8 x3 (eyes).
// The fur's strands are sampled from these in the page (character/dog's dogFur), so they are not stored; the whiskers'
// places are, in the header.
import { dogSkeleton, dogBody } from 'daedala/character/dog';
import { writePack } from '../people/pack.mjs';
import { PROPORTIONS, HAIR, coat } from '../../web/src/dog/coat.js';

const ROOT = new URL('../../', import.meta.url).pathname, OUT = ROOT + 'web/public/data/dog';
const t0 = performance.now();
// this dog: a German-shepherd-type mix, its own proportions and coat (web/src/dog/coat.js)
const skel = dogSkeleton(PROPORTIONS);
const body = dogBody(skel, { coat, hair: HAIR });
const toSrgb = c => { const v = Math.max(0, Math.min(1, c)); return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055)); };
const q8 = (a, s = 127) => Int8Array.from(a, x => Math.max(-127, Math.min(127, Math.round(x * s))));
const u8 = (a, s) => Uint8Array.from(a, x => Math.max(0, Math.min(255, Math.round(x * s))));
const entries = [], parts = [];
body.pieces.forEach((p, k) => {
  const n = p.count, si = new Uint8Array(n * 4), sw = new Uint8Array(n * 4), gd = new Float32Array(n * 3), gl = new Float32Array(n);
  for (let v = 0; v < n; v++) {
    // the four weights in 255ths, summing to 255 exactly
    let acc = 0;
    for (let j = 0; j < 4; j++) { si[v * 4 + j] = p.skinIndex[v * 4 + j]; const w = j < 3 ? Math.round(p.skinWeight[v * 4 + j] * 255) : 255 - acc; sw[v * 4 + j] = Math.max(0, w); acc += sw[v * 4 + j]; }
    for (let j = 0; j < 3; j++) gd[v * 3 + j] = p.groom[v * 4 + j];
    gl[v] = p.groom[v * 4 + 3];
  }
  const P = `parts.${k}`;
  entries.push([`${P}.position`, p.positions], [`${P}.normal`, q8(p.normals)], [`${P}.skinIndex`, si], [`${P}.skinWeight`, sw], [`${P}.tag`, Uint8Array.from(p.tag)],
    [`${P}.color`, Uint8Array.from(p.color, toSrgb)], [`${P}.groomDir`, q8(gd)], [`${P}.groomLength`, u8(gl, 2000)], [`${P}.lift`, u8(p.lift, 100)], [`${P}.density`, u8(p.density, 50)],
    [`${P}.breath`, u8(p.breath, 255)], [`${P}.ao`, u8(p.ao ?? new Float32Array(n).fill(1), 255)], [`${P}.thin`, u8(p.thin ?? new Float32Array(n), 255)], [`${P}.index`, n < 65536 ? Uint16Array.from(p.indices) : p.indices], [`${P}.hair`, p.hair]);
  if (p.eyeLocal) entries.push([`${P}.eyeLocal`, q8(p.eyeLocal)]);
  parts.push({ name: p.name, vertices: n, triangles: p.indices.length / 3 });
});
const header = {
  id: 'dog', what: 'the dog: its skeleton and its body pieces (see tools/dog/bake.mjs for the arrays and their scales)',
  skeleton: { bones: skel.bones }, proportions: skel.proportions, parts,
  // the whiskers (placed by hand on the muzzle, over the eyes, under the chin): position, the skin's normal, the way they
  // point, length, lift, on the jaw or not
  whiskers: body.whiskers.map(w => ({ p: w.p.map(v => +v.toFixed(5)), n: w.n.map(v => +v.toFixed(4)), d: w.d.map(v => +v.toFixed(4)), len: +w.len.toFixed(4), lift: w.lift, chin: !!w.chin })),
};
const w = writePack(OUT, 'dog', header, entries);
console.log(`dog: ${parts.length} pieces, ${parts.reduce((a, p) => a + p.vertices, 0)} vertices, ${parts.reduce((a, p) => a + p.triangles, 0)} triangles; ${(w.bytes / 1e6).toFixed(2)} MB in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
