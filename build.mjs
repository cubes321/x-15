// Bundles everything into one self-contained page: open dist/x15.html directly, no server needed.
import { build } from 'esbuild';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { LINES } from './src/radio-lines.js';

const have = new Set(await readdir('assets/voice')), missing = Object.keys(LINES).filter(id => !have.has(id + '.mp3'));
if (missing.length) throw new Error('No recording for: ' + missing.join(', ') + '. Run: npm run voices');
const voices = { name: 'voices', setup(b) {
  b.onResolve({ filter: /^virtual:voices$/ }, () => ({ path: 'voices', namespace: 'voices' }));
  b.onLoad({ filter: /.*/, namespace: 'voices' }, async () => ({ loader: 'json', contents: JSON.stringify(Object.fromEntries(await Promise.all(Object.keys(LINES).map(async id => [id, (await readFile(`assets/voice/${id}.mp3`)).toString('base64')])))) }));
} };
const r = await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', target: 'es2022', write: false, legalComments: 'none', plugins: [voices] });
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script'), html = await readFile('src/index.html', 'utf8');
// the page is distributed on its own, so it carries its own licence notices
const notices = `<!--\nX-15 flight simulator\n\n${await readFile('LICENSE', 'utf8')}\nIncludes three.js\n\n${await readFile('node_modules/three/LICENSE', 'utf8')}-->\n`;
await mkdir('dist', { recursive: true });
await writeFile('dist/x15.html', html.replace('<html', () => notices + '<html').replace('/*BUNDLE*/', () => js));
console.log('dist/x15.html', Math.round((html.length + js.length) / 1024) + ' KB');
