// Ember Wash's page. This file builds the scene graph: the shell (shell/app.js), the story clock (clock.js), the
// desert (desert/*: the ground, the plants, the sky and its stars, the tent, the props, the light) and the director. The
// fire (web/src/fire/index.js), the campers (web/src/people/index.js) and the dog (web/src/dog/index.js, after the campers,
// whose heads and hands it watches through ctx.people) are mounted as modules:
//   export async function mount(scene, ctx)    once, after the desert is built
//   export function update(t, ctx)              each frame, t = story seconds (t = 0 the fire is begun; ctx.T_END the end)
// ctx = { THREE, renderer, scene, camera, app, camp (camp.json with groundAt, windAt, clockAt, piece), clock, T_END,
//   lights: { sun, sky, fire: [PointLight x3], fireShadow }, wind(t) (= camp.windAt), dt (real seconds this frame),
//   actions (actions.json: the campers' timeline), fireLight (the fire layer may set { intensity (W), colourTemp (K), points:
//   [[x, y, z, share], ...] } each frame; the page lights the scene with it), propPose (the campers' layer may set propPose[id] =
//   THREE.Matrix4 (world) for a prop in hand; the page draws the prop there), fireAdapt (the fire layer makes it: { lit, glow }
//   uniforms the page's light sets each frame, the eye's adaptation to the firelit camp: desert/light.js) }
// URL: ?go=explore|tour skips the start screen; ?t=<story s> starts there; ?h=<hours> sets the time of day; ?view=<name>;
// ?cam=x,y,z,lx,ly,lz; ?shot hides the interface; ?perf the cost overlay; ?layers=fire,people,dog (default all; none);
// ?csm=0 the sun's wide shadow map alone (no fine map near the camera), ?csmdebug tints each shadow map's share.
import * as THREE from 'three/webgpu';
import { createShell } from './shell/app.js';
import { createClock } from './clock.js';
import { campApi } from './shared/camp.js';
import { createCampsite } from './desert/campsite.js';
import { createProps } from './desert/props.js';
import { createRocks } from './desert/rocks.js';
import { SoftPointLight } from './desert/softlight.js';
import { createTerrain } from './desert/terrain.js';
import { createLitter } from './desert/litter.js';
import { createSky } from './desert/sky.js';
import { createLight } from './desert/light.js';
import { createPlants } from './desert/plants.js';
import { createDirector } from './desert/director.js';
import { sunShadows } from 'daedala/nodes/sunshadow';

const layerModules = { ...import.meta.glob('./fire/index.js'), ...import.meta.glob('./people/index.js'), ...import.meta.glob('./dog/index.js') };

