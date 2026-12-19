// The dog in the page (mounted by main.js after the campers, whose heads and hands it watches through ctx.people): a
// German-shepherd-type mix (body.js: its body and its fur from Daedala's character/dog and nodes/fur; coat.js: its
// proportions and coat) living through the evening (motion.js: its actions in actions.json, by Daedala's
// character/quadruped), every pose a function of the story time, so the page can jump anywhere.
//   export async function mount(scene, ctx)    export function update(t, ctx)
// window.__dog = { ready, cpu, cpuMedian(), state(), setVisible(v), setRate(r), strands }; ctx.dogFootfalls() -> its steps
// (t, at [x, z], leg). The story's rate as the page plays it (ctx.director.rate) poses its habits in the viewer's time.
import { createDogBody } from './body.js';
import { createEvening } from './motion.js';
import { loadCamperPoints } from './campers.js';

let S = null;
export async function mount(scene, ctx) {
  const THREE = ctx.THREE;
  const dog = await createDogBody(THREE, { strands: 200000 });
  scene.add(dog.group);
  const evening = createEvening(dog.rig, { actions: ctx.actions, camp: ctx.camp, gives: ctx.people?.gives ?? [] });
  const v = new THREE.Vector3(), size = new THREE.Vector2();
  // (the campers' heads and hands at any time, from their baked motion: the dog looks back over its last moments to follow
  // a moving hand a little behind it; without it, where they are drawn now)
  const campers = ctx.people ? await loadCamperPoints() : null;
  const point = (id, part, t) => (campers && t !== undefined ? campers.at(id, part, t) : ctx.people?.point(id, part, v) ? [v.x, v.y, v.z] : null);
  S = { dog, evening, point, size, last: null };
  const cpu = [];
  window.__dog = {
    ready: true, cpu, strands: dog.strands,
    cpuMedian() { const a = [...cpu].sort((x, y) => x - y); return a[a.length >> 1] ?? 0; },
    state() { return S.last; },
    // where the dog is and faces (for cameras and checks): its head's and its middle's world points, its heading (radians:
    // the direction (sin, cos) in x, z)
    view() { const b = n => dog.bones[dog.rig.index.get(n)].getWorldPosition(new THREE.Vector3()).toArray(); return { head: b('head'), body: b('spine2'), facing: S.last?.facing ?? 0 }; },
    setVisible(on) { dog.group.visible = !!on; },
    // (for the film tools: pose it as at a playback rate, whatever the clock is doing; null gives it back to the director)
    setRate(r) { S.rateOverride = Number.isFinite(r) ? r : null; },
    // (for measuring: the fur alone off and on)
    setFur(on) { S.furOff = !on; dog.fur.mesh.visible = !!on; },
    plan: () => evening.plan.segs.map(s => ({ kind: s.kind, posture: s.posture ?? s.to ?? null, gait: s.gait ?? null, t0: +s.t0.toFixed(2), t1: Number.isFinite(s.t1) ? +s.t1.toFixed(2) : null })),
  };
  ctx.app?.addPart?.('dog', on => { dog.group.visible = !!on; });
  // the dog's steps over the evening, for the ground's prints: [{ t (when the paw comes down), at: [x, z] (world), leg }]
  // (a function of the plan, so the prints follow any change to the dog's evening)
  ctx.dogFootfalls = () => evening.plan.segs.filter(s => s.legs).flatMap(s => evening.Q.footfalls(evening.plan, s))
    .map(f => ({ t: f.t, at: [f.at[0], f.at.length > 2 ? f.at[2] : f.at[1]], leg: f.leg }));
}

export function update(t, ctx) {
  if (!S || !S.dog.group.visible) return;
  const t0 = performance.now(), { dog, evening, point } = S;
  // (the story's rate as the page plays it: the dog's habits and the turns of its head keep to the viewer's time)
  const rate = S.rateOverride ?? ctx.director?.rate ?? 1;
  const r = evening.at(t, { attention: tt => evening.attentionFor(tt, point), events: evening.eventsNear(t, point, rate), rate });
  dog.setPose(r.pose, r.anchor);
  dog.setFace(r.face);
  dog.setBreath(r.breath);
  // the fur's level of detail from what the dog covers on screen (the scene pass's own resolution)
  if (ctx.camera) {
    ctx.renderer?.getDrawingBufferSize?.(S.size);
    const scale = ctx.app?.scenePass?.getResolutionScale?.() ?? ctx.app?.dynres?.scale ?? 1;
    S.lod = dog.setView(ctx.camera, (S.size.y || innerHeight) * scale);
    if (S.furOff) dog.fur.mesh.visible = false;
  }
  dog.fur.U.time.value = t;
  const w = ctx.wind?.(t); if (w?.vec) dog.fur.U.wind.value.set(w.vec[0], w.vec[1], w.vec[2]);
  S.last = { t, rate, facing: r.facing, ...r.state, lids: r.face.lids, pant: r.face.pant, feet: r.feet.map(f => ({ leg: f.leg, planted: f.planted, y: +(f.point[1] - f.ground).toFixed(3) })), strands: S.lod?.strands ?? null };
  const c = window.__dog.cpu; c.push(performance.now() - t0); if (c.length > 120) c.shift();
}
