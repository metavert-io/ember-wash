// The tinder bundle: a loose nest of dry grass and shredded bark, the size the campers made it, burning as the bake says.
// Every fibre has its own moment: as the share of the bundle alight (the bake's, per segment along it) passes the fibre's
// own threshold, the front runs along it as a thin bright edge, then it is black and curled; as the bundle's mass goes,
// the black fibres go to grey ash, a few threads glowing on in it, and the nest slumps into a little grey heap. The flame
// over it is the flame volume's (the fire module gives it a broad, bright source there).
//   createTinder(data, wood, blackbody, gain) -> { mesh, update(t, segs) } | null
import * as THREE from 'three/webgpu';
import { float, vec3, attribute, uniform, mix, smoothstep, clamp, textureLoad, ivec2, int, positionLocal, mx_noise_float, time, floor, min, max, select } from 'three/tsl';
import { MAXSEG } from './wood.js';

// the nest's fibres, in the bundle's frame (its long axis local Y, length L, radius R): grass blades wrapped round it like
// a bird's nest, a few wider, darker bark shreds, and a denser inner wad so it does not read as a wire cage
function nestGeometry(L, R, seed = 99) {
  let s = seed; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const P = [], A = [], B = [], I = [];
  // a ribbon along a path: pts [[x, y, z]], half-widths, the side direction at each point
  const ribbon = (pts, side, wd, kind, tone, own, centre) => {
    const base = P.length / 3, n = pts.length;
    for (let k = 0; k < n; k++) {
      const [x, y, z] = pts[k], [sx, sy, sz] = side[k], w = wd[k], u = k / (n - 1);
      for (const e of [-1, 1]) {
        P.push(x + sx * w * e, y + sy * w * e, z + sz * w * e);
        A.push((y + L / 2) / L, u, own, e * 0.5 + 0.5);                // along the bundle, along the fibre, its threshold, edge
        B.push(kind, tone, centre[0], centre[2]);                        // kind (0 grass, 1 bark, 2 wad), tone, its middle (x, z)
      }
    }
    for (let k = 0; k < n - 1; k++) { const a = base + k * 2; I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  };
  const fibre = (kind, count, wMin, wMax, lenMin, lenMax, radMin, radMax, SEG) => {
    for (let f = 0; f < count; f++) {
      // a strand that winds round the axis as it runs along it, wandering in and out a little, with a kink or two
      const y0 = (r() - 0.5) * L * 0.85, len = L * (lenMin + (lenMax - lenMin) * r()), a0 = r() * 6.283;
      const rad = R * (radMin + (radMax - radMin) * Math.sqrt(r())), wind = (r() - 0.5) * 3.2, tilt = (r() - 0.5) * 0.9;
      const width = wMin + (wMax - wMin) * r(), tone = r(), own = r(), kinkAt = r(), kink = (r() - 0.5) * 0.8;
      const pts = [], side = [], wd = [];
      for (let k = 0; k <= SEG; k++) {
        const u = k / SEG, a = a0 + wind * (u - 0.5) + (u > kinkAt ? kink : 0);
        const yy = Math.max(-L / 2, Math.min(L / 2, y0 + (u - 0.5) * len * Math.cos(tilt)));
        // (the nest is rounder than a cylinder: thinner toward its ends)
        const taper = Math.sqrt(Math.max(0.05, 1 - (yy / (L * 0.56)) ** 2));
        const rr = rad * taper * (1 + 0.12 * Math.sin(u * 9 + f)) + (u - 0.5) * len * Math.sin(tilt) * 0.25;
        pts.push([Math.cos(a) * rr, yy, Math.sin(a) * rr]);
        // (the ribbon lies flat to the nest: its width runs round it)
        side.push([-Math.sin(a), 0.25 * Math.sin(u * 5 + f), Math.cos(a)]);
        wd.push(width * (kind === 1 ? 0.6 + 0.4 * Math.sin(u * Math.PI) + 0.15 * (r() - 0.5) : Math.sin(Math.min(1, u * 1.15) * Math.PI) * 0.8 + 0.2));
      }
      const m = pts[SEG >> 1];
      ribbon(pts, side, wd, kind, tone, own, m);
    }
  };
  fibre(2, 70, 0.004, 0.007, 0.5, 0.9, 0.0, 0.55, 6);         // the wad inside
  fibre(0, 620, 0.0007, 0.0013, 0.45, 1.0, 0.35, 1.0, 9);     // dry grass
  fibre(1, 46, 0.0025, 0.0055, 0.25, 0.55, 0.5, 1.0, 6);      // bark shreds
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('tA', new THREE.Float32BufferAttribute(A, 4)); g.setAttribute('tB', new THREE.Float32BufferAttribute(B, 4));
  g.setIndex(I); g.computeVertexNormals();
  return g;
}

// The same nest unburnt, for the bundle before it is in the fire (in its pile, in a camper's hand): its fibres in their dry
// colours, nothing alight. `length` and `diameter` as the fuel list gives them; its frame the wood's (long axis local Y).
//   tinderNest({ length, diameter }) -> THREE.Mesh
export function tinderNest({ length = 0.16, diameter = 0.092 } = {}) {
  const g = nestGeometry(length, diameter / 2);
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, side: THREE.DoubleSide });
  const tB = attribute('tB', 'vec4'), kind = tB.x;
  const grass = mix(vec3(0.60, 0.52, 0.34), vec3(0.47, 0.39, 0.24), tB.y);
  const bark = mix(vec3(0.33, 0.21, 0.13), vec3(0.24, 0.15, 0.10), tB.y);
  m.colorNode = select(kind.lessThan(0.5), grass, select(kind.lessThan(1.5), bark, grass.mul(0.6)));
  m.roughnessNode = float(0.97);
  const mesh = new THREE.Mesh(g, m); mesh.castShadow = true; mesh.receiveShadow = true;
  return mesh;
}

