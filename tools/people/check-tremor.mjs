// A camper's baked motion checked for tremor as the page plays it (tools/people/tremor.mjs; any anim-<id>.json + .bin, e.g.
// an older bake for comparison): each part's back and forth in 3-15 Hz over each second at rest and in slow work, the
// seconds over TREMOR_MM, and each part's worst and median.
//   node --import ./tools/register.mjs tools/people/check-tremor.mjs camperA [dir of the anim files] [t0] [t1] [--json]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRig, ROLES_MAKEHUMAN } from 'daedala/character/rig';
import { unpackClip, createSampler } from 'daedala/character/clip';
import { lengthsOf } from './pops.mjs';
import { tremorOf } from './tremor.mjs';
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
const res = tremorOf({ rig, sample: (t, q, r) => sm.sample(t, q, r), attachments: A.H.attachments, actions: ACT.actions.filter(a => a.actor === id), roasting: ACT.roasting, lengthOf: lengthsOf(camp, ACT), roastFork, t0, t1 });
if (json) console.log(JSON.stringify(res));
else {
  console.log(`${id}: ${res.windows} one-second windows at rest or in slow work, ${res.over} over ${1} mm in 3-15 Hz; the worst ${JSON.stringify(res.worst)}`);
  for (const [k, v] of Object.entries(res.byPart).sort((a, b) => b[1].maxMm - a[1].maxMm)) console.log(`  ${k.padEnd(18)} max ${v.maxMm.toFixed(3)} mm at ${v.t} (${v.kind}, ${v.hz} Hz)  median ${v.medianMm.toFixed(3)} mm`);
  for (const [k, v] of Object.entries(res.byKind)) console.log(`  [${k}] max ${v.maxMm.toFixed(3)} mm ${v.part} at ${v.t}`);
}
