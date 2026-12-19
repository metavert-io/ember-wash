// The campsite's shared rules, in plain JavaScript for the page and for the bakes alike (scenes import this file too):
// the ground of the sandy bench (groundAt), the breeze over time (windAt), the story's clock (clockAt: the time of day
// for a story time), and campApi(json), which puts them on camp.json's data.
//
// Frame: metres, y up, right-handed: +x east, +z SOUTH (north is -z), as three.js draws it. A compass bearing b (degrees
// clockwise from north) is the direction [sin b, 0, -cos b]. The fire ring's centre at ground level is the origin.
//
//   import { campApi } from './shared/camp.js';
//   const camp = campApi(await (await fetch('data/camp.json')).json());
//   camp.groundAt(x, z) -> y        camp.normalAt(x, z) -> [nx, ny, nz]
//   camp.windAt(t) -> { speed (m/s), toward: [x, z] (unit), vec: [vx, 0, vz], bearing (deg, the way it blows) }
//   camp.clockAt(t) -> hours (local solar time) for a story time t (s)      camp.storyAt(hours) -> t
//   camp.piece(id) -> a woodpile or kindling piece (or the tinder bundle) by id
import { microRelief, gradientNoise } from 'daedala/ground/relief';

// ---- the ground. The bench is the south range's bajada, falling gently north (about 1.2 %; the wash is cut into it 40 m
// south), with relief at every scale away from where the campers settled:
//   - swells a few centimetres high under the camp, growing to 10 to 15 cm over metres toward the bench's edges;
//   - coppice mounds: sand caught round the shrubs' bases, 10 to 25 cm high, their tails trailing downwind (SSE);
//   - shallow rills where rain runs off, 2 to 4 cm deep, and hollows where fine silt settles and crusts;
//   - the bench rolling over toward the wash in the south, past about 12 m;
//   - the fire ring: its floor dished 5 cm deep inside its stones (radius 0.5 m), the scraped-out sand banked against the
//     stones' outer feet (about 1.5 cm).
// Where the campers settled (the ring, the chairs, the woodpile, the kindling, the cooler, the tent, the jug, the dog's
// spot: SITES) the ground is the near-level bench exactly (flatAt), so everything set down there stands as laid out.
export const RING = { innerRadius: 0.45, pitRadius: 0.5, pitDepth: 0.05, berm: { radius: 0.8, width: 0.13, height: 0.015 } };
const swell = (x, z) => 0.011 * Math.sin(0.9 * x + 0.4 * z + 0.3) * Math.sin(0.7 * z - 0.5 * x + 1.1)
  + 0.006 * Math.sin(2.1 * x - 1.3 * z + 0.4) + 0.004 * Math.sin(-1.7 * x - 2.6 * z + 2.2);
const SWELL0 = swell(0, 0);
// the settled ground: the bajada's fall and low swells of a centimetre or two (the ground under the camp's things)
export function flatAt(x, z) { return 0.012 * z + 0.004 * x + swell(x, z) - SWELL0; }

// small deterministic helpers: a smoothstep and the 2-D gradient noise the relief is made with (-1..1, mostly within +-0.7)
const sstep = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
export const gnoise = gradientNoise(9137);

// where the campers settled: [x, z, radius (m)] (the same places as scenes/layout.ts; scenes/camp.ts checks they agree)
export const SITES = [
  { id: 'ring', at: [0, 0], r: 1.15 },
  { id: 'chairA', at: [-1.218, -1.352], r: 0.6 }, { id: 'chairB', at: [0.616, -1.691], r: 0.6 },
  { id: 'woodpile', at: [2.6, -1.2], r: 0.7 }, { id: 'kindling', at: [1.45, 0.95], r: 1.0 },
  { id: 'cooler', at: [-0.5, -2.5], r: 0.8 }, { id: 'tent', at: [-6.5, -3.5], r: 2.3 },
  { id: 'jug', at: [-5.0, -2.2], r: 0.4 }, { id: 'dogSpot', at: [-1.2, 1.3], r: 0.6 },
];
// the routes the campers walk (the ring's walk-round, the paths to the piles, the tent's door to the fire): no mounds, rills
// or hollows there
const ROUTES = [[[0, 0], [-6.5, -3.5]], [[0, 0], [2.6, -1.2]], [[0, 0], [1.5, 1.0]], [[0, 0], [-0.55, -2.75]], [[-5.0, -2.2], [-6.5, -3.5]]];
// the breeze's way (it blows toward about bearing 160: SSE): coppice mounds trail that way
export const DOWNWIND = [Math.sin(160 * Math.PI / 180), -Math.cos(160 * Math.PI / 180)];

