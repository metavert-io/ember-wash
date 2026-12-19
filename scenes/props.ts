// The camp's made things, modelled with generate's kit, each in its own frame (its foot at the origin, its front toward
// +z) and written to one glTF file of named parts that the page places from camp.json: two folding camp chairs, a cooler,
// an LED lantern, a water jug, the roasting forks (along +y, handle to tines), the hot-dog pack, the buns, a box of matches.
// All invented and unbranded. Materials by name: tube, fabric, fabric2, trim, cap, shell, lid, latch, rope, globe, rubber, button,
// jug, jugCap, tray, frank, film, bun, tie,
// steel, wood, forkSteel, forkWood, pack, bag, card, striker.
//   daedala test scenes/props.ts
//   npm run daedala -- render scenes/props.ts chair --view persp
import { graph } from 'daedala';
import { FORK_LENGTH } from './layout.ts';

// a folding quad chair: a steel-tube frame of X braces, a sagging fabric seat and back, arm straps, a cup holder
const CHAIR = ({ kit, params }: any) => {
  const { V } = kit, m = kit.mesh(), r = 0.0095, H = 0.44, W = 0.27, F = 0.22, B = -0.22;
  const T = (pts: number[][], rad = r) => m.add(kit.tube(pts, rad, { sides: 8, mat: 'tube', caps: true }));
  // legs: front pair and back pair, a little splayed
  const legs = [[W + 0.02, F + 0.03], [-W - 0.02, F + 0.03], [W + 0.02, B - 0.03], [-W - 0.02, B - 0.03]];
  const seatC = [[W, F], [-W, F], [W, B], [-W, B]];
  legs.forEach(([x, z], i) => { const [sx, sz] = seatC[i]; T([[x, 0.012, z], [sx, H, sz]]); m.add(kit.lathe([[0, 0], [0.014, 0], [0.014, 0.022], [0.009, 0.03], [0, 0.03]], 8, { mat: 'cap' }), kit.M4.translate(x, 0, z)); });
  // X braces on the front, the back and the sides
  const X = (a: number[], b: number[], c: number[], d: number[]) => { T([a, b], 0.007); T([c, d], 0.007); };
  X([W, 0.06, F + 0.02], [-W, H - 0.06, F], [-W, 0.06, F + 0.02], [W, H - 0.06, F]);
  X([W, 0.06, B - 0.02], [-W, H - 0.06, B], [-W, 0.06, B - 0.02], [W, H - 0.06, B]);
  for (const s of [1, -1]) X([s * W, 0.06, F], [s * W, H - 0.06, B], [s * W, 0.06, B], [s * W, H - 0.06, F]);
  // (the pivots where each X crosses: a rivet through both tubes, its domed head each side)
  const rivet = (c: number[], axis: string) => m.add(kit.lathe([[0, -0.016], [0.0055, -0.016], [0.0065, -0.012], [0.0035, -0.01], [0.0035, 0.01], [0.0065, 0.012], [0.0055, 0.016], [0, 0.016]], 10, { mat: 'steel', axis }), kit.M4.translate(c[0], c[1], c[2]));
  rivet([0, H / 2, F + 0.01], 'z'); rivet([0, H / 2, B - 0.01], 'z'); rivet([W, H / 2, (F + B) / 2], 'x'); rivet([-W, H / 2, (F + B) / 2], 'x');
  // the seat rails, the back's uprights leaning back, the arms
  T([[W, H, F], [W, H, B]]); T([[-W, H, F], [-W, H, B]]);
  const lean = 0.12, top = 0.94;
  for (const s of [1, -1]) {
    T([[s * W, H, B], [s * (W - 0.01), top, B - lean]]);
    T([[s * (W + 0.03), H + 0.2, F - 0.02], [s * (W + 0.03), H + 0.2, B - 0.04], [s * W, H + 0.2, B - 0.045]], 0.008);
    T([[s * (W + 0.03), H + 0.2, F - 0.02], [s * W, H, F]], 0.008);
  }
  // fabric: the seat sags between its rails, the back between its uprights (two layers apart, so both faces show)
  // (fine enough for the page to deepen the seat's sag under a sitter and let it relax: desert/propmats.js chair())
  const seat: number[][][] = [], back: number[][][] = [];
  const nu = 16, nv = 14;
  for (let i = 0; i <= nv; i++) {
    const v = i / nv, rowS: number[][] = [], rowB: number[][] = [];
    for (let j = 0; j <= nu; j++) {
      const u = j / nu, x = -W + 2 * W * u, sag = 0.055 * Math.sin(Math.PI * u) * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, v * 1.1)));
      rowS.push([x, H - sag + 0.005, F - (F - B) * v]);
      const y = H + 0.02 + (top - H - 0.04) * v, z = B - lean * (y - H) / (top - H) - 0.035 * Math.sin(Math.PI * u) * Math.sin(Math.PI * (0.15 + 0.7 * v));
      rowB.push([x * 0.98, y, z]);
    }
    seat.push(rowS); back.push(rowB);
  }
  m.grid(seat, params.fabric); m.grid(back, params.fabric);
  // (the seat's sides sewn into sleeves round its rails, the back's round its uprights: the cloth wrapped round the tube)
  for (const sx of [1, -1]) {
    m.add(kit.tube([[sx * W, H + 0.001, F - 0.01], [sx * W, H + 0.001, B + 0.01]], r + 0.0035, { sides: 10, mat: params.fabric, caps: false }));
    m.add(kit.tube([[sx * W, H + 0.03, B - lean * 0.03 / (top - H)], [sx * (W - 0.01), top - 0.02, B - lean * (top - 0.02 - H) / (top - H)]], r + 0.0035, { sides: 10, mat: params.fabric, caps: false }));
  }
  // (the cloth's other face)
  m.grid(seat.map(r2 => r2.slice().reverse().map(p => [p[0], p[1] - 0.004, p[2]])), params.fabric);
  m.grid(back.map(r2 => r2.slice().reverse().map(p => [p[0], p[1], p[2] - 0.004])), params.fabric);
  // arm straps and the cup holder on the right arm
  for (const s of [1, -1]) m.add(kit.rbox(0.05, 0.008, F - B + 0.02, { r: 0.003, mat: 'trim' }), kit.M4.translate(s * (W + 0.03), H + 0.212, (F + B) / 2 - 0.02));
  m.add(kit.lathe([[0.0, 0], [0.04, 0], [0.045, 0.1], [0.043, 0.1], [0.038, 0.004], [0, 0.004]], 14, { mat: 'trim' }), kit.M4.translate(W + 0.085, H + 0.12, F - 0.06));
  return m;
};

