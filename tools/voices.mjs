// Records the radio calls with Kokoro (local, CPU) into assets/voice/*.mp3. Only needed when a line changes.
//   npm run voices            record anything missing
//   npm run voices -- all     re-record everything
//   npm run voices -- gear    re-record the named lines
// Needs ffmpeg, and a Python with kokoro installed: set TTS_PY if it is not at the default path below.
import { LINES } from '../src/radio-lines.js';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PY = process.env.TTS_PY || 'C:/pinokio/api/Ultimate-TTS-Studio-SUP3R-Edition-Pinokio.git/app/tts_env/python.exe';
const CAST = { 'NASA 1': ['am_michael', 1.12], 'B-52': ['am_onyx', 1.1], CHASE: ['am_puck', 1.15] };
const out = join(import.meta.dirname, '../assets/voice'), args = process.argv.slice(2); mkdirSync(out, { recursive: true });
for (const f of readdirSync(out)) if (!LINES[f.replace('.mp3', '')]) console.log('unused clip, safe to delete:', f);
const todo = Object.keys(LINES).filter(id => args.includes('all') || args.includes(id) || (!args.length && !existsSync(join(out, id + '.mp3'))));
if (!todo.length) { console.log('All clips are recorded'); process.exit(0); }
const tmp = mkdtempSync(join(tmpdir(), 'x15voice-')), run = (cmd, a, env) => new Promise((ok, bad) => { let e = ''; const p = spawn(cmd, a, { env: { ...process.env, ...env } }); p.stdout.resume(); p.stderr.on('data', d => e += d); p.on('error', bad); p.on('close', c => c ? bad(new Error(e.slice(-2000))) : ok()); });
try {
  const lanes = Math.min(3, todo.length);                    // three light processes; each is capped at four threads
  await Promise.all(Array.from({ length: lanes }, async (_, i) => {
    const ids = todo.filter((_, j) => j % lanes === i), job = join(tmp, `job${i}.txt`);
    writeFileSync(job, ids.map(id => [id, ...CAST[LINES[id][0]], LINES[id][2] || LINES[id][1]].join('\t')).join('\n') + '\n');
    await run(PY, [join(import.meta.dirname, 'voices.py'), job, tmp], { CUDA_VISIBLE_DEVICES: '', OMP_NUM_THREADS: '4', HF_HUB_OFFLINE: '1', PYTHONUTF8: '1' });
    const trim = 'silenceremove=start_periods=1:start_threshold=-55dB:start_silence=0.07';
    for (const id of ids) await run('ffmpeg', ['-v', 'error', '-y', '-i', join(tmp, id + '.wav'), '-af', `${trim},areverse,${trim},areverse,loudnorm=I=-17:TP=-2,aresample=16000`, '-ac', '1', '-b:a', '24k', join(out, id + '.mp3')]);
  }));
  console.log(`Recorded ${todo.length} clips`);
} finally { rmSync(tmp, { recursive: true, force: true }); }
