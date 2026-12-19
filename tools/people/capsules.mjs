// A camper's body as capsules (daedala/character/collide), fitted to its own clothed shape: the skin's, the suit's and
// the boots' vertices about each segment (a core a little inside the surface), and what is worn on the head and the hair.
// The motion bake keeps the body out of itself with these, and the clip check measures against the same ones.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fk, restPose } from 'daedala/character/rig';
import { bodyCapsules } from 'daedala/character/collide';
import { qrot, qconj, sub } from 'daedala/character/math';

const DATA = join(new URL('../../', import.meta.url).pathname, 'web/public/data');

// the capsules of a camper's body fitted to its parts (skin, garments, boots) in the rest pose
// (`dir`: where the character pack is, by default the page's data; an older pack to check an older bake against)
export function fitCapsules(id, rig, dir = join(DATA, 'people')) {
  const H = JSON.parse(readFileSync(join(dir, `${id}.json`), 'utf8')), bin = readFileSync(join(dir, `${id}.bin`));
  const T = { f32: Float32Array, u8: Uint8Array, u16: Uint16Array, u32: Uint32Array };
  const get = (o) => new T[o.type](bin.buffer.slice(bin.byteOffset + o.offset, bin.byteOffset + o.offset + o.count * T[o.type].BYTES_PER_ELEMENT));
  const P = [], SI = [], SW = [];
  for (const p of H.parts) {
    if (!(p.name === 'body' || /suit|shoes|jeans|shirt|jacket/.test(p.name))) continue;
    P.push(...get(p.position)); SI.push(...get(p.skinIndex)); SW.push(...Array.from(get(p.skinWeight), v => v / 255));
  }
  // (the limbs also by their sections, where an arm meets a leg: a hand resting on a thigh lies on the thigh's own front,
  // which is well out from its bone, not on a round capsule about the bone)
  return bodyCapsules(rig, { fit: { positions: P, skinIndex: SI, skinWeight: SW }, percentile: 0.42, scaleR: 0.9, extra: wornProxies(H, get, rig), sections: true });
}
// what is worn on the head and the hair, as capsules on the head bone (daedala/character/collide's `extra`): the pack's own
// `collision` list when the look writes one (from the geometry it builds), else measured from the pack's hat, cap and
// hair vertices in the head's rest frame: a brim as a ring of eight capsules through the furthest vertex in each eighth
// round the head (a cap's bill is the front of it), the crown as one capsule, a ponytail (hair well below and behind the
// head's base) as a capsule hanging from its top
export function wornProxies(H, get, rig) {
  const head = rig.roles.head, W = fk(rig, restPose(rig)), q = qconj(W.rot[head]), o = W.pos[head];
  const local = p => qrot(q, sub(p, o));
  // (the look's own list: its ends in the mesh's rest space, turned into their bone's frame here; a ponytail's
  // 'down-back-<k>' rule: from its tie along normalize(-k f.x, -1, -k f.z), f the face's forward (the rest body's +z
  // turned with the head), as the page hangs it)
  // ('to-bone': the far end carried by another bone, `end` in the rest space, `endBone` its bone: a ponytail laid from its
  // tie on the head to where it settles on the upper back, as the page lays it)
  const boneIndex = b => (typeof b === 'number' ? b : rig.bones.findIndex(x => x.name === b));
  const inFrame = bi => { const qb = qconj(W.rot[bi]), ob = W.pos[bi]; return p => qrot(qb, sub(p, ob)).map(x => +x.toFixed(5)); };
  if (Array.isArray(H.collision)) return H.collision.map(c => {
    const bi = boneIndex(c.bone), L = inFrame(bi), group = c.hang != null || c.rule ? 'hair' : 'worn';
    if (c.rule === 'to-bone') {
      const be = boneIndex(c.endBone); if (bi < 0 || be < 0 || !c.end) throw new Error(`collision ${c.name}: a 'to-bone' entry needs bone, endBone and end`);
      return { name: c.name, bone: bi, a: L(c.a), b: { bone: be, at: inFrame(be)(c.end) }, r: c.r, group };
    }
    const back = /^down-back-/.test(c.rule ?? '') ? +c.rule.slice(10) : 0;
    return c.hang != null ? { name: c.name, bone: bi, a: L(c.a), hang: c.hang, back, fwd: qrot(qconj(W.rot[bi]), [0, 0, 1]), r: c.r, group } : { name: c.name, bone: bi, a: L(c.a), b: L(c.b), r: c.r };
  });
  const out = [];
  H.parts.forEach((part, k) => {
    const isHat = /hat|cap|fedora|beanie/.test(part.name), isHair = part.name === 'hair' || /ponytail/.test(part.name);
    if (!isHat && !isHair) return;
    const pos = get(H.parts[k].position), V = [];
    for (let i = 0; i < pos.length; i += 3) V.push(local([pos[i], pos[i + 1], pos[i + 2]]));
    if (!V.length) return;
    const pct = (a, f) => { const b = a.slice().sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(f * b.length))]; };
    if (isHat) {
      const cx = V.reduce((s_, v) => s_ + v[0], 0) / V.length, cz = V.reduce((s_, v) => s_ + v[2], 0) / V.length;
      const yB = pct(V.map(v => v[1]), 0.08), yT = pct(V.map(v => v[1]), 0.98);
      // (the brim: the furthest vertex in each eighth, near the brim's height)
      const ring = [];
      for (let k8 = 0; k8 < 8; k8++) {
        let best = null;
        for (const v of V) { const a = Math.atan2(v[2] - cz, v[0] - cx), sec = Math.floor(((a + Math.PI) / (2 * Math.PI)) * 8) % 8; if (sec !== k8 || v[1] > yB + 0.04) continue; const r = Math.hypot(v[0] - cx, v[2] - cz); if (!best || r > best.r) best = { r, v }; }
        if (best) ring.push(best.v);
      }
      for (let i = 0; i < ring.length; i++) out.push({ name: `${part.name}Brim${i}`, bone: head, a: ring[i].map(x => +x.toFixed(4)), b: ring[(i + 1) % ring.length].map(x => +x.toFixed(4)), r: 0.012 });
      const up = V.filter(v => v[1] > yB + 0.03), rc = up.length ? pct(up.map(v => Math.hypot(v[0] - cx, v[2] - cz)), 0.5) : 0.08;
      out.push({ name: `${part.name}Crown`, bone: head, a: [+cx.toFixed(4), +(yB + rc * 0.6).toFixed(4), +cz.toFixed(4)], b: [+cx.toFixed(4), +Math.max(yB + rc * 0.6, yT - rc).toFixed(4), +cz.toFixed(4)], r: +rc.toFixed(4) });
    } else {
      // (a ponytail: hair more than 6 cm below the head's base and behind it)
      const T = V.filter(v => v[1] < -0.06 && v[2] < -0.04); if (T.length < 20) return;
      const top = T.reduce((m, v) => (v[1] > m[1] ? v : m), T[0]), bottom = pct(T.map(v => v[1]), 0.03);
      const cx = T.reduce((s_, v) => s_ + v[0], 0) / T.length, cz = T.reduce((s_, v) => s_ + v[2], 0) / T.length;
      const r = pct(T.map(v => Math.hypot(v[0] - cx, v[2] - cz)), 0.6);
      out.push({ name: 'ponytail', bone: head, a: [+cx.toFixed(4), +top[1].toFixed(4), +cz.toFixed(4)], hang: +Math.max(0.05, top[1] - bottom - r).toFixed(4), r: +Math.max(0.015, r).toFixed(4), group: 'hair' });
    }
  });
  return out;
}
