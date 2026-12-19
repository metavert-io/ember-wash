// The dog's body in the page: its pack (tools/dog/bake.mjs) decoded, its rig (Daedala's character/rig) as three.js bones,
// its pieces skinned on the GPU, and its fur (Daedala's nodes/fur, the strands sampled by character/dog's dogFur).
//   const dog = await createDogBody(THREE, { strands })
//   dog = { group, rig, bones, skeleton, fur, setPose(pose, anchor), setLook(camera, pixelHeight), U }
// Materials: the coat under the fur lit as hair lying along its grooming, the coat's grain drawn on it; nose, lips, gums,
// pads, nails, the insides of the ears, the lids' rims, the tongue and the teeth as skin, lit through where it is thin
// (the nose wet, its leather pebbled; the inner ear dull and finely creased, glowing with a light behind it; the tongue
// pink, grooved, darker at its edges, velvety with papillae under a wet film, its edges and tip glowing); eyes with an
// iris, a pupil and a wet cornea over them.
import { createRig, restPose, localQuats } from 'daedala/character/rig';
import { dogFur, DOG_TAGS as TAG } from 'daedala/character/dog';
import { furStrands, furBaseMaterial } from 'daedala/nodes/fur';
import {
  float, vec3, vec4, attribute, vertexColor, mix, smoothstep, select, fract, sin, dot, floor, normalView, positionViewDirection, abs, max, pow, uniform, length,
  positionLocal, positionGeometry, normalLocal, atan, clamp, cos, normalize, Fn, positionView, dFdx, dFdy, cross,
} from 'three/tsl';
import { loadPack } from '../shared/pack.js';
import { tip } from './coat.js';

