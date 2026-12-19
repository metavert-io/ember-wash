// The camp's made things as what they are made of, close up (three.js TSL materials over the props' own frames):
//   jug     blow-moulded translucent blue polyethylene: the water inside two thirds of the way up (the plastic deeper and
//           darker below its line, deepest where the light's path through the water is longest, a meniscus at it, light
//           scattering through both in each light's own shading), the parting line round it, recessed
//           panels on its broad faces, volume ticks moulded on a narrow side, an orange-peel stipple, scuffs where it is
//           set down and dragged, desert dust at its foot
//   jugCap  white polyethylene, knurled
//   chair   600-denier polyester: its weave, a bound edge round seat and back, two rows of stitching, a little sun-fade; the
//           seat sagging deeper under a sitter to meet them and the back bowing, relaxing when empty (give: uniforms)
//   cooler  rotomoulded polyethylene: its stipple, the lid's raised rim and recessed top, the gasket's dark line, scuffs, dust
//   globe   the lantern's frosted globe: its LED column glowing through, brightest in its middle
//   rubber  the lantern's ribbed base and cap
//   frame   the chairs' steel tube, powder-coated: matte, chipped bright where it is knocked, scuffed at its feet
//   fork    the roasting forks: brushed stainless tubes, heat-tinted and sooted toward the tines; a turned ash handle under
//           worn varnish
//   caustic the light the jug's water focuses into its shadow on the sand
//   food    the franks' casings, the tray, the shrink film and the clear bag (glossy, see-through, wrinkled), the buns'
//           crust, the twist tie; the cooler's braided rope; the lantern's button
//   const M = createPropMaterials(ctx, fabrics) -> { jug(), jugCap(), chair(hex), frame(), cooler(kind), globe(glow), rubber(),
//     film(), bun(), frank(), plain(hex, roughness), rope(), forkSteel(length), forkWood(), caustic(strength) }
import * as THREE from 'three/webgpu';
import { uv, vec2, vec3, vec4, float, positionLocal, positionGeometry, normalLocal, positionWorld, positionView, transformNormalToView, modelWorldMatrix, normalize, dot, mix, smoothstep, max, min, abs, fract, sin, cos, atan, length, mx_noise_float, mx_fractal_noise_float, select } from 'three/tsl';

