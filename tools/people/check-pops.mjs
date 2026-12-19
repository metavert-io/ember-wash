// A camper's baked motion checked for pops as the page plays it (tools/people/pops.mjs; any anim-<id>.json + .bin, e.g. an
// older bake for comparison): every place where a hand, a held thing's end, the head, a shoulder or the pelvis changes its
// velocity faster than a person's part does, or steps far from its neighbouring steps, or where the pelvis or the head
// turns, or a forearm twists, so; with the worst frame there.
//   node --import ./tools/register.mjs tools/people/check-pops.mjs camperA [dir of the anim files] [t0] [t1] [--json]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRig, ROLES_MAKEHUMAN } from 'daedala/character/rig';
import { unpackClip, createSampler } from 'daedala/character/clip';
import { popsOf, lengthsOf } from './pops.mjs';
import { roastFork } from '../../web/src/people/roastfork.js';

const ROOT = new URL('../../', import.meta.url).pathname, DATA = join(ROOT, 'web/public/data');
const args = process.argv.slice(2), json = args.includes('--json'), pos = args.filter(x => x !== '--json');
const [id = 'camperA', dir = join(DATA, 'people'), a0, a1] = pos;
const T = { f32: Float32Array, u8: Uint8Array, u16: Uint16Array, u32: Uint32Array, i16: Int16Array };
const pack = base => { const H = JSON.parse(readFileSync(base + '.json', 'utf8')), bin = readFileSync(base + '.bin'); return { H, get: o => new T[o.type](bin.buffer.slice(bin.byteOffset + o.offset, bin.byteOffset + o.offset + o.count * T[o.type].BYTES_PER_ELEMENT)) }; };
const PACK = process.env.PEOPLE_PACK_DIR ?? join(DATA, 'people');
const C = pack(join(PACK, id)), rig = createRig(C.H.skeleton, { roles: ROLES_MAKEHUMAN });
const A = pack(join(dir, `anim-${id}`));
const pathOf = n => { let o = A.H; for (const k of n.split('.')) o = o?.[k]; return o; };
const clip = unpackClip(A.H.clip, n => A.get(pathOf(`clip.${n}`))), sm = createSampler(clip);
const t0 = a0 != null ? +a0 : clip.t0, t1 = a1 != null ? +a1 : clip.t0 + (clip.frames - 1) / clip.fps;
const ACT = JSON.parse(readFileSync(process.env.ACTIONS_IN ?? join(DATA, 'actions.json'), 'utf8')), camp = JSON.parse(readFileSync(join(DATA, 'camp.json'), 'utf8'));
const res = popsOf({ rig, sample: (t, q, r) => sm.sample(t, q, r), attachments: A.H.attachments, actions: ACT.actions.filter(a => a.actor === id), fuel: ACT.fuel, ignition: ACT.ignition?.t ?? 0, roasting: ACT.roasting, lengthOf: lengthsOf(camp, ACT), roastFork, t0, t1, list: true });
if (json) console.log(JSON.stringify(res));
else {
  const w = res.worst;
  console.log(`${id}: ${res.frames} frames at ${res.fps} fps, ${res.over} over in ${res.places} places; the worst ${w ? `${w.part} ${w.test} ${w.value} (${w.ceiling}) at ${w.t}` : 'none'}; by part ${Object.entries(res.byPart).map(([k, v]) => `${k} ${v.over}/${v.max}`).join(', ')}`);
  for (const p of res.list) console.log(`  ${p.t0.toFixed(2)}${p.t1 > p.t0 ? `-${p.t1.toFixed(2)}` : ''}  ${p.kinds.join('+')}  ${p.frames} fr  worst ${p.worst.part} ${p.worst.test} ${p.worst.value} (${p.worst.ceiling}) x${p.worst.ratio} at ${p.worst.t.toFixed(3)}  ${Object.entries(p.parts).map(([k, v]) => `${k} ${v}`).join(', ')}`);
}
