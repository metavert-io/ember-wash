// Each camper's skin, from the data.
//   skinOf(id) -> { type, blood, vellus, tint(packTint) }
// The textures' mean colour (data/people/tex, linear sRGB, the empty parts of the layout left out) under the pack's tint:
//   camperA, middleage_caucasian_male x [1, 0.97, 0.94]:  L* 69.4  a* 13.3  b* 22.2  (chroma 25.9, hue 59 degrees)
//   camperB, young_caucasian_female x [0.98, 0.93, 0.86]: L* 67.9  a* 14.5  b* 23.6  (chroma 27.7, hue 58)
// Both are yellower than living skin. The cheeks of each group measured by Xiao et al. 2017 (Skin Res. Technol. 23(1), d/8
// with the specular included; less the 0.028 the surface reflects, the albedo under it) have, in linear RGB, green 0.555 and
// blue 0.397 of red (hue 51.6 degrees); A's texture has 0.566 and 0.360, B's 0.538 and 0.330 (hue 59 and 58): an orange,
// painted skin, the more so under the fire's warm light. `correct` (linear RGB, over the pack's tint) takes A's ratios to
// the measured ones at the same luminance, and B's by the same factors, so she stays as much warmer than him as she is:
//   A: L* 69.4 a* 14.7 b* 18.7 (chroma 23.8, hue 51.7)   B: L* 67.9 a* 16.0 b* 20.2 (chroma 25.7, hue 51.6)
// type: the Fitzpatrick class of the skin so drawn, by its individual typology angle (ITA = atan((L* - 50) / b*), Chardon,
// Cretois & Hourseau 1991; the classes of Del Bino et al. 2006: over 55 very light, 41-55 light, 28-41 intermediate, 10-28
// tan, -30-10 brown, under -30 dark): A 46.1 and B 41.6, both light (II); B's freckles agree.
// blood: how strongly the blood's colour shows in the flushed parts (cheeks, nose, ears, knuckles): the man's weathered
// face a little more. vellus: the fine hairs' sheen at grazing angles: the woman's face more, the man's less (and none
// where his beard is: the shader's).
const SKIN = {
  camperA: { type: 2, blood: 1.1, vellus: 0.2, correct: [1.008, 0.989, 1.112] },
  camperB: { type: 2, blood: 1.0, vellus: 0.45, correct: [1.008, 0.989, 1.112] },
};
export function skinOf(id) {
  const S = SKIN[id];
  if (!S) return { type: 3, blood: 1, vellus: null, tint: t => t };
  return { type: S.type, blood: S.blood, vellus: S.vellus, tint: t => (t ?? [1, 1, 1]).map((v, i) => v * S.correct[i]) };
}