export function createPropMaterials(ctx, F) {
  const { band, dashes, grid1, bumpView, through } = F;
  const nView = () => normalize(transformNormalToView(normalLocal));
  const nWorld = () => normalize(modelWorldMatrix.mul(vec4(normalLocal, 0)).xyz);
  // scuffs: short pale scratches in random directions, thick near the bottom and the edges
  const scratches = (p, amount) => {
    const a = mx_noise_float(p.mul(3.1)).mul(3.1416), d = vec2(cos(a), sin(a)), q = vec2(p.x.add(p.z), p.y);
    const s = mx_noise_float(vec3(q.dot(d).mul(260), q.dot(vec2(d.y.negate(), d.x)).mul(18), p.y.mul(7)));
    return smoothstep(0.55, 0.75, s).mul(amount);
  };

  function jug({ A = 0.13, B = 0.095, H = 0.3, level = 0.19 } = {}) {
    const m = new THREE.MeshSSSNodeMaterial({ roughness: 0.4 });
    const P = positionLocal;
    const below = smoothstep(level + 0.0015, level - 0.0015, P.y), meniscus = band(P.y.sub(level), 0.003), menBright = band(P.y.sub(level - 0.004), 0.004);
    // moulding: the parting line in the plane z = 0 (down the narrow sides, over the top and under), recessed panels on the
    // broad faces, volume ticks on the right side, the orange-peel stipple
    const part = band(P.z, 0.0024).mul(smoothstep(0.08, 0.11, abs(P.x)).max(smoothstep(0.28, 0.29, P.y)));
    const panel = smoothstep(0.088, 0.082, abs(P.x)).mul(smoothstep(0.055, 0.065, P.y)).mul(smoothstep(0.245, 0.235, P.y)).mul(smoothstep(0.07, 0.085, abs(P.z)));
    // (the grip's finger grooves, on its underside)
    const grip = smoothstep(0.305, 0.315, P.y).mul(smoothstep(0.02, 0.012, abs(P.z.add(0.005)))), grooves = abs(sin(P.x.add(0.085).div(0.12).mul(4 * Math.PI))).pow(3).mul(grip);
    const tickY = fract(P.y.div(0.04)).sub(0.5).abs().mul(0.04), ticks = band(tickY, 0.0018).mul(smoothstep(0.12, 0.125, P.x)).mul(smoothstep(0.02, 0.016, abs(P.z))).mul(smoothstep(0.045, 0.055, P.y)).mul(smoothstep(0.265, 0.255, P.y));
    const peel = mx_noise_float(P.mul(900)).mul(0.5).add(0.5);
    const sc = scratches(P, smoothstep(0.12, 0.02, P.y).mul(0.9).add(0.25));
    const h = part.mul(0.0004).sub(panel.mul(0.0025)).sub(grooves.mul(0.0015)).add(ticks.mul(0.0004)).add(peel.mul(0.00004)).sub(sc.mul(0.00008));
    m.normalNode = bumpView(nView(), h);
    // colour: the plastic over air above the water, over water below (deeper, bluer), the meniscus a thin dark line with a
    // bright one just under it; scuffs pale and rough, dust at the foot
    // (through the water the light's path is longest at the middle of the jug's silhouette: deeper blue there, lighter at
    // the edges where the wall is seen edge-on)
    const facing = abs(dot(normalize(transformNormalToView(normalLocal)), positionView.normalize().negate())).pow(1.5);
    let col = mix(vec3(0.16, 0.36, 0.56), mix(vec3(0.07, 0.24, 0.44), vec3(0.03, 0.12, 0.28), facing), below);
    col = mix(col, vec3(0.02, 0.07, 0.15), meniscus.mul(0.8));
    col = mix(col, vec3(0.3, 0.5, 0.66), menBright.mul(0.35));
    col = mix(col, col.mul(1.15), part.add(ticks).clamp(0, 1));
    // (the panels' rims catch the light; their floors a touch deeper)
    col = col.mul(float(1).sub(panel.mul(0.06)));
    col = mix(col, vec3(0.62, 0.66, 0.68), sc.mul(0.55));
    const dust = smoothstep(0.045, 0.0, P.y).mul(mx_noise_float(P.mul(40)).mul(0.3).add(0.7));
    col = mix(col, vec3(0.55, 0.47, 0.37), dust.mul(0.6));
    m.colorNode = col;
    m.roughnessNode = float(0.36).add(sc.mul(0.4)).add(dust.mul(0.4)).add(peel.mul(0.05));
    // light scattering through it, in each light's own shading: much through the empty top, less through the water, blue
    m.thicknessColorNode = vec3(0.25, 0.55, 0.9).mul(mix(float(0.16), float(0.06), below)).mul(float(1).sub(dust));
    m.thicknessDistortionNode = float(0.3); m.thicknessPowerNode = float(2.5); m.thicknessScaleNode = float(1.6); m.thicknessAttenuationNode = float(1); m.thicknessAmbientNode = float(0.02);
    return m;
  }
  function jugCap() {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.5 });
    const P = positionLocal, th = atan(P.x.sub(0.075), P.z.sub(0.02)), knurl = abs(sin(th.mul(36))).mul(smoothstep(0.035, 0.03, length(vec2(P.x.sub(0.075), P.z.sub(0.02)))));
    m.normalNode = bumpView(nView(), knurl.mul(0.0004));
    m.colorNode = vec3(0.78, 0.77, 0.73).mul(knurl.mul(0.06).add(0.95));
    return m;
  }
  // (give: { sag, back } uniforms. The model's seat sags 55 mm between its rails and its back bows 35 mm between its
  // uprights; the seat is drawn at `sag` times that (0.45 empty, more under a sitter, to meet them) and the back at
  // 0.6 + 0.4 back of its bow (back: 0 empty .. 1 leant against))
  function chair(hex, give = null) {
    const c = new THREE.Color(hex), m = new THREE.MeshStandardNodeMaterial({ roughness: 0.82, side: THREE.DoubleSide });
    if (give) {
      const P0 = positionGeometry, W = 0.27, F = 0.22, B = -0.22, H = 0.44, top = 0.94, PI = Math.PI;
      const u = P0.x.add(W).div(2 * W).clamp(0, 1), v = float(F).sub(P0.z).div(F - B).clamp(0, 1), off = float(1).sub(give.back);
      const sag = sin(u.mul(PI)).mul(sin(v.mul(1.1).min(1).mul(PI)).mul(0.65).add(0.35)).mul(0.055);
      const isSeat = float(1).sub(smoothstep(H + 0.008, H + 0.014, P0.y)).mul(float(1).sub(smoothstep(W - 0.001, W + 0.001, abs(P0.x))));
      const vb = P0.y.sub(H + 0.02).div(top - H - 0.04).clamp(0, 1), ub = P0.x.div(0.98).add(W).div(2 * W).clamp(0, 1);
      const bow = sin(ub.mul(PI)).mul(sin(vb.mul(0.7).add(0.15).mul(PI))).mul(0.035);
      const isBack = smoothstep(H + 0.012, H + 0.018, P0.y).mul(float(1).sub(smoothstep(W * 0.98 - 0.001, W * 0.98 + 0.001, abs(P0.x))));
      m.positionNode = P0.add(vec3(0, sag.mul(float(1).sub(give.sag)).mul(isSeat), bow.mul(0.4).mul(off).mul(isBack)));
    }
    const P = positionLocal, seat = smoothstep(0.5, 0.46, P.y);
    // (how far in from the fabric's edge: the seat's rails and ends, the back's uprights and top and foot)
    const eSeat = min(float(0.27).sub(abs(P.x)), float(0.22).sub(abs(P.z))), eBack = min(float(0.255).sub(abs(P.x)), min(P.y.sub(0.465), float(0.9).sub(P.y)));
    const e = mix(eBack, eSeat, seat), binding = smoothstep(0.024, 0.02, e), stitch = dashes(P.x.add(P.y).add(P.z), 0.005, 0.65).mul(band(e.sub(0.028), 0.0022));
    // (tension creases running in from the seat's corners, where its weight pulls on the frame, and a few across the back
    // where it bows between the uprights)
    const cr = (cx, cz) => { const d = vec2(P.x.sub(cx), P.z.sub(cz)), th = atan(d.x, d.y); return abs(sin(th.mul(11))).pow(8).mul(smoothstep(0.22, 0.03, length(d))); };
    const creases = cr(0.27, 0.22).add(cr(-0.27, 0.22)).add(cr(0.27, -0.22)).add(cr(-0.27, -0.22)).mul(seat).add(abs(sin(P.y.mul(38).add(sin(P.x.mul(9))))).pow(12).mul(smoothstep(0.24, 0.1, abs(P.x))).mul(float(1).sub(seat)).mul(0.6));
    // (the weave: threads both ways at a fraction of a millimetre, a faint diagonal twill at a few millimetres)
    const u = mix(P.y, P.z, seat), weave = grid1(P.x, 0.0012, 0.0005).add(grid1(u, 0.0012, 0.0005)).mul(0.5), twill = grid1(P.x.add(u), 0.004, 0.001);
    m.normalNode = bumpView(nView(), weave.mul(0.00005).add(twill.mul(0.00008)).add(binding.mul(0.0012)).add(stitch.mul(0.0004)).add(creases.mul(0.0012)));
    const base = vec3(c.r, c.g, c.b), fade = mx_fractal_noise_float(P.mul(4), 2, 2, 0.5).mul(0.08);
    let col = base.mul(float(1).sub(weave.mul(0.06)).sub(twill.mul(0.05)).add(fade));
    col = mix(col, vec3(0.05, 0.055, 0.06), binding);
    col = mix(col, base.mul(1.8).add(0.08), stitch.mul(0.75));
    col = col.mul(float(1).sub(creases.mul(0.08)));
    m.colorNode = col;
    m.roughnessNode = float(0.82).sub(binding.mul(0.2));
    return m;
  }
  function cooler(kind) {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.62 });
    const P = positionLocal, stip = mx_noise_float(P.mul(500)).mul(0.5).add(0.5), blot = mx_fractal_noise_float(P.mul(6), 3, 2, 0.5).mul(0.5).add(0.5);
    const gasket = band(P.y.sub(0.362), 0.004), rim = kind === 'lid' ? band(max(abs(P.x).sub(0.28), abs(P.z).sub(0.16)), 0.012).mul(smoothstep(0.38, 0.4, P.y)) : float(0);
    const sc = scratches(P, smoothstep(0.1, 0.0, P.y).mul(0.8).add(0.3));
    m.normalNode = bumpView(nView(), stip.mul(0.00006).add(rim.mul(0.001)).sub(gasket.mul(0.001)).sub(sc.mul(0.00006)));
    let col = (kind === 'lid' ? vec3(0.79, 0.78, 0.74) : vec3(0.74, 0.73, 0.69)).mul(blot.mul(0.08).add(0.95)).mul(stip.mul(0.04).add(0.98));
    col = mix(col, vec3(0.08, 0.08, 0.08), gasket.mul(0.9));
    col = mix(col, vec3(0.58, 0.5, 0.4), smoothstep(0.07, 0.0, P.y).mul(0.5).add(sc.mul(0.25)));
    m.colorNode = col;
    m.roughnessNode = float(0.6).add(sc.mul(0.25)).add(stip.mul(0.06));
    return m;
  }
  function globe(glow) {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.35 });
    const P = positionLocal, frost = mx_noise_float(P.mul(600)).mul(0.5).add(0.5);
    // (the LEDs in a column behind the frosting: brightest at the middle of the globe, fading up and down)
    const mid = smoothstep(0.05, 0.11, P.y).mul(smoothstep(0.18, 0.12, P.y)), phi = atan(P.x, P.z), ribs = abs(sin(phi.mul(16))).mul(0.25).add(0.75);
    // (the LEDs behind the diffuser: three rings of eight on the central column, each a soft bright spot through the
    // frosting, the diffuser's prism ribs drawing each into a short vertical streak)
    const dP = abs(fract(phi.mul(8 / 6.2832).add(0.5)).sub(0.5)), dY = abs(fract(P.y.sub(0.09).div(0.025).add(0.5)).sub(0.5));
    const rows = smoothstep(0.072, 0.08, P.y).mul(smoothstep(0.158, 0.15, P.y));
    const spot = dP.mul(dP).div(0.018).add(dY.mul(dY).div(0.06)).negate().exp().mul(rows);
    m.colorNode = vec3(0.86, 0.84, 0.78).mul(frost.mul(0.05).add(0.95));
    m.emissiveNode = vec3(1.0, 0.78, 0.52).mul(glow).mul(mid.mul(0.5).add(0.2).add(spot.mul(1.1))).mul(ribs).mul(frost.mul(0.1).add(0.95));
    m.normalNode = bumpView(nView(), frost.mul(0.00003));
    return m;
  }
  function rubber() {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.75 });
    // (ribs round the sides only: on a flat top they would gather into a star)
    const P = positionLocal, side = float(1).sub(smoothstep(0.35, 0.7, abs(normalLocal.y))), ribs = abs(sin(atan(P.x, P.z).mul(24))).pow(2).mul(side);
    m.normalNode = bumpView(nView(), ribs.mul(0.0006));
    m.colorNode = vec3(0.12, 0.12, 0.125).mul(ribs.mul(0.15).add(0.9));
    return m;
  }
  function frame() {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.55, metalness: 0.15 });
    const P = positionLocal, chips = smoothstep(0.62, 0.7, mx_noise_float(P.mul(140))).mul(smoothstep(0.12, 0.0, P.y).mul(0.8).add(0.2));
    const sc = scratches(P, smoothstep(0.1, 0.0, P.y).mul(0.6).add(0.15));
    m.colorNode = mix(vec3(0.045, 0.047, 0.05), vec3(0.5, 0.51, 0.52), chips.max(sc.mul(0.6)));
    m.metalnessNode = chips.mul(0.8).add(0.1);
    m.roughnessNode = float(0.55).sub(chips.mul(0.25)).add(sc.mul(0.2));
    return m;
  }
  // the roasting forks' steel (L: the fork's length; the mesh's own frame runs along +y from the handle's end): brushed
  // stainless, fine streaks along the tubes; heat-tinted over its last 30 cm, straw to bronze to blue toward the tines, and
  // sooted over the last few centimetres where it has been held in the fire
  function forkSteel(L) {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.36, metalness: 1 });
    const P = positionLocal, streak = mx_noise_float(vec3(P.x.mul(2600), P.y.mul(6), P.z.mul(2600))).mul(0.5).add(0.5);
    const fine = mx_noise_float(vec3(P.x.mul(9000), P.y.mul(40), P.z.mul(9000))).mul(0.5).add(0.5);
    const h = smoothstep(float(L - 0.32), float(L - 0.015), P.y);
    const patchy = mx_fractal_noise_float(P.mul(vec3(400, 90, 400)), 3, 2, 0.5).mul(0.5).add(0.5);
    // (temper colours as the oxide thickens toward the hot end)
    const tint = mix(mix(mix(vec3(0.66, 0.66, 0.66), vec3(0.72, 0.6, 0.38), smoothstep(0.15, 0.35, h)), vec3(0.52, 0.33, 0.2), smoothstep(0.35, 0.55, h)),
      mix(vec3(0.36, 0.24, 0.38), vec3(0.24, 0.32, 0.5), smoothstep(0.7, 0.85, h)), smoothstep(0.55, 0.7, h));
    const soot = smoothstep(float(L - 0.14), float(L - 0.05), P.y).mul(smoothstep(0.35, 0.65, patchy).mul(0.6).add(0.35));
    const base = tint.mul(streak.mul(0.1).add(fine.mul(0.06)).add(0.88));
    m.colorNode = mix(base, vec3(0.035, 0.03, 0.026), soot);
    // (the scene has no environment map for a metal to mirror: kept partly diffuse so the steel reads grey, not black)
    m.metalnessNode = float(0.62).sub(soot.mul(0.5));
    m.roughnessNode = float(0.3).add(streak.mul(0.12)).add(h.mul(0.08)).add(soot.mul(0.45));
    m.normalNode = bumpView(nView(), fine.mul(0.000015).add(soot.mul(patchy).mul(0.00006)));
    return m;
  }
  // the forks' turned wooden handles: ash under a worn varnish, the grain running along the handle (so it shows in long
  // flames where the turning cuts across it), the varnish dulled and darkened by hands where the palm closes round it
  function forkWood() {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.38 });
    const P = positionLocal, warp = mx_noise_float(P.mul(vec3(60, 6, 60))).mul(0.0035);
    const ring = fract(P.x.mul(0.8).add(P.z.mul(0.6)).add(warp).mul(240)), late = smoothstep(0.55, 0.8, ring).mul(smoothstep(1.0, 0.85, ring));
    const pores = smoothstep(0.55, 0.75, mx_noise_float(P.mul(vec3(1800, 120, 1800)))).mul(late.mul(0.5).add(0.5));
    const grip = smoothstep(0.012, 0.03, P.y).mul(smoothstep(0.13, 0.1, P.y)).mul(mx_noise_float(P.mul(140)).mul(0.3).add(0.7));
    m.colorNode = mix(vec3(0.52, 0.33, 0.17), vec3(0.34, 0.19, 0.09), late).mul(float(1).sub(pores.mul(0.25))).mul(float(1).sub(grip.mul(0.22)));
    m.roughnessNode = float(0.34).add(grip.mul(0.25)).add(pores.mul(0.15));
    m.normalNode = bumpView(nView(), late.mul(0.000012).sub(pores.mul(0.00002)));
    return m;
  }
  // shrink film and a clear bag: thin, glossy, see-through, wrinkled; its edges and folds catch the light
  function film() {
    const m = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.12, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    // (wrinkles: soft noise, and creases drawn out along the pack where the film was pulled over the franks)
    // (its wrinkles are in the geometry, scenes/props.ts: along the valleys between the franks, down the drapes, on the
    // corners' diagonals; here only the fine crinkle)
    const P = positionLocal, wr = mx_fractal_noise_float(P.mul(90), 3, 2, 0.5);
    m.normalNode = bumpView(nView(), wr.mul(0.00015));
    m.colorNode = vec3(0.92, 0.93, 0.95);
    m.opacityNode = float(0.1).add(abs(wr).mul(0.06));
    return m;
  }
  // the buns: each its own bake (from which bun it is along the bag: buns.x -0.075 + 0.05 k in the part's frame), the crust
  // deepest on the crown and paler down the sides and where they pressed together, a faint egg-wash sheen on top, the crumb's
  // pores at the surface
  function bun() {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.75 });
    const P = positionLocal, k = P.x.add(0.1).div(0.05).floor(), h = fract(sin(k.mul(12.9898)).mul(43758.5453));
    const crumb = mx_noise_float(P.mul(300)).mul(0.5).add(0.5), blot = mx_fractal_noise_float(P.mul(40).add(h.mul(9)), 2, 2, 0.5).mul(0.5).add(0.5);
    const top = smoothstep(float(0.012).add(h.mul(0.008)), 0.042, P.y.add(blot.mul(0.008)));
    // (where it pressed against a neighbour: pale, unbrowned)
    const side = smoothstep(0.019, 0.024, abs(P.x.sub(k.mul(0.05).sub(0.075)))).mul(smoothstep(0.045, 0.02, P.y));
    // (linear colours: a golden-brown crown, sRGB about #b47838, to a deeper bake)
    const crust = mix(vec3(0.46, 0.19, 0.05), vec3(0.3, 0.11, 0.028), h).mul(blot.mul(0.15).add(0.92));
    m.colorNode = mix(mix(vec3(0.76, 0.58, 0.34), crust, top), vec3(0.84, 0.72, 0.52), side.mul(0.8)).mul(crumb.mul(0.1).add(0.95));
    m.roughnessNode = float(0.78).sub(top.mul(0.22).mul(h.mul(0.5).add(0.5)));
    m.normalNode = bumpView(nView(), crumb.mul(0.0002).add(blot.mul(0.0004)));
    return m;
  }
  // the clear bag round the buns: thin and glossy, its creases running to where it is gathered at the neck (+x)
  function bag() {
    const m = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.12, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const P = positionLocal, toNeck = P.sub(vec3(0.112, 0.034, 0)), ang = atan(toNeck.z, toNeck.y), dist = length(toNeck);
    const crease = abs(sin(ang.mul(7).add(mx_noise_float(P.mul(40)).mul(2)))).oneMinus().pow(8).mul(smoothstep(0.2, 0.03, dist));
    const wr = mx_fractal_noise_float(P.mul(55), 3, 2, 0.5);
    m.normalNode = bumpView(nView(), wr.mul(0.0003).add(crease.mul(0.0004)));
    m.colorNode = vec3(0.92, 0.93, 0.95);
    m.opacityNode = float(0.08).add(abs(wr).mul(0.06)).add(crease.mul(0.025));
    return m;
  }
  // a frank's casing: smooth, moist, a little translucent: a bright sheen along each (clearcoat), faint mottling
  function frank() {
    const m = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.42, clearcoat: 0.8, clearcoatRoughness: 0.18 });
    const P = positionLocal, mott = mx_noise_float(P.mul(160)).mul(0.5).add(0.5), fine = mx_noise_float(P.mul(900)).mul(0.5).add(0.5);
    m.colorNode = vec3(0.56, 0.22, 0.14).mul(mott.mul(0.14).add(0.93));
    m.normalNode = bumpView(nView(), fine.mul(0.00003));
    return m;
  }
  function rope() {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85 });
    const P = positionLocal, braid = abs(sin(P.x.add(P.z).mul(260).add(atan(P.y, P.z).mul(3)))).pow(2);
    m.colorNode = vec3(0.09, 0.13, 0.22).mul(braid.mul(0.35).add(0.75));
    m.normalNode = bumpView(nView(), braid.mul(0.0006));
    return m;
  }
  // the caustic the sunlit water throws: light focused by the jug's water into its shadow on the sand, a bright rippled
  // patch (added light; its strength set each frame from the sun)
  function caustic(strength) {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    // (u across the shadow, v along it from the jug (-1) to the shadow's far end (1): a soft glow where the light came
    // through the water, a brighter band at the far end that the water's flat top and its meniscus focus, and two faint
    // streaks from the jug's rounded corners; the faces are flat, so no net of lines)
    const u = uv().sub(0.5).mul(2), au = abs(u.x), v = u.y;
    const body = smoothstep(1, 0.55, au).mul(smoothstep(-1, -0.6, v)).mul(smoothstep(1, 0.75, v));
    const band = smoothstep(0.35, 0.72, v).mul(smoothstep(0.98, 0.78, v)).mul(smoothstep(0.95, 0.4, au));
    const streak = smoothstep(0.16, 0.0, abs(au.sub(0.62))).mul(smoothstep(-0.9, 0.2, v)).mul(smoothstep(0.95, 0.6, v));
    const wobble = mx_noise_float(vec3(u.mul(vec2(3, 2)), 0.5)).mul(0.15).add(0.85);
    m.colorNode = vec3(0.3, 0.42, 0.45).mul(body.mul(0.35).add(band.mul(0.9)).add(streak.mul(0.35))).mul(wobble).mul(strength);
    return m;
  }
  const plain = (hex, roughness) => new THREE.MeshStandardNodeMaterial({ color: new THREE.Color(hex), roughness });
  return { jug, jugCap, chair, frame, cooler, globe, rubber, film, bag, bun, frank, rope, plain, caustic, forkSteel, forkWood };
}