// a cooler: a rounded shell, its lid, moulded handles, two rubber latches, a drain plug
const COOLER = ({ kit }: any) => {
  const m = kit.mesh(), L = 0.64, Hh = 0.36, D = 0.4;
  m.add(kit.rbox(L, Hh, D, { r: 0.035, seg: [3, 2, 2], mat: 'shell' }), kit.M4.translate(0, Hh / 2, 0));
  m.add(kit.rbox(L + 0.012, 0.06, D + 0.012, { r: 0.025, seg: [3, 1, 2], mat: 'lid' }), kit.M4.translate(0, Hh + 0.028, 0));
  for (const s of [1, -1]) {
    m.add(kit.rbox(0.03, 0.05, 0.16, { r: 0.01, mat: 'latch' }), kit.M4.translate(s * (L / 2 + 0.012), Hh - 0.06, 0));
    m.add(kit.rbox(0.035, 0.09, 0.025, { r: 0.008, mat: 'latch' }), kit.M4.translate(s * 0.2, Hh - 0.02, D / 2 + 0.01));
  }
  m.add(kit.lathe([[0.012, 0], [0.014, 0], [0.014, 0.012], [0, 0.014]], 10, { mat: 'latch', axis: 'x' }), kit.M4.translate(L / 2 - 0.004, 0.035, 0.12));
  // the front latches' T heads over their keepers moulded into the shell
  for (const sx of [1, -1]) {
    m.add(kit.rbox(0.06, 0.018, 0.022, { r: 0.006, mat: 'latch' }), kit.M4.translate(sx * 0.2, Hh + 0.03, D / 2 + 0.012));
    m.add(kit.rbox(0.05, 0.014, 0.014, { r: 0.004, mat: 'shell' }), kit.M4.translate(sx * 0.2, Hh - 0.075, D / 2 + 0.006));
  }
  // the lid's hinges at the back: moulded knuckles on a steel pin
  for (const sx of [1, -1]) {
    m.add(kit.lathe([[0.011, -0.05], [0.011, 0.05]], 12, { mat: 'lid', axis: 'x' }), kit.M4.translate(sx * 0.18, Hh + 0.004, -D / 2 - 0.006));
    m.add(kit.lathe([[0.003, -0.06], [0.003, 0.06]], 6, { mat: 'steel', axis: 'x' }), kit.M4.translate(sx * 0.18, Hh + 0.004, -D / 2 - 0.006));
  }
  // rope handles at the ends: a loop of braided rope through two moulded lugs
  for (const sx of [1, -1]) {
    const loop: number[][] = []; for (let k = 0; k <= 18; k++) { const u = k / 18, z = -0.08 + 0.16 * u; loop.push([sx * (L / 2 + 0.03 + 0.012 * Math.sin(Math.PI * u)), Hh - 0.1 - 0.035 * Math.sin(Math.PI * u), z]); }
    m.add(kit.tube(loop, 0.005, { sides: 8, mat: 'rope', caps: true }));
  }
  return m;
};

