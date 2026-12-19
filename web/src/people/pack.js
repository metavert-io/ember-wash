// Read a pack written by tools/people/pack.mjs: loadPack('data/people/camperA') -> { header, get(path) -> typed array }
const TYPES = { f32: Float32Array, u8: Uint8Array, i8: Int8Array, u16: Uint16Array, i16: Int16Array, i32: Int32Array, u32: Uint32Array };
export async function loadPack(base) {
  const [header, bin] = await Promise.all([fetch(base + '.json').then(r => r.json()), fetch(base + '.bin').then(r => r.arrayBuffer())]);
  const get = path => {
    let o = header; for (const k of path.split('.')) o = o?.[k];
    if (!o) throw new Error(`pack ${base}: no ${path}`);
    return new TYPES[o.type](bin, o.offset, o.count);
  };
  return { header, get };
}
