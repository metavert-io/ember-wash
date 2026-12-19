// A point light with a size: a fire's flames and its bed of coals light what is near them as an extended source does, its
// irradiance I / (d^2 + R^2) rather than a point's I / d^2, so the sand and the stones a hand's breadth from the light
// are not burnt white. Far off it is a point light. Shadows as a point light's.
// With `adapt` above 1 (the eye adapted to the dark round a small fire: desert/light.js raises the fire's light by it) the
// raise is the eye's for what is a metre or two off, where the people sit, and fades out toward the light (near, from
// `near[0]` to `near[1]` m): what is close to the fire is seen by an eye that has taken in the fire itself, so the wood
// and the stones beside it are not lit as if by a far stronger fire.
//   const l = new SoftPointLight(color, intensity); l.radius = 0.25; l.adapt = 1; l.near = [0.25, 1.0];
import * as THREE from 'three/webgpu';
import { uniform, float, smoothstep, mix, renderGroup } from 'three/tsl';

export class SoftPointLight extends THREE.PointLight {
  constructor(color, intensity, distance = 0, decay = 2) { super(color, intensity, distance, decay); this.radius = 0.25; this.adapt = 1; this.near = [0.25, 1.0]; }
  copy(source, recursive) { super.copy(source, recursive); this.radius = source.radius; this.adapt = source.adapt; this.near = [...source.near]; return this; }
}

class SoftPointLightNode extends THREE.PointLightNode {
  static get type() { return 'SoftPointLightNode'; }
  constructor(light = null) { super(light); this.radiusNode = uniform(0.25).setGroup(renderGroup); this.adaptNode = uniform(1).setGroup(renderGroup); this.nearNode = uniform(new THREE.Vector2(0.25, 1.0)).setGroup(renderGroup); }
  update(frame) { super.update(frame); this.radiusNode.value = this.light.radius; this.adaptNode.value = this.light.adapt ?? 1; this.nearNode.value.set(...(this.light.near ?? [0.25, 1.0])); }
  setupDirect(builder) {
    const v = this.getLightVector(builder), d = v.length();
    // (the light's intensity carries the eye's raise; near the light it is taken back out)
    const near = mix(float(1).div(this.adaptNode), float(1), smoothstep(this.nearNode.x, this.nearNode.y, d));
    const attenuation = float(1).div(d.mul(d).add(this.radiusNode.mul(this.radiusNode))).mul(near);
    return { lightDirection: v.normalize(), lightColor: this.colorNode.mul(attenuation) };
  }
}
SoftPointLight.registerNode(SoftPointLightNode);
