// A camper's motion as a strip of frames from the real page (for judging a walk, a sit or a fidget by eye): the camera
// follows the camper's pelvis from a side, frames every 1/fps s, laid out as one contact sheet (and an mp4 with --mp4).
//   node tools/people/film.mjs <base url> <out.png> --actor camperA --t0 16.2 --t1 19.5 [--fps 6] [--az 90] [--dist 2.6]
//     [--h 0.9] [--cols 6] [--crop 700] [--mp4 out.mp4] [--fixed x,y,z,lx,ly,lz]
// az: the camera's bearing round the camper, degrees from the world's +x toward +z; h: the look-at height over the pelvis
// (m, relative); fixed: a still camera instead of following. Needs Playwright (PLAYWRIGHT_FROM).
import { createRequire } from 'node:module';
import { mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM || new URL('../../package.json', import.meta.url).pathname)('playwright');
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : d; };
const actor = opt('--actor', 'camperA'), t0 = +opt('--t0', 0), t1 = +opt('--t1', 3), fps = +opt('--fps', 6), az = +opt('--az', 90) * Math.PI / 180;
const distM = +opt('--dist', 2.6), h = +opt('--h', 0.0), cols = +opt('--cols', 6), crop = +opt('--crop', 760), mp4 = opt('--mp4', null), fixed = opt('--fixed', null);
const camH = +opt('--camh', 0.25);
const [base, out] = args;
const tmp = join(dirname(out), `.film-${process.pid}`); mkdirSync(tmp, { recursive: true });
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 400)));
await p.goto(`${base}?go=explore&shot&res=1&t=${t0}`);
await p.waitForFunction(() => window.__demo?.ready && window.__people?.ready, null, { timeout: 180000 });
await p.waitForTimeout(2500);
const n = Math.max(1, Math.round((t1 - t0) * fps)), files = [];
for (let k = 0; k <= n; k++) {
  const t = t0 + k / fps;
  await p.evaluate(({ t, actor, az, distM, h, fixed, camH }) => new Promise(res => {
    window.__demo.setT(t);
    requestAnimationFrame(() => {
      if (fixed) window.__demo.setCam(...fixed.split(',').map(Number));
      else {
        const c = window.__people.bonePos(actor, 'root');
        window.__demo.setCam(c[0] + Math.cos(az) * distM, c[1] + camH, c[2] + Math.sin(az) * distM, c[0], c[1] + h, c[2]);
      }
      requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => res())));
    });
  }), { t, actor, az, distM, h, fixed, camH });
  await p.waitForTimeout(120);
  const f = join(tmp, `f${String(k).padStart(4, '0')}.png`);
  await p.screenshot({ path: f, clip: { x: 800 - crop / 2, y: 450 - crop * 0.6, width: crop, height: crop * 1.2 } });
  files.push(f);
}
await b.close();
execFileSync('magick', ['montage', ...files.flatMap((f, i) => ['-label', `${(t0 + i / fps).toFixed(2)}`, f]), '-tile', `${cols}x`, '-geometry', '+2+2', '-pointsize', '18', '-resize', '320x', out]);
if (mp4) execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', join(tmp, 'f%04d.png'), '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', mp4]);
rmSync(tmp, { recursive: true, force: true });
console.log(`${files.length} frames -> ${out}${mp4 ? ' + ' + mp4 : ''}`);
