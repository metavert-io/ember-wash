// The dog's lab (dog-lab.html): the dog alone on sand under a fire's light, at dusk or by day, for looking at its body,
// its fur and its poses close up.
//   ?light=fire|dusk|day  ?at=head|eye|mouth|snout|body|pelvis|paw|tail  ?az=<deg round from its front>  ?el=<deg up>  ?dist=<m>
//   ?breed=<name | name:weight,...>  ?lineup=<name|name|...>&view=side|front (side by side, one scale)
//   ?t=<story s> (the evening's pose there; without it, standing)  ?strands=<n>  ?fur=0  ?exp=<exposure>  ?play (time runs)  ?bare (the coat
//   that grows no hair in magenta)
import * as THREE from 'three/webgpu';
import { pass, uniform, vec4 } from 'three/tsl';
import { createDogBody } from './body.js';

const q = new URLSearchParams(location.search);
const renderer = new THREE.WebGPURenderer({ antialias: false });
await renderer.init();
renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.02, 200);
const light = q.get('light') ?? 'fire';
// the fire 1.6 m ahead and to the dog's right, low; a dusk sky; or a low sun
const fire = new THREE.PointLight(0xff8a3a, light === 'day' ? 0 : 9, 0, 2); fire.position.set(-0.9, 0.35, 1.4); if (q.has('t')) fire.position.set(0, 0.35, 0); fire.castShadow = true; fire.shadow.mapSize.set(1024, 1024); fire.shadow.bias = -0.002;
const sky = new THREE.HemisphereLight(light === 'day' ? 0xbfd4ff : 0x46557a, light === 'day' ? 0x8a6d50 : 0x2a2018, light === 'day' ? 1.2 : light === 'dusk' ? 0.55 : 0.12);
scene.add(fire, sky);
if (light === 'day' || light === 'dusk') { const sun = new THREE.DirectionalLight(light === 'day' ? 0xfff1dc : 0xffb070, light === 'day' ? 3 : 0.9); sun.position.set(...(q.get('sun')?.split(',').map(Number) ?? [-4, light === 'day' ? 5 : 0.7, -3])); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2 }); scene.add(sun); }
scene.background = new THREE.Color(light === 'day' ? 0x9fb6d8 : light === 'dusk' ? 0x1c2440 : 0x05060a);
const ground = new THREE.Mesh(new THREE.CircleGeometry(8, 64), new THREE.MeshStandardNodeMaterial({ color: 0x9a7d5c, roughness: 0.95 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
const ember = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 8), new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(5, 1.6, 0.35) }));
ember.position.copy(fire.position).setY(0.06); if (light !== 'day') scene.add(ember);

