// Screenshots through the guided tour: the page in tour mode, a picture every few seconds (or at the beats given).
//   node tools/tourshots.mjs <base url> <out dir> [--every s] [--speed x] [--count n]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM || new URL('../package.json', import.meta.url).pathname)('playwright');
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : d; };
const every = +opt('--every', 8), speed = +opt('--speed', 1), count = +opt('--count', 12), beats = opt('--beats', '');
const [base, out] = args; mkdirSync(out, { recursive: true });
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 300)));
p.on('console', m => { if (m.type() === 'error') console.log('[error]', m.text().slice(0, 300)); });
await p.goto(`${base}?go=explore&res=1`);
for (let i = 0; i < 120; i++) { if (await p.evaluate('window.__demo?.ready').catch(() => false)) break; await p.waitForTimeout(500); }
if (beats) {
  // a picture in the middle of each beat named (or all: 'all'), jumping straight there
  const list = await p.evaluate('window.__demo.director.beats.map((b, i) => ({ i, name: b.name, dur: b.dur }))');
  for (const bt of list) {
    if (beats !== 'all' && !beats.split(',').includes(String(bt.i))) continue;
    await p.evaluate(([i, f]) => { const d = window.__demo.director; d.play(i); d.setSpeed(1); }, [bt.i]);
    await p.evaluate(([i, tb]) => { const d = window.__demo.director, B = d.beats[i]; d.seek(B.from + tb * B.rate); }, [bt.i, bt.dur * 0.55]);
    await p.waitForTimeout(2500);
    await p.screenshot({ path: `${out}/beat${String(bt.i).padStart(2, '0')}.png` });
    console.log(bt.i, bt.name, (await p.evaluate('JSON.stringify(window.__demo.info())')));
  }
} else {
  await p.evaluate(s => { window.__demo.director.play(0); window.__demo.director.setSpeed(s); }, speed);
  for (let k = 0; k < count; k++) {
    await p.waitForTimeout(every * 1000);
    await p.screenshot({ path: `${out}/tour${String(k).padStart(2, '0')}.png` });
    console.log(k, await p.evaluate('JSON.stringify({ beat: window.__demo.director.beat, ...window.__demo.info() })'));
  }
}
await b.close();
