// One camper in the page: the pack the people bake wrote (parts, skeleton, materials) as skinned meshes sharing one
// skeleton, skinned on the GPU, with Daedala's materials for people (daedala/nodes/human).
//   const a = await loadActor(THREE, 'data/people/camperA')
//   a.group (add to the scene), a.bones (THREE.Bone[]), a.rig (Daedala's rig of the same skeleton), a.setLocal(quats,
//   rootPos), a.boneWorld(i, outMatrix4), a.parts { name: mesh }
import { createRig, ROLES_MAKEHUMAN, restPose, localQuats } from 'daedala/character/rig';
import * as human from 'daedala/nodes/human';
import { skinOf } from './skin.js';
import { faceFromBones, unitWeights } from 'daedala/character/face';
import { turnCards } from 'daedala/character/hair';
import { attribute, uniformArray, positionLocal, positionGeometry, normalLocal, max, select } from 'three/tsl';
import { loadPack } from './pack.js';

const texCache = new Map();
function loadTex(THREE, url, { srgb = true } = {}) {
  const key = url + srgb;
  if (texCache.has(key)) return texCache.get(key);
  const t = new THREE.TextureLoader().load(url);
  t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  texCache.set(key, t); return t;
}

// a garment's details (pockets, buttons, loops; from the cast) put on its surface: each one's x and its height (a body
// height's name and an offset, or metres) given, its depth found from the garment's own rest positions (the front-most
// or back-most point there)
function placeDetails(list, pos, body) {
  if (!list?.length) return null;
  return list.map(D => {
    if (D.at) return D;   // (placed already: a cap's eyelets)
    const y = Array.isArray(D.y) ? body[D.y[0]] + D.y[1] : D.y, x = D.x ?? 0, back = D.side === 'back';
    let z = back ? Infinity : -Infinity;
    for (let i = 0; i < pos.length; i += 3) if (Math.abs(pos[i] - x) < 0.015 && Math.abs(pos[i + 1] - y) < 0.015) z = back ? Math.min(z, pos[i + 2]) : Math.max(z, pos[i + 2]);
    return Number.isFinite(z) ? { ...D, at: [x, y, z] } : null;
  }).filter(Boolean);
}

