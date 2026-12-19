// Each piece's own flames, where the flames meet the wood. A burning piece gives off its gas all round; the gas meets the air
// in a thin sheet just off the surface and burns there, and the sheet rises round the piece: under it and low on its sides it
// is thin, smooth and faintly blue-violet (the gas meets the air before any soot forms: CH and C2's light; wood.js draws that
// on the wood itself), up its sides it fills with
// glowing soot and turns yellow, and over the top it tears into tongues that leave the wood and join the flames above (the
// flame volume, fed from the same segments). So the flames stand on the wood they come from, and a piece not yet flaming has
// none. Seen through the sheet edge-on, along the piece's outline, it is brightest; face-on it is faint, as a real one is.
// Small jets hiss from the ends of splits and logs and from cracks in their char, where the gas finds a way out: a blue root,
// a yellow tip, on and off.
//   createPieceFlames({ wood, blackbody, gain, noise }) -> { sheath, jets, update(list) }
//     wood: createBurningWood's result (the sheath is its geometry and state, drawn again just outside it);
//     noise: the flame volume's 3D noise; jets.update([{ p: [x, y, z], d: [x, y, z], len, w, seed, s }])
import * as THREE from 'three/webgpu';
import { Fn, float, vec2, vec3, vec4, attribute, uniform, mix, smoothstep, clamp, max, min, abs, exp, sqrt, normalize, dot, cross, length,
  positionLocal, positionWorld, positionGeometry, normalLocal, cameraPosition, uv, time, varying, texture3D, mx_noise_float } from 'three/tsl';
import { burningPiece } from './wood.js';

const qrot = (q, v) => v.add(cross(q.xyz, cross(q.xyz, v).add(v.mul(q.w))).mul(2.0));
// (?pf=name:value,... tunes the constants while working on the look)
const K0 = { kappa: 16, blue: 45, thick: 0.25, lift: 0.17, tear: 0.62, jet: 1.5, dbg: 0 };
for (const kv of (new URLSearchParams(location.search).get('pf') ?? '').split(',').filter(Boolean)) { const [k, v] = kv.split(':'); if (k in K0) K0[k] = +v; }

