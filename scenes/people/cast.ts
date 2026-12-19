// Who the campers are: two invented people made from MakeHuman's CC0 base mesh and targets (body and face), its CC0
// system proxies (eyes, brows, lashes, teeth, hair, garments, boots, the hat) and our own looks for the clothes (no brands:
// every garment's colour and weave is ours, over the asset's own folds). A helper module (no graph);
// tools/people/characters.mjs builds them.
//
// MakeHuman's sliders (0..1): gender 0 female .. 1 male; age 0.5 = 25 years, 1 = 90 (0.62 is about 41, 0.56 about 32);
// muscle, weight, height, proportions 0.5 average. Detail targets are files under targets/ with a weight (a slider's
// -incr/-decr pair is one direction each).

export type Garment = { look: string, tint?: number[], pattern?: string, scale?: number, procedural?: boolean };
// a garment's details, placed on its surface by the page (x across the body, y a body height's name and an offset (m),
// the side it is on): pockets ('patch', 'flap'), 'button', 'snap', 'rivet', belt 'loop', a shirt's 'placket', a 'fly'
export type Detail = { kind: string, x?: number, y: number | [string, number], side?: 'front' | 'back', size?: number[], garment?: number, [k: string]: any };
// a seam a garment really has (tools/people/characters.mjs draws it with daedala/character/tailor): along a limb on one
// side of it, round the trunk at a height, through points on the front, back or top (x and a body height, mirrored to the
// other side when asked), or down the trunk's sides; rows of topstitching on one side (1, 2) or each side (-1, -2)
export type Seam = { along?: 'legL' | 'legR' | 'armL' | 'armR' | 'legs' | 'arms', side?: 'outer' | 'inner' | 'back' | 'front', from?: number, to?: number,
  around?: [string, number], through?: 'front' | 'back' | 'top', points?: [number, number | [string, number]][], mirror?: boolean,
  sides?: [[string, number], [string, number]], rows: number, flip?: boolean };