// an LED lantern: a ribbed base, a frosted globe, a cap, a wire bail handle
const LANTERN = ({ kit }: any) => {
  const m = kit.mesh();
  m.add(kit.lathe([[0, 0], [0.058, 0], [0.062, 0.006], [0.062, 0.045], [0.052, 0.05], [0, 0.05]], 20, { mat: 'rubber' }));
  m.add(kit.lathe([[0.042, 0.05], [0.05, 0.07], [0.053, 0.12], [0.05, 0.16], [0.042, 0.18]], 20, { mat: 'globe' }));
  m.add(kit.lathe([[0.046, 0.178], [0.056, 0.18], [0.056, 0.2], [0.03, 0.215], [0, 0.216]], 20, { mat: 'rubber' }));
  const bail = []; for (let i = 0; i <= 14; i++) { const a = Math.PI * i / 14; bail.push([0.05 * Math.cos(a), 0.2 + 0.06 * Math.sin(a), 0]); }
  m.add(kit.tube(bail, 0.0025, { sides: 6, mat: 'steel' }));
  // the bail's lugs on the cap, and the power button on the base's front
  for (const sx of [1, -1]) m.add(kit.rbox(0.008, 0.012, 0.01, { r: 0.002, mat: 'rubber' }), kit.M4.translate(sx * 0.05, 0.205, 0));
  m.add(kit.lathe([[0, 0], [0.009, 0], [0.008, 0.003], [0, 0.004]], 12, { mat: 'button', axis: 'z' }), kit.M4.translate(0, 0.025, 0.061));
  return m;
};

