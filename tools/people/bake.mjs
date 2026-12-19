// The campers' bake (npm run bake -- people): the characters from MakeHuman's CC0 assets
// (tools/people/characters.mjs; the assets from tools/people/fetch-assets.mjs) and the
// motion (tools/people/bake-motion.mjs, from actions.json). Each step runs as its own process.
import { execFileSync } from 'node:child_process';
const ROOT = new URL('../../', import.meta.url).pathname;
for (const step of ['tools/people/characters.mjs', 'tools/people/bake-motion.mjs']) {
  execFileSync(process.execPath, ['--import', './tools/register.mjs', step], { cwd: ROOT, stdio: 'inherit', env: process.env });
}