const app = await createShell();
const { ui, scene, camera, params: q } = app;
window.__demo = { ready: false };
try {
  ui.progress(0.05, 'The camp…');
  const camp = campApi(await (await fetch('data/camp.json')).json());
  const json = u => fetch(u).then(r => (r.ok ? r.json() : null)).catch(() => null);
  const [actions, gates] = await Promise.all([json('data/actions.json'), json('data/fire/gates.json')]);
    const clock = createClock(camp, { t: q.has('t') ? +q.get('t') : -1200 });
  if (q.has('h')) clock.setHours(+q.get('h'));

  // ---- the lights: the sun, the sky's fill, and the fire's (three points that move with the flames; one casts shadows)
  const sun = new THREE.DirectionalLight(0xffffff, 3); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 400 });
  sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.03;
  // (close up, a fine map of the sun's shadow for the first 5 m in front of the camera, 2.3 mm a texel, handed over to the
  // wide map past it; both biased by their own texels and slopes: daedala/nodes/sunshadow. Not drawn when the camera is high
  // enough that nothing could cast into it. ?csm=0 for the wide map alone, ?csmdebug tints each map's share)
  if (q.get('csm') !== '0') {
    sun.shadow.shadowNode = sunShadows(sun, {
      camera, splits: [5], mapSize: 4096, base: { bias: 0.5, slopeBias: 1, normalBias: 1 },
      active: c => c.center.y - c.radius < (ctx.heightAt?.(c.center.x, c.center.z) ?? 0) + 14, debug: q.has('csmdebug'),
    });
  }
  const skyLight = new THREE.HemisphereLight(0xbfd4ff, 0x8a6d50, 0.6);
  // (lights with a size, as flames and coals are: see desert/softlight.js)
  const fire = [0, 1, 2].map(i => { const l = new SoftPointLight(0xff9a40, 0, 0, 2); l.radius = i === 1 ? 0.2 : 0.25; l.position.set(0, 0.35 + i * 0.1, 0); return l; });
  fire[0].castShadow = true; fire[0].shadow.mapSize.set(768, 768); fire[0].shadow.camera.near = 0.08; fire[0].shadow.camera.far = 14; fire[0].shadow.bias = -0.002; fire[0].shadow.radius = 4;
  scene.add(sun, sun.target, skyLight, ...fire);
  const ctx = {
    THREE, app, renderer: app.renderer, scene, camera, camp, clock, T_END: camp.T_END, actions,
    lights: { sun, sky: skyLight, fire, fireShadow: fire[0] }, wind: t => camp.windAt(t), dt: 0, fireLight: null, propPose: {},
  };

  // ---- the desert: the ground, the sky, the light, the camp's things, the plants
  ui.progress(0.15, 'The land…');
  const terrain = await createTerrain(ctx); scene.add(terrain.group);
  ctx.heightAt = terrain.heightAt; app.groundAt = terrain.heightAt;
  const sky = createSky(ctx); scene.add(sky.group); if (!q.has('nofog')) scene.fogNode = sky.fogNode; ctx.sky = sky;
  const light = createLight(ctx, sky);
  const props = await createProps(ctx); scene.add(props.group);
  const rocks = await createRocks(ctx); scene.add(rocks.group);
  const litter = createLitter(ctx, terrain); scene.add(litter.group);
  const site = await createCampsite(ctx); scene.add(site.group);
  ui.progress(0.3, 'The plants…');
  let plants = null;
  if (!q.has('noplants')) { try { plants = await createPlants(ctx); scene.add(plants.group); } catch (e) { console.error('plants', e); } }

  // ---- the fire, the campers and the dog
  ui.progress(0.5, 'The fire and the campers…');
  const only = q.get('layers')?.split(',');
  const layers = [];
  for (const [path, load] of Object.entries(layerModules)) {
    const name = path.split('/')[1];
    if (only && !only.includes(name)) continue;
    try { const m = await load(); await m.mount?.(scene, ctx); layers.push({ name, update: m.update ?? (() => {}) }); }
    catch (e) { console.error(`layer ${name}:`, e); ui.toast(`The ${name} layer failed to load`); }
  }
  // (the dog's steps into the ground's marks, once its layer knows them; in a worker, in the background)
  if (ctx.dogFootfalls) terrain.addPaws(ctx.dogFootfalls()).catch(e => console.warn('dog paws:', e));

  // ---- the director: the events' timeline, the tour, the captions
  const director = createDirector(ctx, { gates }); ctx.director = director;

  // ---- each frame
  app.onFrame(dt => {
    ctx.dt = dt;
    if (director.mode === 'tour') director.update(dt); else { clock.tick(dt); director.update(dt); }
    const t = clock.t;
    sky.update(t, camera, dt);
    terrain.U.sunAz.value = sky.state.sunAz; terrain.U.sunEl.value = sky.state.sunAlt; terrain.update(sky.state.sunDir, sky.state.sunAlt, camera, t);
    site.update(t);
    props.update(t, dt);
    plants?.update(t, camera);
    for (const L of layers) L.update(t, ctx);
    light.update(t, camera, dt);
    props.glow.value = light.lantern.intensity * 14;   // (the globe at about 1,500 cd/m2: a bright spot, not a sun)
  });

  // ---- the panel: the time of day (explore), the tour, what to show
  const fmt = h => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
  const timeSec = ui.section('Time of day', { order: 0 });
  const tod = timeSec.slider('From afternoon to night', { min: 14.6, max: 21.25, step: 0.01, value: clock.hours, fmt }, h => { director.stop(); clock.setHours(h); });
  timeSec.note('The fire, the campers and the sky follow the time: before about 17:55 the camp is being made; the fire is lit at 17:58.');
  setInterval(() => { tod.set(clock.hours); ui.status(`${fmt(clock.hours)} · ${director.mode === 'tour' ? director.beat ?? '' : 'explore'}`); }, 250);
  const showSec = ui.section('Show', { order: 2 });
  showSec.toggle('Captions', true, on => { director.captions = on; });
  showSec.toggle('Constellations', false, on => { sky.stars.U.lines.value = on ? 1 : 0; });
  const viewSec = ui.section('View', { order: 5 });
  viewSec.buttons([['The evening (tour)', () => { ui.hideStart(); director.play(0); }], ['Stop the tour', () => director.stop()]]);
  viewSec.note('Drag to look. W A S D to move, E and Q up and down, Shift faster, the wheel for speed. [ and ] jump between events, K plays or pauses, 1 to 4 set the speed.');
  addEventListener('keydown', e => { if (e.code === 'Escape') director.stop(); });
  app.renderer.domElement.addEventListener('pointerdown', () => { if (director.mode === 'tour') director.stop(); });

  // ---- warm the GPU before the start screen: the evening drawn once from each of the tour's shots, at the middle of its
  // story time, with the picture hidden. A material is built the first time it is drawn, and building one stalls the page
  // (for seconds on a small GPU), so every one is built here, under the loading bar, rather than in the middle of the tour
  ui.progress(0.92, 'Preparing the shaders…');
  {
    const el = app.renderer.domElement, opacity = el.style.opacity, t0 = clock.t, playing = clock.playing;
    el.style.opacity = '0'; clock.playing = false;
    for (const b of director.beats) {
      const [, eye, look] = b.keys[Math.floor(b.keys.length / 2)];
      clock.set((b.from + b.to) / 2); app.fly.pose(eye, look);
      for (let i = 0; i < 2; i++) { app.frame(); await new Promise(r => requestAnimationFrame(r)); }
    }
    clock.set(t0); clock.playing = playing; el.style.opacity = opacity;
  }

  const cam = q.get('cam')?.split(',').map(Number);
  if (cam?.length === 6) app.fly.pose(cam.slice(0, 3), cam.slice(3));
  else app.fly.pose([1.2, 1.6, -6.5], [0, 0.4, 2]);
  app.start();
  ui.progress(1); ui.ready();
  ui.onStart(mode => { ui.hideStart(); if (mode === 'tour') director.play(0); });
  if (q.get('go') || q.has('shot')) ui.hideStart();
  if (q.get('go') === 'tour') director.play(0);
  ui.hint('A sandy bench above a dry wash, a late-summer evening');
  window.__demo = { ready: true, app, ctx, clock, director, events: director.events.map(e => ({ name: e.name, t: +e.t.toFixed(1) })), setT: v => { director.stop(); clock.playing = false; clock.set(v); }, setCam: (x, y, z, lx, ly, lz) => app.fly.pose([x, y, z], [lx, ly, lz]),
    info: () => ({ t: +clock.t.toFixed(1), hours: +clock.hours.toFixed(3), sunAlt: +(sky.state.sunAlt * 57.2958).toFixed(2), exposure: +light.exposure.toPrecision(3), boost: Math.round(sky.state.boost), fire: ctx.fireLight ? +(ctx.fireLight.candela ?? 0).toPrecision(3) : null }) };
} catch (e) {
  console.error(e); ui.error(String(e?.stack ?? e)); window.__demo = { ready: false, error: String(e) };
}