// a 20-litre water jug, blow-moulded: a body of rounded-rectangle sections (a superellipse, its bottom and shoulders
// rounded over), a bridge grip moulded into its top, the spout's neck with its ribbed cap, a small vent cap, a spigot at the
// front's foot. The page's material draws its moulding (the parting line, recessed panels, volume ticks), the water inside
// and its scuffs. Materials: jug, jugCap.
const JUG = ({ kit }: any) => {
  const m = kit.mesh(), A = 0.13, B = 0.095, H = 0.3, rb = 0.035, rt = 0.05, p = 4.2, NT = 64, NY = 36;
  // the section's half-widths at height y: rounded over at the bottom (rb) and at the shoulders (rt)
  const scale = (y: number) => {
    if (y < rb) return Math.sqrt(Math.max(0, 1 - ((rb - y) / rb) ** 2)) * 0.25 + 0.75 * Math.min(1, y / rb + 0.0001) ** 0.35;
    if (y > H - rt) { const u = (y - (H - rt)) / rt; return Math.sqrt(Math.max(0, 1 - u * u)) * 0.55 + 0.45 * (1 - u); }
    return 1;
  };
  const rows: number[][][] = [];
  for (let i = 0; i <= NY; i++) {
    const y = H * (1 - Math.cos(Math.PI * i / NY)) / 2, s = scale(y), row: number[][] = [];
    for (let j = 0; j <= NT; j++) {
      const th = 2 * Math.PI * j / NT, c = Math.cos(th), sn = Math.sin(th);
      // (superellipse: |x/A|^p + |z/B|^p = 1)
      const x = A * Math.sign(c) * Math.abs(c) ** (2 / p), z = B * Math.sign(sn) * Math.abs(sn) ** (2 / p);
      row.push([x * s, y, z * s]);
    }
    rows.push(row);
  }
  // (wound so its faces look outward)
  m.grid(rows.map(r => r.slice().reverse()), 'jug');
  // (the bottom and top closed: fans to the middle)
  for (const [i, y] of [[0, 0], [NY, H]] as [number, number][]) { const fan = [rows[i].slice().reverse(), rows[i].map(() => [0, y, 0])]; m.grid(i ? fan : fan.slice().reverse(), 'jug'); }
  // the bridge grip: a rounded bar arching along the top, back to middle, its feet in the shoulders
  const grip: number[][] = [];
  for (let k = 0; k <= 14; k++) { const u = k / 14, x = -0.085 + 0.12 * u; grip.push([x, H - 0.012 + 0.048 * Math.sin(Math.PI * u) ** 0.8, -0.005]); }
  m.add(kit.tube(grip, 0.0155, { sides: 12, mat: 'jug', caps: true }));
  // the spout: its neck and a ribbed screw cap, at the front of the top; a small vent cap behind the grip
  m.add(kit.lathe([[0, 0], [0.024, 0], [0.024, 0.018], [0.021, 0.02], [0, 0.02]], 18, { mat: 'jug' }), kit.M4.translate(0.075, H - 0.012, 0.02));
  m.add(kit.lathe([[0, 0], [0.0285, 0], [0.0285, 0.024], [0.026, 0.027], [0, 0.028]], 24, { mat: 'jugCap' }), kit.M4.translate(0.075, H + 0.006, 0.02));
  m.add(kit.lathe([[0, 0], [0.011, 0], [0.011, 0.012], [0.009, 0.014], [0, 0.014]], 12, { mat: 'jugCap' }), kit.M4.translate(-0.1, H - 0.016, 0.03));
  // the spigot at the front's foot: its body, its lever, its nozzle
  m.add(kit.lathe([[0.016, 0], [0.016, 0.03], [0.012, 0.034], [0, 0.036]], 14, { mat: 'jugCap', axis: 'z' }), kit.M4.translate(0, 0.045, B - 0.004));
  m.add(kit.rbox(0.012, 0.03, 0.01, { r: 0.003, mat: 'jugCap' }), kit.M4.translate(0, 0.068, B + 0.022));
  m.add(kit.lathe([[0.006, 0], [0.006, 0.018], [0, 0.019]], 8, { mat: 'jugCap' }), kit.M4.translate(0, 0.028, B + 0.026));
  // the cap's tether: a thin strap from its skirt to a ring round the neck
  m.add(kit.tube([[0.075 + 0.028, H + 0.012, 0.02], [0.075 + 0.04, H + 0.0, 0.03], [0.075 + 0.036, H - 0.012, 0.045], [0.075 + 0.022, H - 0.006, 0.035]], 0.0018, { sides: 4, mat: 'jugCap' }));
  m.add(kit.lathe([[0.0255, -0.003], [0.0265, 0], [0.0255, 0.003]], 18, { mat: 'jugCap' }), kit.M4.translate(0.075, H - 0.004, 0.02));
  return m;
};