const fromSrgb = u => { const c = u / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
// the pack's pieces as dogBody gives them (for dogFur and for the meshes)
export function decodeDog(P) {
  const H = P.header, pieces = H.parts.map((info, k) => {
    const g = n => P.get(`parts.${k}.${n}`), n = info.vertices;
    const nrm = g('normal'), gd = g('groomDir'), gl = g('groomLength'), col = g('color'), sw = g('skinWeight');
    const normals = new Float32Array(n * 3), groom = new Float32Array(n * 4), color = new Float32Array(n * 3), skinWeight = new Float32Array(n * 4);
    for (let i = 0; i < n * 3; i++) { normals[i] = nrm[i] / 127; color[i] = fromSrgb(col[i]); }
    for (let v = 0; v < n; v++) { groom[v * 4] = gd[v * 3] / 127; groom[v * 4 + 1] = gd[v * 3 + 1] / 127; groom[v * 4 + 2] = gd[v * 3 + 2] / 127; groom[v * 4 + 3] = gl[v] / 2000; }
    for (let i = 0; i < n * 4; i++) skinWeight[i] = sw[i] / 255;
    const piece = {
      name: info.name, count: n, positions: g('position'), normals, indices: g('index'), skinIndex: Uint16Array.from(g('skinIndex')), skinWeight,
      tag: g('tag'), color, groom, lift: Float32Array.from(g('lift'), x => x / 100), density: Float32Array.from(g('density'), x => x / 50), breath: Float32Array.from(g('breath'), x => x / 255), hair: g('hair'),
    };
    try { piece.eyeLocal = Float32Array.from(g('eyeLocal'), x => x / 127); } catch { /* (only the eyes have it) */ }
    try { piece.ao = Float32Array.from(g('ao'), x => x / 255); } catch { piece.ao = new Float32Array(n).fill(1); }
    try { piece.thin = Float32Array.from(g('thin'), x => x / 255); } catch { piece.thin = new Float32Array(n); }
    return piece;
  });
  return { pieces, skeleton: H.skeleton, whiskers: H.whiskers ?? [], proportions: H.proportions };
}

// value noise for the nose's pebbled leather
const hash3 = p => fract(sin(dot(p, vec3(127.1, 311.7, 74.7))).mul(43758.5453));

export async function createDogBody(THREE, { strands = 200000, seed = 7, debugBare = false, body: given = null, tip: tipOf = tip } = {}) {
  // (this dog's pack, or a body built in the page: dogBody's own, for the lab's breeds)
  const body = given ?? decodeDog(await loadPack('data/dog/dog'));
  const rig = createRig(body.skeleton);
  const lq = localQuats(rig, restPose(rig));
  const bones = rig.bones.map((b, i) => { const bone = new THREE.Bone(); bone.name = b.name; bone.position.set(...(b.parent < 0 ? b.head : b.restLocalPos)); bone.quaternion.set(...lq[i]); return bone; });
  rig.bones.forEach((b, i) => { if (b.parent >= 0) bones[b.parent].add(bones[i]); });
  const group = new THREE.Group(); group.name = 'dog'; group.add(bones[0]); group.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  // (the nose's tip in the bind pose: the nose leather's front-most point)
  const noseTip = (() => { let best = null; for (const pc of body.pieces) if (pc.name === 'head') for (let v = 0; v < pc.count; v++) if (pc.tag[v] === TAG.nose && (!best || pc.positions[v * 3 + 2] > best[2])) best = [pc.positions[v * 3], pc.positions[v * 3 + 1], pc.positions[v * 3 + 2]]; return best ?? [0, 0.71, 0.62]; })();
  const U = { breath: uniform(0), nose: uniform(new THREE.Vector3(0, noseTip[1], noseTip[2] - 0.006)) };

  // ---- the materials
  // (one attribute for the little things per vertex, as a pipeline takes only eight: the tag, the breath's share, the light
  // kept out)
  const dd = attribute('dogData', 'vec3');
  // (the coat's grain drawn on the skin under the strands: where they are short and dense, on the muzzle and the legs, the
  // skin between them reads as more hair)
  const coat = furBaseMaterial({ occlusion: 0.42, streaks: { size: 0.0007, length: 0.0045, contrast: 0.45 } }), ao = dd.z;
  coat.colorNode = vec4(vertexColor().rgb.mul(0.6).mul(ao).mul(coat.furShade), 1);
  // (the chest and belly rising and falling with the breath: each vertex out along its normal by its share)
  const breathe = positionLocal.add(normalLocal.mul(dd.y.mul(U.breath)));
  coat.positionNode = breathe;
  const tagN = dd.x, is = t => abs(tagN.sub(t)).lessThan(0.5);
  // (the skin: lit through where it is thin, the tongue's edges and tip and the ears' leather glowing with the light behind
  // them; how thin it is rides in the tangent's w, which the skin has no other use for)
  const skin = new THREE.MeshSSSNodeMaterial({ roughness: 0.6, metalness: 0 });
  skin.positionNode = breathe;
  const thin = attribute('tangent', 'vec4').w;
  // the nose: wet (a clear coat), pebbled leather (small cells)
  const cells = hash3(floor(positionGeometry.mul(1100)));
  // the tongue: pink, darker at its edges and down its groove, velvety with its papillae (a fine mottle in its colour and
  // its roughness) under a wet film that gives small sharp highlights
  const papillae = hash3(floor(positionGeometry.mul(1700)));
  const tx = abs(positionGeometry.x), tGroove = smoothstep(0.003, 0.0004, tx).mul(0.22), tEdge = smoothstep(0.008, 0.0125, tx).mul(0.2);
  const tongueShade = papillae.mul(0.14).add(0.9).mul(float(1).sub(tGroove)).mul(float(1).sub(tEdge));
  skin.colorNode = vec4(vertexColor().rgb.mul(ao).mul(select(is(TAG.tooth), float(0.62), select(is(TAG.tongue), tongueShade, float(1)))), 1);
  skin.roughnessNode = select(is(TAG.nose), float(0.84).add(cells.mul(0.1)), select(is(TAG.pad), float(0.92), select(is(TAG.nail), float(0.35), select(is(TAG.innerEar), float(0.86), select(is(TAG.tongue), papillae.mul(0.2).add(0.42), select(is(TAG.tooth), float(0.4), select(is(TAG.lidRim), float(0.68), float(0.45))))))));
  // (the nose's leather cobbled: little rounded cells, a bump from their height in the bind pose's own coordinates; the
  // inner ear's skin finely creased)
  const cob = Fn(() => {
    const q = positionGeometry.mul(1500), i = floor(q), f = fract(q).sub(0.5);
    const h = float(0.5).sub(length(f).mul(1.2)).max(0).mul(hash3(i).mul(0.5).add(0.5));
    return h;
  })();
  const crease = Fn(() => hash3(floor(positionGeometry.mul(vec3(2600, 900, 2600)))).mul(0.6).add(hash3(floor(positionGeometry.mul(4200))).mul(0.4)))();
  const bumpOf = (hgt, amt) => Fn(() => {
    const pV = positionView, dpx = dFdx(pV), dpy = dFdy(pV), h = hgt.mul(amt), dhx = dFdx(h), dhy = dFdy(h), n = normalView;
    const r1 = cross(dpy, n), r2 = cross(n, dpx), det = dot(dpx, r1);
    return normalize(n.mul(abs(det)).sub(r1.mul(dhx).add(r2.mul(dhy)).mul(det.sign())));
  })();
  skin.normalNode = select(is(TAG.nose), bumpOf(cob, 0.0011), select(is(TAG.innerEar), bumpOf(crease, 0.00025), select(is(TAG.tongue), bumpOf(papillae, 0.00012), normalView)));
  // (the nose's own sheen faint: its wetness is the clear coat's small sharp highlight; the inner ear's skin dull, a fine
  // down over it catching the light at a slant)
  skin.specularIntensityNode = select(is(TAG.nose), float(0.04), select(is(TAG.innerEar), float(0.3), select(is(TAG.lidRim), float(0.45), float(1))));
  skin.sheenNode = select(is(TAG.innerEar), vec3(0.22, 0.17, 0.14), vec3(0));
  skin.sheenRoughnessNode = float(0.45);
  skin.clearcoatNode = select(is(TAG.nose), cob.mul(0.5).add(0.18), select(is(TAG.lip).or(is(TAG.mouth)), float(0.7), select(is(TAG.lidRim), float(0.12), select(is(TAG.tongue), float(0.75), select(is(TAG.tooth), float(0.3), float(0))))));
  skin.clearcoatRoughnessNode = select(is(TAG.nose), float(0.17).add(cells.mul(0.06)), select(is(TAG.lidRim), float(0.5), select(is(TAG.tongue), papillae.mul(0.06).add(0.07), float(0.2))));
  // (light through the thin parts, from behind them: the tongue's own pink, the ear's leather reddened)
  // (the tongue only at its thinnest, its edges and tip: lit through all over it reads as a lamp)
  skin.thicknessColorNode = select(is(TAG.tongue), vertexColor().rgb.mul(thin.mul(thin).mul(0.4)), select(is(TAG.innerEar), vec3(0.42, 0.13, 0.07).mul(thin.mul(0.4)), vec3(0)));
  skin.thicknessDistortionNode = float(0.15); skin.thicknessPowerNode = float(3); skin.thicknessScaleNode = float(1.6); skin.thicknessAttenuationNode = float(0.18);
  const eyes = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.35, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.04 });
  {
    const e = attribute('eyeLocal', 'vec3'), r = length(e.xy), ang = atan(e.y, e.x);
    // the iris: dark amber, its fibres radiating, a darker ring at its edge; the pupil; the brownish white mostly hidden
    // (a dog's iris fills most of what shows of its eye: out to about 65 degrees from the gaze)
    const fibres = sin(ang.mul(46)).mul(0.5).add(0.5).mul(0.25).add(hash3(vec3(floor(ang.mul(30)), 0, 0)).mul(0.2));
    const iris = mix(vec3(0.2, 0.09, 0.025), vec3(0.06, 0.026, 0.009), r.mul(1.1).add(fibres).clamp(0, 1));
    const ring = smoothstep(0.82, 0.9, r);
    const pupil = smoothstep(0.36, 0.32, r);
    const front = e.z.greaterThan(0.4);
    eyes.colorNode = vec4(select(front, mix(mix(iris, vec3(0.012, 0.006, 0.003), ring.mul(0.85)), vec3(0.004, 0.003, 0.003), pupil), vec3(0.12, 0.08, 0.06)), 1);
  }

  // ---- the pieces, merged by what they are drawn with into a few draws: the body and head (the coat, then the bare skin),
  // everything small (paws, ears, lids, the nose, the mouth's insides, the tongue, the teeth: the same two), the eyes;
  // the body and head also as one shadow-casting draw (the shadow passes, the sun's and the fire's six, draw it once each)
  const meshes = [];
  const merge = (list, split) => {
    let nv = 0; for (const pc of list) nv += pc.count;
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), tan = new Float32Array(nv * 4), dd = new Float32Array(nv * 3), si = new Uint16Array(nv * 4), sw = new Float32Array(nv * 4);
    const eyeL = list.some(pc => pc.eyeLocal) ? new Float32Array(nv * 3) : null;
    const coatI = [], skinI = [], bareI = [];
    let o = 0;
    for (const pc of list) {
      const n = pc.count;
      pos.set(pc.positions, o * 3); nor.set(pc.normals, o * 3); col.set(pc.color, o * 3); si.set(pc.skinIndex, o * 4); sw.set(pc.skinWeight, o * 4);
      for (let v = 0; v < n; v++) { tan.set(pc.groom.subarray(v * 4, v * 4 + 3), (o + v) * 4); tan[(o + v) * 4 + 3] = pc.thin?.[v] ?? 0; dd[(o + v) * 3] = pc.tag[v]; dd[(o + v) * 3 + 1] = pc.breath[v]; dd[(o + v) * 3 + 2] = pc.ao[v]; }
      if (eyeL && pc.eyeLocal) eyeL.set(pc.eyeLocal, o * 3);
      const I = pc.indices;
      for (let t = 0; t < I.length; t += 3) {
        const isCoat = split && pc.tag[I[t]] === TAG.coat && pc.tag[I[t + 1]] === TAG.coat && pc.tag[I[t + 2]] === TAG.coat;
        // (debugBare: the coat's triangles that grow no hair drawn apart, to be seen)
        (isCoat ? (debugBare && pc.hair && !pc.hair[t / 3] ? bareI : coatI) : skinI).push(I[t] + o, I[t + 1] + o, I[t + 2] + o);
      }
      o += n;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('tangent', new THREE.BufferAttribute(tan, 4));
    g.setAttribute('dogData', new THREE.BufferAttribute(dd, 3));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    if (eyeL) g.setAttribute('eyeLocal', new THREE.BufferAttribute(eyeL, 3));
    const all = [...coatI, ...skinI, ...bareI], idx = nv < 65536 ? Uint16Array.from(all) : Uint32Array.from(all);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    if (split) { if (coatI.length) g.addGroup(0, coatI.length, 0); if (skinI.length) g.addGroup(coatI.length, skinI.length, 1); if (bareI.length) g.addGroup(coatI.length + skinI.length, bareI.length, 2); }
    return g;
  };
  const add = (name, g, material, { shadow = false } = {}) => {
    const mesh = new THREE.SkinnedMesh(g, material);
    mesh.name = `dog-${name}`; mesh.frustumCulled = false; mesh.castShadow = shadow; mesh.receiveShadow = true;
    mesh.bind(skeleton, new THREE.Matrix4());
    group.add(mesh); meshes.push(mesh); return mesh;
  };
  const by = re => body.pieces.filter(pc => re.test(pc.name));
  const mainG = merge(by(/^(body|head)$/), true);
  const bare = new THREE.MeshBasicNodeMaterial({ color: 0xff00ff });
  add('main', mainG, [coat, skin, bare]);
  add('detail', merge(by(/^(paw|ear|lid|lip|mouth|nose|gums|tongue|teeth|flews)/), true), [coat, skin, bare]);
  add('eyes', merge(by(/^eye/), false), eyes);
  // (the shadow caster: the main draw again in one call, depth only, invisible to the eye)
  const shadowMat = new THREE.MeshBasicNodeMaterial({ colorWrite: false, depthWrite: false });
  shadowMat.positionNode = breathe;
  const caster = add('shadow', mainG, shadowMat, { shadow: true }); caster.receiveShadow = false;

  // ---- the fur
  const t0 = performance.now();
  const data = dogFur(body, { count: strands, seed, tip: tipOf });
  const fur = furStrands({ data, skeleton, segments: 3 });
  fur.mesh.name = 'dog-fur';
  group.add(fur.mesh);
  const furMs = performance.now() - t0;
  const chestIdx = rig.bones.findIndex(b => b.name === 'chest'), cv = new THREE.Vector3();
  const tongueTip1 = rig.bones.findIndex(b => b.name === 'tongue2'), tongueTip2 = rig.bones.findIndex(b => b.name === 'tongue3');
  const lipIdx = ['lipL', 'lipR'].map(n => rig.bones.findIndex(b => b.name === n)).filter(i => i >= 0), tv2 = new THREE.Vector3();
  const tongueIdx = rig.bones.findIndex(b => b.name === 'tongue'), rest = tongueIdx >= 0 ? rig.bones[tongueIdx].restLocalPos : [0, 0, 0], tv = new THREE.Vector3();

  const dog = {
    group, rig, bones, skeleton, fur, meshes, U, body, furMs, strands: data.count,
    // a pose (character/rig's, in world space) drawn with the group at `anchor` (a world point near the dog, so its
    // transparent fur sorts with the scene's)
    setPose(pose, anchor) {
      group.position.set(anchor[0], anchor[1], anchor[2]);
      const q = localQuats(rig, pose);
      for (let i = 0; i < bones.length; i++) bones[i].quaternion.set(q[i][0], q[i][1], q[i][2], q[i][3]);
      bones[0].position.set(pose.root.pos[0] - anchor[0], pose.root.pos[1] - anchor[1], pose.root.pos[2] - anchor[2]);
      group.updateMatrixWorld(true);
      skeleton.update();
      fur.U.origin.value.set(anchor[0], anchor[1], anchor[2]);
    },
    // the face's parts that move by more than turning: the tongue slid forward over the teeth (panting, licking)
    // (and the corners of the mouth drawn back into a panting dog's smile; the tongue spreading as it lolls)
    setFace(face) {
      const i = tongueIdx; if (i < 0 || !face) return;
      const b = bones[i], out = Math.max(face.tongue ?? 0, (face.lick ?? 0) * 0.8);
      tv.set(0, 1, 0).applyQuaternion(b.quaternion);
      b.position.set(rest[0], rest[1], rest[2]).addScaledVector(tv, out * 0.07);
      // (spreading and thinning as it relaxes out of the mouth)
      for (const [k, sx] of [[tongueTip1, 1 + 0.12 * (face.tongue ?? 0)], [tongueTip2, 1 + 0.6 * (face.tongue ?? 0)]]) if (k >= 0) bones[k].scale.set(sx, 1, 1 / Math.sqrt(sx));
      for (const k of lipIdx) {
        const lb = bones[k], r0 = rig.bones[k].restLocalPos, sm = face.smile ?? 0;
        // (back along the bone, toward the cheek, and a little down)
        tv.set(0, -1, 0).applyQuaternion(lb.quaternion);
        lb.position.set(r0[0], r0[1], r0[2]).addScaledVector(tv, sm * 0.012).add(tv2.set(0, -0.0025 * sm, 0));
      }
      bones[0].updateMatrixWorld(true);
      skeleton.update();
    },
    // how far the chest rises with the breath now (metres at the most moving point)
    setBreath(m) { U.breath.value = m; fur.U.breath.value = m; },
    // the fur's level of detail and its pixel size, from the camera
    setView(camera, heightPx) {
      // (from the camera to the dog's middle: its chest)
      const d = camera.position.distanceTo(bones[chestIdx].getWorldPosition(cv));
      const px = 2 * Math.tan((camera.fov * Math.PI / 180) / 2) / Math.max(1, heightPx);
      fur.U.pixel.value = px;
      // the dog's height in pixels on screen; as many strands as keep the same number per pixel of it on screen (so the
      // count goes with the square of its size), all of them once it is about a metre away, none past ~25 m
      const onScreen = 0.7 / Math.max(0.05, d) / px;
      // (close up, no more than about 80k: the strands there are wider than a pixel, and what they cost is the area they
      // cover; widened only where they thin out, from about a metre and a half)
      const share = d > 25 ? 0 : Math.min(0.55, 0.15 * onScreen * onScreen / data.count);
      fur.setCount(data.count * share, d < 1.2 ? 1 : d < 2.4 ? 1 + (Math.min(3, Math.sqrt(1 / Math.max(1e-3, share)) * 0.85 + 0.15) - 1) * (d - 1.2) / 1.2 : null);
      fur.mesh.visible = share > 0.004;
      return { d, onScreen, strands: Math.round(data.count * share) };
    },
  };
  return dog;
}
