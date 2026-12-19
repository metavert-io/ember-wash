// The page shell: the renderer and its pipeline (the scene pass at a dynamic resolution, bloom, exposure, tone mapping),
// the camera and the free flight, the panel, the frame loop and its hooks, and the perf overlay (?perf).
//   const app = await createShell()
//   app = { renderer, scene, camera, post, ui, fly, params, exposure (a uniform: the picture's gain before tone mapping),
//     onFrame(fn(dt)), addPart(name, set), start(), frame() }
// URL: ?shot hides the interface; ?scale=<pixel ratio>; ?res=<fixed resolution scale> turns dynamic resolution off;
// ?perf shows the cost overlay (?perfapi: window.__perf only); ?nobloom.
import * as THREE from 'three/webgpu';
import { pass, uniform, vec2, vec3, vec4, float, texture, uv, log, max, select, Fn, renderOutput, screenCoordinate, interleavedGradientNoise } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { createResolution } from 'daedala/perf';
import { createFly } from './camera.js';
import { createPanel } from './panel.js';
import { createPerf } from './perf.js';

export async function createShell() {
  const q = new URLSearchParams(location.search);
  if (q.has('shot')) document.body.classList.add('shot');
  const renderer = new THREE.WebGPURenderer({ antialias: false, reversedDepthBuffer: true, trackTimestamp: q.has('gpu') || q.has('perf') });
  await renderer.init();
  renderer.setPixelRatio(q.has('scale') ? +q.get('scale') : Math.min(devicePixelRatio, 1));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  document.body.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.04, 120000);
  const ui = createPanel();

  // the pipeline: the scene, bloom on what is bright (the fire, the lantern, the brightest stars), then the exposure
  const exposure = uniform(1);
  const post = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera, { samples: q.has('msaa') ? 4 : 0 });
  const col = scenePass.getTextureNode('output');
  // (bloom on the exposed picture, so its threshold means the same by day and by firelight)
  const exposed = vec4(col.rgb.mul(exposure), 1);
  // (a high threshold: small bright things bloom (flames, embers, the sun, a lantern), a bright sky does not veil the picture)
  // (bloom only up to 8 times white, so a tiny, very hot area, a last flame in a dark frame, cannot veil the whole picture;
  // ?bloomcap=<x> to try another)
  const bloomPass = bloom(vec4(exposed.rgb.min(q.has('bloomcap') ? +q.get('bloomcap') : 8), 1), 0.18, 0.35, 4.0);
  // (tone mapping and the sRGB transform here, then a triangular dither of +-1 step before the canvas's 8 bits, so the dark
  // gradients round the fire and in the night sky fall off smoothly instead of in rings)
  post.outputColorTransform = false;
  const graded = renderOutput(q.has('nobloom') ? exposed : exposed.add(bloomPass));
  const sc = screenCoordinate.xy, dither = interleavedGradientNoise(sc).add(interleavedGradientNoise(sc.add(vec2(47.3, 13.7)))).sub(1).div(255);
  post.outputNode = q.has('nodither') ? graded : vec4(graded.rgb.add(dither), graded.a);

  // ---- the meter: the frame as it was lit (before the exposure), shrunk to 64 x 36 blocks of 4 x 4 taps (each block's mean
  // log luminance, its brightest tap, its mean, and the mean of its fire-coloured taps: red over 1.5 x green, as flames and
  // coals are and stars and the lantern are not), read back every few frames, so the exposure can meter what is in view
  const MW = 64, MH = 36;
  const meterRT = new THREE.RenderTarget(MW, MH, { type: THREE.FloatType, depthBuffer: false });
  const meterMat = new THREE.NodeMaterial();
  const sceneTex = scenePass.getTexture('output');
  meterMat.fragmentNode = Fn(() => {
    const L = vec3(0.2126, 0.7152, 0.0722), acc = vec4(0, 0, 0, 0).toVar();
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      const o = vec2((i + 0.5) / 4 - 0.5, (j + 0.5) / 4 - 0.5).div(vec2(MW, MH));
      const c = texture(sceneTex, uv().add(o)).rgb, l = max(c.dot(L), 1e-9), warm = select(c.r.greaterThan(c.g.mul(1.5)), l, float(0));
      acc.assign(vec4(acc.x.add(log(l).div(16)), max(acc.y, l), acc.z.add(l.div(16)), acc.w.add(warm.div(16))));
    }
    return acc;
  })();
  const meterQuad = new THREE.QuadMesh(meterMat);
  const meter = { valid: false, avg: 0, mean: 0, p95: 0, p98: 0, p997: 0, fire997: 0, peak: 0, pending: false, frame: 0 };
  const readMeter = async () => {
    meter.pending = true;
    try {
      const d = await renderer.readRenderTargetPixelsAsync(meterRT, 0, 0, MW, MH), n = MW * MH, means = new Float32Array(n), fire = new Float32Array(n);
      let lg = 0, pk = 0;
      for (let i = 0; i < n; i++) { lg += d[i * 4]; pk = Math.max(pk, d[i * 4 + 1]); means[i] = d[i * 4 + 2]; fire[i] = d[i * 4 + 3]; }
      means.sort(); fire.sort();
      Object.assign(meter, { valid: true, avg: Math.exp(lg / n), p95: means[Math.floor(n * 0.95)], p98: means[Math.floor(n * 0.98)], p997: means[Math.floor(n * 0.997)], fire997: fire[Math.floor(n * 0.997)], peak: pk, mean: means.reduce((a, b) => a + b, 0) / n });
    } catch { /* (a lost frame) */ } finally { meter.pending = false; }
  };

  const app = {
    renderer, scene, camera, post, scenePass, bloomPass, exposure, ui, params: q, parts: {}, meter,
    hooks: [], time: { now: 0, dt: 0 },
    onFrame(fn) { app.hooks.push(fn); },
    addPart(name, set) { app.parts[name] = { set }; },
  };
  app.fly = createFly(camera, renderer.domElement, { groundAt: (x, z) => app.groundAt?.(x, z) ?? -1e9, clearance: 0.25, bounds: 30000 });
  app.fly.speed = 6;
  // dynamic resolution: the scene pass drops a step when frames run late (60 fps), and probes back up
  const fixed = q.get('res');
  app.dynres = createResolution({ min: 0.55, max: 1, step: 0.1, apply: s => scenePass.setResolutionScale(s) });
  if (fixed) scenePass.setResolutionScale(+fixed);
  addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

  let last = performance.now();
  const frame = () => {
    app.perf?.begin();
    const now = performance.now(), dtMs = now - last, dt = Math.min(0.1, dtMs / 1000); last = now;
    if (!fixed && !q.has('shot') && !app.perf) app.dynres.feed(dtMs);
    app.time.dt = dt; app.time.now += dt;
    app.fly.update(dt);
    for (const fn of app.hooks) fn(dt);
    post.render();
    // (the meter: every fourth frame, when the last reading is in)
    if (++meter.frame % 4 === 0 && !meter.pending) { renderer.setRenderTarget(meterRT); meterQuad.render(renderer); renderer.setRenderTarget(null); readMeter(); }
    app.perf?.end();
  };
  app.frame = frame;
  app.start = () => {
    if (q.has('perf') || q.has('perfapi')) { app.perf = createPerf({ renderer, parts: app.parts, show: q.has('perf'), frame }); window.__perf = app.perf; }
    renderer.setAnimationLoop(frame);
  };
  window.__app = app;
  return app;
}