// (?breed=<name | name:weight,...>: that dog, built here from Daedala's breeds; ?lineup=<names>&view=side|front: several,
// side by side at one scale (an orthographic camera), standing)
const breedOf = async spec => {
  const { dogBreed, dogSkeleton, dogBody } = await import('daedala/character/dog');
  const B = dogBreed(spec.includes(':') ? { mix: Object.fromEntries(spec.split(',').map(e => { const [k, w] = e.split(':'); return [k, +w]; })) } : spec);
  return { body: dogBody(dogSkeleton(B.proportions), { coat: B.coat, hair: B.hair }), tip: B.tip };
};
if (q.has('lineup')) {
  const names = q.get('lineup').split('|'), view = q.get('view') ?? 'side', { restPose } = await import('daedala/character/rig');
  const dogs = [];
  for (let i = 0; i < names.length; i++) {
    const d = await createDogBody(THREE, { strands: +(q.get('strands') ?? 90000), ...(await breedOf(names[i])) });
    const off = view === 'side' ? [0, 0, -i * 1.25] : [i * 0.62, 0, 0];
    // (standing as the motion stands a dog: its relaxed carriage, a moment into a hold)
    const { createDogMotion } = await import('daedala/character/dog'), M = createDogMotion(d.rig, { habits: { pant: { content: 0 } } });
    const plan = M.plan([{ t: 0, kind: 'stand', at: [off[0], off[2]], facing: 0, mood: 'content' }], { ground: () => 0, seed: 3 + i });
    const r = M.pose(plan, 6, {}); d.pose = r.pose; d.setPose(r.pose, off); d.setFace?.(r.face); scene.add(d.group); dogs.push(d);
    if (q.get('fur') === '0') d.fur.mesh.visible = false;
  }
  const n = names.length, half = view === 'side' ? n * 1.25 / 2 + 0.45 : n * 0.62 / 2 + 0.15, aspect = innerWidth / innerHeight;
  // (centred on where the dogs stand: their roots' middle)
  const mid = dogs.reduce((a, d) => a.map((v, k) => v + d.pose.root.pos[k] / n), [0, 0, 0]);
  const cam = new THREE.OrthographicCamera(-half, half, half / aspect, -half / aspect, 0.05, 50);
  if (view === 'side') { cam.position.set(6, 0.45, mid[2] + 0.45); cam.lookAt(0, 0.45, mid[2] + 0.45); }
  else { cam.position.set(mid[0], 0.45, 6); cam.lookAt(mid[0], 0.45, 0); }
  const post = new THREE.RenderPipeline(renderer), sp = pass(scene, cam);
  post.outputNode = vec4(sp.getTextureNode('output').rgb.mul(uniform(+(q.get('exp') ?? 0.9))), 1);
  window.__probe = { ready: false }; let frames = 0;
  renderer.setAnimationLoop(() => {
    // (an orthographic camera: a pixel the same size at any depth; all the strands)
    for (const d of dogs) { d.fur.U.pixel.value = (cam.top - cam.bottom) / innerHeight / 6; d.fur.setCount(d.strands, 1); d.fur.mesh.visible = q.get('fur') !== '0'; }
    document.getElementById('s').textContent = names.join(' · ');
    post.render(); if (++frames === 20) window.__probe.ready = true;
  });
  await new Promise(() => {});
}
const dog = await createDogBody(THREE, { strands: +(q.get('strands') ?? 200000), debugBare: q.has('bare'), ...(q.has('breed') ? await breedOf(q.get('breed')) : {}) });
scene.add(dog.group);
if (q.get('fur') === '0') dog.fur.mesh.visible = false;
if (q.has('furdebug')) { const { vec3 } = await import('three/tsl'); dog.fur.material.emissiveNode = vec3(2, 0, 0); dog.fur.material.needsUpdate = true; }
if (q.has('nobody')) for (const m of dog.meshes) m.visible = false;
const { restPose, fk } = await import('daedala/character/rig');
let poseAt = null;
if (q.has('t')) {
  const { createEvening } = await import('./motion.js'), { campApi } = await import('../shared/camp.js');
  const camp = campApi(await fetch('data/camp.json').then(r => r.json())), actions = await fetch('data/actions.json').then(r => r.json());
  const anim = await fetch('data/people/anim-camperA.json').then(r => (r.ok ? r.json() : null)).catch(() => null);
  const ev = createEvening(dog.rig, { actions, camp, gives: (anim?.gives ?? []).map(g => ({ actor: 'camperA', ...g })) });
  // (the lab's ground is flat at the dog's place: the dog drawn where it is in the camp, the lab's floor moved under it)
  poseAt = st => { const r = ev.at(st, {}); ground.position.set(r.anchor[0], r.anchor[1] - 0.002, r.anchor[2]); return { ...r, facingQ: [0, Math.sin(r.facing / 2), 0, Math.cos(r.facing / 2)] }; };
  window.__dogPlan = ev.plan; window.__dogEv = ev;
}
const exposure = uniform(+(q.get('exp') ?? (light === 'day' ? 0.9 : light === 'dusk' ? 1.6 : 2.2)));
const post = new THREE.RenderPipeline(renderer);
const sp = pass(scene, camera);
post.outputNode = vec4(sp.getTextureNode('output').rgb.mul(exposure), 1);
function placeCamera() {
  const W = fk(dog.rig, dog.pose ?? restPose(dog.rig)), at = q.get('at') ?? 'head';
  const bi = n => dog.rig.bones.findIndex(b => b.name === n);
  const tailOf = n => { const i = bi(n), q = W.rot[i], y = [2 * (q[0] * q[1] - q[3] * q[2]), 1 - 2 * (q[0] * q[0] + q[2] * q[2]), 2 * (q[1] * q[2] + q[3] * q[0])]; return W.pos[i].map((v, k) => v + y[k] * dog.rig.bones[i].length); };
  const tgt = at === 'eye' ? W.pos[bi('eyeL')] : at === 'mouth' ? tailOf('jaw').map((v, i) => (v + W.pos[bi('lipL')][i] + W.pos[bi('lipR')][i]) / 3) : at === 'body' ? W.pos[bi('spine2')] : at === 'paw' ? W.pos[bi('pawL')] : at === 'tail' ? W.pos[bi('tail2')] : at === 'snout' ? tailOf('head').map((v, i) => v + [0, -0.012, -0.03][i]) : at === 'pelvis' ? W.pos[bi('root')] : W.pos[bi('head')].map((v, i) => v + [0, 0.02, 0][i]);
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(new THREE.Quaternion(...(dog.facingQ ?? [0, 0, 0, 1])));
  const az = +(q.get('az') ?? 35) * Math.PI / 180, el = +(q.get('el') ?? 8) * Math.PI / 180, d = +(q.get('dist') ?? 0.7);
  const dir = fwd.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), az);
  camera.position.set(tgt[0], tgt[1], tgt[2]).add(dir.multiplyScalar(d * Math.cos(el))).add(new THREE.Vector3(0, d * Math.sin(el), 0));
  camera.lookAt(tgt[0], tgt[1], tgt[2]);
}
window.__probe = { ready: false }; window.__dogLab = dog;
let frames = 0; const T0 = performance.now();
renderer.setAnimationLoop(() => {
  const st = (q.has('t') ? +q.get('t') : 0) + (q.has('play') ? (performance.now() - T0) / 1000 : 0);
  if (poseAt) { const r = poseAt(st); dog.pose = r.pose; dog.facingQ = r.facingQ; dog.setPose(r.pose, r.anchor); dog.setFace(r.face); dog.setBreath(r.breath ?? 0); }
  else if (!dog.pose) { dog.pose = restPose(dog.rig); dog.setPose(dog.pose, [0, 0, 0]); }
  if (frames < 3 || q.has('play')) placeCamera();
  const lod = dog.setView(camera, innerHeight); if (q.get('fur') === '0') dog.fur.mesh.visible = false;
  fire.intensity = (light === 'day' ? 0 : 9) * (0.88 + 0.08 * Math.sin(st * 13.1) + 0.05 * Math.sin(st * 7.3 + 1));
  dog.fur.U.time.value = st;
  document.getElementById('s').textContent = `t ${st.toFixed(2)} · ${lod.strands} strands · fur built in ${dog.furMs.toFixed(0)} ms`;
  post.render();
  if (++frames === 20) window.__probe.ready = true;
});
