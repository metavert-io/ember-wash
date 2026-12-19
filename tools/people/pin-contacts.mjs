// Where the baked motion's contact check (people/contact.json) found a foot or a shin in a piece still on a pile, pin the
// timeline's answer to it in scenes/people/apart-pinned.json, read by scenes/people/apart.ts: a squat or a kneel that
// went into it is moved back from it by the depth and PIN_SPARE more; a way walked through it goes round the piece. Run
// after a bake of both campers, then bake the timeline (tools/people/bake-actions.mjs) and the motion again.
//   node --import ./tools/register.mjs tools/people/pin-contacts.mjs [contact.json] [--dry]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('../../', import.meta.url).pathname, DATA = join(ROOT, 'web/public/data');
const args = process.argv.slice(2), dry = args.includes('--dry'), file = args.find(a => !a.startsWith('--')) ?? join(DATA, 'people/contact.json');
const PIN = join(ROOT, 'scenes/people/apart-pinned.json');
// (how much further back than the depth a squat goes, and the most it moves in one pass)
const PIN_SPARE = 0.03, PIN_STEP = 0.12;
const C = JSON.parse(readFileSync(file, 'utf8')), ACT = JSON.parse(readFileSync(join(DATA, 'actions.json'), 'utf8'));
const pin = existsSync(PIN) ? JSON.parse(readFileSync(PIN, 'utf8')) : { stances: {}, walks: {} };
pin.stances ??= {}; pin.walks ??= {};
const out = [], deepest = new Map();
pin.offsets ??= {};
const camp = JSON.parse(readFileSync(join(DATA, 'camp.json'), 'utf8')), pieceAt = id => [...camp.woodpile.pieces, ...camp.kindling.pieces].find(p => p.id === id) ?? (id === 'tinder' ? camp.kindling.tinder : null);
for (const [who, P] of Object.entries(C.piles ?? {})) {
  const L = ACT.actions.filter(a => a.actor === who).sort((a, b) => a.t0 - b.t0);
  for (const s of P.stretches ?? []) {
    const piece = s.pair.split('|')[1], t = s.from;
    // (the squat or kneel the stretch is in: from its start to the end of the getting up after it)
    let hit = null;
    for (let j = 0; j < L.length && !hit; j++) {
      if (!['crouch', 'kneel'].includes(L[j].kind)) continue;
      let k = j + 1; while (k < L.length && !['stand', 'walk'].includes(L[k].kind)) k++;
      const end = L[k]?.kind === 'stand' ? L[k].t1 : (L[k]?.t0 ?? L[j].t1);
      // (from the turn or the look before it, if one: the feet step into the squat then)
      let b = j; while (b > 0 && ['turn', 'look-at'].includes(L[b - 1].kind)) b--;
      if (t <= end + 0.05 && s.to >= L[b].t0 - 0.05) hit = L[j];
    }
    if (hit) {
      // (by the deepest of its stretches: one move back clears them all)
      const key = `${who}@${hit.t0}`; if ((deepest.get(key)?.depth ?? -1) < s.depth) deepest.set(key, { depth: s.depth, piece, at: hit.target.at });
      out.push(`${who} ${hit.kind} at ${hit.t0}: ${s.pair} ${(s.depth * 100).toFixed(1)} cm at ${t}`);
      continue;
    }
    // (else the walk it is in, or the nearest one before it)
    const w = L.find(a => a.kind === 'walk' && t >= a.t0 - 0.05 && t <= a.t1 + 0.05) ?? [...L].reverse().find(a => a.kind === 'walk' && a.t1 <= t + 0.05);
    if (w) {
      const key = `${who}@${+((w.t0 + w.t1) / 2).toFixed(2)}`, ids = new Set(pin.walks[key] ?? []); ids.add(piece); pin.walks[key] = [...ids];
      out.push(`${who} walk ${w.t0}-${w.t1}: round ${piece} (${s.pair} ${(s.depth * 100).toFixed(1)} cm at ${t})`);
    }
  }
}
// (moved straight away from the piece it went into, by the depth and PIN_SPARE more)
for (const [key, { depth, piece, at }] of deepest) {
  const p = pieceAt(piece), m = Math.min(PIN_STEP, depth + PIN_SPARE); if (!p) continue;
  const dx = at[0] - p.pos[0], dz = at[1] - p.pos[2], L = Math.hypot(dx, dz) || 1, o = pin.offsets[key] ?? [0, 0];
  pin.offsets[key] = [+(o[0] + dx / L * m).toFixed(3), +(o[1] + dz / L * m).toFixed(3)];
  out.push(`${key}: ${m.toFixed(3)} m more away from ${piece}`);
}
pin.what = 'where the baked motion found a foot or a shin in a piece on a pile: squats and kneels moved back along their facing (stances, m) or away from the piece (offsets, [dx, dz] m), keyed by actor@start; ways walked round pieces, keyed by actor@middle (tools/people/pin-contacts.mjs, read by scenes/people/apart.ts)';
if (!dry) writeFileSync(PIN, JSON.stringify(pin, null, 1) + '\n');
console.log(out.join('\n') || 'nothing to pin');
