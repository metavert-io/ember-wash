// What the campers cost a frame in the real page: at each view, the people part switched off and on (twice, alternating),
// the page's own GPU timestamps, CPU time, draw calls and triangles, and the people layer's own update time.
//   node tools/people/perf-ab.mjs <base url> [name=t:x,y,z,lx,ly,lz ...]
import { createRequire } from 'node:module';
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM || new URL('../../package.json', import.meta.url).pathname)('playwright');
const [base, ...list] = process.argv.slice(2);
const DEFAULT = ['close=1300:-0.2,1.1,-0.4,-0.9,0.7,-1.4', 'fire=1000:0.4,1.3,1.9,-0.3,0.6,-1.2', 'wide=600:3.5,2.2,3.5,-0.5,0.5,-1', 'day=150:2.5,1.7,2.4,0,0.6,-0.5'];
const views = (list.length ? list : DEFAULT).map(s => { const [name, rest] = s.split('='), [t, cam] = rest.split(':'); return { name, t: +t, cam: cam.split(',').map(Number) }; });
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
await p.goto(`${base}?go=explore&shot&res=1&perfapi&gpu`);
await p.waitForFunction(() => window.__demo?.ready && window.__people?.ready && window.__perf, null, { timeout: 180000 });
await p.waitForTimeout(3000);
for (const v of views) {
  await p.evaluate(([t, c]) => { window.__demo.setT(t); window.__demo.setCam(...c); }, [v.t, v.cam]);
  await p.waitForTimeout(1500);
  const runs = { on: [], off: [] };
  for (const on of [false, true, false, true]) {
    await p.evaluate(o => window.__perf.set('people', o), on);
    await p.waitForTimeout(600);
    runs[on ? 'on' : 'off'].push(await p.evaluate(() => window.__perf.sample(90)));
  }
  const med = (a, k) => { const s = a.map(x => x[k] ?? 0).sort((x, y) => x - y); return (s[0] + s[s.length - 1]) / 2; };
  const people = await p.evaluate(() => window.__people.cpuMedian());
  const d = k => +(med(runs.on, k) - med(runs.off, k)).toFixed(2);
  console.log(v.name.padEnd(6), JSON.stringify({ gpuOn: +med(runs.on, 'gpu').toFixed(2), gpuOff: +med(runs.off, 'gpu').toFixed(2), gpu: d('gpu'), cpu: d('cpu'), calls: d('calls'), triangles: d('triangles'), peopleUpdateMs: +people.toFixed(3), fpsOn: +med(runs.on, 'fps').toFixed(0) }));
}
await b.close();
