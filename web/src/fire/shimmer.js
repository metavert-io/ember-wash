// Heat shimmer: the hot air over the flames and the coals bends the light through it a little (its refractive index falls
// as it heats), so what lies behind the plume wavers by a pixel or two, in cells that rise with the gas. A quad facing the
// eye over the plume, drawn after the flames, reads the picture drawn so far a little to one side, by a rising noise's
// slope, fading toward its edges and with the heat. (?fire=noshimmer turns it off.)
import * as THREE from 'three/webgpu';
import { Fn, float, vec2, vec3, vec4, uniform, smoothstep, clamp, uv, screenUV, screenSize, viewportSharedTexture, mx_noise_float, time, positionLocal, cameraPosition, normalize, cross } from 'three/tsl';

export function createShimmer() {
  const U = { c: uniform(new THREE.Vector3()), w: uniform(0.6), h: uniform(1.0), k: uniform(0) };
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: true, fog: false, side: THREE.DoubleSide });
  m.positionNode = Fn(() => {
    // (a billboard standing on the plume's base, turned to the eye about the vertical)
    const p = positionLocal, toEye = vec3(cameraPosition.x.sub(U.c.x), 0, cameraPosition.z.sub(U.c.z)).normalize();
    const side = normalize(cross(vec3(0, 1, 0), toEye));
    return U.c.add(side.mul(p.x.mul(U.w))).add(vec3(0, p.y.add(0.5).mul(U.h), 0));
  })();
  m.outputNode = Fn(() => {
    const q = uv(), x = q.x.sub(0.5).mul(2.0), y = q.y;
    // where the plume is: a column, widest low, thinning at its edges, strongest just over the flames
    const mask = smoothstep(1.0, 0.35, x.abs()).mul(smoothstep(0.0, 0.12, y)).mul(smoothstep(1.0, 0.55, y)).mul(U.k);
    // the slope of a rising noise in metres-ish (cells a few centimetres across, carried up at a metre or two a second)
    const P = vec3(q.x.mul(U.w).mul(9.0), q.y.mul(U.h).mul(6.0).sub(time.mul(5.5)), time.mul(0.7));
    const e = 0.05, n0 = mx_noise_float(P), nx = mx_noise_float(P.add(vec3(e, 0, 0))), ny = mx_noise_float(P.add(vec3(0, e, 0)));
    const g = vec2(nx.sub(n0), ny.sub(n0)).div(e);
    const off = g.mul(mask).mul(float(+(new URLSearchParams(location.search).get("shimmerpx") ?? 1.8))).div(screenSize);   // (about two pixels at most)
    const col = viewportSharedTexture(screenUV.add(off)).rgb;
    return vec4(col, mask.greaterThan(0.002).select(1, 0));
  })();
  m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.ZeroFactor; m.blendSrcAlpha = THREE.OneFactor; m.blendDstAlpha = THREE.ZeroFactor;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
  mesh.frustumCulled = false; mesh.renderOrder = 21;
  return {
    mesh, U,
    // c: the plume's base (the flames' root, or the coals); w, h: its width and height; k: how strong (0..1)
    set(c, w, h, k) { U.c.value.set(c[0], c[1], c[2]); U.w.value = w; U.h.value = h; U.k.value = k; mesh.visible = k > 0.01; },
  };
}