// the skin's close-up look: scattering, freckles, a short beard, moles placed from the face's landmarks (eyeL, eyeR, nose,
// mouth, mouthL, mouthR, chin, earL, earR, brow) and an offset (m), put on the skin
export type SkinLook = { subsurface?: boolean, lidsUp?: number, freckles?: number, beard?: { amount: number, length?: number, colour?: number[] }, moles?: { from: string, off: number[], r?: number, kind?: string }[] };
// hair: strand cards grown over the hair's own shell below a hat's band (flow 'down': short hair lying down and back;
// 'tie': drawn back to a ponytail's tie), and a ponytail out of a cap's opening
export type HairCards = { count: number, length: number, width: number, flow: 'down' | 'tie', lift?: number, below?: number, sideburns?: { count: number, length: number } };
export type Person = {
  id: string, macro: Record<string, number>, details: [string, number][], skin: string, skinTint: number[],
  eyes: string, brows: string, lashes: string, hair: string, hairTint: number[],
  // (covered: a garment worn under another, not drawn where the other covers it well in from its edges: { shirt: 'jacket' };
  // seated: the trousers (`under`) drawn in and the garments over them out at the hip's crease as the hip bends)
  clothes: { asset: string, looks: Record<string, Garment>, wear?: number, dust?: number, knees?: number, details?: Detail[], stitch?: Record<string, 'islands' | Seam[]>, covered?: Record<string, string>, seated?: { under: string, dip?: number, lift?: number } }[],
  // a hat or cap built to the head (daedala/character/headwear): where its band sits (m above the eyes' centres, front and
  // back), its shape, each part's look
  hat?: { asset?: string, procedural?: string, look?: Garment, build?: 'hat' | 'cap', band?: { front: number, back: number, clearance?: number }, shape?: Record<string, any>, looks?: Record<string, Garment>, stain?: number },
  stubble?: number, skinLook?: SkinLook, hairCards?: HairCards, ponytail?: { length: number, gather?: number },
};
// the jeans' seams: outer and inner leg seams, the waistband's, the front pockets' scoops, the back yoke and the seat's seam
const JEANS_SEAMS: Seam[] = [
  { along: 'legs', side: 'outer', from: 0.04, to: 1, rows: 1 },
  { along: 'legs', side: 'inner', from: 0.1, to: 1, rows: 2 },
  { around: ['waistY', -0.048], rows: 2 },
  { through: 'front', points: [[0.085, ['waistY', -0.04]], [0.115, ['waistY', -0.075]], [0.15, ['waistY', -0.115]], [0.168, ['waistY', -0.14]]], mirror: true, rows: 2, flip: true },
  { through: 'back', points: [[0.17, ['waistY', -0.085]], [0.09, ['waistY', -0.105]], [0.0, ['waistY', -0.125]]], mirror: true, rows: 2 },
  { through: 'back', points: [[0, ['waistY', -0.05]], [0, ['hipY', -0.04]], [0, ['hipY', -0.1]]], rows: 2 },
];
// work trousers: leg seams, the waistband, the pockets' openings, the seat's seam (no yoke)
const TROUSER_SEAMS: Seam[] = [
  { along: 'legs', side: 'outer', from: 0.04, to: 1, rows: 1 },
  { along: 'legs', side: 'inner', from: 0.1, to: 1, rows: 1 },
  { around: ['waistY', -0.042], rows: 1 },
  { through: 'front', points: [[0.1, ['waistY', -0.035]], [0.135, ['waistY', -0.09]], [0.158, ['waistY', -0.15]]], mirror: true, rows: 1, flip: true },
  { through: 'back', points: [[0, ['waistY', -0.045]], [0, ['hipY', -0.04]], [0, ['hipY', -0.1]]], rows: 2 },
];
// a shirt's: the shoulders, a yoke across the back, the sleeves' undersides and the cuffs' seams, the sides
const SHIRT_SEAMS: Seam[] = [
  { through: 'top', points: [[0.07, ['neckZ', 0]], [0.16, ['neckZ', 0.0]]], mirror: true, rows: 1 },
  { through: 'back', points: [[0.17, ['chestY', 0.075]], [0, ['chestY', 0.08]]], mirror: true, rows: 1 },
  { along: 'arms', side: 'inner', from: 0.08, to: 0.97, rows: 1 },
  { along: 'arms', side: 'outer', from: 0.86, to: 0.98, rows: 0 },
  { sides: [['chestY', -0.07], ['hipY', 0.0]], rows: 1 },
];

