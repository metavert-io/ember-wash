// The dome tent, in its own frame (the floor's middle at the origin, the door toward +z; the page turns it to face the fire):
// two crossing poles, clipped to the inner tent every 20 cm, their ends in sleeves and webbing at the corners; the inner
// tent (its upper walls no-see-um mesh and its door cut along its D, both by the page so their edges are true curves; the
// door rolled up and tied); the bathtub floor; hook stakes; the rainfly, real cloth on the cloth solver, clipped to the poles, staked at its
// corners and guyed out at three sides, breathing in the camp's breeze, its door rolled up and toggled; baked as a vertex
// animation (vat, with 16-bit normals, so it shades by its own folds) the page plays. Inside, two sleeping pads, a
// sleeping bag and a duffel. Materials by name: inner, innerIn, floor, pole, clip, sleeve, webbing, stake,
// flyRoll, toggle, strapTail, pad, pad2, sleepingBag, duffel.
//   daedala test scenes/tent.ts
import { graph } from 'daedala';

const smooth01 = (t: number) => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };
export const TENT = { a: 1.02, H: 1.16, flyA: 1.16, flyH: 1.2, hem: 0.09, n: 48, flyN: 44, meshFrom: 0.74, guyAt: 0.949, clear: 0.03, tension: 0.025 };
// the top of the poles' arc over (x, z) on a diagonal (the inner tent's dome, the pole's centre 1.8 cm over it, its radius)
export const poleTop = (x: number, z: number) => domeAt(x * 0.999, z * 0.999, TENT.a, TENT.H) + 0.018 + 0.0048;
// the dome's height over the floor: zero at the walls' feet, H at the middle; the corners steep, as poles bend
export const domeAt = (x: number, z: number, a: number, H: number) => H * Math.pow(Math.max(0, (1 - (x / a) ** 2) * (1 - (z / a) ** 2)), 0.36);
// the door: a D on the +z panel, about a metre wide at the floor and a metre high
export const inDoor = (x: number, y: number, z: number, scale = 1) => z > 0.2 && Math.abs(x) < z && Math.abs(x) < 0.5 * scale * Math.sqrt(Math.max(0, 1 - (y / (1.02 * scale)) ** 2));

