// The land's loose rock (data/desert/rocks, from bake-rocks.mjs): granite boulders and tors on the knolls, stones on the
// bench and cobbles in the wash, each a stone op's stone instanced at its size, turned and tilted and set into the ground.
// Those within 18 m of the camp cast shadows; the rest do not. Granite as the ring's: feldspar, quartz and biotite in grains, crusted
// with varnish and lichen in blotches, its sharp edges worn pale.
//   const rocks = await createRocks(ctx) -> { group }
import * as THREE from 'three/webgpu';
import { Fn, vec3, float, mix, smoothstep, positionWorld, mx_noise_float, mx_fractal_noise_float, attribute } from 'three/tsl';
import { loadPack } from '../shared/pack.js';

export function graniteColor() {
  return Fn(() => {
    const p = positionWorld, g1 = mx_noise_float(p.mul(240)).mul(0.5).add(0.5), g2 = mx_noise_float(p.mul(210).add(3.1)).mul(0.5).add(0.5);
    const blot = mx_fractal_noise_float(p.mul(1.7), 4, 2, 0.5).mul(0.5).add(0.5), lichen = smoothstep(0.62, 0.75, mx_fractal_noise_float(p.mul(4.3).add(9), 3, 2, 0.5).mul(0.5).add(0.5));
    let c = mix(vec3(0.42, 0.35, 0.3), vec3(0.55, 0.47, 0.41), blot);
    c = mix(c, vec3(0.66, 0.63, 0.58), smoothstep(0.66, 0.72, g1).mul(0.6));
    c = mix(c, vec3(0.08, 0.07, 0.06), smoothstep(0.7, 0.76, g2).mul(0.45));
    // (desert varnish darkens the old faces; lichen in pale green-grey and orange patches)
    c = mix(c, vec3(0.2, 0.15, 0.12), smoothstep(0.55, 0.8, blot).mul(0.35));
    c = mix(c, mix(vec3(0.45, 0.48, 0.38), vec3(0.62, 0.38, 0.16), smoothstep(0.4, 0.6, g1)), lichen.mul(0.35));
    const edge = attribute('edge', 'float');
    return mix(c, c.mul(1.25), smoothstep(0.6, 0.95, edge));
  })();
}

export async function createRocks(ctx) {
  const pack = await loadPack('data/desert/rocks').catch(e => { console.warn('rocks not baked (npm run bake -- rocks)', e); return null; });
  const group = new THREE.Group(); group.name = 'rocks';
  if (!pack) return { group };
  const H = pack.header, P = pack.get('position'), NE = pack.get('normalEdge'), I = pack.get('index'), PL = pack.get('placements');
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.88 });
  mat.colorNode = graniteColor();
  // per variant, two instanced meshes: within 18 m of the camp (casting shadows, the sun's and the fire's) and beyond
  const byVar = H.variants.map(() => [[], []]);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
  for (let k = 0; k < H.count; k++) {
    const [v, x, z, size, yaw, tilt, bury] = PL.slice(k * 7, k * 7 + 7);
    // (the stone's middle at its point; its lowest point `low` below; set into the ground by `bury` of its height)
    const low = Math.abs(H.variants[v].low) * size, ground = ctx.heightAt?.(x, z) ?? 0;
    e.set(tilt, yaw, tilt * 0.6); q.setFromEuler(e); s.setScalar(size);
    p.set(x, ground + low * (1 - 2 * bury), z);
    m4.compose(p, q, s);
    byVar[v][Math.hypot(x, z) < 18 ? 0 : 1].push(m4.clone());
  }
  H.variants.forEach((rv, v) => {
    // (near the camp the whole stone, casting shadows; further off its lighter far set)
    byVar[v].forEach((list, far) => {
      if (!list.length) return;
      const r = far && rv.far ? rv.far : rv, geo = new THREE.BufferGeometry(), [v0, vn] = r.vertex, [i0, ic] = r.index;
      const pos = new Float32Array(P.buffer, P.byteOffset + v0 * 12, vn * 3), nrm = new Float32Array(vn * 3), edg = new Float32Array(vn);
      for (let i = 0; i < vn; i++) { for (let c = 0; c < 3; c++) nrm[i * 3 + c] = NE[(v0 + i) * 4 + c] / 127; edg[i] = NE[(v0 + i) * 4 + 3] / 127; }
      geo.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(pos), 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
      geo.setAttribute('edge', new THREE.BufferAttribute(edg, 1));
      geo.setIndex(new THREE.BufferAttribute(Uint32Array.from(I.subarray(i0, i0 + ic)), 1));
      geo.computeBoundingSphere();
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((m, k) => im.setMatrixAt(k, m));
      im.castShadow = !far; im.receiveShadow = true; im.computeBoundingSphere(); im.name = `rocks-${v}-${far ? 'far' : 'near'}`;
      group.add(im);
    });
  });
  return { group };
}
