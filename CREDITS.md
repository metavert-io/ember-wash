# Credits

Ember Wash's own code, scenes and pictures are MIT (see `LICENSE`). It uses these third-party works:

| What | Where it is used | Source | Licence |
|---|---|---|---|
| MakeHuman's base mesh (hm08), its macro, face and expression targets, its default skeleton and weights | the campers' bodies and motion, baked into `web/public/data/people/` | [makehumancommunity/makehuman](https://github.com/makehumancommunity/makehuman), its `makehuman/data` folder only | CC0 1.0 (the repository's LICENSE.md, section C) |
| MakeHuman's system assets: the clothes `male_casualsuit03` and `male_casualsuit05`, the shoes `shoes02` and `shoes03`, the hair `short02` and `ponytail01`, the eyebrows `eyebrow002` and `eyebrow006`, the eyelashes `eyelashes01` and `eyelashes02`, the eyes `brown` and `brownlight`, the teeth, the tongue `tongue01`, and the skins `middleage_caucasian_male` and `young_caucasian_female` | the campers' garments, hair, eyes and skin, in `web/public/data/people/` and `people/tex/` | MakeHuman's system asset pack (`makehuman_system_assets_cc0.zip`) | CC0 1.0 |
| The Yale Bright Star Catalogue, 5th revised edition (Hoffleit and Warren, 1991) | every star's position, magnitude and colour in the night sky | NASA's HEASARC, packed into Daedala's `daedala/nodes/stars` (nothing of it is in this repository) | public domain |

- `node tools/people/fetch-assets.mjs` fetches MakeHuman's assets into `local/`, which is not in this repository.
  `tools/people/characters.mjs` refuses any of them without a CC0 line.
- Every garment is recoloured with our own procedural cloth, and none carries a logo. The campers' hair strands and the
  garments' seams are procedural.
- The constellation figures are drawn between catalogue stars.
- No photographs, scans, recordings, fonts or downloaded models are used. Everything else (the land, the plants, the
  rocks, the fire, the props, the tent, the dog, the ground and the sky) is made by the Daedala graphs in `scenes/` or
  drawn by the page's shaders.
- The place, its ranges and its wash are invented.

The npm packages it depends on (not part of this repository) carry their own licences: three.js, Daedala and Vite (MIT)
and Playwright (Apache-2.0, development only). Through Daedala: webgpu (MIT), Rapier (Apache-2.0) and manifold-3d
(Apache-2.0).
