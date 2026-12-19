// The campers' hair stays on their heads in the real page, through a fresh load and seeks backwards and forwards: every
// vertex of the strand cards and of a ponytail (all on the head bone; a ponytail turned each frame about its tie)
// carried as the page skins it, and its distance from the head bone; no NaN anywhere. Exit 1 on any failure.
//   node tools/people/check-hair.mjs <base url> [first t] [t,t,...] [limit m]
// Needs Playwright (PLAYWRIGHT_FROM).
import { createRequire } from 'node:module';
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM || new URL('../../package.json', import.meta.url).pathname)('playwright');
const [base, first = '80', list = '150,80,1000,540,150,1158,1300,2000,150,1158.5,1159,600,150', limitArg = '0.42'] = process.argv.slice(2);
const limit = +limitArg;
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } });
const errors = [];
p.on('pageerror', e => errors.push(String(e).slice(0, 300)));
await p.goto(`${base}?go=explore&shot&res=1&t=${first}`);
await p.waitForFunction(() => window.__demo?.ready && window.__people?.ready && window.__peopleLook, null, { timeout: 240000 });
await p.waitForTimeout(1500);
const measure = () => p.evaluate(() => {
  const out = {};
  for (const [id, A] of Object.entries(window.__peopleLook)) {
    const hb = A.rig.roles.head, bone = A.skeleton.bones[hb];
    bone.updateWorldMatrix(true, false);
    const M = bone.matrixWorld.clone().multiply(A.skeleton.boneInverses[hb]), e = M.elements, h = bone.getWorldPosition(bone.position.clone());
    for (const name of ['strands', 'tail']) {
      const g = A.parts[name]?.geometry; if (!g) continue;
      const P = g.attributes.position.array; let worst = 0, nan = 0;
      for (let i = 0; i < P.length; i += 3) {
        const x = P[i], y = P[i + 1], z = P[i + 2];
        const wx = e[0] * x + e[4] * y + e[8] * z + e[12], wy = e[1] * x + e[5] * y + e[9] * z + e[13], wz = e[2] * x + e[6] * y + e[10] * z + e[14];
        if (![wx, wy, wz].every(Number.isFinite)) { nan++; continue; }
        worst = Math.max(worst, Math.hypot(wx - h.x, wy - h.y, wz - h.z));
      }
      out[`${id}.${name}`] = { worst: +worst.toFixed(3), nan };
    }
    if (A.hangState) out[`${id}.hang`] = { angle: +A.hangState.angle.toFixed(3), reset: A.hangState.reset };
  }
  return out;
});
let fail = 0;
const check = (label, r) => {
  const bad = Object.entries(r).filter(([k, v]) => v.worst != null && (v.worst > limit || v.nan > 0));
  if (bad.length) fail++;
  console.log(`${bad.length ? 'FAIL' : 'ok  '} ${label.padEnd(16)} ${Object.entries(r).map(([k, v]) => v.worst != null ? `${k} ${v.worst} m${v.nan ? ` NaN ${v.nan}` : ''}` : `${k} ${v.angle} rad${v.reset ? ' (reset)' : ''}`).join(', ')}`);
};
check(`fresh t${first}`, await measure());
for (const t of list.split(',').map(Number)) {
  await p.evaluate(t => window.__demo.setT(t), t);
  // (right after the seek, and once settled)
  await p.waitForTimeout(300); check(`seek t${t}`, await measure());
  await p.waitForTimeout(1500); check(`  settled t${t}`, await measure());
}
await b.close();
if (errors.length) { console.log('page errors:', errors.join(' | ')); fail++; }
console.log(fail ? `hair check: ${fail} failure(s)` : `hair check: all within ${limit} m of the head, no NaN`);
process.exit(fail ? 1 : 0);
