// Read a pack written by tools/packwrite.mjs: a JSON header whose entries { offset, count, type } point into one binary
// file. loadPack('data/desert/ring') -> { header, get(path) -> typed array }
const TYPES = { f32: Float32Array, u8: Uint8Array, i8: Int8Array, u16: Uint16Array, i32: Int32Array, u32: Uint32Array };
export async function loadPack(base) {
  const [header, bin] = await Promise.all([fetch(base + '.json').then(r => r.json()), fetch(base + '.bin').then(r => r.arrayBuffer())]);
  const get = path => {
    let o = header; for (const k of path.split('.')) o = o?.[k];
    if (!o) throw new Error(`pack ${base}: no ${path}`);
    if (o.type === 'f16q') { const q = new Uint16Array(bin, o.offset, o.count), a = new Float32Array(o.count), s = (o.max - o.min) / 65535; for (let i = 0; i < o.count; i++) a[i] = o.min + q[i] * s; return a; }
    return new TYPES[o.type](bin, o.offset, o.count);
  };
  return { header, get };
}
