// What a frame costs at the views that matter, at 1600x900, scale 1 (no dynamic resolution): window.__perf.bench (frames
// rendered back to back, each waited for), medians and the 10th/90th percentiles.
//   node tools/perf.mjs <base url> [name=t:x,y,z,lx,ly,lz ...]
import { createRequire } from 'node:module';
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM || new URL('../package.json', import.meta.url).pathname)('playwright');
const [base, ...list] = process.argv.slice(2);
const DEFAULT = ['day=-2400:-6,4.5,-12,12,1,60', 'golden=60:-1.5,1.5,1.5,-160,12,14', 'milkyway=1250:0.4,1.35,-5.6,0,5.2,20', 'tent=1120:-5.4,1.25,-2.9,0.3,0.55,0.4', 'closeup=300:0.9,0.8,1.3,0,0.2,-0.2'];
const views = (list.length ? list : DEFAULT).map(s => { const [name, rest] = s.split('='), [t, cam] = rest.split(':'); return { name, t: +t, cam: cam.split(',').map(Number) }; });
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
await p.goto(`${base}?go=explore&shot&res=1&perfapi${process.env.Q ? '&' + process.env.Q : ''}`);
for (let i = 0; i < 120; i++) { if (await p.evaluate('window.__demo?.ready').catch(() => false)) break; await p.waitForTimeout(500); }
for (const v of views) {
  await p.evaluate(([t, c]) => { window.__demo.setT(t); window.__demo.setCam(...c); }, [v.t, v.cam]);
  await p.waitForTimeout(3000);
  // (two readings: the page's own loop, unthrottled (frame to frame over 240 frames), and bench (each frame waited for))
  const bench = await p.evaluate('window.__perf.bench(90)');
  const r = await p.evaluate(() => new Promise(res => { const d = []; let last = performance.now(); const tick = () => { const n = performance.now(); d.push(n - last); last = n; if (d.length < 240) requestAnimationFrame(tick); else { d.sort((a, b) => a - b); const q = k => +d[Math.floor(d.length * k)].toFixed(2); res({ median: q(0.5), p10: q(0.1), p90: q(0.9), fps: +(1000 / q(0.5)).toFixed(0) }); } }; requestAnimationFrame(tick); }));
  console.log(v.name.padEnd(10), JSON.stringify({ loop: r, bench }));
}
await b.close();
