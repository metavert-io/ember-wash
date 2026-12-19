// The people layer's cost (node tools/people/perf.mjs <url>): the page at 1600 x 900 at a few story times, GPU and CPU
// per frame with the campers and the dog drawn and not (the desert layer's perf switch), and the layer's own CPU per frame.
import { createRequire } from 'node:module';
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM || new URL('../../package.json', import.meta.url).pathname)('playwright');
const url = process.argv[2];
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 300)));
await p.goto(url);
await p.waitForFunction(() => window.__demo?.ready && window.__people?.ready && window.__perf, null, { timeout: 120000 });
await p.waitForTimeout(4000);
for (const [t, cam] of [[45, [0.55, 0.8, 0.95, -0.2, 0.5, -0.5]], [1000, [0.3, 1.6, 2.8, -0.3, 0.5, -1.2]], [1000, [-0.15, 0.9, -0.3, -1.05, 0.9, -1.35]]]) {
  const r = await p.evaluate(async ({ t, cam }) => {
    window.__demo.setT(t); window.__demo.setCam(...cam);
    await new Promise(r => setTimeout(r, 1500));
    const on = await window.__perf.sample(90); const cpuPeople = window.__people.cpuMedian();
    window.__perf.set('people', false); await new Promise(r => setTimeout(r, 800));
    const off = await window.__perf.sample(90); window.__perf.set('people', true);
    return { on, off, cpuPeople };
  }, { t, cam });
  console.log(`t ${t}: gpu ${r.on.gpu?.toFixed(2)} ms with people, ${r.off.gpu?.toFixed(2)} without (people ${(r.on.gpu - r.off.gpu).toFixed(2)} ms); cpu ${r.on.cpu?.toFixed(2)} / ${r.off.cpu?.toFixed(2)} ms; people update ${r.cpuPeople.toFixed(3)} ms; calls ${r.on.calls} / ${r.off.calls}; fps ${r.on.fps?.toFixed(0)}`);
}
await b.close();
