// The fire's baked frames (tools/fire/bake-fire.mjs) and what they say at any story time t: every piece's pose (falls eased
// as they happen), every segment's state (surface temperature, char, mass, radius, flame height, ash), the fire as a whole
// (heat release, flames, lean, smoke, light, the bed of coals), and the sparks and pops. All of it is a function of t, so
// the page can jump anywhere, forward or back, and play at any speed.
import * as THREE from 'three/webgpu';

export async function loadFire(base = 'data/fire/') {
  const [doc, segBuf, heatBuf] = await Promise.all([
    fetch(base + 'fire.json').then(r => { if (!r.ok) throw new Error(`fire.json: ${r.status} (npm run bake -- fire)`); return r.json(); }),
    fetch(base + 'segs.bin').then(r => r.arrayBuffer()),
    fetch(base + 'heat.bin').then(r => (r.ok ? r.arrayBuffer() : null)).catch(() => null),
  ]);
  return createFireData(doc, new Uint8Array(segBuf), heatBuf ? new Uint8Array(heatBuf) : null);
}

const lerp = (a, b, f) => a + (b - a) * f;

export function createFireData(doc, seg, heat) {
  const S = doc.segs.count, NF = doc.segs.frames, CH = doc.segs.channels.length, frame = doc.segs.frame;
  const ch = Object.fromEntries(doc.segs.channels.map((c, i) => [c, i]));
  // (each channel's decoding by its name; Q and Tc came later, so an older bake without them still plays)
  const decOf = { Ts: v => 280 + v / 255 * 1220, Tc: v => 280 + v / 255 * 1220, flame: v => v / 255 * 1.6, Q: v => (v / 255) ** 2 * (doc.segs.qMax ?? 12), dTb: v => v / 255 * (doc.segs.dTbMax ?? 400) };
  const dec = doc.segs.channels.map(c => decOf[c] ?? (v => v / 255));
  const series = doc.series, NS = series.t.length;
  const pieces = doc.pieces.map(p => ({ ...p, root: p.root ?? p.i, died: p.died ?? Infinity }));
  // per piece: where its segments lie along it (0..1 of its length), for the shaders
  for (const p of pieces) p.segU = p.segs.map(s => ((doc.segs.y0[s] + doc.segs.y1[s]) / 2 - p.y0) / (p.y1 - p.y0));
  const segPiece = Int32Array.from(doc.segs.piece);

  // ---- the segments now: S x 6 decoded, linear between the frames either side
  const now = new Float32Array(S * CH);
  function segmentsAt(t) {
    const u = Math.max(0, Math.min(NF - 1.0001, (t - doc.t0) / frame)), i = Math.floor(u), f = u - i;
    const a = i * S * CH, b = (i + 1) * S * CH;
    for (let k = 0; k < S * CH; k++) {
      const c = k % CH;
      // (a segment that is gone in either frame is gone: no fading through a crumble)
      now[k] = lerp(dec[c](seg[a + k]), dec[c](seg[b + k]), f);
    }
    for (let s = 0; s < S; s++) { const m0 = seg[a + s * CH + ch.mass], m1 = seg[b + s * CH + ch.mass]; if (m0 === 0 || m1 === 0) now[s * CH + ch.mass] = f < 0.5 ? m0 / 255 : m1 / 255; }
    return now;
  }

  // ---- the fire as a whole now
  const idx = t => { const u = Math.max(0, Math.min(NS - 1.0001, (t - doc.t0) / series.every)); const i = Math.floor(u); return [i, u - i]; };
  const sc = (arr, t) => { const [i, f] = idx(t); return lerp(arr[i], arr[i + 1], f); };
  const v3 = (arr, t, o = 0) => { const [i, f] = idx(t); return [0, 1, 2].map(k => lerp(arr[i][o + k], arr[i + 1][o + k], f)); };
  function fireAt(t) {
    return {
      hrr: sc(series.hrr, t), hrrFlame: sc(series.hrrFlame, t), hrrGlow: sc(series.hrrGlow, t), flameHeight: sc(series.flameHeight, t), flameBase: sc(series.flameBase, t),
      D: sc(series.D, t), tilt: sc(series.tilt, t), lean: v3(series.lean, t), colourTemp: sc(series.colourTemp, t), flameTemp: sc(series.flameTemp, t),
      lumens: sc(series.lumens, t), watts: sc(series.watts, t), flickerFreq: sc(series.flickerFreq, t), flickerAmp: sc(series.flickerAmp, t),
      smokeRate: sc(series.smokeRate, t), smokeRGB: v3(series.smokeRGB, t), smokeOpacity: sc(series.smokeOpacity, t), smokeSteam: sc(series.smokeSteam, t), smokeSoot: sc(series.smokeSoot, t),
      air: sc(series.air, t), draft: sc(series.draft, t), wind: sc(series.wind, t),
      bed: { mass: sc(series.bed.mass, t), wood: sc(series.bed.wood, t), ash: sc(series.bed.ash, t), T: sc(series.bed.T, t), R: sc(series.bed.R, t), h: sc(series.bed.h, t), x: sc(series.bed.x, t), y: sc(series.bed.y, t), z: sc(series.bed.z, t), Qgas: sc(series.bed.Qgas, t) },
      lights: { flame: v3(series.lights, t, 0), glow: v3(series.lights, t, 3), top: v3(series.lights, t, 6) },
    };
  }

  // ---- a piece's pose now: its last pose before t, falling into it from the one before over its fall time (as gravity:
  // slow, then fast) with a small bounce
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
  function poseAt(p, t, outPos, outQuat) {
    const P = p.poses;
    let k = 0; while (k < P.length - 1 && P[k + 1].t <= t) k++;
    const q = P[k];
    outPos.set(...q.pos); outQuat.set(...q.quat);
    if (k > 0 && q.fall > 0 && t - q.t < q.fall) {
      const prev = P[k - 1], s = (t - q.t) / q.fall, e = s * s;
      outPos.set(lerp(prev.pos[0], q.pos[0], e), lerp(prev.pos[1], q.pos[1], e), lerp(prev.pos[2], q.pos[2], e));
      qa.set(...prev.quat); qb.set(...q.quat); outQuat.copy(qa).slerp(qb, Math.min(1, e * 1.2));
    }
    return outPos;
  }
  const alive = (p, t) => t >= p.born && t < p.died;

  // ---- sparks and pops: events with a time, a place, a count and a speed
  const bursts = doc.events.filter(e => e.kind === 'sparks').map(e => [e.t, ...e.at, e.n, e.speed]);
  const pops = doc.pops;

  // ---- the heat round the fire (radiation kW/m^2 on a body facing the fire, gas K) at a point and time
  function heatAt(p, t) {
    if (!heat) return { radiation: 0, gas: 300 };
    const H = doc.heat, n = H.nx * H.ny * H.nz, fr = Math.max(0, Math.min(H.frames - 1, Math.round((t - doc.t0) / H.every)));
    const g = (v, a, b, m) => Math.max(0, Math.min(m - 1, Math.round((v - a) / (b - a) * (m - 1))));
    const i = g(p[0], H.min[0], H.max[0], H.nx), j = g(p[1], H.min[1], H.max[1], H.ny), k = g(p[2], H.min[2], H.max[2], H.nz);
    const o = (fr * n + (j * H.nz + k) * H.nx + i) * 2;
    return { radiation: (heat[o] / 255) ** 2 * 100, gas: 280 + heat[o + 1] / 255 * 1000 };
  }
  // the hot dogs' browning now
  function hotdogAt(food, t) {
    const h = doc.hotdogs.find(x => x.food === food); if (!h || !h.samples.length) return null;
    const S2 = h.samples; let i = 0; while (i < S2.length - 1 && S2[i + 1][0] <= t) i++;
    const r = S2[i]; return t < S2[0][0] ? null : { skin: r[1], core: r[2], browning: r[3], char: r[4] };
  }

  // (one channel of one segment at one baked frame, decoded: for what is laid out once from the whole bake)
  const segAt = (f, s, c) => dec[c](seg[(Math.max(0, Math.min(NF - 1, f)) * S + s) * CH + c]);
  return { doc, raw: seg, S, CH, ch, NF, frame, segAt, pieces, segPiece, segmentsAt, fireAt, poseAt, alive, bursts, pops, heatAt, hotdogAt, gates: doc.gates, blackbody: doc.blackbody, t0: doc.t0, T_END: doc.T_END };
}
