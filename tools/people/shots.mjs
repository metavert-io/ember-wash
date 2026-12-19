// Screenshots of the campers in the page, many from one load: node tools/people/shots.mjs <url> <outDir> <shots.json>
// shots.json: [{ name, t, cam: [x, y, z, lx, ly, lz], wait (ms, default 900) }]. Prints the page's errors and the
// people layer's frame cost. Needs Playwright (PLAYWRIGHT_FROM: a package.json whose folder has it installed).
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
await p.waitForFunction(() => window.__demo?.ready && window.__people?.ready, null, { timeout: 120000 });
await p.waitForTimeout(3000);
for (const s of shots) {
  await p.evaluate(({ t, cam }) => { window.__demo.setT(t); if (cam) window.__demo.setCam(...cam); }, s);
  await p.waitForTimeout(s.wait ?? 900);
  await p.screenshot({ path: `${out}/${s.name}.png` });
  console.log('shot', s.name);
}
await b.close();
