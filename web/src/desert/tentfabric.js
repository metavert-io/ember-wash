// The tent's fabrics, as three.js TSL materials: the rainfly (silicone-coated ripstop nylon), the inner tent (breathable
// polyester, its door cut along its D, a bathtub floor sewn to its walls), its no-see-um mesh, the floor. Each is made of
// what a real tent is made of, close up:
//   - the ripstop's grid of heavier threads every 6 mm, raised a little;
//   - seams along the poles' lines with two rows of stitching, taped on the inside (the tape a paler, glossier band);
//   - the hem folded double round the fly's foot and stitched; reinforcing patches where the guy lines pull;
//   - the zips round the doors: a coil's teeth on a dark tape;
//   - wrinkles from the cloth solver's own normals (the fly's vat, 16-bit), and fine stress creases fanning from the
//     corners and the guy-out points, and between the clips along the poles;
//   - desert dust on the lower walls;
//   - light through the cloth: a thin sheet passes some of the fire's, the lantern's and the sun's light from its far side
//     (the fly glows orange from inside, the inner tent's walls glow when the fire is behind them).
//   const F = createTentFabrics(ctx) -> { fly(vat), inner(kind), mesh(), floor(), update() }
import * as THREE from 'three/webgpu';
import { atan, normalGeometry, interleavedGradientNoise, screenCoordinate, Fn, uniform, uniformArray, vec2, vec3, vec4, float, int, attribute, positionGeometry, positionLocal, positionView, positionWorld, normalLocal, transformNormalToView, modelWorldMatrix, frontFacing, faceDirection, dFdx, dFdy, fwidth, cross, dot, normalize, abs, sign, mix, smoothstep, clamp, max, min, fract, floor, sin, cos, length, select, mx_noise_float, Loop } from 'three/tsl';
import { vatNodes } from 'daedala/nodes/vat';

// a band of width w at x == 0, antialiased (1 inside)
const band = (x, w) => { const f = max(fwidth(x), 1e-5); return clamp(float(w).mul(0.5).sub(abs(x)).div(f).add(0.5), 0, 1); };
// the share of a pixel on a thread of a grid of period p (threads of width w), faded to its mean where finer than a pixel
const grid1 = (x, p, w) => { const f = fwidth(x).div(p), q = fract(x.div(p)).sub(0.5).abs().mul(p); return mix(clamp(float(w).mul(0.5).sub(q).div(max(fwidth(x), 1e-6)).add(0.5), 0, 1), float(w / p), smoothstep(0.07, 0.25, f)); };
// dashes along s: period p, a share d of it, shown where across is within the row's width
const dashes = (s, p, d) => { const q = fract(s.div(p)); return smoothstep(0, 0.08, q).mul(smoothstep(d, d - 0.08, q)).mul(float(1).sub(smoothstep(0.1, 0.3, fwidth(s).div(p)))); };
// a normal tilted by a height's slope (Mikkelsen's surface-gradient bump, in view space)
const bumpView = (N, h) => {
  const p = positionView, sx = dFdx(p), sy = dFdy(p), dh = vec2(dFdx(h), dFdy(h));
  const r1 = cross(sy, N), r2 = cross(N, sx), det = dot(sx, r1);
  return normalize(abs(det).mul(N).sub(sign(det).mul(r1.mul(dh.x).add(r2.mul(dh.y)))));
};

