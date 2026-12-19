// This dog's particulars (plain JavaScript, for the bake and the page alike): a German-shepherd-led mix, from Daedala's
// dog breeds (character/dog's dogBreed: the breeds' measured proportions, coats and ears, blended by weight).
//   BREED                            dogBreed's result: { proportions, hair, coat, tip, targets (what it should measure) }
//   PROPORTIONS                      for character/dog's dogSkeleton
//   HAIR                             the coat's length (1 a shepherd's medium double coat)
//   coat(p, n, tag) -> [r, g, b]     linear, at a point of Daedala's reference dog standing: tan, a black saddle ragged at
//                                    its edge, sable over the shoulders and the nape, a dark mask fading up the bridge and
//                                    round the eyes, tan cheeks and spots over the eyes, a cream throat, chest and belly
//   tip(root, p, random) -> [r, g, b]  the colour at a hair's tip: black where the coat is sable, a little lighter elsewhere
import { dogBreed } from 'daedala/character/dog';

export const MIX = { 'german-shepherd': 0.85, labrador: 0.15 };
// (a shepherd's height and ears; its mask and saddle full, the mask reaching round the eyes)
// (its ears a shepherd's: large, broad at the base, carried erect)
export const BREED = dogBreed({ mix: MIX }, { height: 0.565, ears: { length: 1.06, width: 0.92 }, coat: { mask: { amount: 1, reach: 1.25 }, saddle: { amount: 1 } } });
export const PROPORTIONS = BREED.proportions;
export const HAIR = BREED.hair;
export const coat = BREED.coat;
export const tip = BREED.tip;
