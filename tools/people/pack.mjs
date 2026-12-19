// The campers' packs (Node): a JSON header and one binary file of typed arrays, each 4-byte aligned (the same layout as
// tools/packwrite.mjs, with 16-bit signed arrays too). web/src/people/pack.js reads them.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const TYPE = { Float32Array: 'f32', Uint8Array: 'u8', Int8Array: 'i8', Uint16Array: 'u16', Int16Array: 'i16', Int32Array: 'i32', Uint32Array: 'u32' };
export function writePack(dir, name, header, entries) {
  mkdirSync(dir, { recursive: true });
  const parts = []; let off = 0;
  for (const [path, a] of entries) {
    const pad = (4 - (off % 4)) % 4; if (pad) { parts.push(Buffer.alloc(pad)); off += pad; }
    const type = TYPE[a.constructor.name]; if (!type) throw new Error(`pack: ${path}: unsupported ${a.constructor.name}`);
    const keys = path.split('.'); let o = header; for (const k of keys.slice(0, -1)) o = (o[k] ??= {});
    o[keys[keys.length - 1]] = { offset: off, count: a.length, type };
    const buf = Buffer.from(a.buffer, a.byteOffset, a.byteLength); parts.push(buf); off += buf.byteLength;
  }
  const jf = join(dir, name + '.json'), bf = join(dir, name + '.bin');
  writeFileSync(bf, Buffer.concat(parts)); writeFileSync(jf, JSON.stringify(header));
  return { json: jf, bin: bf, bytes: off };
}