export async function loadActor(THREE, base, { dir = 'data/people/' } = {}) {
  // (?skin=beard|hands|pores|regions shows that mask of the skin's close-up look)
  const skinDebug = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('skin') : null;
  const pack = await loadPack(base), H = pack.header;
  const rig = createRig(H.skeleton, { roles: ROLES_MAKEHUMAN });
  const rest = restPose(rig), lq = localQuats(rig, rest);
  const bones = rig.bones.map((b, i) => {
    const bone = new THREE.Bone(); bone.name = b.name;
    if (b.parent < 0) bone.position.set(...b.head); else bone.position.set(...b.restLocalPos);
    bone.quaternion.set(...lq[i]);
    return bone;
  });
  rig.bones.forEach((b, i) => { if (b.parent >= 0) bones[b.parent].add(bones[i]); });
  const group = new THREE.Group(); group.name = H.id;
  group.add(bones[0]);
  group.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  const tex = (u, o) => (u ? loadTex(THREE, dir + u, o) : null);
  const materials = {};
  // the rest pose's heights (for where cloth wears and gathers dust), and each part's rest positions (for where a
  // garment's surface is, to put its pockets and buttons on it)
  const headOf = n => H.skeleton.bones.find(b => b.name === n)?.head ?? [0, 0, 0];
  const body = { hipY: headOf('upperleg01.L')[1], kneeY: headOf('lowerleg01.L')[1], ankleY: headOf('foot.L')[1], waistY: headOf('spine05')[1] + 0.07, chestY: headOf('spine01')[1],
    hipX: Math.abs(headOf('upperleg01.L')[0]), crotchY: headOf('upperleg01.L')[1] - 0.07 };
  // the garments' folds: each region's bend this frame (elbows, knees, hips, shoulders, the waist), shared by the
  // camper's cloth materials
  const bend = uniformArray(new Array(9).fill(0), 'float');
  const { skinMaterial, clothMaterial, hairMaterial, eyeMaterial, cardMaterial, teethMaterial, corneaMaterial, tongueMaterial } = human;
  const lidsUpRest = Object.values(H.materials).find(M => M.kind === 'skin')?.lidsUp ?? 0;
  // the camper's skin from its data (./skin.js): its type, the blood's colour in it, its fine hairs, its colour as measured
  // skin has it; its curvature per vertex (the light scattered under it reaches further round a tighter curve: the ears, the
  // nose, the fingers). All with a Daedala whose skin is pre-integrated (skinCurvature); an older one draws the skin as before
  const skin = skinOf(H.id), curving = !!human.skinCurvature;
  const hangs = [];
  for (const [name, M] of Object.entries(H.materials)) {
    if (M.kind === 'skin') materials[name] = skinMaterial({ map: tex(M.map), tint: curving ? skin.tint(M.tint) : M.tint, stubble: M.stubble, thin: attribute('thin', 'float'), face: M.face, age: M.age, male: M.male,
      subsurface: !!M.subsurface, freckles: M.freckles ?? 0, marks: M.marks ?? null, beard: M.beard ?? null, hands: M.hands ? attribute('hand', 'vec4') : null, debug: skinDebug,
      ...(curving ? { curvature: attribute('curv', 'float'), skinType: skin.type, blood: skin.blood, vellus: skin.vellus } : {}) });
    else if (M.kind === 'eye') materials[name] = eyeMaterial({ map: tex(M.map), irises: M.irises, sclera: true });
    else if (M.kind === 'strands') {
      // strand cards: a cut-out pass and a blended pass of their soft edges over it; a ponytail turned each frame to hang
      if (M.hang) hangs.push({ M: M.hang, name });
      materials[name] = hairMaterial({ map: tex(M.map), tint: M.tint, tangents: true, along: attribute('along', 'float'), alphaTest: 0.72 });
      materials[name + 'Soft'] = hairMaterial({ map: tex(M.map), tint: M.tint, tangents: true, along: attribute('along', 'float'), soft: true });
    }
    else if (M.kind === 'cornea') materials[name] = corneaMaterial();
    else if (M.kind === 'tongue') materials[name] = tongueMaterial({ map: tex(M.map) });
    else if (M.kind === 'cards') materials[name] = cardMaterial({ map: tex(M.map), tint: M.tint, role: M.role });
    else if (M.kind === 'teeth') materials[name] = teethMaterial({ map: tex(M.map) });
    else if (M.kind === 'hair') materials[name] = hairMaterial({ map: tex(M.map), tint: M.tint });
  }
  const parts = {}, morphed = [];
  H.parts.forEach((p, k) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pack.get(`parts.${k}.position`), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(pack.get(`parts.${k}.normal`), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(pack.get(`parts.${k}.uv`), 2));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(pack.get(`parts.${k}.skinIndex`)), 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(pack.get(`parts.${k}.skinWeight`), 4, true));
    if (p.garments?.length > 1) {
      // (with the hip's crease where the pack has it: the two in one buffer, as WebGPU draws from eight at most and a suit
      // already uses eight)
      let crease = null; try { crease = pack.get(`parts.${k}.crease`); } catch { crease = null; }
      const gm = pack.get(`parts.${k}.garment`);
      if (crease) {
        const both = new THREE.InterleavedBuffer(Float32Array.from({ length: p.vertices * 2 }, (_, i) => (i % 2 ? crease[i >> 1] : gm[i >> 1])), 2);
        g.setAttribute('garment', new THREE.InterleavedBufferAttribute(both, 1, 0)); g.setAttribute('crease', new THREE.InterleavedBufferAttribute(both, 1, 1));
      } else g.setAttribute('garment', new THREE.BufferAttribute(Float32Array.from(gm), 1));
    }
    if (p.name === 'body') {
      let th; try { th = pack.get(`parts.${k}.thin`); } catch { th = null; }
      const thin = th ? Float32Array.from(th, v => v / 255) : new Float32Array(p.vertices).fill(0.2);
      if (curving) {
        // (the thinness and the curvature (1/m) in one buffer: WebGPU draws from eight at most)
        const curv = human.skinCurvature(g.attributes.position.array, g.attributes.normal.array, pack.get(`parts.${k}.index`));
        const both = new THREE.InterleavedBuffer(Float32Array.from({ length: p.vertices * 2 }, (_, i) => (i % 2 ? curv[i >> 1] : thin[i >> 1])), 2);
        g.setAttribute('thin', new THREE.InterleavedBufferAttribute(both, 1, 0)); g.setAttribute('curv', new THREE.InterleavedBufferAttribute(both, 1, 1));
      } else g.setAttribute('thin', new THREE.BufferAttribute(thin, 1));
    }
    g.setIndex(new THREE.BufferAttribute(pack.get(`parts.${k}.index`), 1));
    // the face's expression units as morph targets (sparse in the pack: the vertices they move, 0.05 mm steps)
    if (p.morph) {
      const idx = pack.get(`parts.${k}.morphIndex`), d = pack.get(`parts.${k}.morphDelta`), U = p.morph.units.length;
      g.morphAttributes.position = p.morph.units.map((name, u) => {
        const a = new Float32Array(p.vertices * 3);
        for (let j = 0; j < idx.length; j++) for (let c = 0; c < 3; c++) a[idx[j] * 3 + c] = d[(j * U + u) * 3 + c] * p.morph.step;
        const at = new THREE.BufferAttribute(a, 3); at.name = name; return at;
      });
      g.morphTargetsRelative = true;
    }
    let hasSeams = false, hasWrinkles = false, hasStain = false;
    try { const a = pack.get(`parts.${k}.seam`); g.setAttribute('seam', new THREE.BufferAttribute(a, p.seamSize ?? 3)); hasSeams = true; } catch { /* no seams */ }
    // (the look's extra per-vertex data, where the pack has it)
    for (const [nm, size] of [['hand', 4], ['stain', 1], ['tangent', 4], ['along', 1]]) {
      let a = null; try { a = pack.get(`parts.${k}.${nm}`); } catch { a = null; }
      if (a) { g.setAttribute(nm, new THREE.BufferAttribute(a, size)); if (nm === 'stain') hasStain = true; }
    }
    try { const a = pack.get(`parts.${k}.wrinkle`); g.setAttribute('wrinkle', new THREE.BufferAttribute(a, 4)); hasWrinkles = true; } catch { /* no folds */ }
    let mat = materials[p.material];
    if (!mat) {
      const M = H.materials[p.material];
      const pos = pack.get(`parts.${k}.position`);
      mat = clothMaterial({ map: tex(M.map), normalMap: tex(M.normalMap, { srgb: false }), aoMap: tex(M.aoMap, { srgb: false }), looks: M.looks,
        garment: p.garments?.length > 1 ? attribute('garment', 'float') : null, uvScale: p.uvScale ?? 2.2,
        seams: hasSeams ? attribute('seam', 'vec3') : null, wrinkles: hasWrinkles ? { attr: attribute('wrinkle', 'vec4'), act: bend } : null, body,
        wear: M.wear ?? 0, dust: M.dust ?? 0, knees: M.knees ?? 0, inside: !!(hasSeams), details: placeDetails(M.details, pos, body),
        // (a garment's seams and edges read at the pixel from its seam map: tools/people/characters.mjs)
        seamMap: M.seamMap ? { ...M.seamMap, map: tex(M.seamMap.map, { srgb: false }) } : null,
        seamStyle: M.seamStyle ?? null, stain: hasStain && M.stain ? { attr: attribute('stain', 'float'), amount: M.stain } : null, shadowOffset: M.shadowOffset ?? 0, shadowLift: M.shadowLift ?? 0 });
    }
    if (p.name === 'cap' || p.name === 'hat' || p.name.startsWith('fedora')) mat.side = THREE.DoubleSide;
    // seated, the hip's crease: the trousers' front drawn in and the hems over it out along the normal, by the bend of the
    // hip on the vertex's side (the folds' own measure: 0 standing, 1 seated or squatting; tools/people/characters.mjs)
    if (g.attributes.crease) {
      const x = positionGeometry.x, hipL = bend.element(4), hipR = bend.element(5);
      const f = select(x.greaterThan(0.03), hipL, select(x.lessThan(-0.03), hipR, max(hipL, hipR)));
      mat.positionNode = positionLocal.add(normalLocal.normalize().mul(attribute('crease', 'float').mul(f)));
    }
    const mesh = new THREE.SkinnedMesh(g, mat);
    mesh.name = p.name; mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = true;
    if (p.morph) { mesh.morphTargetInfluences = new Array(p.morph.units.length).fill(0); mesh.morphTargetDictionary = Object.fromEntries(p.morph.units.map((u, i) => [u, i])); morphed.push(mesh); }
    if (p.name === 'cornea') mesh.renderOrder = 2;
    mesh.bind(skeleton, new THREE.Matrix4());
    group.add(mesh); parts[p.name] = mesh;
    if (materials[p.material + 'Soft']) {
      // (the strand cards' soft edges: the same cards again, blended over the cut-out pass)
      const soft = new THREE.SkinnedMesh(g, materials[p.material + 'Soft']);
      soft.name = p.name + 'Soft'; soft.frustumCulled = false; soft.castShadow = false; soft.receiveShadow = true; soft.renderOrder = 1;
      soft.bind(skeleton, new THREE.Matrix4()); group.add(soft); parts[soft.name] = soft;
    }
  });
  // the shadow: one mesh of everything that casts one (body, clothes, boots, hair, hat), drawn only into the shadow
  // maps (the fire's light is a point light: six faces a frame; one draw each, not five)
  {
    const casters = H.parts.map((p, k) => [p, k]).filter(([p]) => !['eyes', 'lashes', 'brows', 'teeth', 'strands', 'tail', 'cornea', 'tongue'].includes(p.name));
    let nv = 0, ni = 0; for (const [p, k] of casters) { nv += pack.get(`parts.${k}.position`).length / 3; ni += pack.get(`parts.${k}.index`).length; }
    const P = new Float32Array(nv * 3), SI = new Uint16Array(nv * 4), SW = new Uint8Array(nv * 4), I = new Uint32Array(ni);
    let ov = 0, oi = 0;
    for (const [p, k] of casters) {
      const pos = pack.get(`parts.${k}.position`), n = pos.length / 3, idx = pack.get(`parts.${k}.index`);
      P.set(pos, ov * 3); SI.set(pack.get(`parts.${k}.skinIndex`), ov * 4); SW.set(pack.get(`parts.${k}.skinWeight`), ov * 4);
      for (let i = 0; i < idx.length; i++) I[oi + i] = idx[i] + ov;
      ov += n; oi += idx.length;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('skinIndex', new THREE.BufferAttribute(SI, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(SW, 4, true));
    g.setIndex(new THREE.BufferAttribute(I, 1));
    const m = new THREE.MeshBasicNodeMaterial({ colorWrite: false, depthWrite: false });
    const shadow = new THREE.SkinnedMesh(g, m); shadow.name = 'shadow'; shadow.frustumCulled = false; shadow.castShadow = true; shadow.receiveShadow = false;
    shadow.bind(skeleton, new THREE.Matrix4()); group.add(shadow); parts.shadow = shadow;
  }
  const actor = {
    id: H.id, header: H, rig, bones, skeleton, group, parts,
    // the bones' quaternions in their parents' frames (as rig.localQuats gives them) and the root bone's position
    setLocal(quats, rootPos) {
      for (let i = 0; i < bones.length; i++) { const q = quats[i]; bones[i].quaternion.set(q[0], q[1], q[2], q[3]); }
      if (rootPos) bones[0].position.set(rootPos[0], rootPos[1], rootPos[2]);
    },
    setFloats(q, rootPos) {   // the same from a flat Float32Array (4 per bone)
      for (let i = 0; i < bones.length; i++) bones[i].quaternion.set(q[i * 4], q[i * 4 + 1], q[i * 4 + 2], q[i * 4 + 3]);
      bones[0].position.set(rootPos[0], rootPos[1], rootPos[2]);
    },
    // each frame, after the pose: the garments' folds from the joints' bends, and the face's expression (its jaw and
    // lids as baked, the smiles, brows and mouth shapes and squints from the time and what is happening)
    update(t, ctx, anim) {
      if (anim?.q) {
        // (a joint's bend: how far its bone has turned in its parent's frame from its rest)
        const lq = anim.q, bendOf = i => { const r = lq0[i]; return 2 * Math.acos(Math.min(1, Math.abs(lq[i * 4] * r[0] + lq[i * 4 + 1] * r[1] + lq[i * 4 + 2] * r[2] + lq[i * 4 + 3] * r[3]))); };
        const R = rig.roles.sides, ar = [];
        for (const s of ['L', 'R']) ar.push(Math.min(1, Math.max(0, (bendOf(R[s].forearm) - 0.3) / 1.4)));
        for (const s of ['L', 'R']) ar.push(Math.min(1, Math.max(0, (bendOf(R[s].shin) - 0.25) / 1.2)));
        for (const s of ['L', 'R']) ar.push(Math.min(1, Math.max(0, (bendOf(R[s].thigh) - 0.4) / 1.0)));
        for (const s of ['L', 'R']) ar.push(Math.min(1, Math.max(0, (bendOf(R[s].upperarm) - 0.9) / 1.0)));
        ar.push(Math.min(1, (ar[4] + ar[5]) * 0.5 + bendOf(rig.roles.spine[1]) * 2));
        for (let i = 0; i < 9; i++) bend.array[i] = ar[i];
        if (morphed.length) {
          const cues = { lidsUp: lidsUpRest, ...(faceCues?.(t, ctx) ?? {}) };
          // (the lids are bones, baked: a blink or a squint already closes them; the closure morphs only finish a blink,
          // past any squint's angle, or a squint would close the eye twice over and leave it heavy-lidded)
          const c = faceFromBones(rig, lq, t, H.id === 'camperA' ? 3 : 7, cues), sm = x => { x = Math.min(1, Math.max(0, (x - 0.55) / 0.45)); return x * x * (3 - 2 * x); };
          const w = unitWeights({ ...c, blink: 0, blinkL: sm(c.blinkL), blinkR: sm(c.blinkR) });
          for (const m of morphed) { const inf = m.morphTargetInfluences, dict = m.morphTargetDictionary; inf.fill(0); for (const [u, v] of Object.entries(w)) if (dict[u] != null) inf[dict[u]] = v; }
          actor.face = c;
        }
      }
    },
    setFaceCues(fn) { faceCues = fn; },
  };
  // a ponytail's hang. Each frame: where it rests (from its tie, carried by the head, to its settled end on the upper
  // back, carried by the chest), followed on a damped spring (about 1.1 s a swing) that the tie's own motion throws and
  // a slow sway; its cards turned to that about the tie in the head's bind space (character/hair's turnCards), so the
  // ordinary skinning carries them. Seek-safe: a jump in time, a step back or a jump of the tie starts it at rest.
  if (hangs.length) {
    const hb = rig.roles.head, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
    const S = hangs.map(h => {
      const g = parts[h.name]?.geometry; if (!g) return null;
      const pos = g.attributes.position, nrm = g.attributes.normal, tan = g.attributes.tangent, along = g.attributes.along.array;
      for (const a of [pos, nrm, tan]) a?.setUsage?.(THREE.DynamicDrawUsage);
      return { ...h, g, pos, nrm, tan, along, restP: Float32Array.from(pos.array), restN: Float32Array.from(nrm.array), restT: tan ? Float32Array.from(tan.array) : null,
        dRest: V(...h.M.dir), tieRest: V(...h.M.tie), endRest: h.M.end ? V(...h.M.end) : null, endBone: h.M.endBone != null ? rig.index.get(h.M.endBone) : null, state: null, vel: V(), last: null, prevTie: null };
    }).filter(Boolean);
    const M4 = new THREE.Matrix4(), M5 = new THREE.Matrix4(), q = new THREE.Quaternion(), qi = new THREE.Quaternion(), tmp = V(), back = V();
    const update0 = actor.update;
    actor.update = function (t, ctx, anim) {
      update0.call(this, t, ctx, anim);
      skeleton.bones[hb].updateWorldMatrix(true, false);
      M4.multiplyMatrices(skeleton.bones[hb].matrixWorld, skeleton.boneInverses[hb]);
      q.setFromRotationMatrix(M4); qi.copy(q).invert();
      back.set(0, 0, 1).applyQuaternion(q);
      for (const h of S) {
        const tie = h.tieRest.clone().applyMatrix4(M4);
        let target;
        if (h.endRest && h.endBone != null) { skeleton.bones[h.endBone].updateWorldMatrix(true, false); M5.multiplyMatrices(skeleton.bones[h.endBone].matrixWorld, skeleton.boneInverses[h.endBone]); target = h.endRest.clone().applyMatrix4(M5).sub(tie); }
        else target = V(-back.x * 0.35, -1, -back.z * 0.35);
        if (!(target.lengthSq() > 1e-10)) target.set(0, -1, 0);
        target.normalize();
        const dt = h.last == null ? NaN : t - h.last; h.last = t;
        const jumped = !h.prevTie || h.prevTie.distanceTo(tie) > 0.05;
        if (!h.state || !(dt > 0) || dt > 0.1 || jumped) { h.state = target.clone(); h.vel.set(0, 0, 0); }
        else {
          const w = 2 * Math.PI / 1.1, z = 0.35;
          tmp.copy(target).sub(h.state).multiplyScalar(w * w).addScaledVector(h.vel, -2 * z * w);
          h.vel.addScaledVector(tmp, dt).addScaledVector(tie.clone().sub(h.prevTie), -1 / (h.M.length ?? 0.27));
          if (h.vel.length() > 6) h.vel.setLength(6);
          h.state.addScaledVector(h.vel, dt).normalize();
          // (it lags its rest line by no more than about 35 degrees)
          const lag = Math.acos(Math.min(1, Math.max(-1, h.state.dot(target))));
          if (lag > 0.6) h.state.lerp(target, 1 - 0.6 / lag).normalize();
          if (![h.state.x, h.state.y, h.state.z, h.vel.x].every(Number.isFinite)) { h.state = target.clone(); h.vel.set(0, 0, 0); }
        }
        h.prevTie = tie;
        // (into the head's bind space: the turn from the cards' rest line to where it hangs now)
        const sB = h.state.clone().applyQuaternion(qi), axis = V().crossVectors(h.dRest, sB), sn = axis.length(), angle = Math.min(1.3, Math.atan2(sn, h.dRest.dot(sB)));
        if (sn > 1e-6) axis.multiplyScalar(1 / sn); else axis.set(1, 0, 0);
        const sway = V(Math.sin(t * 2.7) * 0.004, 0, Math.sin(t * 1.9 + 1) * 0.005).applyQuaternion(qi);
        const ax = [axis.x, axis.y, axis.z];
        turnCards(h.restP, h.along, h.pos.array, { pivot: [h.tieRest.x, h.tieRest.y, h.tieRest.z], axis: ax, angle, sway: [sway.x, sway.y, sway.z] });
        turnCards(h.restN, h.along, h.nrm.array, { axis: ax, angle });
        if (h.tan) turnCards(h.restT, h.along, h.tan.array, { axis: ax, angle, stride: 4 });
        h.pos.needsUpdate = true; h.nrm.needsUpdate = true; if (h.tan) h.tan.needsUpdate = true;
        actor.hangState = { t, dt, reset: !(dt > 0) || dt > 0.1 || jumped, tie: tie.toArray(), target: target.toArray(), state: h.state.toArray(), angle };
      }
    };
  }
  let faceCues = null;
  const lq0 = lq;
  // (for looking into the look from the tools: each camper's actor by its id)
  if (typeof window !== 'undefined') (window.__peopleLook ??= {})[H.id] = actor;
  return actor;
}
