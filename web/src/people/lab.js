// The campers' lab (people-lab.html): the two campers and the dog under a fire's light at dusk, for looking at faces,
// hands and poses close up. ?view=faceA|faceB|full|hands|low  ?t=<story s> (plays the baked timeline when there)
// ?pose=rest  ?fire=<W>  ?sun=0|1
import * as THREE from 'three/webgpu';
import { pass, uniform, vec4 } from 'three/tsl';
import { loadActor } from './actor.js';

const q = new URLSearchParams(location.search);
const renderer = new THREE.WebGPURenderer({ antialias: true });
await renderer.init();
renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = +(q.get('exp') ?? 1);
renderer.shadowMap.enabled = true;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0d14);
const camera = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 0.02, 200);

// the light: a fire at the origin (warm, flickering), a dusk sky, and optionally a low sun
const fireW = +(q.get('fire') ?? 22);
const fire = new THREE.PointLight(0xff8a3a, fireW, 25, 2); fire.position.set(0, 0.35, 0); fire.castShadow = true; fire.shadow.mapSize.set(1024, 1024); fire.shadow.bias = -0.002;
const sky = new THREE.HemisphereLight(0x5b6a90, 0x3a2a20, +(q.get('sky') ?? 0.35));
scene.add(fire, sky);
if (q.get('sun') === '1') { const sun = new THREE.DirectionalLight(0xffd9a8, 2.2); sun.position.set(...(q.get('sunPos')?.split(',').map(Number) ?? [-6, 3, -4])); sun.castShadow = true; scene.add(sun); }
const ground = new THREE.Mesh(new THREE.CircleGeometry(8, 64), new THREE.MeshStandardNodeMaterial({ color: 0x8a7258, roughness: 0.95 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
const emb = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 8), new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(4, 1.4, 0.3) }));
emb.position.set(0, 0.08, 0); scene.add(emb);

