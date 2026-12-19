// The campsite's things that stay put: the fire ring's stones (baked with Daedala's stone op), the woodpile and the
// kindling heaps piece by piece (each piece hidden from its pile once a camper picks it up: actions.json's fuel[].from
// and tPick), and the props at rest. The wood is drawn with the fire layer's own wood mesh (web/src/fire/wood.js) when
// it is there, so a piece looks the same in the pile, in a camper's hands and in the fire.
//   const site = await createCampsite(ctx) -> { group, update(t), pieceMeshes: Map(id -> mesh) }
import * as THREE from 'three/webgpu';
import { Fn, Loop, If, attribute, vec2, vec3, vec4, float, mix, smoothstep, clamp, length, dot, floor, fract, sin, normalize, fwidth, positionWorld, normalWorld, transformNormalToView, mx_noise_float, mx_fractal_noise_float } from 'three/tsl';
import { loadPack } from '../shared/pack.js';
import { growStones } from '../shared/ring.js';

const woodModules = import.meta.glob('../fire/wood.js');
const tinderModules = import.meta.glob('../fire/tinder.js');

export async function createCampsite(ctx) {
  const { camp } = ctx;
  const group = new THREE.Group(); group.name = 'campsite';

  // ---- the ring's stones: granite, sooted on their inner faces
  const ring = await loadPack('data/desert/ring').catch(e => { console.warn('the ring stones are not baked (npm run bake -- camp)', e); return null; });
  if (ring) {
    const g = new THREE.BufferGeometry(), ne = ring.get('normalEdge'), n = ne.length / 4;
    const N = new Float32Array(n * 3), E = new Float32Array(n);
    for (let i = 0; i < n; i++) { N[i * 3] = ne[i * 4] / 127; N[i * 3 + 1] = ne[i * 4 + 1] / 127; N[i * 3 + 2] = ne[i * 4 + 2] / 127; E[i] = ne[i * 4 + 3] / 127; }
    // (the pack is the stones as drawn: each a fifth wider along the ring, about its own middle, so the ring reads closed,
    // stone against stone, and broken (bake.mjs); an older pack is widened here)
    const pos = new Float32Array(ring.get('position')), who = ring.get('stone');
    if (!ring.header.asDrawn) for (let i = 0; i < pos.length / 3; i++) {
      const st = camp.ring.stones[who[i]]; if (!st) continue;
      const cx = st.pos[0], cz = st.pos[2], r = Math.hypot(cx, cz) || 1, tx = -cz / r, tz = cx / r;
      const dx = pos[i * 3] - cx, dz = pos[i * 3 + 2] - cz, along = dx * tx + dz * tz;
      pos[i * 3] += tx * along * 0.2; pos[i * 3 + 2] += tz * along * 0.2;
    }
    // (grown about each stone's inner foot: a fist to a head across, shoulder to shoulder, standing well out of the sand;
    // nothing moves toward the fire: shared/ring.js)
    growStones(pos, N, who, camp.ring.stones, camp.groundAt);
    // (each vertex's height over the sand, and its stone, for the soot, the ash and the dust)
    const aboveA = new Float32Array(n), sidA = new Float32Array(n);
    for (let i = 0; i < n; i++) { aboveA[i] = pos[i * 3 + 1] - camp.groundAt(pos[i * 3], pos[i * 3 + 2]); sidA[i] = who[i]; }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    g.setAttribute('edge', new THREE.BufferAttribute(E, 1));
    g.setAttribute('above', new THREE.BufferAttribute(aboveA, 1));
    g.setAttribute('sid', new THREE.BufferAttribute(sidA, 1));
    // (on a break's face: fresh rock, its crystals unweathered)
    let fr = null; try { fr = ring.get('fresh'); } catch { fr = null; }
    g.setAttribute('fresh', new THREE.BufferAttribute(fr ? Float32Array.from(fr, v => v / 255) : new Float32Array(n), 1));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(ring.get('index')), 1));
    // granite fieldstone: broken along fractures into broad facets whose edges are worn round; its crystals a few
    // millimetres across (pink and cream feldspar, grey glassy quartz, black biotite that glints); desert varnish dark on
    // its exposed outer faces, a paler band just above the sand where it was long buried; blackened with soot on the faces
    // toward the fire, most at the top of the inner face
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.78 });
    const cells = Fn(([p]) => {
      // (the nearest and second-nearest cell of a 3-D lattice: their distances and the nearest's hash)
      const c = floor(p), best = vec4(9, 9, 0, 0).toVar();
      Loop({ start: -1, end: 2, name: 'k' }, ({ k }) => { Loop({ start: -1, end: 2, name: 'j' }, ({ j }) => { Loop({ start: -1, end: 2, name: 'i' }, ({ i }) => {
        const q = c.add(vec3(float(i), float(j), float(k))), h = fract(sin(vec3(dot(q, vec3(127.1, 311.7, 74.7)), dot(q, vec3(269.5, 183.3, 246.1)), dot(q, vec3(113.5, 271.9, 124.6)))).mul(43758.5453));
        const d = length(q.add(h.mul(0.8).add(0.1)).sub(p));
        If(d.lessThan(best.x), () => { best.assign(vec4(d, best.x, h.x, h.y)); }).ElseIf(d.lessThan(best.y), () => { best.y.assign(d); });
      }); }); });
      return best;
    });
    const p = positionWorld, N0 = normalWorld;
    const fac = cells(p.mul(22)), edge = smoothstep(0.0, 0.12, fac.y.sub(fac.x));
    // (each facet tilted its own way; flat across, rounding over at its edges: the mesh has its own breaks, so the facets
    // in the shading are only a faint unevenness over the weathered faces)
    const freshA = attribute('fresh', 'float');
    const tilt = vec3(fac.z.sub(0.5), fract(fac.z.mul(7.13)).sub(0.5), fac.w.sub(0.5)).mul(0.16).mul(edge).mul(float(1).sub(freshA));
    const xt = cells(p.mul(340)), crystal = xt.z, xedge = smoothstep(0.0, 0.08, xt.y.sub(xt.x));
    const pit = float(1).sub(xedge).mul(0.25);
    m.normalNode = transformNormalToView(normalize(N0.add(tilt).add(vec3(xt.z.sub(0.5), 0, xt.w.sub(0.5)).mul(0.12).mul(xedge))).mul(float(1).sub(pit.mul(0.1))));
    const r = length(p.xz), outward = dot(N0.xz, p.xz.normalize()), up = N0.y;
    const above = attribute('above', 'float'), sid = attribute('sid', 'float');
    const stoneH = fract(sin(sid.mul(78.233).add(1.7)).mul(43758.5453));
    // (a weathered fieldstone: the feldspar pink to buff, the quartz a smoky grey, the biotite a fine dark pepper, the contrast
    // between them low; darker than fresh granite, each stone its own tone; the crystals fade to their mean where they are
    // smaller than a pixel)
    const feld = mix(vec3(0.3, 0.27, 0.245), vec3(0.355, 0.325, 0.29), fract(crystal.mul(3.7))), quartz = vec3(0.27, 0.265, 0.255), bio = vec3(0.17, 0.155, 0.14);
    let col = mix(feld, quartz, smoothstep(0.55, 0.58, crystal));
    col = mix(col, bio, smoothstep(0.955, 0.965, crystal));
    col = col.mul(xedge.mul(0.1).add(0.9));
    const fpx = fwidth(p).length().mul(340);
    col = mix(col, vec3(0.29, 0.26, 0.235), smoothstep(0.6, 2.0, fpx));
    col = col.mul(stoneH.mul(0.28).add(0.72));
    // (varnish: patchy dark brown on the faces turned up and out, away from the fire)
    const vn = smoothstep(0.2, 0.7, mx_fractal_noise_float(p.mul(9), 3, 2, 0.5).mul(0.5).add(0.5)).mul(smoothstep(-0.1, 0.5, up.add(outward.mul(0.5))));
    col = mix(col, vec3(0.16, 0.115, 0.085), vn.mul(0.6).mul(float(1).sub(freshA.mul(0.85))));
    // (a break's face: the crystals fresh and a little paler, its varnish only a faint stain)
    col = col.mul(freshA.mul(0.12).add(1));
    // (the soil line: a paler, rust-stained band just above the sand, and the sand's dust on the lowest few centimetres)
    col = mix(col, vec3(0.62, 0.5, 0.38), smoothstep(0.035, 0.004, above).mul(0.55));
    // ---- the fire's marks, from years of fires: how much of the fire a face has seen (turned in toward it, or up near the
    // inner rim; less toward the outer side and down low), mottled
    const inward = dot(N0.xz, p.xz.normalize().negate()).max(0);
    const mott = mx_fractal_noise_float(p.mul(9.0).add(vec3(sid.mul(3.1), 0, 0)), 3, 2.0, 0.5).mul(0.5).add(0.5);
    const near = smoothstep(0.78, 0.5, r);
    const seen = near.mul(inward.mul(1.1).add(up.max(0).mul(smoothstep(0.7, 0.48, r)).mul(0.8)).add(0.06)).mul(smoothstep(-0.005, 0.03, above));
    // soot: black and velvety where the flames lick (the inner face, highest at its top, and over the top toward the fire),
    // streaked a little down the outer side where the smoke goes (downwind, SSE)
    const dw = dot(p.xz.normalize(), vec2(0.342, 0.94)).max(0);
    const streak = outward.max(0).mul(dw).mul(smoothstep(0.02, 0.12, above)).mul(smoothstep(0.55, 0.7, mx_noise_float(vec3(p.x.mul(30), p.y.mul(6), p.z.mul(30))).mul(0.5).add(0.5))).mul(0.6);
    // (and over every stone's crown onto the outer face's upper edge: the flames and the smoke reach over)
    // (and a smoke-stain over the whole upper part of the outer face, fading down it: years of smoke drifting over)
    const crown = smoothstep(0.5, 0.9, up.add(inward.mul(0.4))).mul(near).mul(0.5).add(smoothstep(0.03, 0.16, above).mul(near).mul(0.3));
    const soot = clamp(seen.mul(mott.mul(0.35).add(0.8)).mul(smoothstep(0.0, 0.06, above).mul(0.5).add(0.5)).add(streak).add(crown.mul(mott)).sub(0.1), 0, 1);
    // (between the soot and the clean rock, a band the heat reddened: the iron in the rock rusted)
    const redden = smoothstep(0.05, 0.3, soot).mul(smoothstep(0.75, 0.35, soot)).mul(near);
    col = mix(col, col.mul(vec3(0.95, 0.62, 0.45)).add(vec3(0.04, 0.012, 0.0)), redden.mul(0.6));
    col = mix(col, mix(vec3(0.05, 0.04, 0.034), vec3(0.025, 0.022, 0.02), mott), smoothstep(0.2, 0.7, soot).mul(0.94));
    // (spalls on the hottest faces: flakes the heat broke off, pale fresh rock in the soot)
    const spall = smoothstep(0.72, 0.86, mx_noise_float(p.mul(30.0).add(vec3(0, sid, 0))).mul(0.5).add(0.5)).mul(smoothstep(0.6, 0.9, soot));
    col = mix(col, vec3(0.3, 0.28, 0.26), spall.mul(0.45));
    // ash: pale grey powder settled on what faces up near the fire (the tops' inner halves, ledges, the feet inside the ring),
    // thick at the inner foot where the bed's ash drifts against it; dust of it over the soot elsewhere
    const ashUp = smoothstep(0.5, 0.9, up).mul(smoothstep(0.66, 0.46, r));
    const ashFoot = smoothstep(0.045, 0.0, above).mul(inward.add(0.25).min(1)).mul(smoothstep(0.7, 0.5, r));
    const ashN = mx_fractal_noise_float(p.mul(11.0).add(vec3(7, sid, 3)), 3, 2.0, 0.5).mul(0.5).add(0.5);
    const ashF = mx_noise_float(p.mul(90.0)).mul(0.5).add(0.5);
    const ash = clamp(ashUp.mul(smoothstep(0.3, 0.75, ashN)).mul(0.55).add(ashFoot.mul(smoothstep(0.2, 0.6, ashN).mul(0.5).add(0.5))), 0, 1).mul(ashF.mul(0.4).add(0.7)).min(1);
    // (a grey film over the dark: more where it lies thick)
    col = mix(col, mix(vec3(0.3, 0.29, 0.275), vec3(0.47, 0.455, 0.43), ash), ash.mul(0.8));
    m.colorNode = col;
    // (biotite glints, quartz a little glassy; soot and ash matte)
    m.roughnessNode = mix(mix(float(0.82), float(0.5), smoothstep(0.55, 0.58, crystal)), float(0.3), smoothstep(0.955, 0.965, crystal)).add(soot.mul(0.2)).max(ash.mul(0.98)).min(0.97);
    const mesh = new THREE.Mesh(g, m); mesh.castShadow = true; mesh.receiveShadow = true; mesh.name = 'ring';
    group.add(mesh);
  }

  // ---- the wood: the fire layer's mesh and material when it is there, else a plain stand-in
  let woodGeometry = null, woodMaterial = null;
  const wm = woodModules['../fire/wood.js'];
  if (wm) { try { const m = await wm(); woodGeometry = m.woodGeometry; woodMaterial = m.woodMaterial?.(); } catch (e) { console.warn('fire/wood.js', e); } }
  const plain = new THREE.MeshStandardNodeMaterial({ color: 0x8d6a4a, roughness: 0.9 });
  const stand = (p) => {
    const R = p.diameter / 2;
    if (p.type === 'split') return new THREE.CylinderGeometry(R, R, p.length, 8, 1, false, -Math.PI / 4, Math.PI / 2);
    return new THREE.CylinderGeometry(R, R, p.length, p.diameter > 0.03 ? 10 : 6);
  };
  const pieceMeshes = new Map();
  for (const p of [...camp.woodpile.pieces, ...camp.kindling.pieces]) {
    let geo = null;
    if (woodGeometry) { try { geo = woodGeometry(p.type, p.length, p.diameter, p.seed); } catch (e) { console.warn('woodGeometry', p.id, e); } }
    const mesh = new THREE.Mesh(geo ?? stand(p), geo && woodMaterial ? woodMaterial : plain);
    mesh.position.set(...p.pos); mesh.quaternion.set(...p.quat); mesh.castShadow = true; mesh.receiveShadow = true; mesh.name = p.id;
    group.add(mesh); pieceMeshes.set(p.id, mesh);
  }
  // the tinder bundle: dry grass and shredded bark, a loose nest: the fire layer's own (web/src/fire/tinder.js), unburnt,
  // the size the fuel list gives it, lying along the world's x as the campers' bake takes it from here (its long axis
  // local Y turned onto x), so it is the same nest in the pile, in the hand and in the fire
  {
    const t = camp.kindling.tinder, f = (ctx.actions?.fuel ?? []).find(x => x.id === 'tinder');
    let mesh = null;
    const tm = Object.values(tinderModules)[0];
    if (tm) { try { mesh = (await tm()).tinderNest({ length: f?.length ?? t.size?.[0] ?? 0.16, diameter: f?.diameter ?? 0.092 }); } catch (e) { console.warn('fire/tinder.js', e); mesh = null; } }
    if (mesh) mesh.quaternion.set(0, 0, -Math.SQRT1_2, Math.SQRT1_2);
    else { const g = new THREE.SphereGeometry(0.5, 10, 7); g.scale(...t.size); mesh = new THREE.Mesh(g, new THREE.MeshStandardNodeMaterial({ color: 0xb59a6a, roughness: 1 })); mesh.castShadow = true; }
    mesh.position.set(...t.pos); mesh.name = 'tinder'; group.add(mesh); pieceMeshes.set('tinder', mesh);
  }

  // ---- when each piece leaves its pile (actions.json's fuel: from 'kindling:<id>' or 'woodpile:<id>', or { pile, id })
  const picks = [];
  const setFuel = fuel => {
    picks.length = 0;
    for (const f of fuel ?? []) {
      const from = typeof f.from === 'string' ? f.from.split(':').pop() : f.from?.id ?? f.id;
      if (pieceMeshes.has(from) && Number.isFinite(f.tPick)) picks.push([from, f.tPick]);
    }
  };
  setFuel(ctx.actions?.fuel);
  return {
    group, pieceMeshes, setFuel,
    update(t) { for (const [id, tp] of picks) pieceMeshes.get(id).visible = t < tp; },
  };
}