// a telescoping roasting fork along +y from the handle's end (0) to the tines (length): a turned wooden handle with a steel
// ferrule, three nested steel tubes stepping down in diameter with a rolled collar where each slides out of the last, and
// a two-tine fork bent from one wire, its tines pointed
const FORK = ({ kit, params }: any) => {
  const m = kit.mesh(), L = params.length;
  // (the handle: swelling under the palm, a rounded butt, a bead where it meets the ferrule)
  m.add(kit.lathe([[0, 0], [0.0055, 0.0006], [0.0092, 0.003], [0.0112, 0.008], [0.0121, 0.018], [0.0127, 0.045], [0.0126, 0.08], [0.0118, 0.115],
    [0.0108, 0.135], [0.0112, 0.139], [0.0112, 0.143], [0.0101, 0.147], [0.0098, 0.15]], 16, { mat: 'forkWood' }));
  // (the ferrule, crimped in two rings, closing down onto the outer tube)
  m.add(kit.lathe([[0.0098, 0.146], [0.0103, 0.147], [0.0103, 0.153], [0.0099, 0.155], [0.0103, 0.157], [0.0103, 0.166], [0.0084, 0.171], [0.0052, 0.174], [0.0047, 0.176]], 16, { mat: 'forkSteel' }));
  // (the three tubes and their collars: each section slides out of the one below it, a rolled lip where it does)
  const secs = [[0.0047, 0.175, 0.47], [0.0037, 0.462, 0.755], [0.0028, 0.748, L - 0.118]];
  for (const [r, y0, y1] of secs) m.add(kit.tube([[0, y0, 0], [0, y1, 0]], r, { sides: 12, mat: 'forkSteel' }));
  for (let k = 0; k < 2; k++) {
    const [r, , y1] = secs[k], rn = secs[k + 1][0];
    m.add(kit.lathe([[rn + 0.0002, y1 + 0.0012], [r + 0.0004, y1 + 0.0006], [r + 0.0007, y1 - 0.001], [r + 0.0007, y1 - 0.006], [r + 0.0002, y1 - 0.0075], [r, y1 - 0.008]], 12, { mat: 'forkSteel' }));
  }
  // (the inner rod's end, swaged into a short boss that holds the wire)
  const yb = L - 0.118;
  m.add(kit.lathe([[0.0028, yb - 0.004], [0.0034, yb - 0.002], [0.0034, yb + 0.008], [0.0026, yb + 0.012], [0.0018, yb + 0.014]], 10, { mat: 'forkSteel' }));
  // (the tines: one wire bent in a U out of the boss, then parallel, pointed at the end)
  for (const s of [1, -1]) {
    const pts = [[s * 0.0012, yb + 0.008, 0], [s * 0.0035, yb + 0.016, 0], [s * 0.0082, yb + 0.026, 0], [s * 0.0112, yb + 0.036, 0], [s * 0.012, yb + 0.046, 0],
      [s * 0.012, L - 0.016, 0], [s * 0.012, L - 0.008, 0], [s * 0.012, L - 0.003, 0], [s * 0.012, L, 0]];
    m.add(kit.tube(pts, [0.0016, 0.0016, 0.0016, 0.0016, 0.0016, 0.0016, 0.0013, 0.0007, 0.0001], { sides: 7, mat: 'forkSteel' }));
  }
  return m;
};