export function createPieceFlames({ wood, blackbody, gain, noise, fireCentre }) {
  // ---- the sheath: the burning wood's own surface, stood off it by more than the sheet's thickness, its top lifted where
  // the flame leaves the wood; only pieces with flame on them are drawn. It is pushed out along the surface's smooth normal,
  // the same on both sides of a corner, so it closes round a split's edges as round a log; and what it shows is worked out
  // from the surface's circle of curvature there (wood.js): a log's section, a split's nearly flat face, the tight turn at
  // its corner. So the luminous sheet's outline always falls inside the sheath, and nothing of it ends in a cut edge from
  // any side.
  const B = burningPiece(wood.state, fireCentre), fl = B.sB.x;
  // (the piece's radius here as it is drawn, worn away and all, about its section's middle; nothing on its ends, and the
  // sheet fades out toward them, so it never runs past the wood)
  const Rc = max(B.rLocal, 0.002);
  const fw = smoothstep(0.015, 0.07, fl).mul(B.isEnd.select(0.0, 1.0)).mul(smoothstep(0.0, max(Rc.mul(2.5), 0.012), B.endDist));
  // (the circle of curvature, worn with the piece: its centre in the section, its radius)
  const osc = attribute('wosc', 'vec4'), c0 = vec2(B.wex.y, B.wex.z);
  const Cxz = c0.add(osc.xy.sub(c0).mul(B.sh)), Rk = max(osc.z.mul(B.sh), 0.0015);
  const nd = vec3(positionGeometry.x.sub(osc.x), 0, positionGeometry.z.sub(osc.y)), nS = qrot(B.q, nd.div(max(length(nd), 1e-5)));
  // the luminous sheet: a few millimetres thick on the wood; the sheath stands off further (a few millimetres on a twig,
  // two or three centimetres on a log), more over the top
  const tl = float(0.002).add(Rc.mul(0.035)).mul(fw);
  const th = float(0.004).add(Rc.mul(K0.thick)).add(fl.mul(0.02)).mul(fw);
  const lift = max(nS.y, 0).pow(1.5).mul(fl).mul(K0.lift).mul(fw);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  m.blending = THREE.AdditiveBlending;
  m.positionNode = B.place(() => nS.mul(th).add(vec3(0, lift, 0)), true);
  // (the circle's centre line and the piece's axis in the world, for each pixel's distance from it along its ray)
  const vC = varying(B.pose.xyz.add(qrot(B.q, vec3(Cxz.x, positionGeometry.y, Cxz.y)))), vA = varying(qrot(B.q, vec3(0, 1, 0)));
  const vR = varying(Rk), vRc = varying(Rc), vTl = varying(tl), vOut = varying(th.add(lift)), vFl = varying(fl), vFw = varying(fw), vN = varying(nS);
  m.colorNode = Fn(() => {
    // how near the circle's centre line the eye's ray passes (b)
    const V = normalize(positionWorld.sub(cameraPosition)), A = normalize(vA), w = vC.sub(cameraPosition);
    const c = cross(V, A), cl = length(c), sinT = max(cl, 0.3);
    const bRay = abs(dot(w, c)).div(max(cl, 1e-4));
    const d = positionWorld.sub(vC), dPerp = d.sub(A.mul(dot(d, A)));
    const b = mix(length(dPerp), bRay, smoothstep(0.15, 0.4, cl));
    // (which way this part of the surface faces: under the piece, up its sides, over its top)
    const N = normalize(vN), dirY = N.y;
    // the eye's path through the luminous layer: longest at the outline (seen edge-on) and short face-on, nothing outside it
    const tl = vTl, R = vR, Ro = R.add(tl);
    const inner = sqrt(max(R.mul(R).sub(b.mul(b)), 0.0)), outer = sqrt(max(Ro.mul(Ro).sub(b.mul(b)), 0.0));
    // (capped, so the sheet at the outline is a soft band, not a hard bright line; lower on a split's flat faces, which a
    // glancing eye sees edge-on all over at once)
    const flat = smoothstep(1.2, 2.5, R.div(vRc)), corner = smoothstep(0.3, 0.08, R.div(vRc));
    const rim0 = b.lessThan(R).select(outer.sub(inner), outer.mul(2.0)).div(sinT).min(tl.mul(mix(float(4.0), float(1.7), flat)));
    // (face-on the sheet is a film a millimetre or two deep, next to nothing against the flames: what shows is where the eye
    // runs along it, at the piece's outline; so no face of the wood ever looks painted with flame)
    const rim = rim0.mul(smoothstep(0.9, 2.2, rim0.div(max(tl, 1e-5))));
    // the licks: noise rising through the world (so the sheet climbs whichever way the piece lies), faster higher up
    const p = positionWorld;
    // (sheets some 5-10 cm across, drawn out upward; finer licks only at their edges)
    const n1 = texture3D(noise, p.mul(vec3(4.0, 1.5, 4.0)).add(vec3(0, time.mul(-0.9), 0)), float(0));
    const n2 = texture3D(noise, p.mul(vec3(10.0, 3.6, 10.0)).add(n1.rgb.sub(0.5).mul(0.8)).add(vec3(0.37, time.mul(-2.0), 0.71)), float(0)).w;
    const v = n2.mul(0.45).add(n1.g.mul(0.55));
    // (held to the wood under the piece and low on its sides: smooth; torn into tongues up its sides and over its top)
    // (a split's sharp edges: the gas running up a face leaves it at the corner, so the sheet thins there and tears, and no
    // straight bright line runs along the edge; a flat face's sheet in streaks, never an even film)
    const tear = max(smoothstep(-0.3, 0.8, dirY), max(corner, flat.mul(0.6)));
    const dens = smoothstep(mix(float(0.3), float(K0.tear - 0.14), tear), mix(float(0.55), float(K0.tear + 0.06), tear), v.add(vFw.mul(0.06))).mul(float(1).sub(corner.mul(0.7)));
    // the tongues leaving it: past the sheet, over the piece, coming in across the sheet's edge and fading out well inside
    // the sheath's reach
    const fall = clamp(b.sub(Ro).div(max(vOut.sub(tl).mul(0.85), 1e-3)), 0.0, 1.0);
    const tongue = smoothstep(0.0, 0.5, dirY).mul(float(1).sub(fall)).mul(smoothstep(R, Ro.add(tl), b)).mul(smoothstep(K0.tear, K0.tear + 0.16, v.add(float(1).sub(fall).mul(0.18))));
    // soot: none under the piece (blue), more up its sides, most where it leaves the top
    const soot = smoothstep(-0.5, 0.4, dirY).mul(smoothstep(0.012, 0.06, vFl));
    const T = mix(float(1150.0), float(1420.0), clamp(v.mul(1.4).sub(0.2), 0.0, 1.0));
    const em = float(1).sub(exp(rim.mul(dens).add(tongue.mul(0.012)).mul(soot).mul(-K0.kappa)));
    // (the gas comes off the hot side: the faces toward the fire carry the full sheet, the faces that see the night less)
    const toFire = normalize(fireCentre.sub(positionWorld)), hot = dot(N, toFire).mul(0.5).add(0.5).mul(0.7).add(0.3);
    // (and, so no edge of the sheath itself can ever show, nothing where the eye grazes it)
    const graze = smoothstep(0.0, 0.12, abs(dot(N, V)));
    // (the blue at the roots is drawn on the wood itself, wood.js, where it cannot stray from it)
    const col = blackbody.emitFlame(T).mul(em).mul(hot).mul(graze);
    if (K0.dbg === 4) return vec3(clamp(R.mul(10.0), 0, 1), clamp(b.mul(5.0), 0, 1), clamp(tl.mul(50.0), 0, 1)).mul(0.02);
    if (K0.dbg === 2) return vec3(clamp(b.div(R).mul(0.5), 0, 1)).mul(0.02);
    if (K0.dbg === 3) return vec3(0, clamp(rim.div(0.03), 0, 1), 0).mul(0.02);
    if (K0.dbg) return vec3(clamp(b.div(R).mul(0.5), 0, 1), clamp(rim.div(0.03), 0, 1), dirY.mul(0.5).add(0.5)).mul(0.02);
    return col.mul(vFw).mul(gain);
  })();
  const sheath = new THREE.Mesh(wood.geo, m);
  sheath.frustumCulled = false; sheath.renderOrder = 19;

  // ---- the jets: small cards along each jet, turned to the eye, bending up as the gas slows
  const capacity = 96, base = new THREE.PlaneGeometry(1, 1, 1, 6); base.translate(0, 0.5, 0);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index; geo.attributes.position = base.attributes.position; geo.attributes.uv = base.attributes.uv;
  const A = { ja: new Float32Array(capacity * 4), jb: new Float32Array(capacity * 4), jc: new Float32Array(capacity * 4) };
  for (const k of Object.keys(A)) geo.setAttribute(k, new THREE.InstancedBufferAttribute(A[k], 4));
  geo.instanceCount = 0;
  const ja = attribute('ja', 'vec4'), jb = attribute('jb', 'vec4'), jc = attribute('jc', 'vec4');   // (x, y, z, length), (dir, width), (seed, strength, -, -)
  const jm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
  jm.blending = THREE.AdditiveBlending;
  jm.positionNode = Fn(() => {
    const v = positionLocal.y, u = positionLocal.x, d = normalize(jb.xyz), L = ja.w;
    // (out along its direction, curving up as buoyancy takes it; a flutter)
    const flutter = mx_noise_float(vec3(jc.x.mul(17.0), time.mul(7.0), 0)).mul(0.25);
    const c = ja.xyz.add(d.mul(v.mul(L))).add(vec3(flutter, 1.0, flutter.negate()).mul(v.mul(v).mul(L).mul(0.45)));
    const tang = normalize(d.add(vec3(0, v.mul(0.9), 0)));
    const side = normalize(cross(tang, normalize(cameraPosition.sub(c))));
    // (narrow at the crack, widening as it slows, a point at its tip)
    const wd = jb.w.mul(smoothstep(0.0, 0.25, v).mul(0.6).add(0.4)).mul(float(1).sub(v.mul(0.55)));
    return c.add(side.mul(u.mul(wd)));
  })();
  jm.colorNode = Fn(() => {
    const q = uv(), x = q.x.mul(2).sub(1), v = q.y;
    // (on and off: a jet hisses for a few seconds and stops, its strength flutters)
    const onOff = smoothstep(0.42, 0.62, mx_noise_float(vec3(jc.x.mul(31.0), time.mul(0.33), 3.0)).mul(0.5).add(0.5));
    const flick = mx_noise_float(vec3(jc.x.mul(7.0), time.mul(13.0), 1.0)).mul(0.3).add(0.85);
    const core = exp(x.mul(x).mul(-3.5)).mul(smoothstep(1.0, 0.55, v.add(mx_noise_float(vec3(x.mul(2.0), v.mul(3.0).sub(time.mul(9.0)), jc.x.mul(5.0))).mul(0.25))));
    // (violet more than blue: over the flames' yellow, which it is drawn on, it must not add up to green)
    const blue = vec3(0.5, 0.3, 1.0).mul(float(K0.blue * 3.2e-5 * 1.6)).mul(smoothstep(0.55, 0.05, v));
    const yellow = blackbody.emitFlame(mix(float(1250.0), float(1420.0), smoothstep(0.9, 0.3, v))).mul(smoothstep(0.18, 0.5, v)).mul(0.35);
    // (and soft where it leaves the wood: no jet starts with a cut edge)
    return blue.add(yellow).mul(core).mul(smoothstep(0.0, 0.12, v)).mul(jc.y).mul(onOff).mul(flick).mul(K0.jet).mul(gain);
  })();
  const jets = new THREE.Mesh(geo, jm);
  // (drawn after the flame volume: a jet sits at the wood's surface, at the base and on the windward side where little flame
  // stands between it and the eye; the volume, which knows nothing of it, would bury it)
  jets.frustumCulled = false; jets.renderOrder = 21;

  return {
    sheath, jets,
    // the jets now: [{ p, d, len, w, seed, s }]
    update(list) {
      const n = Math.min(list.length, capacity);
      for (let k = 0; k < n; k++) {
        const j = list[k];
        A.ja.set([j.p[0], j.p[1], j.p[2], j.len], k * 4); A.jb.set([j.d[0], j.d[1], j.d[2], j.w], k * 4); A.jc.set([j.seed, j.s, 0, 0], k * 4);
      }
      for (const k of Object.keys(A)) geo.attributes[k].needsUpdate = true;
      geo.instanceCount = n; jets.visible = n > 0;
    },
  };
}
