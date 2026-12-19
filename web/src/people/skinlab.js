// The skin's lab (skin-lab.html): the two campers under one light at a time, for judging their skin close up.
//   ?light=studio  a neutral white key from the front and above at 45 degrees, a dim grey fill, no colour cast
//   ?light=fire    a warm point at the fire's place (about 1900 K as an eye adapted part way sees it) and a faint night sky
//   ?light=back    a white light behind the heads, for what comes through the ears and fingers
//   ?t=<story s> (the baked pose at that time)  ?exp=<x>  ?view=faceA|faceB|handsA|handsB
// The same switches as the page for the close-up tools (window.__demo: setT, setCam).
import * as THREE from 'three/webgpu';
import { pass } from 'three/tsl';

const q = new URLSearchParams(location.search);
const renderer = new THREE.WebGPURenderer({ antialias: true });
await renderer.init();
renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = +(q.get('exp') ?? 1);
renderer.shadowMap.enabled = true;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x18181a);
const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.02, 200);

const kind = q.get('light') ?? 'studio';
const key = new THREE.DirectionalLight(0xffffff, 0), fill = new THREE.HemisphereLight(0xffffff, 0x808080, 0), point = new THREE.PointLight(0xff8a3a, 0, 25, 2);
key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0003; key.shadow.normalBias = 0.01;
key.shadow.camera.left = key.shadow.camera.bottom = -2.5; key.shadow.camera.right = key.shadow.camera.top = 2.5;
point.position.set(0, 0.35, 0); point.castShadow = true; point.shadow.bias = -0.002;
scene.add(key, key.target, fill, point);
const ground = new THREE.Mesh(new THREE.CircleGeometry(8, 64), new THREE.MeshStandardNodeMaterial({ color: 0x5a5048, roughness: 0.95 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

const { campApi } = await import('../shared/camp.js');
const camp = campApi(await fetch('data/camp.json').then(r => r.json()));
const actions = await fetch('data/actions.json').then(r => r.json());
const people = await import('./index.js');
const ctx = { THREE, camp, actions, propPose: {} };
await people.mount(scene, ctx);

// the key placed from the camera: up 45 degrees, 35 degrees to its left (studio) or behind the subject (back)
const aim = new THREE.Vector3();
function placeLights() {
  const f = aim.clone().sub(camera.position).normalize(), up = new THREE.Vector3(0, 1, 0), r = f.clone().cross(up).normalize();
  if (kind === 'studio') {
    const d = f.clone().negate().applyAxisAngle(up, 35 * Math.PI / 180).add(new THREE.Vector3(0, 1, 0)).normalize();
    key.position.copy(aim).addScaledVector(d, 3); key.target.position.copy(aim); key.intensity = 2.6; fill.intensity = 0.35;
  } else if (kind === 'back') {
    const d = f.clone().add(r.multiplyScalar(0.25)).add(new THREE.Vector3(0, 0.15, 0)).normalize();
    key.position.copy(aim).addScaledVector(d, 3); key.target.position.copy(aim); key.intensity = 3.5; fill.intensity = 0.12;
  } else { point.intensity = +(q.get('fire') ?? 22); fill.color.set(0x5b6a90); fill.groundColor.set(0x3a2a20); fill.intensity = 0.12; }
}
const views = {
  faceA: [[-0.5, 1.72, -0.7], [-0.86, 1.72, -0.86]], faceB: [[0.62, 1.47, -0.66], [0.93, 1.47, -0.83]],
  handsA: [[-0.5, 1.05, -0.6], [-0.9, 0.9, -0.95]], handsB: [[0.4, 1.0, -0.9], [0.65, 0.85, -1.2]],
};
const v = views[q.get('view') ?? 'faceA'] ?? views.faceA;
camera.position.set(...v[0]); aim.set(...v[1]); camera.lookAt(aim); placeLights();
const post = new THREE.RenderPipeline(renderer);
post.outputNode = pass(scene, camera);
let T0 = +(q.get('t') ?? 0), frames = 0;
window.__demo = { ready: false, setT(t) { T0 = t; }, setCam(x, y, z, lx, ly, lz) { camera.position.set(x, y, z); aim.set(lx, ly, lz); camera.lookAt(aim); placeLights(); } };
renderer.setAnimationLoop(() => {
  people.update(T0, ctx);
  document.getElementById('s').textContent = `${kind}  t = ${T0.toFixed(2)}`;
  post.render();
  if (++frames === 20) window.__demo.ready = true;
});