const BOXES = ({ kit }: any) => {
  const m = kit.mesh();
  // the hot dogs: five franks side by side in a shallow tray under shrink film, at x = 0
  // (the tray: a foam tray, its floor pressed into a well under each frank, a rim round it; the franks: rounded at their
  // ends; the film: tented from frank to frank, dipping a little between them, falling to the rim at the sides and ends)
  const pack = kit.mesh(), RF = 0.0105, LF = 0.17, FZ = [-0.044, -0.022, 0, 0.022, 0.044], floorY = 0.006;
  const wells = (x: number, z: number) => { let y = floorY + 0.004; for (const zk of FZ) { const d = Math.abs(z - zk); if (d < RF * 1.05 && Math.abs(x) < LF / 2) y = Math.min(y, floorY + 0.004 - Math.sqrt(Math.max(0, (RF * 1.05) ** 2 - d * d)) * 0.35); } return y; };
  const trayRows: number[][][] = [];
  for (let i = 0; i <= 30; i++) { const z = -0.055 + 0.11 * i / 30, row: number[][] = []; for (let j = 0; j <= 24; j++) { const x = -0.1 + 0.2 * j / 24; row.push([x, wells(x, z), z]); } trayRows.push(row); }
  pack.grid(trayRows.map(r => r.slice().reverse()), 'tray');
  pack.add(kit.rbox(0.2, 0.008, 0.11, { r: 0.003, mat: 'tray' }), kit.M4.translate(0, 0.002, 0));
  for (const [sx, sz, w, d] of [[0, 1, 0.2, 0.006], [0, -1, 0.2, 0.006], [1, 0, 0.006, 0.11], [-1, 0, 0.006, 0.11]] as number[][]) pack.add(kit.rbox(w, 0.016, d, { r: 0.002, mat: 'tray' }), kit.M4.translate(sx * 0.097, 0.008, sz * 0.052));
  const cap = (n: number) => Array.from({ length: n + 1 }, (_, k) => k / n * Math.PI / 2);
  for (const zk of FZ) {
    const prof: number[][] = [];
    for (const a of cap(6)) prof.push([RF * Math.sin(a), -LF / 2 + RF * (1 - Math.cos(a))]);
    for (const a of cap(6).reverse()) prof.push([RF * Math.sin(a), LF / 2 - RF * (1 - Math.cos(a))]);
    pack.add(kit.lathe(prof, 14, { mat: 'frank', axis: 'x' }), kit.M4.translate(0, floorY + RF - 0.001, zk));
  }
  const top = floorY + 2 * RF + 0.0006, film: number[][][] = [];
  const filmAt = (x: number, z: number) => {
    // across: tight over each frank's crown, a straight tent between neighbours (sagging 1.5 mm), down to the rim outside
    let y; const zs = FZ, zc = Math.max(zs[0], Math.min(zs[zs.length - 1], z));
    const k = Math.min(zs.length - 2, Math.max(0, Math.floor((zc - zs[0]) / 0.022))), t = (zc - zs[k]) / 0.022;
    y = top - 0.0015 * Math.sin(Math.PI * t);
    const out = Math.max(0, Math.abs(z) - 0.044); y -= (top - 0.013) * Math.min(1, (out / 0.012) ** 1.5);
    // along: over the franks' rounded ends, then down to the rim
    const ex = Math.max(0, Math.abs(x) - (LF / 2 - RF)); y -= (top - 0.013) * Math.min(1, (ex / (0.1 - LF / 2 + RF)) ** 1.4);
    // the wrinkles, where the film is slack: in each valley between two franks, a wrinkle or two running along them (wavy,
    // fading at the franks' crowns); where it drapes off the franks' ends and sides to the rim, folds running down the drape;
    // at the corners, creases on the diagonal toward the nearest frank's end
    const wob = (a: number, b: number) => Math.sin(a * 1.7 + b) * 0.6 + Math.sin(a * 3.1 - b * 1.3) * 0.4;
    const inner = Math.abs(z) < 0.044 && Math.abs(x) < LF / 2 - RF ? 1 : 0;
    const valley = Math.sin(Math.PI * t) ** 2 * inner, along = Math.cos(2 * Math.PI * (t * 2 + 0.15 * wob(x * 40, k)));
    let w = 0.00045 * valley * along * (0.6 + 0.4 * wob(x * 25, k * 2.1));
    const dr = Math.min(1, ex / 0.006) * Math.max(0, 1 - ex / 0.018), ds = Math.min(1, out / 0.004) * Math.max(0, 1 - out / 0.012);
    w += 0.0006 * dr * Math.sin(z * 2 * Math.PI / 0.0085 + wob(x * 60, 0.3) * 1.4);
    w += 0.0005 * ds * Math.sin(x * 2 * Math.PI / 0.011 + wob(z * 70, 1.1) * 1.2) * (1 - dr);
    if (ex > 0 && out > 0) w += 0.0007 * Math.min(1, ex / 0.004) * Math.min(1, out / 0.004) * Math.sin((Math.abs(x) * 0.7 + Math.abs(z) * 0.7) * 2 * Math.PI / 0.007);
    return Math.max(0.013, y + w);
  };
  for (let i = 0; i <= 72; i++) { const z = -0.056 + 0.112 * i / 72, row: number[][] = []; for (let j = 0; j <= 100; j++) { const x = -0.101 + 0.202 * j / 100; row.push([x, filmAt(x, z), z]); } film.push(row); }
  pack.grid(film.map(r => r.slice().reverse()), 'film');
  m.add(pack.part('hotdogPack'));
  // a bag of buns: four buns in a loose clear bag gathered and twist-tied at one end, at x = 0.5
  const buns = kit.mesh();
  // (each bun its own: a little longer or shorter, fuller or flatter, turned a few degrees, the sides where it pressed
  // against its neighbours in the bag flattened, and its top domed off-centre as it rose)
  const jit = (k: number, n: number) => { const v = Math.sin(k * 127.1 + n * 311.7) * 43758.5453; return (v - Math.floor(v)) * 2 - 1; };
  for (let k = 0; k < 4; k++) {
    const cx = -0.075 + k * 0.05, rx = 0.026 * (1 + 0.05 * jit(k, 1)), ry = 0.028 * (1 + 0.07 * jit(k, 2)), rz = 0.065 * (1 + 0.05 * jit(k, 3));
    const bun = kit.ellipsoid([0, ry + 0.002, 0], [rx, ry, rz], { seg: 18, rings: 10, mat: 'bun' }), dome = 0.25 + 0.2 * jit(k, 5), lean = 0.004 * jit(k, 6);
    bun.warp(([x, y, z]: number[]) => {
      // (pressed flat against a neighbour on either side, but not the outer two's outer sides)
      const lim = 0.0236, sx = x > 0 ? (k < 3 ? 1 : 0) : (k > 0 ? 1 : 0), xx = sx && Math.abs(x) > lim ? Math.sign(x) * (lim + (Math.abs(x) - lim) * 0.35) : x;
      const u = y / (2 * ry), rise = Math.max(0, u - 0.4) * dome * 0.012 * Math.cos(z / rz * 1.3 + jit(k, 7));
      return [xx + lean * u, y + rise, z];
    });
    buns.add(bun, kit.M4.mul(kit.M4.translate(cx, 0, 0), kit.M4.rotate('y', jit(k, 4) * 0.07)));
  }
  buns.add(kit.rbox(0.235, 0.066, 0.145, { r: 0.03, seg: [2, 1, 2], mat: 'bag' }), kit.M4.translate(-0.005, 0.033, 0));
  buns.add(kit.lathe([[0.03, 0], [0.012, 0.016], [0.006, 0.026], [0.011, 0.038], [0, 0.042]], 10, { mat: 'bag', axis: 'x' }), kit.M4.translate(0.112, 0.034, 0));
  buns.add(kit.lathe([[0.0075, 0], [0.0075, 0.006], [0, 0.006]], 8, { mat: 'tie', axis: 'x' }), kit.M4.translate(0.136, 0.034, 0));
  m.add(buns.part('buns'), kit.M4.translate(0.5, 0, 0));
  // a box of matches, at x = 1
  m.add(kit.rbox(0.055, 0.016, 0.036, { r: 0.001, mat: 'card' }).part('matches'), kit.M4.translate(1, 0, 0));
  for (const s of [1, -1]) m.add(kit.rbox(0.05, 0.012, 0.002, { r: 0.0004, mat: 'striker' }).part('matches'), kit.M4.translate(1, 0, s * 0.0185));
  return m;
};