export function buildTentParts(g: any) {
  return g.once('tent-parts', () => g.generate('tent_static', { params: { T: TENT }, code: ({ kit, params }: any) => {
    const { a, H, n } = params.T, m = kit.mesh();
    const dome = (x: number, z: number) => H * Math.pow(Math.max(0, (1 - (x / a) ** 2) * (1 - (z / a) ** 2)), 0.36);
    const door = (x: number, y: number, z: number) => z > 0.2 && Math.abs(x) < z && Math.abs(x) < 0.47 * Math.sqrt(Math.max(0, 1 - (y / 0.98) ** 2));
    // the inner tent: its walls and roof as one sheet; its upper walls no-see-um mesh (one face, seen from both sides);
    // the door is not cut here: the page cuts it along its D, pixel by pixel, so its edge is a true curve
    const P: number[][][] = [];
    // (hung from the poles by its clips, it sags inward between them: nothing on the poles' lines, most mid-panel and
    // mid-height, nothing at the bathtub's top or at the crown where the poles cross)
    const sagAt = (x: number, z: number, y: number) => { const ph = Math.atan2(z, x), w = Math.cos(2 * ph) ** 2, u = Math.max(0, Math.min(1, (y - 0.1) / (H * 0.82 - 0.1))); return 0.055 * w * Math.sin(Math.PI * u) ** 1.2; };
    for (let i = 0; i <= n; i++) {
      const row: number[][] = [];
      for (let j = 0; j <= n; j++) {
        const x = -a + 2 * a * j / n, z = -a + 2 * a * i / n, y = dome(x, z) + 0.004, e = 0.01;
        const gx = (dome(x + e, z) - dome(x - e, z)) / (2 * e), gz = (dome(x, z + e) - dome(x, z - e)) / (2 * e), l = Math.hypot(gx, 1, gz), s = sagAt(x, z, y);
        row.push([x + gx / l * s, y - s / l, z + gz / l * s]);
      }
      P.push(row);
    }
    // (the mesh panels above meshFrom x H are drawn by the page too: a smooth edge, its binding sewn on)
    const I = P.map(r => r.map(p => m.vert(p)));
    m.quads(I, 'inner', { flip: true });
    m.quads(I.map(r => r.map(k => m.vert(m.P[k]))), 'innerIn', {});
    // the floor: a bathtub of heavier fabric
    m.add(kit.rbox(2 * a, 0.012, 2 * a, { r: 0.004, mat: 'floor' }), kit.M4.translate(0, 0.006, 0));
    // the poles over it, corner to corner; clipped to the inner tent every 20 cm (open C clips round the pole), in fabric
    // sleeves their last 25 cm, their tips in the corner grommets on webbing straps
    const V3 = { sub: (p: number[], q: number[]) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]], len: (p: number[]) => Math.hypot(p[0], p[1], p[2]), cross: (p: number[], q: number[]) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]] };
    const norm = (p: number[]) => { const l = V3.len(p) || 1; return p.map(v => v / l); };
    for (const s of [1, -1]) {
      const pts: number[][] = [];
      for (let k = 0; k <= 60; k++) { const u = -1 + 2 * k / 60, x = u * a * 0.995, z = s * u * a * 0.995; pts.push([x, dome(x * 0.999, z * 0.999) + 0.018, z]); }
      m.add(kit.tube(pts, 0.0048, { sides: 8, mat: 'pole' }));
      // (the arc's length, for spacing)
      const cum = [0]; for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + V3.len(V3.sub(pts[k], pts[k - 1])));
      const at = (d: number) => { let k = 1; while (k < pts.length - 1 && cum[k] < d) k++; const f = (d - cum[k - 1]) / (cum[k] - cum[k - 1]); return { p: pts[k - 1].map((v, c) => v + (pts[k][c] - v) * f), t: norm(V3.sub(pts[k], pts[k - 1])) }; };
      const L = cum[cum.length - 1];
      for (let d = 0.35; d < L - 0.34; d += 0.2) {
        const { p, t } = at(d), up = [0, 1, 0], side = norm(V3.cross(t, up)), out = norm(V3.cross(side, t)), ring: number[][] = [];
        for (let q = 0; q <= 10; q++) { const ang = (-0.7 + 1.4 * q / 10) * Math.PI + Math.PI; ring.push([0, 1, 2].map(c => p[c] + (side[c] * Math.sin(ang) + out[c] * Math.cos(ang)) * 0.0078)); }
        m.add(kit.tube(ring, 0.0016, { sides: 5, mat: 'clip' }));
        // (its foot down to the inner tent's fabric)
        m.add(kit.tube([[p[0] - out[0] * 0.0078, p[1] - out[1] * 0.0078, p[2] - out[2] * 0.0078], [p[0] - out[0] * 0.016, p[1] - out[1] * 0.016, p[2] - out[2] * 0.016]], 0.0035, { sides: 5, mat: 'clip' }));
      }
      for (const end of [0, 1]) {
        const seg = end ? pts.slice(-9) : pts.slice(0, 9);
        m.add(kit.tube(seg, 0.0095, { sides: 10, mat: 'sleeve' }));
        const tip = end ? pts[pts.length - 1] : pts[0], cx = Math.sign(tip[0]) * a, cz = Math.sign(tip[2]) * a;
        m.add(kit.tube([[tip[0], tip[1], tip[2]], [cx * 1.03, 0.012, cz * 1.03]], 0.004, { sides: 6, mat: 'pole' }));
        // the corner's webbing strap and its grommet
        m.add(kit.rbox(0.022, 0.003, 0.16, { r: 0.001, mat: 'webbing' }), kit.M4.mul(kit.M4.translate(cx * 1.04, 0.014, cz * 1.04), kit.M4.rotate('y', Math.atan2(cx, cz))));
      }
    }
    // the door's roll, at its top, and the inner door rolled to one side
    m.add(kit.tube([[-0.42, 0.98, 0.0], [0.42, 0.98, 0.0]].map(p => [p[0], p[1], 0.3 + 0.5 * (1 - (p[1] / H))]), 0.035, { sides: 10, mat: 'innerIn' }));
    // inside: two sleeping pads, a sleeping bag on one, a duffel at the back
    for (const [x, mat] of [[-0.45, 'pad'], [0.45, 'pad2']] as [number, string][]) m.add(kit.rbox(0.52, 0.04, 1.82, { r: 0.015, mat }), kit.M4.translate(x, 0.032, -0.08));
    m.add(kit.rbox(0.62, 0.12, 1.6, { r: 0.05, seg: [2, 1, 3], mat: 'sleepingBag' }), kit.M4.translate(-0.45, 0.11, -0.18));
    m.add(kit.rbox(0.55, 0.26, 0.3, { r: 0.08, seg: [2, 1, 1], mat: 'duffel' }), kit.M4.translate(0.42, 0.14, -0.78));
    // hook stakes at the corners: round aluminium, driven in at a slant away from the tent, the hook over the webbing's loop
    for (const [x, z] of [[a, a], [a, -a], [-a, a], [-a, -a]]) {
      const ox = x * 1.13, oz = z * 1.13, dx = Math.sign(x) * 0.035, dz = Math.sign(z) * 0.035;
      m.add(kit.tube([[ox + dx * 2.6, -0.16, oz + dz * 2.6], [ox + dx * 0.6, 0.0, oz + dz * 0.6], [ox, 0.03, oz], [ox - dx * 0.25, 0.042, oz - dz * 0.25], [ox - dx * 0.55, 0.03, oz - dz * 0.55]], 0.0032, { sides: 6, mat: 'stake' }));
    }
    // the rainfly's door, rolled up over its top and tied with two toggles (the fly itself is the cloth, baked apart)
    {
      const { flyA: A, flyH: Hf, hem } = params.T, flyY = (x: number, z: number) => hem + Hf * Math.pow(Math.max(0, (1 - (x / A) ** 2) * (1 - (z / A) ** 2)), 0.36) * (Hf + 0.02 - hem) / Hf;
      let z0 = 0.2; for (let it = 0; it < 40; it++) z0 += (flyY(0, z0) - 1.02) * 0.2;
      // (a soft roll: its middle drooping a little between the straps, a little flattened against the fly)
      const yAt = (x: number) => flyY(x * 0.98, z0) + 0.035, sag = (x: number) => 0.012 * Math.cos(Math.PI * x / 0.56) ** 2 * (Math.abs(x) < 0.28 ? 1 : 0.4);
      // (its girth: cinched hard where each strap wraps it, bulging between and outside the straps, easing toward its ends)
      const TIES = [-0.28, 0.28], R0 = 0.044;
      const girth = (x: number) => { let g = 1; for (const tx of TIES) g -= 0.42 * Math.exp(-(((x - tx) / 0.026) ** 2)); g += 0.1 * Math.exp(-((x / 0.16) ** 2)) + 0.07 * Math.exp(-(((Math.abs(x) - 0.42) / 0.07) ** 2)); return R0 * g * (1 - 0.25 * smooth01((Math.abs(x) - 0.46) / 0.06)); };
      const NX = 64, line: number[][] = []; for (let k = 0; k <= NX; k++) { const x = -0.52 + 1.04 * k / NX; line.push([x, yAt(x) - sag(x), z0 + 0.04]); }
      // (rolled cloth: one sheet wound two and a third turns about the roll's line, open at its ends so its layers show,
      // the coated face out; bunched in soft folds that run round it, not along it)
      const turns = 2.3, NS = 84, rows: number[][][] = [];
      for (let k = 0; k <= NS; k++) {
        const u = k / NS, th = turns * 2 * Math.PI * u, row: number[][] = [];
        // (soft: lumpier the further out a layer lies)
        for (const c of line) {
          const x = c[0], rr = (0.22 + 0.78 * u) * girth(x), bunch = 1 + (0.03 + 0.05 * u) * Math.sin(th * 2 + x * 31) * Math.sin(x * 17 + th) + 0.035 * u * Math.sin(x * 53 + th * 3);
          row.push([x, c[1] + Math.sin(th) * rr * bunch * 0.64, c[2] + Math.cos(th) * rr * bunch]);
        }
        rows.push(row);
      }
      m.grid(rows, 'flyRoll');
      for (const tx of TIES) {
        const k = Math.round((tx + 0.52) / 1.04 * NX), c = line[k], r = girth(tx);
        // a webbing strap from the fly above, wrapped tight round the roll where it cinches it (pressing in), back up under
        // it to a toggle held against the strap by its loop, the loop pulled taut
        const wrap: number[][] = []; for (let q = 0; q <= 20; q++) { const t = -Math.PI / 2 + (q / 20) * Math.PI * 2; wrap.push([tx, c[1] + Math.sin(t) * (r * 0.64 + 0.003), c[2] + Math.cos(t) * (r + 0.003)]); }
        m.add(kit.tube(wrap, 0.0035, { sides: 4, mat: 'webbing' }));
        m.add(kit.tube([[tx, c[1] + 0.075, z0 - 0.002], [tx, c[1] + 0.045, z0 + 0.012], [tx, c[1] + r * 0.64 + 0.003, c[2] - 0.002]], 0.0035, { sides: 4, mat: 'webbing' }));
        const yb = c[1] - r * 0.64 - 0.004;
        // (the toggle crosswise under the roll, its loop round it pulled into a V)
        m.add(kit.tube([[tx - 0.016, yb - 0.006, c[2] + 0.004], [tx + 0.016, yb - 0.006, c[2] + 0.004]], 0.0045, { sides: 8, mat: 'toggle', caps: true }));
        m.add(kit.tube([[tx - 0.004, yb + 0.001, c[2]], [tx - 0.009, yb - 0.006, c[2] + 0.006], [tx, yb - 0.01, c[2] + 0.008], [tx + 0.009, yb - 0.006, c[2] + 0.006], [tx + 0.004, yb + 0.001, c[2]]], 0.0016, { sides: 4, mat: 'webbing' }));
        // (and the strap's free end hanging below it, loose: the page swings it in the breeze, by how far down it is)
        const tail: number[][] = []; for (let q = 0; q <= 8; q++) { const v = q / 8; tail.push([tx + 0.004, yb - 0.012 - 0.07 * v, c[2] + 0.01 + 0.006 * v * v]); }
        m.add(kit.tube(tail, 0.0035, { sides: 4, mat: 'strapTail' }));
      }
    }
    return m.part('tent');
  } }));
}

