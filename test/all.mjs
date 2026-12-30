// Runs every suite in independent processes, a few at a time, and prints each part's output as it finishes.
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
const ids = ['altitude', 'record', 'speed', 'approach'], jobs = [...ids.map(i => ['fly.mjs', i]), ['fly.mjs', 'offnominal'], ...ids.map(i => ['keyboard.mjs', i])];
const quiet = process.argv.includes('-q'); let failed = 0;
const run = ([f, a]) => new Promise(done => { let out = ''; const p = spawn(process.execPath, [new URL(f, import.meta.url).pathname.replace(/^\/(\w:)/, '$1'), a]); p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d); p.on('close', c => { if (c) failed++; console.log(`== ${f} ${a}: ${c ? 'FAILED' : 'passed'}${quiet && !c ? '' : '\n' + out.trim()}`); done(); }); });
const lane = async () => { while (jobs.length) await run(jobs.shift()); };
await Promise.all(Array.from({ length: Math.min(5, Math.max(1, availableParallelism() >> 1)) }, lane));
console.log(failed ? `\n${failed} part(s) failed` : '\nEverything passed'); process.exit(failed ? 1 : 0);
