// Bundles the game into dist/: node tools/build.mjs. Any web server can host the folder.
import { build } from 'esbuild';
import { cpSync, rmSync } from 'node:fs';
const root = new URL('..', import.meta.url).pathname;
rmSync(root + 'dist', { recursive: true, force: true });
cpSync(root + 'public', root + 'dist', { recursive: true });
await build({ entryPoints: [root + 'src/main.js'], bundle: true, minify: true, format: 'esm', target: 'es2022', outfile: root + 'dist/game.js', loader: { '.json': 'json' }, legalComments: 'linked' });