export function createTentFabrics(ctx) {
  const L = ctx.lights;
  // the lights that pass through: the fire's three, the lantern, the sun (world positions, intensities in cd or lux)
  const U = { fireP: uniformArray([new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], 'vec3'), fireI: uniformArray([0, 0, 0, 0], 'float'), fireC: uniform(new THREE.Color(1, 0.55, 0.22)), lanC: uniform(new THREE.Color(1, 0.8, 0.55)),
    sunD: uniform(new THREE.Vector3(0, 1, 0)), sunE: uniform(0), sunC: uniform(new THREE.Color(1, 1, 1)) };
  // light reaching the far side of a thin sheet at world point P with world normal N (facing the eye), as radiance passed
  // through it (transmittance T, its tint)
  const through = (P, N, T, tint, sun = true) => {
    let E = vec3(0, 0, 0);
    for (let i = 0; i < 4; i++) {
      const d = U.fireP.element(i).sub(P), r2 = max(dot(d, d), 0.04), back = max(dot(normalize(d), N).negate(), 0);
      E = E.add((i < 3 ? U.fireC : U.lanC).mul(U.fireI.element(i).mul(back).div(r2)));
    }
    if (sun) E = E.add(U.sunC.mul(U.sunE.mul(max(dot(U.sunD, N).negate(), 0))));
    return E.mul(tint).mul(T / Math.PI);
  };

  // ---------------------------------------------------------------- the rainfly
  function fly(vat, { A = 1.16, hem = 0.09, doorW = 0.52, doorH = 1.04, guyAt = 0.949, guyY = 0.85 } = {}) {
    const m = new THREE.MeshSSSNodeMaterial({ roughness: 0.6, side: THREE.DoubleSide });
    const vn = vatNodes({ vat, time: ctx.tentTime });
    // (the breathing's reach grows with the gusts: the vat's offset from its settled pose, scaled)
    // the panels breathing in the gusts, over the cloth's own motion: pushed in on the windward side and drawn out on the
    // lee as the gust's pressure comes and goes (up to 1.5 cm mid-panel), a quicker flutter over it; none on the poles'
    // lines, at the stakes or where the poles cross; the door's free edges flapping more. All of it a function of the story
    // time, so it can be jumped to.
    const R0 = positionGeometry, TW = ctx.tentWind;
    let breath = float(0);
    if (TW) {
      const sd0 = R0.x.sub(R0.z).abs().min(R0.x.add(R0.z).abs()).mul(Math.SQRT1_2);
      const shape = smoothstep(0.02, 0.32, sd0).mul(smoothstep(0.18, 0.45, R0.y)).mul(float(1).sub(smoothstep(0.98, 1.16, R0.y)));
      const nh = vec2(normalGeometry.x, normalGeometry.z), facing = dot(nh, TW.dir), press = select(facing.lessThan(0), facing, facing.mul(0.5));
      const ph = TW.t.mul(6.2832), wave = dot(R0.xz, TW.dir).mul(2.2);
      const pump = press.mul(float(0.004).add(TW.gust.mul(0.011))).mul(sin(ph.mul(0.37).sub(wave).add(1.3)).mul(0.35).add(0.65));
      const flutter = sin(ph.mul(2.3).sub(wave.mul(3)).add(mx_noise_float(R0.mul(2.5)).mul(4))).mul(0.0018).mul(TW.speed);
      const dEdge0 = R0.x.abs().sub(float(doorW).mul(float(1).sub(R0.y.div(doorH).pow(2)).max(0).sqrt())), loose = smoothstep(0.09, 0.0, dEdge0.abs()).mul(smoothstep(0.15, 0.25, R0.z)).mul(smoothstep(0.3, 0.6, R0.y));
      const flap = sin(ph.mul(3.1).add(R0.y.mul(9))).mul(0.006).mul(TW.speed.mul(0.6).add(TW.gust.mul(0.6)));
      breath = pump.add(flutter).mul(shape).add(flap.mul(loose));
    }
    m.positionNode = positionGeometry.add(vn.position.sub(positionGeometry).mul(ctx.tentAmp ?? 1)).add(vn.normal.mul(breath));
    m.shadowSide = THREE.BackSide;
    // where on the cloth (rest pose, the tent's frame) and along its weave (uv: metres along the sheet's rows and columns)
    const R = positionGeometry, uv = attribute('uv', 'vec2');
    // seams along the poles' lines (the sheet's diagonals in plan), the hem round its foot, the door's zip along its D
    const sd = R.x.sub(R.z).abs().min(R.x.add(R.z).abs()).mul(Math.SQRT1_2), along = R.x.add(R.z).abs().max(R.x.sub(R.z).abs()).mul(Math.SQRT1_2);
    // (stitches 5 mm long: up close each one, from a few metres a lighter line, as thread reads)
    const seam = band(sd, 0.024), stitch = dashes(along, 0.005, 0.65).mul(band(sd.sub(0.007), 0.0016).add(band(sd.add(0.007), 0.0016)));
    const hemB = smoothstep(hem + 0.034, hem + 0.03, R.y), hemSt = dashes(uv.x.add(uv.y), 0.005, 0.65).mul(band(R.y.sub(hem + 0.027), 0.0016));
    // two-tone: a charcoal band round its foot, sewn on with a seam and stitching at its top
    const lowB = smoothstep(0.245, 0.24, R.y), lowSeam = band(R.y.sub(0.243), 0.012), lowSt = dashes(uv.x.add(uv.y), 0.005, 0.65).mul(band(R.y.sub(0.251), 0.0016));
    const dEdge = R.x.abs().sub(float(doorW).mul(float(1).sub(R.y.div(doorH).pow(2)).max(0).sqrt())), inDoorSide = smoothstep(0.15, 0.25, R.z);
    // (its door cut along its D, pixel by pixel: the cloth keeps every quad the D's edge crosses)
    m.opacityNode = float(1).sub(smoothstep(0.2, 0.21, R.z).mul(smoothstep(0.0005, -0.0005, dEdge)).mul(smoothstep(doorH + 0.001, doorH - 0.001, R.y))); m.alphaTest = 0.5;
    // (the door's zip: its coil only peeking out at the edge, the rest under a storm flap: a band of doubled cloth beside
    // it, raised, its outer edge stitched and casting a fine shadow line)
    const onD = inDoorSide.mul(smoothstep(doorH + 0.02, doorH - 0.02, R.y));
    const zipT = band(dEdge.sub(0.004), 0.007).mul(onD), coil = fract(R.y.div(0.003)).sub(0.5).abs().mul(2);
    const flapB = smoothstep(0.004, 0.008, dEdge).mul(smoothstep(0.05, 0.046, dEdge)).mul(onD), flapEdge = band(dEdge.sub(0.048), 0.004).mul(onD), flapSt = dashes(R.y, 0.005, 0.65).mul(band(dEdge.sub(0.041), 0.0016)).mul(onD);
    // the guy-out points on its sides and back, each on a reinforcing patch with a reflective tab where the line ties on
    const G = [vec3(guyAt, guyY, 0), vec3(-guyAt, guyY, 0), vec3(0, guyY, -guyAt)];
    const guyD = min(min(length(R.sub(G[0])), length(R.sub(G[1]))), length(R.sub(G[2])));
    // (each patch a diamond of the band's charcoal cloth, along the side and up it; the reflective tab a small strip)
    const dia = (g, side) => abs(side ? R.z.sub(g.z) : R.x.sub(g.x)).add(abs(R.y.sub(g.y)).mul(1.25));
    const diaD = min(min(dia(G[0], true), dia(G[1], true)), dia(G[2], false)).add(smoothstep(0.1, 0.2, guyD));
    const patch = smoothstep(0.075, 0.068, diaD), tab = smoothstep(0.016, 0.012, diaD);
    // tension creases where the cloth really wrinkles: the props bake measured the settled fly's strain against the sheet
    // as laid out (attribute strain: the pull's direction, and how slack the cloth is across it); narrow ridges run along
    // the pull, about 2 cm apart, as deep as it is slack
    const S = attribute('strain', 'vec4'), pull = normalize(S.xyz.add(vec3(0, 1e-4, 0))), across = normalize(cross(normalGeometry, pull));
    const ph = dot(R, across).div(0.021).mul(6.2832).add(mx_noise_float(R.mul(7)).mul(2.5));
    // (faded where the ridges would be finer than a couple of pixels, or where the pull turns too fast to follow)
    // (each ridge its own: deeper or fainter along its length, so they read as cloth, not corrugation)
    const ridgeK = smoothstep(0.25, 0.75, mx_noise_float(vec3(dot(R, pull).mul(9), ph.mul(0.16), 2.7)).mul(0.5).add(0.5));
    const creases = sin(ph).mul(0.5).add(0.5).pow(3).mul(S.w).mul(0.0026).mul(ridgeK.mul(0.85).add(0.15)).mul(float(1).sub(smoothstep(0.5, 1.4, fwidth(ph))));
    // the ripstop: a grid of heavier threads every 8 mm, a little glossier than the cloth between (a faint sheen at a few
    // metres, the grid itself up close)
    const rip = max(grid1(uv.x, 0.008, 0.0012), grid1(uv.y, 0.008, 0.0012));
    // (the fly's panels, each cut and coated a little differently: between the poles' seams, and the door's; their sheen
    // and shade differ a touch, as real panels catch the light differently)
    const panelId = step01(R.x.sub(R.z)).add(step01(R.x.add(R.z)).mul(2)).add(step01(R.z.sub(0.2)).mul(step01(R.z.sub(R.x.abs())).mul(4)));
    const panelK = fract(sin(panelId.mul(12.9898).add(3.1)).mul(43758.5453));
    // (dust: fine and pale on the crown where it settles, splashed in darker speckles up from the ground, in streaks where
    // the dew ran down the walls; the crown a little faded by the sun)
    const crown = smoothstep(0.75, 1.15, R.y), settle = crown.mul(mx_noise_float(R.mul(3.1)).mul(0.5).add(0.5)).mul(0.5);
    const splash = smoothstep(0.38, 0.12, R.y).mul(smoothstep(0.62, 0.8, mx_noise_float(R.mul(70)).mul(0.5).add(0.5)));
    const streak = smoothstep(0.75, 0.25, R.y).mul(smoothstep(0.55, 0.85, mx_noise_float(vec3(R.x.mul(30), R.y.mul(1.5), R.z.mul(30))).mul(0.5).add(0.5))).mul(0.6);
    // (the taped seams raised and rounded, so they catch the light; the poles' arcs under the cloth as ridges, the cloth
    // pulled toward each clip every 25 cm along them and toward each guy-out in fine radiating lines)
    const seamH = smoothstep(0.016, 0.004, sd).mul(0.0012), ridge = smoothstep(0.035, 0.0, sd).pow(0.6).mul(0.0022);
    const cl = fract(along.div(0.25)).sub(0.5).mul(0.25), clipD = vec2(cl, sd).length(), clipTh = atan(sd, cl);
    const clipLines = abs(sin(clipTh.mul(9))).pow(10).mul(smoothstep(0.11, 0.02, clipD)).mul(smoothstep(0.004, 0.012, sd)).mul(0.0004);
    const gv = R.sub(select(length(R.sub(G[0])).lessThan(length(R.sub(G[1]))), G[0], G[1])), guyTh = atan(gv.y, gv.x.add(gv.z));
    const guyLines = abs(sin(guyTh.mul(13))).pow(10).mul(smoothstep(0.28, 0.07, guyD)).mul(0.0005);
    const h = rip.mul(0.00008).add(seamH).add(ridge).add(clipLines).add(guyLines).add(flapB.mul(0.0016)).add(flapSt.mul(0.0003)).add(stitch.mul(0.0003)).add(hemB.mul(0.0005)).add(hemSt.mul(0.0003)).add(lowSeam.mul(0.0006)).add(lowSt.mul(0.0003))
      .add(patch.mul(0.0005)).add(tab.mul(0.0004)).add(zipT.mul(coil.mul(0.0007).add(0.0004))).add(creases);
    const Nv = transformNormalToView(vn.normal).mul(faceDirection);
    const dbg = new URLSearchParams(location.search).get('tentdbg');
    m.normalNode = dbg === 'nobump' || dbg === 'vatn' ? normalize(Nv) : bumpView(normalize(Nv), h);
    // colour: the coated orange-red outside, the inside darker; the seam tape inside paler; the zip's tape dark grey;
    // dust on the lower walls
    const dust = smoothstep(0.42, 0.1, R.y).mul(mx_noise_float(R.mul(9)).mul(0.25).add(0.75)).mul(0.4);
    const outside = vec3(0.42, 0.14, 0.06), inside = vec3(0.28, 0.095, 0.042), char = vec3(0.055, 0.055, 0.06), charIn = vec3(0.04, 0.04, 0.045);
    let col = mix(select(frontFacing, outside, inside), select(frontFacing, char, charIn), lowB).mul(float(1).sub(rip.mul(0.07))).mul(float(1).sub(hemB.mul(0.1)));
    col = col.mul(panelK.sub(0.5).mul(0.08).add(1));
    // (the crown sun-faded: paler and less saturated)
    col = mix(col, col.mul(vec3(1.18, 1.32, 1.45)).min(vec3(0.6)), crown.mul(0.28).mul(float(1).sub(lowB)).mul(select(frontFacing, float(1), float(0))));
    col = mix(col, select(frontFacing, col.mul(0.72), vec3(0.36, 0.3, 0.26)), seam.mul(0.9));
    col = mix(col, select(frontFacing, char, charIn), patch);
    col = mix(col, vec3(0.7, 0.62, 0.52), stitch.add(hemSt).add(lowSt).clamp(0, 1).mul(0.55));
    col = mix(col, col.mul(0.86), flapB); col = mix(col, col.mul(0.55), flapEdge.mul(0.7));
    col = mix(col, vec3(0.7, 0.62, 0.52), flapSt.mul(0.5));
    col = mix(col, vec3(0.03, 0.03, 0.033), zipT);
    col = mix(col, vec3(0.5, 0.51, 0.52), tab);
    col = mix(col, vec3(0.5, 0.42, 0.33), dust.mul(select(frontFacing, float(1), float(0.2))));
    col = mix(col, vec3(0.56, 0.48, 0.38), settle.add(streak.mul(0.18)).mul(select(frontFacing, float(1), float(0))));
    col = mix(col, vec3(0.3, 0.22, 0.15), splash.mul(0.5).mul(select(frontFacing, float(1), float(0.3))));
    m.colorNode = dbg === 'vatn' ? vn.normal.mul(0.5).add(0.5) : col;
    // (the coating's soft sheen, the ripstop's threads a touch glossier, the reflective tabs bright)
    // (the silicone coat's satin sheen outside, each panel's a little different; dull where dusty)
    m.roughnessNode = select(frontFacing, float(0.4).add(panelK.mul(0.08)).sub(rip.mul(0.05)), mix(float(0.68), float(0.4), seam)).add(dust.add(settle).add(splash.mul(0.5)).mul(0.3)).mul(float(1).sub(tab.mul(0.6))).min(0.95);
    m.metalnessNode = tab.mul(0.35);
    // light through it from its far side, in each light's own shading, so what stands between the light and the cloth
    // shades it too (nylon this thin and this colour passes about a quarter, reddened; the charcoal band, the patches and the
    // seams far less)
    m.thicknessColorNode = vec3(1, 0.42, 0.16).mul(0.07).mul(float(1).sub(zipT)).mul(float(1).sub(seam.mul(0.4))).mul(float(1).sub(lowB.mul(0.85))).mul(float(1).sub(patch));
    m.thicknessDistortionNode = float(0.15); m.thicknessPowerNode = float(1.5); m.thicknessScaleNode = float(1); m.thicknessAttenuationNode = float(1); m.thicknessAmbientNode = float(0);
    return m;
  }

  // ---------------------------------------------------------------- the inner tent (glb part's mats inner, innerIn)
  function inner(kind, { doorW = 0.47, doorH = 0.98 } = {}) {
    const m = new THREE.MeshSSSNodeMaterial({ roughness: 0.85, side: THREE.FrontSide });
    const R = positionLocal;
    // its door cut along its D (the geometry is whole: the edge is a true curve)
    const dEdge = R.x.abs().sub(float(doorW).mul(float(1).sub(R.y.div(doorH).pow(2)).max(0).sqrt())), door = smoothstep(0.2, 0.21, R.z).mul(step01(R.z.sub(R.x.abs()))).mul(step01(dEdge.negate()));
    // the upper walls and roof are no-see-um mesh: a smooth edge with its binding, and a see-through screen of holes (every
    // other pixel or so let through, as a fine mesh is from a metre or two)
    const meshY = 0.74 * 1.16, meshA = smoothstep(meshY - 0.002, meshY + 0.002, R.y).mul(float(1).sub(door)), binding = band(R.y.sub(meshY + 0.012), 0.024);
    // (the mesh's threads, 1.4 mm apart both ways: a hole where the thread cover is under a dither threshold, so up close
    // the threads themselves stand, further off it turns to an even veil)
    // (woven across the surface: on the roof along x and z, on the walls along the wall and up it, blended by the slope)
    const roofT = max(grid1(R.x, 0.0014, 0.00045), grid1(R.z, 0.0014, 0.00045)), wallT = max(grid1(R.x.add(R.z), 0.0014, 0.00045), grid1(R.y, 0.0014, 0.00045));
    const threads = mix(wallT, roofT, smoothstep(0.55, 0.8, abs(normalLocal.y)));
    const holes = meshA.mul(float(1).sub(binding)).mul(step01(interleavedGradientNoise(screenCoordinate.xy).mul(0.9).sub(threads)));
    m.opacityNode = float(1).sub(door).mul(float(1).sub(holes)); m.alphaTest = 0.5;
    const zipT = band(dEdge.sub(0.008), 0.015).mul(smoothstep(0.15, 0.25, R.z)).mul(smoothstep(doorH + 0.02, doorH - 0.02, R.y)), coil = fract(R.y.div(0.003)).sub(0.5).abs().mul(2);
    // the bathtub: the floor's heavier fabric up the walls' first 9 cm, a seam and its stitching where they meet
    const tub = smoothstep(0.093, 0.088, R.y), tubSeam = band(R.y.sub(0.09), 0.006), tubSt = dashes(R.x.add(R.z), 0.0035, 0.6).mul(band(R.y.sub(0.095), 0.0012));
    const rip = max(max(grid1(R.x, 0.006, 0.0009), grid1(R.z, 0.006, 0.0009)), grid1(R.y, 0.006, 0.0009)).mul(0.7);
    const h = rip.mul(0.0001).mul(float(1).sub(meshA)).add(binding.mul(0.0007)).add(tubSeam.mul(0.0006)).add(tubSt.mul(0.0002)).add(zipT.mul(coil.mul(0.0005).add(0.0002)));
    m.normalNode = bumpView(normalize(transformNormalToView(normalLocal)), h);
    const base = kind === 'innerIn' ? vec3(0.5, 0.49, 0.44) : vec3(0.62, 0.6, 0.54);
    let col = base.mul(float(1).sub(rip.mul(0.05)));
    // (the mesh's threads: dark grey; its binding: dark webbing)
    col = mix(col, vec3(0.05, 0.05, 0.055), meshA.mul(float(1).sub(binding)));
    col = mix(col, vec3(0.07, 0.075, 0.08), binding.mul(meshA.max(binding)));
    col = mix(col, vec3(0.13, 0.14, 0.13), tub);
    col = mix(col, vec3(0.5, 0.47, 0.4), tubSt.mul(0.6));
    col = mix(col, vec3(0.04, 0.04, 0.045), zipT);
    m.colorNode = col;
    m.roughnessNode = mix(float(0.85), float(0.5), tub);
    // (light through its walls, in each light's own shading: under the fly, the fly shades it from the sun)
    m.thicknessColorNode = vec3(1, 0.95, 0.85).mul(0.09).mul(float(1).sub(tub)).mul(float(1).sub(zipT));
    m.thicknessDistortionNode = float(0.15); m.thicknessPowerNode = float(1.5); m.thicknessScaleNode = float(1); m.thicknessAttenuationNode = float(1); m.thicknessAmbientNode = float(0);
    return m;
  }
  const step01 = x => smoothstep(-0.0005, 0.0005, x);

  // ---------------------------------------------------------------- the no-see-um mesh: dark, half see-through
  function mesh() {
    const m = new THREE.MeshStandardNodeMaterial({ color: new THREE.Color(0.06, 0.06, 0.065), roughness: 0.9, side: THREE.DoubleSide, transparent: true, depthWrite: false });
    const R = positionLocal, holes = max(grid1(R.x.add(R.z.mul(0.5)), 0.0016, 0.0004), grid1(R.y, 0.0016, 0.0004));
    m.opacityNode = mix(float(0.42), float(0.6), holes);
    return m;
  }

  // ---------------------------------------------------------------- the floor: heavy coated polyester
  function floorMat() {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.55 });
    const R = positionLocal, rip = max(grid1(R.x, 0.008, 0.0012), grid1(R.z, 0.008, 0.0012));
    m.colorNode = vec3(0.12, 0.13, 0.12).mul(float(1).sub(rip.mul(0.08)));
    m.normalNode = bumpView(normalize(transformNormalToView(normalLocal)), rip.mul(0.00015));
    return m;
  }

  // ---------------------------------------------------------------- the gear inside: pads ribbed across, the sleeping bag
  // quilted in channels along its length with a zip down its side, the duffel's heavy nylon with its webbing handles
  function gear(name, hex) {
    const m = new THREE.MeshStandardNodeMaterial({ color: new THREE.Color(hex), roughness: name === 'sleepingBag' ? 0.55 : 0.75 });
    const R = positionLocal;
    let h, col = vec3(new THREE.Color(hex).r, new THREE.Color(hex).g, new THREE.Color(hex).b);
    if (name === 'pad' || name === 'pad2') { const rib = sin(R.z.div(0.065).mul(6.2832)).mul(0.5).add(0.5); h = rib.pow(0.6).mul(0.004); col = col.mul(rib.mul(0.18).add(0.86)); }
    else if (name === 'sleepingBag') { const ch = fract(R.x.div(0.11)).sub(0.5).abs().mul(2), puff = float(1).sub(ch.pow(2.5)); h = puff.mul(0.012); col = col.mul(puff.mul(0.25).add(0.75)); const zip = band(R.x.add(0.29), 0.012); col = mix(col, vec3(0.03, 0.03, 0.03), zip); }
    else { const web = band(R.y.sub(0.24), 0.025).add(band(R.x.sub(0.0), 0.025)).clamp(0, 1); h = web.mul(0.0015).add(max(grid1(R.x, 0.004, 0.0007), grid1(R.y, 0.004, 0.0007)).mul(0.0001)); col = mix(col, vec3(0.03, 0.03, 0.03), web.mul(0.8)); }
    m.colorNode = col;
    m.normalNode = bumpView(normalize(transformNormalToView(normalLocal)), h);
    return m;
  }

  // ---------------------------------------------------------------- the door's roll: the fly's own cloth, rolled
  function roll() {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.55, side: THREE.DoubleSide });
    // (rolled cloth: its folds are in the geometry; here the cloth's own colour, its coated face out and its inner face darker
    // where the layers show at the ends, the ripstop's faint grid, a touch of dust in the folds' hollows)
    const P = positionLocal, grain = max(grid1(P.x, 0.008, 0.0012), grid1(P.y.add(P.z), 0.008, 0.0012));
    const dusty = smoothstep(0.55, 0.85, mx_noise_float(P.mul(18)).mul(0.5).add(0.5)).mul(0.12);
    const base = select(frontFacing, vec3(0.42, 0.14, 0.06), vec3(0.28, 0.095, 0.042)).mul(float(1).sub(grain.mul(0.05)));
    m.colorNode = mix(base, vec3(0.5, 0.42, 0.33), dusty);
    m.roughnessNode = float(0.42).add(dusty.mul(0.2));
    m.normalNode = bumpView(normalize(transformNormalToView(normalLocal)), grain.mul(0.00006));
    return m;
  }

  return {
    fly, inner, mesh, floor: floorMat, gear, roll, U, through, band, dashes, grid1, bumpView,
    update(sky) {
      const F = L.fire;
      for (let i = 0; i < 3; i++) { U.fireP.array[i].copy(F[i].position); U.fireI.array[i] = F[i].intensity; }
      U.fireC.value.copy(F[0].color);
      if (L.lantern) { U.fireP.array[3].copy(L.lantern.position); U.fireI.array[3] = L.lantern.intensity; U.lanC.value.copy(L.lantern.color); }
      if (sky) { U.sunD.value.copy(sky.state.sunDir); U.sunE.value = sky.state.sunLux ?? 0; U.sunC.value.copy(sky.state.sunColor); }
    },
  };
}
