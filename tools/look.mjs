// Screenshots of the page at named views and story times, in one headless Chromium with WebGPU, for judging the look.
//   node tools/look.mjs <base url> <out dir> [name=t:x,y,z,lx,ly,lz ...] [--wait ms] [--q extra=params]
// Without views it takes the four that matter: the wide day view, golden hour toward the saguaros, the Milky Way over the
// ranges with the fire, and the camp from the tent.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM || new URL('../package.json', import.meta.url).pathname)('playwright');

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : d; };
const wait = +opt('--wait', 6000), extra = opt('--q', '');
const [base, out, ...list] = args;
const DEFAULT = ['day=-2400:-6,4.5,-12,12,1,60', 'golden=60:-1.5,1.5,1.5,-160,12,14', 'milkyway=1250:0.4,1.35,-5.6,0,5.2,20', 'tent=1120:-5.4,1.25,-2.9,0.3,0.55,0.4'];
const views = (list.length ? list : DEFAULT).map(s => { const [name, rest] = s.split('='), [t, cam] = rest.split(':'); return { name, t: +t, cam }; });
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('console', m => { if (m.type() === 'error') console.log('[error]', m.text().slice(0, 300)); });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 400)));
const first = views[0];
await p.goto(`${base}?go=explore&shot&res=1&t=${first.t}&cam=${first.cam}${extra ? '&' + extra : ''}`);
for (let i = 0; i < 120; i++) { if (await p.evaluate('window.__demo?.ready || window.__demo?.error').catch(() => false)) break; await p.waitForTimeout(500); }
console.log('ready:', await p.evaluate('JSON.stringify({ ready: window.__demo?.ready, error: window.__demo?.error })'));
for (const v of views) {
  await p.evaluate(([t, cam]) => { const c = cam.split(',').map(Number); window.__demo.setT(t); window.__demo.setCam(...c); }, [v.t, v.cam]);
  await p.waitForTimeout(wait);
  const info = await p.evaluate('JSON.stringify(window.__demo.info?.() ?? null)').catch(() => 'null');
  await p.screenshot({ path: `${out}/${v.name}.png` });
  console.log(v.name, info);
}
await b.close();