// the page module itself, with the parts of ctx it uses
const { campApi } = await import('../shared/camp.js');
const camp = campApi(await fetch('data/camp.json').then(r => r.json()));
const actions = await fetch('data/actions.json').then(r => r.json());
const people = await import('./index.js');
const ctx = { THREE, camp, actions, propPose: {} };
await people.mount(scene, ctx);
// the wood: every fuel piece as a plain round (or quarter round), in its pile until picked, in the fire once placed (the
// module draws it while it is in a hand)
const pieceById = new Map([...camp.woodpile.pieces, ...camp.kindling.pieces].map(p => [p.id, p]));
pieceById.set('tinder', { id: 'tinder', type: 'tinder', length: 0.15, diameter: 0.09, pos: camp.kindling.tinder.pos, quat: [0, 0, 0, 1] });
const woodMat = new THREE.MeshStandardNodeMaterial({ color: 0x8a6a48, roughness: 0.9 }), tinderMat = new THREE.MeshStandardNodeMaterial({ color: 0xb79b62, roughness: 1 });
const meshes = new Map();
for (const p of pieceById.values()) {
  const g = p.type === 'tinder' ? new THREE.SphereGeometry(0.06, 12, 8).scale(1.2, 0.7, 1) : p.type === 'split' ? new THREE.CylinderGeometry(p.diameter / 2, p.diameter / 2, p.length, 8, 1, false, -Math.PI / 4, Math.PI / 2) : new THREE.CylinderGeometry(p.diameter / 2, p.diameter / 2, p.length, 10);
  const m = new THREE.Mesh(g, p.type === 'tinder' ? tinderMat : woodMat); m.castShadow = true;
  m.position.set(...p.pos); m.quaternion.set(...p.quat); scene.add(m); meshes.set(p.id, m);
}
// props the desert layer would draw: the matches and the forks, where the module says
const propMesh = { matches: new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.016, 0.055), new THREE.MeshStandardNodeMaterial({ color: 0xc8a050 })), fork1: new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.95, 6), new THREE.MeshStandardNodeMaterial({ color: 0x9a9a9a, metalness: 1, roughness: 0.4 })) };
propMesh.fork2 = propMesh.fork1.clone();
for (const m of Object.values(propMesh)) { m.matrixAutoUpdate = false; m.visible = false; scene.add(m); }
const fuel = new Map(actions.fuel.map(f => [f.id, f]));
const M = new THREE.Matrix4(), O = new THREE.Matrix4(), Qq = new THREE.Quaternion(), Pv = new THREE.Vector3(), Sv = new THREE.Vector3(1, 1, 1);
function placeWood(t) {
  for (const [id, m] of meshes) {
    const f = fuel.get(id), p = pieceById.get(id);
    if (f && t >= f.tPick && t < f.tPlace) { m.visible = false; continue; }
    m.visible = true;
    if (f && t >= f.tPlace) { m.position.set(...f.pose.pos); m.quaternion.set(...f.pose.quat); }
    else { m.position.set(...p.pos); m.quaternion.set(...p.quat); }
  }
  for (const [id, m] of Object.entries(propMesh)) { const M_ = ctx.propPose[id]; m.visible = !!M_; if (M_) m.matrix.copy(M_); }
}
const views = {
  faceA: [[-0.35, 1.68, -0.62], [-0.86, 1.72, -0.86]],
  faceB: [[0.45, 1.42, -0.6], [0.93, 1.47, -0.83]],
  full: [[0, 1.2, 2.2], [0, 0.9, -0.8]],
  hands: [[-0.3, 1.0, -0.3], [-0.9, 0.9, -0.9]],
  low: [[0.0, 0.3, 0.4], [0, 0.9, -0.9]],
  headsA: [[-0.2, 1.9, -0.1], [-0.86, 1.72, -0.86]],
  headsB: [[0.3, 1.7, -0.1], [0.93, 1.5, -0.83]],
  mid: [[0.1, 1.45, 1.0], [0.0, 1.1, -0.85]],
  ring: [[1.9, 1.25, 0.9], [-0.1, 0.45, -0.35]],
  ringE: [[2.2, 1.0, -0.6], [-0.2, 0.4, -0.4]],
  ringW: [[-2.3, 1.1, 0.3], [0, 0.4, -0.4]],
  wide: [[3.2, 2.6, 3.4], [0, 0.4, 0]],
  dog: [[-0.3, 0.7, 2.4], [-1.2, 0.4, 1.3]],
  dogSide: [[-2.7, 0.6, 1.6], [-1.2, 0.4, 1.3]],
  dogFace: [[-0.75, 0.62, 0.95], [-1.13, 0.6, 1.24]],
  dogTop: [[-1.25, 2.0, 1.45], [-1.2, 0.2, 1.3]],
  seatA: [[-0.72, 1.12, -0.82], [-1.16, 1.16, -1.3]],
  seatB: [[0.42, 1.0, -1.05], [0.6, 1.05, -1.62]],
  ringN: [[0.4, 1.6, -2.6], [0, 0.3, 0]],
  kind: [[0.3, 1.4, 2.6], [1.3, 0.3, 1.0]],
  top: [[0.01, 6, 0.01], [0, 0, 0]],
};
const v = views[q.get('view') ?? 'full'] ?? views.full;
camera.position.set(...v[0]); camera.lookAt(...v[1]);
const post = new THREE.RenderPipeline(renderer);
post.outputNode = pass(scene, camera);
let t0 = performance.now(), frames = 0;
window.__probe = { ready: false };
let T0 = +(q.get('t') ?? 0);
const play = q.has('play');
// (for the close-up tools: the same switches the page has)
window.__demo = { ready: false, setT(t) { T0 = t; t0 = performance.now(); }, setCam(x, y, z, lx, ly, lz) { camera.position.set(x, y, z); camera.lookAt(lx, ly, lz); } };
renderer.setAnimationLoop(() => {
  const t = (performance.now() - t0) / 1000;
  const st = play ? T0 + t * +(q.get('rate') ?? 1) : T0;
  people.update(st, ctx);
  placeWood(st);
  document.getElementById('s').textContent = `t = ${st.toFixed(2)}`;
  fire.intensity = fireW * (0.85 + 0.1 * Math.sin(t * 13.1) + 0.06 * Math.sin(t * 7.3 + 1));
  post.render();
  if (++frames === 20) { window.__probe.ready = true; window.__demo.ready = true; }
});
