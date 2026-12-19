// Pictures of the dog in the page, many from one load: node tools/dog/shots.mjs <url> <outDir> <shots.json>
// shots.json: [{ name, t, cam: [x, y, z, lx, ly, lz] | null, near: { dist, az, el, at } (a camera round the dog's head:
// metres, degrees from the way it faces, degrees up; at: 'head' | 'body'), wait (ms, default 900) }]. Prints the page's
// errors and the dog layer's frame cost. Needs Playwright (PLAYWRIGHT_FROM: a package.json whose folder has it installed).
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync } from 'node:fs';
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM || new URL('../../package.json', import.meta.url).pathname)('playwright');
const [url, out, list] = process.argv.slice(2);
const shots = JSON.parse(readFileSync(list, 'utf8'));
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('[' + m.type() + ']', m.text().slice(0, 300)); });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 400)));
await p.goto(url);
await p.waitForFunction(() => window.__demo?.ready || window.__demo?.error, null, { timeout: 180000 });
await p.waitForTimeout(3000);
for (const s of shots) {
  await p.evaluate(({ t }) => window.__demo.setT(t), s);
  await p.waitForTimeout(300);
  await p.evaluate(({ cam, near }) => {
    if (cam) return window.__demo.setCam(...cam);
    // a camera round the dog: from its head (or its middle), `near.az` degrees round from the way it faces
    const v = window.__dog?.view?.(); if (!v) return;
    const at = near.at === 'body' ? v.body : v.head, f = [Math.sin(v.facing), Math.cos(v.facing)];
    const az = (near.az ?? 0) * Math.PI / 180, el = (near.el ?? 5) * Math.PI / 180, d = near.dist ?? 0.8;
    const dx = f[0] * Math.cos(az) + f[1] * Math.sin(az), dz = -f[0] * Math.sin(az) + f[1] * Math.cos(az);
    const c = { x: at[0] + dx * d * Math.cos(el), y: at[1] + d * Math.sin(el), z: at[2] + dz * d * Math.cos(el) };
    const off = near.offset ?? [0, 0, 0], look = { x: at[0] + off[0], y: at[1] + off[1], z: at[2] + off[2] };
    window.__demo.setCam(c.x, c.y, c.z, look.x, look.y, look.z);
  }, s);
  await p.waitForTimeout(s.wait ?? 900);
  await p.screenshot({ path: `${out}/${s.name}.png` });
  const cost = await p.evaluate(() => window.__dog?.cpuMedian?.() ?? null);
  console.log('shot', s.name, cost != null ? `dog cpu ${cost.toFixed(2)} ms` : '');
}
await b.close();