export function buildProps(g: any) {
  return g.once('props', () => {
    // (each named as a part: generate's code ends with mesh.part(name))
    const named = (code: any) => (a: any) => code(a).part(a.params.part);
    const chairA = g.generate('chair', { params: { fabric: 'fabric', part: 'chairA' }, code: named(CHAIR) });
    const chairB = g.generate('chair_b', { params: { fabric: 'fabric2', part: 'chairB' }, code: named(CHAIR) });
    const cooler = g.generate('cooler', { params: { part: 'cooler' }, code: named(COOLER) });
    const lantern = g.generate('lantern', { params: { part: 'lantern' }, code: named(LANTERN) });
    const jug = g.generate('jug', { params: { part: 'waterJug' }, code: named(JUG) });
    const fork = g.generate('fork', { params: { length: FORK_LENGTH, part: 'fork' }, code: named(FORK) });
    const boxes = g.generate('boxes', { code: BOXES });
    return { chairA, chairB, cooler, lantern, jug, fork, boxes, all: [chairA, chairB, cooler, lantern, jug, fork, boxes] };
  });
}

export default graph('props', g => {
  const P = buildProps(g);
  g.assert('chair_sits_right', P.chairA, { expect: ['bbox.size.y > 0.9', 'bbox.size.y < 1.0', 'bbox.size.x > 0.55', 'bbox.size.x < 0.75'], values: ['bbox.size.x', 'bbox.size.y', 'bbox.size.z', 'prims'] });
  g.assert('cooler_holds_a_weekend', P.cooler, { expect: ['bbox.size.x > 0.6', 'bbox.size.y > 0.38 && bbox.size.y < 0.45'], values: ['bbox.size.x', 'bbox.size.y', 'bbox.size.z'] });
  g.assert('fork_reaches', P.fork, { expect: [`approx(bbox.size.y, ${FORK_LENGTH}, 0.005)`, 'bbox.size.x < 0.03'], values: ['bbox.size.x', 'bbox.size.y', 'bbox.size.z', 'prims'] });
  g.assert('jug_holds_twenty_litres', P.jug, { expect: ['bbox.size.y > 0.3', 'bbox.size.y < 0.37', 'bbox.size.x > 0.25', 'bbox.size.x < 0.3'], values: ['bbox.size.x', 'bbox.size.y', 'bbox.size.z', 'prims'] });
  g.assert('lantern_stands', P.lantern, { expect: ['bbox.size.y > 0.24', 'bbox.size.y < 0.3'], values: ['bbox.size.y'] });
});