// the rainfly: a sheet over the poles (both faces drawn by the page), its door rolled up; resting on the poles' arcs (the
// points along its diagonals pinned on the poles' tops, so their lines stand as ridges), staked at its four corners at the
// hem, held out by its guy lines at mid-height on its sides and back; pulled taut by the cloth's pre-tension
export function buildFlySheet(g: any) {
  return g.once('fly-sheet', () => g.generate('fly_sheet', { params: { T: TENT }, code: ({ params }: any) => {
    const { flyA: A, flyH: Hf, hem, flyN: n, a, H, guyAt } = params.T, P: number[] = [], pin: number[] = [], polys: number[][] = [];
    const dome = (x: number, z: number) => Hf * Math.pow(Math.max(0, (1 - (x / A) ** 2) * (1 - (z / A) ** 2)), 0.36);
    const pole = (x: number, z: number) => H * Math.pow(Math.max(0, (1 - (x * 0.999 / a) ** 2) * (1 - (z * 0.999 / a) ** 2)), 0.36) + 0.018 + 0.0048 + 0.003;
    const id: number[][] = [];
    const gj = Math.round((guyAt + A) / (2 * A) * n);
    for (let i = 0; i <= n; i++) {
      id.push([]);
      for (let j = 0; j <= n; j++) {
        const x = -A + 2 * A * j / n, z = -A + 2 * A * i / n;
        // (over each pole a band three points wide: the one on its line on its top, those beside it a little lower, as cloth
        // drapes off a round pole, so the ridge runs smooth rather than zig-zagging with the triangles)
        const off1 = Math.abs(i - j) <= 1 ? i - j : Math.abs(i - (n - j)) <= 1 ? i - (n - j) : null;
        const cx = off1 === null ? x : (i === j || i === n - j ? x : (Math.abs(i - j) <= 1 ? (x + z) / 2 : (x - z) / 2)), cz = off1 === null ? z : (i === j ? z : i === n - j ? z : (Math.abs(i - j) <= 1 ? (x + z) / 2 : (z - x) / 2));
        const onPole = off1 !== null && Math.abs(cx) < a * 0.97 && Math.abs(cz) < a * 0.97, corner = (i === 0 || i === n) && (j === 0 || j === n);
        const guy = (i === n / 2 && (j === gj || j === n - gj)) || (j === n / 2 && i === n - gj);
        const y = onPole ? pole(cx, cz) - (off1 === 0 ? 0 : 0.012) : hem + dome(x, z) * (Hf + 0.02 - hem) / Hf;
        id[i].push(P.length / 3); P.push(x, y, z);
        pin.push(onPole || corner || guy ? 1 : 0);
      }
    }
    const door = (x: number, y: number, z: number) => z > 0.2 && Math.abs(x) < z && Math.abs(x) < 0.52 * Math.sqrt(Math.max(0, 1 - (y / 1.04) ** 2));
    const cut = new Set<number>();
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const q = [id[i][j], id[i][j + 1], id[i + 1][j + 1], id[i + 1][j]];
      // (only quads wholly inside the D are cut: the page cuts the rest along the curve, pixel by pixel)
      if (q.every(v => door(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]))) { cut.add(i * n + j); continue; }
      // (each quad split along the pole line it is nearer, so both poles' ridges run along triangle edges)
      if (Math.abs(i + j + 1 - n) < Math.abs(i - j)) polys.push([q[0], q[3], q[1]], [q[1], q[3], q[2]]);
      else polys.push([q[0], q[3], q[2]], [q[0], q[2], q[1]]);
    }
    // (the points the door's cut left with no cloth round them are pinned, or they would fall for ever)
    const used = new Set<number>(); for (const f of polys) for (const v of f) used.add(v);
    for (let v = 0; v < pin.length; v++) if (!used.has(v)) pin[v] = 1;
    return { P, polys, attribs: { pin: { type: 'f32', data: pin } } };
  } }));
}

