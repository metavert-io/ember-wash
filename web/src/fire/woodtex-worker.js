// Makes the wood's detail maps off the page's thread (woodtex.js) and hands their bytes back.
import { makeWoodMaps } from './woodtex.js';
const m = makeWoodMaps();
postMessage(m, [m.bark.data.buffer, m.twig.data.buffer, m.fibre.data.buffer]);