// the bench's relief (Daedala's micro-relief): coppice mounds round shrubs (the plants' bake puts a creosote or brittlebush on
// each but every ninth from the fifth: `bare`), shallow hollows and rills, each placed by a seeded draw clear of the routes
// and the sites, between 6 and 23 m of the fire; swells growing from the camp outward; the rills run down the bajada's fall
// (north-west) on the camp's side and over the edge toward the wash (south) beyond 12 m; past about 12 m south the bench
// rolls over toward the wash's banks
const RELIEF = microRelief({
  seed: 2417, noise: gnoise, centre: [0, 0], settled: flatAt, sites: SITES, routes: ROUTES, downwind: DOWNWIND,
  siteFade: 0.7, clear: 5.5, bounds: [5, 25], siteMargin: 1.2, routeMargin: 1.3,
  swells: { heights: [0.085, 0.03, 0.009], scale: 1, calm: 0.45, grow: [[2.5, 10, 0.55], [10, 20, 0.3]] },
  mounds: { count: 66, tries: 8000, ring: { inner: 6, width: 17, bias: 0.5 }, size: [0.25, 0.75, 1.6], radius: [0.5, 0.75], height: [0.07, 0.17], tail: [1.3, 0.6], gap: 0.9, bare: [9, 4] },
  hollows: { count: 9, tries: 2000, ring: { inner: 6.5, width: 16, bias: 1 }, rx: [0.7, 1.1], rz: [0.5, 0.8], depth: [0.025, 0.035], gap: 1, moundGap: 0.4 },
  rills: {
    count: 11, tries: 3000, ring: { inner: 7, width: 15, bias: 1 }, length: [4, 7], width: [0.14, 0.16], depth: [0.018, 0.022], meander: [0.2, 0.35], wave: [1.6, 2.2], phase: [0, 6.28],
    margin: 0.6, moundGap: 0.5, gap: 2.2, reach: 23.5, downhill: (x, z, R) => (z > 12 ? 168 : 300 + (R() - 0.5) * 40),
  },
  extra: (x, z) => -0.16 * sstep(12, 26, z + 2.5 * Math.sin(x * 0.13)),
});
export const MOUNDS = RELIEF.mounds, HOLLOWS = RELIEF.hollows, RILLS = RELIEF.rills;
// how settled the ground is at (x, z): 1 on a site, 0 a fade's width beyond it
export const settledAt = RELIEF.settledAt;
// the relief away from the sites (swells, the roll toward the wash, the mounds, hollows and rills)
export const reliefAt = RELIEF.reliefAt;
// the bench (no pit): the settled ground on the sites, the relief everywhere else (what the terrain beyond blends into)
export const benchAt = RELIEF.heightAt;
export const relief = RELIEF;
// the fire ring's earthwork: its floor dished inside the stones, the sand scraped from it banked round their outer feet
export function pitAt(x, z) {
  const r = Math.hypot(x, z), B = RING.berm;
  let h = 0;
  if (r < RING.pitRadius) { const u = 1 - (r / RING.pitRadius) ** 2; h -= RING.pitDepth * u * u * (3 - 2 * u); }
  if (r > RING.pitRadius && r < B.radius + 3 * B.width) h += B.height * Math.exp(-(((r - B.radius) / B.width) ** 2)) * sstep(RING.pitRadius, RING.pitRadius + 0.12, r);
  return h;
}
export function groundAt(x, z) { return benchAt(x, z) + pitAt(x, z); }
export function normalAt(x, z, e = 0.02) {
  const hx = (groundAt(x + e, z) - groundAt(x - e, z)) / (2 * e), hz = (groundAt(x, z + e) - groundAt(x, z - e)) / (2 * e);
  const l = Math.hypot(hx, 1, hz);
  return [-hx / l, 1 / l, -hz / l];
}
// a compass bearing (degrees clockwise from north) as a direction in the world's xz
export const bearingDir = b => [Math.sin(b * Math.PI / 180), -Math.cos(b * Math.PI / 180)];

// ---- the breeze: samples every `dt` s from t0 (camp.json's wind), linearly interpolated
export function windSampler(w) {
  const n = w.speed.length;
  return t => {
    const u = Math.max(0, Math.min(n - 1.000001, (t - w.t0) / w.dt)), i = Math.floor(u), f = u - i;
    const speed = w.speed[i] * (1 - f) + w.speed[i + 1] * f, bearing = w.bearing[i] * (1 - f) + w.bearing[i + 1] * f;
    const [dx, dz] = bearingDir(bearing);
    return { speed, bearing, toward: [dx, dz], vec: [dx * speed, 0, dz * speed] };
  };
}

// ---- the story's clock: story time t (s) -> local solar time (hours), piecewise linear through story.clock [[t, hours]]
export function clockSampler(clock) {
  const at = t => {
    if (t <= clock[0][0]) return clock[0][1] + (t - clock[0][0]) / 3600 * ((clock[1][1] - clock[0][1]) / ((clock[1][0] - clock[0][0]) / 3600));
    for (let i = 1; i < clock.length; i++) if (t <= clock[i][0]) {
      const [t0, h0] = clock[i - 1], [t1, h1] = clock[i]; return h0 + (h1 - h0) * (t - t0) / (t1 - t0);
    }
    const [t0, h0] = clock[clock.length - 2], [t1, h1] = clock[clock.length - 1];
    return h1 + (t - t1) * (h1 - h0) / (t1 - t0);
  };
  const inv = h => {
    for (let i = 1; i < clock.length; i++) if (h <= clock[i][1] || i === clock.length - 1) {
      const [t0, h0] = clock[i - 1], [t1, h1] = clock[i]; return t0 + (t1 - t0) * (h - h0) / (h1 - h0);
    }
    return clock[0][0];
  };
  return { at, inv };
}

export function campApi(json) {
  const byId = new Map();
  for (const p of json.woodpile?.pieces ?? []) byId.set(p.id, p);
  for (const p of json.kindling?.pieces ?? []) byId.set(p.id, p);
  if (json.kindling?.tinder) byId.set(json.kindling.tinder.id, json.kindling.tinder);
  const wind = windSampler(json.wind), clock = clockSampler(json.story.clock);
  return {
    ...json,
    groundAt, normalAt, benchAt, pitAt, flatAt, reliefAt, settledAt,
    windAt: wind,
    clockAt: clock.at, storyAt: clock.inv,
    piece: id => byId.get(id) ?? null,
  };
}
