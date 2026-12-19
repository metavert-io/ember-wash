// Is every baked file newer than what it was baked from? A stale bake (the fire baked before the campers' timeline last
// changed, the plants before the land) fails here, loudly, with the bake to run. Run by npm test.
import { statSync, existsSync } from 'node:fs';
const D = new URL('../web/public/data/', import.meta.url).pathname;
// [the baked file, the files it is made from, the bake that makes it]
const RULES = [
  ['actions.json', ['camp.json'], 'actions'],
  ['fire/fire.json', ['actions.json', 'camp.json'], 'fire'],
  ['desert/land.json', ['camp.json'], 'land'],
  ['desert/plants.json', ['desert/land.json', 'camp.json'], 'plants'],
  ['desert/tent-fly.json', ['camp.json'], 'props'],
  ['desert/ring.json', ['camp.json'], 'camp'],
  ['desert/rocks.json', ['desert/land.json', 'camp.json'], 'rocks'],
  ['dog/dog.json', [], 'dog'],
];
let bad = 0;
const mt = f => (existsSync(D + f) ? statSync(D + f).mtimeMs : null);
for (const [out, ins, bake] of RULES) {
  const t = mt(out);
  if (t == null) { console.log(`missing  ${out}: npm run bake -- ${bake}`); bad++; continue; }
  const newer = ins.filter(i => (mt(i) ?? 0) > t + 1000);
  if (newer.length) { console.log(`stale    ${out} (older than ${newer.join(', ')}): npm run bake -- ${bake}`); bad++; }
  else console.log(`ok       ${out}`);
}
if (bad) { console.log(`\n${bad} bake(s) out of date or missing.`); process.exit(1); }
