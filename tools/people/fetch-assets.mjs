// Fetch the MakeHuman assets the campers are made from into local/makehuman (not committed): the base mesh, its targets,
// skeleton and weights from MakeHuman's repository (makehuman/data, a sparse clone), and the system asset pack (clothes,
// hair, eyebrows, eyelashes, eyes, teeth, skins). All CC0: MakeHuman's LICENSE.md (section C) and each file's own header.
//   node tools/people/fetch-assets.mjs        (needs git, curl and unzip; about 300 MB)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
const DIR = process.env.PEOPLE_ASSETS || join(new URL('../../', import.meta.url).pathname, 'local/makehuman');
mkdirSync(DIR, { recursive: true });
const run = (cmd, args, cwd = DIR) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });
if (!existsSync(join(DIR, 'mh'))) {
  run('git', ['clone', '--depth', '1', '--filter=blob:none', '--sparse', 'https://github.com/makehumancommunity/makehuman.git', 'mh']);
  run('git', ['sparse-checkout', 'set', 'makehuman/data/3dobjs', 'makehuman/data/rigs', 'makehuman/data/targets', 'makehuman/data/modifiers'], join(DIR, 'mh'));
}
if (!existsSync(join(DIR, 'sysassets'))) {
  run('curl', ['-sSL', '-o', 'sysassets.zip', 'https://mirror1.makehuman.net/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip']);
  run('unzip', ['-q', '-o', 'sysassets.zip', '-d', 'sysassets']);
}
console.log(`MakeHuman's CC0 assets are in ${DIR}`);
