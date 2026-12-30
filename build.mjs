// Bundles everything into one self-contained page: open dist/x15.html directly, no server needed.
import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
const r = await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', target: 'es2022', write: false, legalComments: 'none' });
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script'), html = await readFile('src/index.html', 'utf8');
await mkdir('dist', { recursive: true });
await writeFile('dist/x15.html', html.replace('/*BUNDLE*/', () => js));
console.log('dist/x15.html', Math.round((html.length + js.length) / 1024) + ' KB');
