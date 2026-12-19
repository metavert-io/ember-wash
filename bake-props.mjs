// Bake the camp's made things (npm run bake -- props): cook scenes/props.ts and scenes/tent.ts and write
//   web/public/data/desert/props.glb      the chairs, the cooler, the lantern, the jug, a roasting fork, the hot dogs, the buns,
//                                         the matches and the tent's still parts (named parts, materials by name)
//   web/public/data/desert/tent-fly.*     the rainfly breathing in the camp's mean breeze: the cloth solver's run as a vertex
//                                         animation (vat, played back and forth), after its first two seconds of settling
// Each file is recorded with the nodes that made it.
import { graph, cook, closeGpu, recordOutput, writeVat } from 'daedala';
import { readFileSync, mkdirSync } from 'node:fs';
import { buildProps } from './scenes/props.ts';
import { buildTentParts, flyCloth, buildFlySheet, TENT } from './scenes/tent.ts';
import { writePack } from './tools/packwrite.mjs';

const ROOT = new URL('.', import.meta.url).pathname, OUT = ROOT + 'web/public/data/desert/';
mkdirSync(OUT, { recursive: true });
const t0 = performance.now();
const camp = JSON.parse(readFileSync(ROOT + 'web/public/data/camp.json', 'utf8'));
// the breeze's mean over the evening, the way it blows (toward), and the tent's turn (its door toward the fire)
const n = camp.wind.speed.length, toB = b => [Math.sin(b * Math.PI / 180), -Math.cos(b * Math.PI / 180)];
let wx = 0, wz = 0; for (let i = 0; i < n; i++) { const [dx, dz] = toB(camp.wind.bearing[i]); wx += dx * camp.wind.speed[i] / n; wz += dz * camp.wind.speed[i] / n; }
const yaw = Math.atan2(camp.tent.door[0], camp.tent.door[2]);
const G = graph('props-bake', g => {
  const P = buildProps(g), tent = buildTentParts(g);
  g.export('props_glb', [...P.all, tent], { file: OUT + 'props.glb', parts: 'part', material: 'mat', attributes: [] });
  const fly = flyCloth(g, { wind: [wx, 0, wz], yaw, seconds: 14 });
  g.vat('fly_vat', fly, { format: 'u16', loop: 'pingpong', range: [60, 419], every: 2, rest: 'first', normals: 'oct16' });
  g.output('props_glb', 'fly_vat', buildFlySheet(g));
});
const { values } = await cook(G, { cacheDir: ROOT + '.daedala/cache/', log: m => process.env.VERBOSE && console.log(m) });
const vat = values.get('fly_vat');
writeVat(vat, OUT + 'tent-fly');
recordOutput(OUT + 'tent-fly.json', { graph: G, nodes: ['fly_vat'] });
// the fly's strain where it settled, against the sheet as laid out (whose edges the pre-tension shortened): per point, the
// direction it is pulled tightest (in the vat's rest frame) and how slack it is across that, where wrinkles run along the
// pull (tent-fly.strain: f32 x 4 a point: tx, ty, tz, wrinkle 0..1)
{
  const sheet = values.get('fly_sheet'), Ps = sheet.P, Pr = vat.P, np = vat.pointCount, pre = 1 - TENT.tension;
  const acc = new Float64Array(np * 4), cnt = new Float64Array(np);
  for (let f = 0; f < sheet.primCount; f++) {
    const a = sheet.primStart[f], b = sheet.primStart[f + 1]; if (b - a !== 3) continue;
    const [i, j, k] = [sheet.vertPoint[a], sheet.vertPoint[a + 1], sheet.vertPoint[a + 2]];
    const sub = (P, p, q) => [P[q * 3] - P[p * 3], P[q * 3 + 1] - P[p * 3 + 1], P[q * 3 + 2] - P[p * 3 + 2]];
    // (the reference triangle in its own plane, as the rest lengths have it; the settled one likewise; F = D Dr^-1)
    const flat = (e1, e2, s) => { const l1 = Math.hypot(...e1), u = e1.map(v => v / l1), x2 = e2[0] * u[0] + e2[1] * u[1] + e2[2] * u[2], y2 = Math.hypot(e2[0] - x2 * u[0], e2[1] - x2 * u[1], e2[2] - x2 * u[2]); return [l1 * s, 0, x2 * s, y2 * s, u]; };
    const [r11, r21, r12, r22] = flat(sub(Ps, i, j), sub(Ps, i, k), pre), [d11, d21, d12, d22, u] = flat(sub(Pr, i, j), sub(Pr, i, k), 1);
    const det = r11 * r22 - r12 * r21; if (Math.abs(det) < 1e-12) continue;
    const inv = [r22 / det, -r12 / det, -r21 / det, r11 / det];
    const F = [d11 * inv[0] + d12 * inv[2], d11 * inv[1] + d12 * inv[3], d21 * inv[0] + d22 * inv[2], d21 * inv[1] + d22 * inv[3]];
    // (principal stretches: the eigen-decomposition of C = F^T F)
    const c11 = F[0] * F[0] + F[2] * F[2], c12 = F[0] * F[1] + F[2] * F[3], c22 = F[1] * F[1] + F[3] * F[3], tr = c11 + c22, dsc = Math.sqrt(Math.max(0, (c11 - c22) ** 2 / 4 + c12 * c12));
    const lmax = Math.sqrt(tr / 2 + dsc), lmin = Math.sqrt(Math.max(0, tr / 2 - dsc)), ang = 0.5 * Math.atan2(2 * c12, c11 - c22);
    // (the pull's direction in the settled triangle's plane: F applied to the reference principal direction)
    const e1 = sub(Pr, i, j), e2 = sub(Pr, i, k), n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], nl = Math.hypot(...n) || 1;
    const vx = Math.cos(ang), vy = Math.sin(ang), fx = F[0] * vx + F[1] * vy, fy = F[2] * vx + F[3] * vy, w2 = n.map(c => c / nl), v2 = [w2[1] * u[2] - w2[2] * u[1], w2[2] * u[0] - w2[0] * u[2], w2[0] * u[1] - w2[1] * u[0]];
    let t = [u[0] * fx + v2[0] * fy, u[1] * fx + v2[1] * fy, u[2] * fx + v2[2] * fy]; const tl = Math.hypot(...t) || 1; t = t.map(c => c / tl);
    const wrinkle = Math.max(0, Math.min(1, (1 - lmin) * 25)) * (lmax > 1 ? 1 : 0.4);
    for (const p of [i, j, k]) { const o = p * 4, sg = (acc[o] * t[0] + acc[o + 1] * t[1] + acc[o + 2] * t[2]) < 0 ? -1 : 1; acc[o] += t[0] * sg; acc[o + 1] += t[1] * sg; acc[o + 2] += t[2] * sg; acc[o + 3] += wrinkle; cnt[p]++; }
  }
  const out = new Float32Array(np * 4);
  for (let p = 0; p < np; p++) { const o = p * 4, l = Math.hypot(acc[o], acc[o + 1], acc[o + 2]) || 1; out[o] = acc[o] / l; out[o + 1] = acc[o + 1] / l; out[o + 2] = acc[o + 2] / l; out[o + 3] = cnt[p] ? acc[o + 3] / cnt[p] : 0; }
  let mean = 0; for (let p = 0; p < np; p++) mean += out[p * 4 + 3] / np;
  const sp = writePack(OUT, 'tent-fly.strain', { what: "the fly's strain where it settled: per point the pull's direction (vat rest frame) and how slack it is across it (wrinkle 0..1)", points: np, meanWrinkle: +mean.toFixed(3) }, [['strain', out]]);
  recordOutput(sp.json, { graph: G, nodes: ['fly_vat', 'fly_sheet'] }); recordOutput(sp.bin, { graph: G, nodes: ['fly_vat', 'fly_sheet'] });
  console.log(`props: the fly's strain, mean wrinkle ${mean.toFixed(3)}`);
}
console.log(`props: props.glb; the fly ${vat.pointCount} points, ${vat.detail.vat.frames} frames at ${vat.detail.vat.fps} fps (mean breeze ${Math.hypot(wx, wz).toFixed(2)} m/s); ${((performance.now() - t0) / 1000).toFixed(1)} s`);
await closeGpu?.();