export function createTinder(data, wood, blackbody, gain) {
  const p = data.pieces.find(x => x.shape === 'bundle');
  if (!p) return null;
  const L = p.y1 - p.y0, R = p.diameter / 2;
  const g = nestGeometry(L, R);
  const U = { row: uniform(0), n: uniform(p.segs.length) };
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, side: THREE.DoubleSide });
  const tA = attribute('tA', 'vec4'), tB = attribute('tB', 'vec4');
  const at = (k, x) => textureLoad(wood.state, ivec2(int(k).add(x), int(U.row)));
  const f = clamp(tA.x.mul(U.n).sub(0.5), 0, U.n.sub(1)), k0 = floor(f), k1 = min(k0.add(1), U.n.sub(1)), fq = f.sub(k0);
  const sA = mix(at(k0, 0), at(k1, 0), fq);
  const alightShare = sA.y, mass = sA.z, own = tA.z, u = tA.y, kind = tB.x;
  // the front: this fibre catches when the share alight reaches its threshold, the flame running along it from one end
  const thr = own.mul(0.85).add(u.mul(0.1)).add(select(kind.greaterThan(1.5), float(0.05), float(0)));
  const burnt = smoothstep(thr, thr.add(0.03), alightShare);
  const front = burnt.mul(float(1).sub(smoothstep(thr.add(0.03), thr.add(0.16), alightShare)));
  // ash: grey once the bundle's mass falls under the fibre's own share (fine grass first, the bark shreds and the wad last)
  const ashAt = mix(own.mul(0.35).add(0.25), own.mul(0.2).add(0.08), smoothstep(0.5, 1.5, kind));
  const ashy = smoothstep(ashAt, ashAt.sub(0.12), mass).mul(burnt);
  // burnt fibres curl and shrivel toward their middles; the ash falls in on itself
  const mid = vec3(tB.z, positionLocal.y, tB.w);
  const shrink = burnt.mul(0.22).add(ashy.mul(0.18));
  const curl = vec3(mx_noise_float(positionLocal.mul(180.0)), mx_noise_float(positionLocal.mul(180.0).add(7.0)), mx_noise_float(positionLocal.mul(180.0).add(13.0))).mul(burnt.mul(0.0035));
  m.positionNode = mix(positionLocal, mid, shrink).add(curl);
  // colours: straw and pale tan grass, red-brown bark, a darker wad; scorched brown, black char, grey-white ash
  const grass = mix(vec3(0.60, 0.52, 0.34), vec3(0.47, 0.39, 0.24), tB.y);
  const bark = mix(vec3(0.33, 0.21, 0.13), vec3(0.24, 0.15, 0.10), tB.y);
  const dry = select(kind.lessThan(0.5), grass, select(kind.lessThan(1.5), bark, grass.mul(0.6)));
  const scorch = smoothstep(thr.sub(0.12), thr, alightShare).mul(float(1).sub(burnt));
  const ash = mix(vec3(0.36, 0.34, 0.31), vec3(0.55, 0.53, 0.5), tB.y);   // (grass ash: light grey, a little warm)
  const charC = vec3(0.025, 0.022, 0.02);
  m.colorNode = mix(mix(mix(dry, dry.mul(vec3(0.5, 0.36, 0.22)), scorch), charC, burnt), ash, ashy);
  // glow: the front, hot and bright; then a few threads in the ash still glowing, crawling along them, fading as it goes
  const crawl = mx_noise_float(vec3(u.mul(9.0).sub(time.mul(0.7)), own.mul(50.0), 0)).mul(0.5).add(0.5);
  const embers = smoothstep(0.75, 0.95, crawl).mul(smoothstep(0.35, 0.15, own)).mul(burnt).mul(smoothstep(0.004, 0.04, mass));
  const Tfront = float(1250.0).add(sA.x.sub(1100.0).max(0).mul(0.6)).add(mx_noise_float(vec3(own.mul(40.0), time.mul(3.0), 0)).mul(60.0));
  const Temb = sA.x.mul(0.86);
  m.emissiveNode = blackbody.emit(Tfront, 0.9).mul(front).add(blackbody.emit(Temb, 0.9).mul(embers).mul(float(1).sub(front))).mul(gain);
  m.roughnessNode = float(0.97);
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true;
  // (the nest slumps as its mass goes: squashed toward the ground about its bottom, by a parent turned only upright)
  const holder = new THREE.Group(); holder.add(mesh); holder.visible = false;
  const pos = new THREE.Vector3(), quat = new THREE.Quaternion();
  U.row.value = wood.state.image.height - 1;   // (its own row of the state texture: the last, past the pieces')
  return {
    mesh: holder, piece: p,
    update(t, segs) {
      const on = data.alive(p, t), CH = data.CH, ch = data.ch;
      let left = 0; for (const s2 of p.segs) left = Math.max(left, segs[s2 * CH + ch.mass]);
      holder.visible = on && left > 0.004; if (!holder.visible) return;
      data.poseAt(p, t, pos, quat);
      const bottom = pos.y - R * 0.95, sag = 0.3 + 0.7 * Math.min(1, Math.max(0, (left - 0.01) / 0.35));
      holder.position.set(pos.x, bottom, pos.z); holder.scale.set(1 + (1 - sag) * 0.25, sag, 1 + (1 - sag) * 0.25);
      mesh.position.set(0, pos.y - bottom, 0); mesh.quaternion.copy(quat);
      const rows = wood.data, o = U.row.value * wood.width * 4;
      for (let k = 0; k < Math.min(p.segs.length, MAXSEG); k++) { const b = p.segs[k] * CH, A2 = o + k * 4; rows[A2] = segs[b + ch.Ts]; rows[A2 + 1] = segs[b + ch.char]; rows[A2 + 2] = segs[b + ch.mass]; rows[A2 + 3] = segs[b + ch.r]; }
    },
  };
}