// the camp's breeze in the tent's own frame (it faces `yaw` radians from +z toward +x)
export function flyCloth(g: any, { wind, yaw, seconds = 14 }: { wind: number[], yaw: number, seconds?: number }) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const local = [wind[0] * c - wind[2] * s, 0, wind[0] * s + wind[2] * c];
  // (the inner tent, as the ground the fly cannot pass below: its dome 3 cm up, the real ground round it)
  const innerHf = g.once('inner-dome', () => g.fieldwrangle('inner_dome', g.heightfield('inner_grid', { size: [2.8, 2.8], dx: 0.02, layers: { height: '0' } }), {
    writes: ['height'], params: { T: TENT },
    code: ({ n, x, z, height, params }: any) => { const { a, H } = params.T; for (let i = 0; i < n; i++) { const q = (1 - (x[i] / a) ** 2) * (1 - (z[i] / a) ** 2); height[i] = Math.abs(x[i]) < a && Math.abs(z[i]) < a ? H * Math.pow(Math.max(0, q), 0.36) + params.T.clear : 0; } },
  }));
  return g.cloth('fly', [buildFlySheet(g), innerHf], { seconds, fps: 60, substeps: 30, density: 0.05, bend: 0.004, damping: 0.9, drag: 0.5, tension: TENT.tension, wind: local.map(v => Math.round(v * 1000) / 1000), gust: 0.55, thickness: 0.01, bakeFps: 30 });
}

export default graph('tent', g => {
  const parts = buildTentParts(g), fly = flyCloth(g, { wind: [0.55, 0, 1.5], yaw: 1.08, seconds: 6 });
  g.assert('tent_stands', parts, { expect: ['bbox.size.y > 1.2', 'bbox.size.y < 1.45', 'bbox.size.x > 2.0', 'bbox.size.x < 2.5'], values: ['bbox.size.x', 'bbox.size.y', 'prims'] });
  g.assert('fly_holds', fly, { expect: ['bbox.size.y > 1.08', 'bbox.size.y < 1.35', 'bbox.max.y < 1.35', 'frames.count > 100'], values: ['bbox.size.y', 'bbox.min.y', 'frames.count', 'points'] });
});
