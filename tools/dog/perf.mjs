// The dog's cost (node tools/dog/perf.mjs <url> [rounds]): the page at 1600 x 900, the dog's face half a metre away by
// firelight, its side two metres away at dusk, dozing two metres away, and far off. In each, rounds of frames rendered back
// to back and each waited for until the GPU is done (the page's __perf.bench), the dog drawn with its fur, without its fur,
// and not at all, interleaved; the cost is the difference of the quietest frames (the least of each round's quietest tenth:
// the GPU is shared, and others' work only ever adds time). Also the dog's own CPU per frame, its strands, draw calls and
// triangles. Needs Playwright (PLAYWRIGHT_FROM) and the page's ?perfapi.
import { createRequire } from 'node:module';
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM || new URL('../../package.json', import.meta.url).pathname)('playwright');
const url = process.argv[2], rounds = +(process.argv[3] ?? 8);
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 300)));
await p.goto(url);
await p.waitForFunction(() => window.__demo?.ready && window.__dog?.ready && window.__perf, null, { timeout: 180000 });
await p.waitForTimeout(4000);
const med = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
// (PERF_ONLY: a comma-separated list of the views' first words to measure only those, e.g. 'face,side')
const only = process.env.PERF_ONLY?.split(',');
for (const [name, t, dist, az, el, at] of [['face 0.5 m, firelight', 1000, 0.5, 15, 3, 'head'], ['side 2 m, dusk', 540, 2, 90, 8, 'body'], ['dozing 2 m', 1800, 2, 40, 20, 'body'], ['far 10 m', 1000, 10, 40, 15, 'body']].filter(v => !only || only.includes(v[0].split(' ')[0]))) {
  const r = await p.evaluate(async ({ t, dist, az, el, at, rounds }) => {
    window.__demo.setT(t);
    await new Promise(r => setTimeout(r, 300));
    const v = window.__dog.view(), f = [Math.sin(v.facing), Math.cos(v.facing)], a = az * Math.PI / 180, e = el * Math.PI / 180, c = at === 'head' ? v.head : v.body;
    const dx = f[0] * Math.cos(a) + f[1] * Math.sin(a), dz = -f[0] * Math.sin(a) + f[1] * Math.cos(a);
    window.__demo.setCam(c[0] + dx * dist * Math.cos(e), c[1] + dist * Math.sin(e), c[2] + dz * dist * Math.cos(e), c[0], c[1], c[2]);
    await new Promise(r => setTimeout(r, 1500));
    const fur = [], bare = [], off = [];
    const one = async (set, out) => { set(); await new Promise(r => setTimeout(r, 200)); out.push(await window.__perf.bench(90)); };
    for (let k = 0; k < rounds; k++) {
      await one(() => { window.__perf.set('dog', true); window.__dog.setFur(true); }, fur);
      await one(() => { window.__dog.setFur(false); }, bare);
      await one(() => { window.__dog.setFur(true); window.__perf.set('dog', false); }, off);
    }
    // (and frame by frame: the fur on, then off, then on..., the median of each pair's difference: what drifts slowly
    // between rounds cancels)
    const pairs = [], dogPairs = [];
    for (let k = 0; k < 160; k++) {
      // (the order alternating, on-off then off-on, so neither side gains from coming first)
      const on = () => window.__dog.setFur(true), offF = () => window.__dog.setFur(false);
      const pair = async (setA, setB) => { setA(); const a = await window.__perf.bench(1); setB(); const b2 = await window.__perf.bench(1); return a.ms - b2.ms; };
      pairs.push(k % 2 ? -(await pair(offF, on)) : await pair(on, offF));
      const dogOn = () => { window.__perf.set('dog', true); window.__dog.setFur(true); }, dogOff = () => window.__perf.set('dog', false);
      dogPairs.push(k % 2 ? -(await pair(dogOff, dogOn)) : await pair(dogOn, dogOff));
    }
    window.__perf.set('dog', true); window.__dog.setFur(true);
    const md = a => { const q = [...a].sort((x, y) => x - y); return q[q.length >> 1]; };
    return { fur, bare, off, pairFur: md(pairs), pairDog: md(dogPairs), cpuDog: window.__dog.cpuMedian(), strands: window.__dog.state()?.strands };
  }, { t, dist, az, el, at, rounds });
  const q = a => Math.min(...a.map(x => x.p10));
  const F = q(r.fur), B = q(r.bare), O = q(r.off);
  console.log(`${name}: frame by frame, the fur ${r.pairFur.toFixed(2)} ms and the whole dog ${r.pairDog.toFixed(2)} ms (medians of 160 pairs)`);
  console.log(`  rounds: the dog ${(F - O).toFixed(2)} ms (its fur ${(F - B).toFixed(2)}, the rest ${(B - O).toFixed(2)}); quietest frames ${F.toFixed(2)} / ${B.toFixed(2)} / ${O.toFixed(2)} ms; medians ${med(r.fur.map(x => x.ms)).toFixed(1)} / ${med(r.off.map(x => x.ms)).toFixed(1)}; strands ${r.strands}; calls ${med(r.fur.map(x => x.calls))} / ${med(r.off.map(x => x.calls))}; triangles ${(med(r.fur.map(x => x.triangles)) / 1e6).toFixed(2)}M / ${(med(r.off.map(x => x.triangles)) / 1e6).toFixed(2)}M; dog cpu ${r.cpuDog.toFixed(2)} ms`);
}
await b.close();