export const CAST: Person[] = [
  {
    // camperA: the builder. A tall, broad man in his early forties: a square jaw, a strong nose, crow's feet, a few days'
    // stubble; short dark-brown hair under a wide-brimmed hat; a canvas work jacket over a plaid flannel shirt, worn jeans,
    // leather work boots.
    id: 'camperA',
    macro: { gender: 1, age: 0.62, muscle: 0.62, weight: 0.57, height: 0.58, proportions: 0.62, caucasian: 0.82, african: 0.06, asian: 0.12 },
    details: [
      ['head/head-square.target', 0.45], ['chin/chin-width-incr.target', 0.35], ['chin/chin-prominent-incr.target', 0.3],
      ['nose/nose-scale-vert-incr.target', 0.25], ['nose/nose-hump-incr.target', 0.35], ['nose/nose-width2-incr.target', 0.2],
      ['eyebrows/eyebrows-trans-down.target', 0.25], ['eyes/l-eye-bag-incr.target', 0.3], ['eyes/r-eye-bag-incr.target', 0.3],
      ['mouth/mouth-lowerlip-volume-decr.target', 0.2], ['neck/neck-scale-horiz-incr.target', 0.35],
      ['torso/torso-vshape-incr.target', 0.25], ['cheek/l-cheek-bones-incr.target', 0.25], ['cheek/r-cheek-bones-incr.target', 0.25],
      // (his own: a heavier brow ridge, a longer nose a touch off true, deep-set eyes, a strong jaw a little uneven)
      ['forehead/forehead-nubian-incr.target', 0.15], ['nose/nose-trans-in.target', 0.08],
      ['nose/nose-septumangle-decr.target', 0.25], ['nose/nose-width3-incr.target', 0.2], ['chin/chin-jaw-drop-incr.target', 0.2],
      ['chin/chin-bones-incr.target', 0.3], ['asym/asym-brown-1-l.target', 0.4], ['asym/asym-eye-2-r.target', 0.15], ['asym/asym-jaw-1-l.target', 0.35],
      ['asym/asym-cheek-1-r.target', 0.3], ['asym/asym-mouth-1-l.target', 0.25], ['ears/l-ear-flap-incr.target', 0.2],
      ['cheek/l-cheek-volume-decr.target', 0.2], ['cheek/r-cheek-volume-decr.target', 0.25],
    ],
    skin: 'middleage_caucasian_male', skinTint: [1.0, 0.97, 0.94],
    eyes: 'brownlight', brows: 'eyebrow006', lashes: 'eyelashes02', hair: 'short02', hairTint: [0.21, 0.155, 0.11],
    // (close up: scattering, a few freckles from the sun, a short beard of three or four days, kept all evening; two moles)
    // (his upper lids raised a little at rest: his heavy brow and bags otherwise make him look half asleep)
    skinLook: { subsurface: true, lidsUp: 0.55, freckles: 0.12, beard: { amount: 1, length: 0.0013, colour: [0.07, 0.05, 0.04] },
      moles: [{ from: 'eyeL', off: [0.018, -0.05, -0.012], r: 0.0014 }, { from: 'earR', off: [0.018, -0.04, 0.025], r: 0.0011 }, { from: 'brow', off: [-0.03, 0.035, -0.01], r: 0.0008, kind: 'spot' }] },
    // (short hair at the sides and back under the hat, lying down and back; sideburns)
    hairCards: { count: 1800, length: 0.016, width: 0.0042, flow: 'down', lift: 0.05, below: 0.006, sideburns: { count: 160, length: 0.01 } },
    clothes: [
      { asset: 'male_casualsuit05', looks: {
        jacket: { look: 'canvas', tint: [0.55, 0.42, 0.26], thread: [0.5, 0.38, 0.22] },                  // brown duck canvas, worn
        shirt: { look: 'flannel', pattern: 'buffalo-red', tint: [0.62, 0.12, 0.09], thread: [0.42, 0.1, 0.08] },
        // (our own indigo twill, worn pale; gold-tan thread, fine)
        jeans: { look: 'denim', procedural: true, tint: [0.085, 0.14, 0.28], thread: [0.66, 0.47, 0.22], hem: { fold: 0.02, stitch: 0.015 } },
      }, wear: 0.85, dust: 0.9, knees: 0.55,
      stitch: { jacket: 'islands', shirt: 'islands', jeans: JEANS_SEAMS },
      // (the shirt under the jacket's fronts: skinned apart from them, it pushes through them in some poses)
      covered: { shirt: 'jacket' },
      // (seated: the jeans drawn in and the jacket's and the shirt's hems out at the hip's crease)
      seated: { under: 'jeans' },
      details: [
        // the shirt's button band in the jacket's open front (garment 1: the shirt)
        { kind: 'placket', x: 0, y: ['chestY', -0.12], top: 1.5, bottom: 1.2, garment: 1, spacing: 0.085, colour: [0.82, 0.78, 0.7], thread: [0.5, 0.12, 0.1] },
        // the jeans (garment 2): belt loops, rivets at the front pockets' corners, the fly, the back pockets
        ...[-0.155, -0.075, 0.075, 0.155].map(x => ({ kind: 'loop', x, y: ['waistY', -0.025], size: [0.011, 0.042], garment: 2, thread: [0.66, 0.47, 0.22] })),
        ...[-0.163, 0.163].map(x => ({ kind: 'rivet', x, y: ['waistY', -0.135], garment: 2, metal: 1, rough: 0.35 })),
        ...[-0.088, 0.088].map(x => ({ kind: 'rivet', x, y: ['waistY', -0.055], garment: 2, metal: 1, rough: 0.35 })),
        // (the coin pocket inside the right front pocket)
        { kind: 'patch', x: -0.125, y: ['waistY', -0.075], size: [0.045, 0.05], garment: 2, thread: [0.66, 0.47, 0.22] },
        { kind: 'fly', x: 0, y: ['waistY', -0.045], garment: 2, offset: 0.03, depth: 0.15, thread: [0.66, 0.47, 0.22] },
        ...[-0.085, 0.085].map(x => ({ kind: 'patch', x, y: ['hipY', -0.02], side: 'back', size: [0.13, 0.15], garment: 2, thread: [0.66, 0.47, 0.22] })),
        // the jacket (garment 0): snaps down its front edge
        ...[0, 1, 2].map(k => ({ kind: 'snap', x: 0.115, y: ['chestY', -0.16 - k * 0.11], garment: 0, colour: [0.32, 0.26, 0.2], metal: 0.6 })),
      ] },
      { asset: 'shoes03', looks: { boots: { look: 'leather', tint: [0.36, 0.22, 0.12] } }, dust: 1 },
    ],
    // (a wide-brimmed felt hat built to his head: a centre crease and side dents, the front pinched, a leather band, the
    // brim curled up at the sides and bound at its edge, sweat-stained at the band)
    hat: { build: 'hat', band: { front: 0.043, back: 0.022, clearance: 0.007 }, stain: 0.9,
      shape: { segs: 96, rings: 24, height: 0.115, taper: 0.84, fillet: 0.026, crease: { depth: 0.03, width: 0.024 }, dents: { depth: 0.014 }, pinch: { depth: 0.022, width: 0.3 }, brim: { width: 0.082, curl: 0.034 } },
      looks: {
        felt: { look: 'felt', matted: true, tint: [0.26, 0.19, 0.13], hem: false },
        band: { look: 'leather', tint: [0.2, 0.13, 0.08], hem: false, edgeRows: { count: 1, spacing: 0.02, first: 0.0025 }, thread: [0.32, 0.22, 0.13] },
        binding: { look: 'twill', tint: [0.22, 0.16, 0.11], hem: false, edgeRows: { count: 1, spacing: 0.02, first: 0.0062 }, thread: [0.24, 0.17, 0.11] },
        sweatband: { look: 'leather', tint: [0.3, 0.2, 0.12], hem: false },
        // (the brim's underside: the same felt in its own shade, matte)
        under: { look: 'felt', matted: true, tint: [0.17, 0.125, 0.088], hem: false },
      } },
  },
  {
    // camperB: a woman in her early thirties, slighter and lighter on her feet: an oval face, a fine nose, full brows;
    // dark hair in a ponytail out of the back of a plain cap; a green-and-black plaid flannel shirt, tan canvas trousers,
    // hiking boots.
    id: 'camperB',
    macro: { gender: 0, age: 0.56, muscle: 0.55, weight: 0.46, height: 0.52, proportions: 0.65, caucasian: 0.55, african: 0.15, asian: 0.3 },
    details: [
      ['head/head-oval.target', 0.5], ['nose/nose-scale-horiz-decr.target', 0.25], ['nose/nose-point-up.target', 0.2],
      ['mouth/mouth-lowerlip-volume-incr.target', 0.25], ['mouth/mouth-cupidsbow-incr.target', 0.3],
      ['cheek/l-cheek-bones-incr.target', 0.35], ['cheek/r-cheek-bones-incr.target', 0.35], ['chin/chin-width-decr.target', 0.2],
      ['eyebrows/eyebrows-angle-up.target', 0.2], ['neck/neck-scale-horiz-decr.target', 0.2],
      // (her own: a small upturned nose with flared nostrils, a fuller cheek, a narrower forehead, a little asymmetry)
      ['nose/nose-flaring-incr.target', 0.25], ['nose/nose-point-width-decr.target', 0.2], ['cheek/l-cheek-volume-incr.target', 0.2],
      ['cheek/r-cheek-volume-incr.target', 0.15], ['forehead/forehead-temple-decr.target', 0.2], ['chin/chin-triangle.target', 0.15],
      ['asym/asym-brown-2-r.target', 0.35], ['asym/asym-eye-1-l.target', 0.3], ['asym/asym-mouth-1-r.target', 0.3], ['asym/asym-cheek-2-l.target', 0.25],
      ['ears/r-ear-lobe-incr.target', 0.2],
    ],
    skin: 'young_caucasian_female', skinTint: [0.98, 0.93, 0.86],
    eyes: 'brown', brows: 'eyebrow002', lashes: 'eyelashes01', hair: 'ponytail01', hairTint: [0.17, 0.12, 0.09],
    skinLook: { subsurface: true, lidsUp: 0.15, freckles: 0.45, moles: [{ from: 'mouthR', off: [-0.006, 0.013, 0.004], r: 0.0009 }, { from: 'eyeL', off: [0.03, 0.012, -0.02], r: 0.0008 }] },
    // (her hair drawn back from the temples and the nape to the ponytail's tie, out of the cap's opening over its strap)
    hairCards: { count: 1300, length: 0.026, width: 0.0045, flow: 'tie', lift: 0.03, below: 0.004 },
    ponytail: { length: 0.27, gather: 0.011 },
    clothes: [
      { asset: 'male_casualsuit03', looks: {
        shirt: { look: 'flannel', pattern: 'hunter', tint: [0.16, 0.3, 0.2] },
        jeans: { look: 'canvas', tint: [0.6, 0.52, 0.38] },                       // tan canvas trousers
      }, wear: 0.5, dust: 0.75, knees: 0.2,
      stitch: { shirt: SHIRT_SEAMS, jeans: TROUSER_SEAMS },
      // (seated: the trousers drawn in and the shirt's hem out at the hip's crease)
      seated: { under: 'jeans' },
      details: [
        // the shirt (garment 0): its button band and two flap pockets on the chest
        { kind: 'placket', x: 0, y: ['chestY', -0.1], top: 1.29, bottom: 0.88, garment: 0, spacing: 0.08, colour: [0.86, 0.82, 0.72], thread: [0.15, 0.25, 0.17] },
        ...[-0.07, 0.07].map(x => ({ kind: 'flap', x, y: ['chestY', -0.075], size: [0.1, 0.12], garment: 0, flapH: 0.04, thread: [0.15, 0.25, 0.17], buttonColour: [0.86, 0.82, 0.72] })),
        // the trousers (garment 1): belt loops and back pockets
        ...[-0.13, -0.065, 0.065, 0.13].map(x => ({ kind: 'loop', x, y: ['waistY', -0.02], size: [0.01, 0.038], garment: 1, thread: [0.42, 0.36, 0.25] })),
        ...[-0.07, 0.07].map(x => ({ kind: 'patch', x, y: ['hipY', -0.01], side: 'back', size: [0.12, 0.13], garment: 1, thread: [0.42, 0.36, 0.25] })),
      ] },
      { asset: 'shoes02', looks: { boots: { look: 'leather', tint: [0.42, 0.3, 0.2] } }, dust: 1 },
    ],
    // (a plain six-panel cotton cap, no logo: seams stitched each side, eyelets, a top button, a curved bill with rows of
    // stitching, the opening at the back over its strap)
    hat: { build: 'cap', band: { front: 0.036, back: 0.006, clearance: 0.005 }, stain: 0.5,
      shape: { segs: 96, rings: 20, bulge: 0.005, crown: 0.004, bill: { width: 0.08, curve: 0.03, pitch: 0.26 }, opening: { width: 0.066, height: 0.042, strap: 0.02 } },
      looks: {
        crown: { look: 'twill', tint: [0.34, 0.37, 0.3], hem: { fold: 0, stitch: 0.006 }, thread: [0.3, 0.33, 0.26] },
        bill: { look: 'twill', tint: [0.33, 0.36, 0.29], hem: false, edgeRows: { count: 8, spacing: 0.0065, first: 0.005 }, thread: [0.3, 0.33, 0.26] },
        under: { look: 'twill', tint: [0.2, 0.24, 0.18], hem: false, edgeRows: { count: 8, spacing: 0.0065, first: 0.005 }, thread: [0.22, 0.26, 0.2] },
        button: { look: 'twill', tint: [0.3, 0.33, 0.27], hem: false },
        strap: { look: 'twill', tint: [0.31, 0.34, 0.28], hem: { fold: 0, stitch: 0.003 }, thread: [0.28, 0.31, 0.24] },
        tie: { look: 'leather', tint: [0.05, 0.045, 0.045], hem: false },
      } },
  },
];
