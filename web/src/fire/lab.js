// The fire lab (fire-lab.html, for working on the fire's look): the fire alone on dark sand inside its ring of stones, lit
// only by itself and a faint night sky, at a story time and a view from the address:
//   ?t=<story s> ?rate=<story s a second> ?play ?cam=x,y,z,lx,ly,lz ?exp=<exposure, 120 at night: about what the page meters at
//   eye height; a close-up meters 35-65> ?light=<scale on the fire's light> ?day
import * as THREE from 'three/webgpu';
import { createShell } from '../shell/app.js';
import { campApi } from '../shared/camp.js';
import * as fire from './index.js';

const app = await createShell();
const { scene, camera, params: q } = app;
window.__demo = { ready: false };
const camp = campApi(await (await fetch('data/camp.json')).json());
app.groundAt = (x, z) => camp.groundAt(x, z);
// the ground near the fire, the ring's stones
{
  const n = 161, g = new THREE.PlaneGeometry(16, 16, n - 1, n - 1); g.rotateX(-Math.PI / 2);
  const P = g.attributes.position; for (let i = 0; i < P.count; i++) P.setY(i, camp.groundAt(P.getX(i), P.getZ(i)));
  g.computeVertexNormals();
  const ground = new THREE.Mesh(g, new THREE.MeshStandardNodeMaterial({ color: 0xa98a66, roughness: 0.97 })); ground.receiveShadow = true; scene.add(ground);
  const stone = new THREE.MeshStandardNodeMaterial({ color: 0x8c8278, roughness: 0.9 });
  for (const s of camp.ring.stones) { const m = new THREE.Mesh(new THREE.DodecahedronGeometry(1, 1), stone); m.scale.set(s.size[0] / 2, s.size[1] / 2, s.size[2] / 2); m.position.set(...s.pos); m.rotation.y = s.yaw * Math.PI / 180; m.castShadow = m.receiveShadow = true; scene.add(m); }
}
const day = q.has('day');
scene.background = day ? new THREE.Color(0x7fa4d8) : new THREE.Color(0.00002, 0.00004, 0.0001);
const sky = new THREE.HemisphereLight(day ? 0xbfd4ff : 0x1a2440, 0x2a2018, day ? 1.2 : 0.04); scene.add(sky);
if (day) { const sun = new THREE.DirectionalLight(0xfff0dd, 2.5); sun.position.set(30, 20, 40); scene.add(sun); }
const lights = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xff9a40, 0, 40, 2); scene.add(l); return l; });
lights[0].castShadow = true; lights[0].shadow.mapSize.set(1024, 1024); lights[0].shadow.camera.near = 0.05; lights[0].shadow.bias = -0.002;
const clock = { t: +(q.get('t') ?? 600), rate: +(q.get('rate') ?? 1), playing: q.has('play') };
const ctx = { THREE, app, renderer: app.renderer, scene, camera, camp, clock, T_END: camp.T_END, lights: { sky, fire: lights }, wind: t => camp.windAt(t), dt: 0, fireLight: null };
await fire.mount(scene, ctx);
const cam = q.get('cam')?.split(',').map(Number) ?? [0.7, 0.55, -1.1, 0, 0.2, 0];
app.fly.pose(cam.slice(0, 3), cam.slice(3, 6));
const exp = +(q.get('exp') ?? (day ? 1 : 120)), lightScale = +(q.get('light') ?? 1);
app.exposure.value = exp;
app.onFrame(dt => {
  ctx.dt = dt; if (clock.playing) clock.t = Math.min(camp.T_END, clock.t + dt * clock.rate);
  fire.update(clock.t, ctx);
  const F = ctx.fireLight;
  if (F) lights.forEach((l, i) => { const p = F.points[i]; l.position.set(p[0], p[1], p[2]); l.intensity = F.candela * p[3] * lightScale; l.color.setRGB(...F.rgb); });
  app.exposure.value = exp;
  document.getElementById('status').textContent = `t ${clock.t.toFixed(1)} s`;
});
app.start();
window.__demo = { ready: true, app, ctx, clock, setT: v => { clock.t = v; } };
