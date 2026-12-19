// Close-ups of the campers in the real page: the camera placed from a camper's bone (head, chest, hips, knees) toward a
// direction round the camper, many shots from one load.
//   node tools/people/closeups.mjs <base url> <out dir> <shots.json>
// shots.json: [{ name, t, actor, bone, off [x, y, z] (added to the aim), az (degrees round the camper from its facing, +
//   to its left), el (degrees up, portrait and hand only), dist (m), up (m, the camera over the aim), wait (ms) }]
// bone: 'face' (in front of the face, level), 'portrait' (along the face's own forward, however the head is pitched or
//   turned: from the eyes and the mouth), 'handL' / 'handR' (the back of that hand, from its knuckles and wrist), or any
//   bone name (round the camper's facing). A bone the camper does not have skips the shot with a note.
// Needs Playwright (PLAYWRIGHT_FROM).
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync } from 'node:fs';
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM || new URL('../../package.json', import.meta.url).pathname)('playwright');
const [base, out, list] = process.argv.slice(2);
const shots = JSON.parse(readFileSync(list, 'utf8'));
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 400)));
p.on('console', m => { if (m.type() === 'error') console.log('[error]', m.text().slice(0, 300)); });
await p.goto(`${base}?go=explore&shot&res=1&t=${shots[0].t}${process.env.QUERY ?? ""}`);
await p.waitForFunction(() => window.__demo?.ready && window.__people?.ready, null, { timeout: 240000 });
await p.waitForTimeout(3000);
// (the rest skeleton of each camper, for the hands' frames)
await p.evaluate(async ids => { window.__restBones = {}; for (const id of ids) { const h = await fetch(`data/people/${id}.json`).then(r => r.json()); const H = h.header ?? h; window.__restBones[id] = Object.fromEntries(H.skeleton.bones.map(b => [b.name, b.head])); } }, [...new Set(shots.map(s => s.actor))]);
// (HIDE="camperB:tail,tailSoft;camperA:hat" hides those parts, for looking into a picture)
if (process.env.HIDE) await p.evaluate(spec => { for (const one of spec.split(';')) { const [id, names] = one.split(':'); for (const n of names.split(',')) window.__people.showPart(id, n, false); } }, process.env.HIDE);
for (const s of shots) {
  const ok = await p.evaluate(s => new Promise(res => {
    window.__demo.setT(s.t);
    requestAnimationFrame(() => {
      const P = window.__people, B = n => P.bonePos(s.actor, n);
      const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
      const nrm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
      const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      const done = () => requestAnimationFrame(() => requestAnimationFrame(() => res(true)));
      // a frame (forward f, up u, right r) turned by az round u and el round r, the camera dist along it from the aim
      const place = (aim, f, u, r) => {
        const az = (s.az ?? 0) * Math.PI / 180, el = (s.el ?? 0) * Math.PI / 180;
        let d = add(f.map(x => x * Math.cos(az)), r, -Math.sin(az));
        d = nrm(add(d.map(x => x * Math.cos(el)), u, Math.sin(el)));
        const a = add(aim, s.off ?? [0, 0, 0]), c = add(a, d, s.dist);
        window.__demo.setCam(c[0], c[1] + (s.up ?? 0), c[2], ...a);
      };
      if (s.bone === 'portrait') {
        const eL = B('eye.L'), eR = B('eye.R'), m = B('oris05') ?? B('jaw');
        if (!eL || !eR || !m) return res(false);
        const mid = eL.map((x, i) => (x + eR[i]) / 2), r = nrm(sub(eL, eR)), u0 = nrm(sub(mid, m)), f0 = nrm(cross(r, u0));
        // (the mouth lies in front of the eyeballs' centres: the line from it to them leans back about 25 degrees from the
        // face's own vertical, so the forward made from it is turned down by as much)
        const k = 25 * Math.PI / 180, f = nrm(add(f0.map(x => x * Math.cos(k)), u0, -Math.sin(k))), u = cross(f, r);
        place(add(mid, u, -0.025), f, u, r.map(x => -x));
        return done();
      }
      if (s.bone === 'handL' || s.bone === 'handR') {
        // the back of the hand: the knuckle row's plane (wrist, index and little finger knuckles) in the rest pose, its
        // normal turned away from the thumb's tip, carried into the pose by the frame those three points make
        const S = s.bone.slice(-1), names = [`wrist.${S}`, `finger2-1.${S}`, `finger5-1.${S}`, `finger1-3.${S}`, `finger3-1.${S}`];
        const now = names.map(B), rest = names.map(n => window.__restBones?.[s.actor]?.[n]);
        if (now.some(x => !x) || rest.some(x => !x)) return res(false);
        const frame = ([a, b, c]) => { const e1 = nrm(sub(b, a)), e2 = nrm(cross(e1, sub(c, a))); return [e1, e2, cross(e1, e2)]; };
        const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
        const Fr = frame(rest), Fn = frame(now);
        let d0 = Fr[1]; if (dot(d0, sub(rest[3], rest[0])) > 0) d0 = d0.map(x => -x);
        const back = nrm([0, 1, 2].reduce((acc, k) => add(acc, Fn[k], dot(d0, Fr[k])), [0, 0, 0]));
        const along = nrm(sub(now[4], now[0])), across = nrm(cross(back, along));
        place(add(now[0], sub(now[4], now[0]), 0.8), back, along, across);
        return done();
      }
      const bone = s.bone === 'head' || s.bone === 'face' ? 'head' : s.bone, c = B(bone);
      if (!c) return res(false);
      if (s.bone === 'face') {
        // in front of the face, wherever it is turned: from the head's base through the eyes, turned by az round the vertical
        const eL = B('eye.L'), eR = B('eye.R'), m = [(eL[0] + eR[0]) / 2, (eL[1] + eR[1]) / 2 + (s.off?.[1] ?? 0), (eL[2] + eR[2]) / 2];
        let d = [m[0] - c[0], 0, m[2] - c[2]]; const L_ = Math.hypot(d[0], d[2]) || 1; d = [d[0] / L_, 0, d[2] / L_];
        const az = (s.az ?? 0) * Math.PI / 180, ca = Math.cos(az), sa = Math.sin(az), dd = [d[0] * ca + d[2] * sa, 0, -d[0] * sa + d[2] * ca];
        window.__demo.setCam(m[0] + dd[0] * s.dist, m[1] + (s.up ?? 0), m[2] + dd[2] * s.dist, ...m);
        return done();
      }
      // the camper's facing: from the hips' line
      const hl = B('upperleg01.L'), hr = B('upperleg01.R'), L = [hl[0] - hr[0], 0, hl[2] - hr[2]];
      const fl = [-L[2], 0, L[0]], fn = Math.hypot(fl[0], fl[2]) || 1, f = [fl[0] / fn, 0, fl[2] / fn];
      const az = (s.az ?? 0) * Math.PI / 180, ca = Math.cos(az), sa = Math.sin(az);
      const dir = [f[0] * ca + f[2] * sa, 0, -f[0] * sa + f[2] * ca];
      const aim = [c[0] + (s.off?.[0] ?? 0), c[1] + (s.off?.[1] ?? 0), c[2] + (s.off?.[2] ?? 0)];
      window.__demo.setCam(aim[0] + dir[0] * s.dist, aim[1] + (s.up ?? 0), aim[2] + dir[2] * s.dist, ...aim);
      return done();
    });
  }), s);
  if (!ok) { console.log('skip', s.name, `(${s.actor} has no ${s.bone})`); continue; }
  await p.waitForTimeout(s.wait ?? 1200);
  await p.screenshot({ path: `${out}/${s.name}.png` });
  console.log('shot', s.name);
}
await b.close();
