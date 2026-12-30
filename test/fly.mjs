// Headless acceptance test: the autopilot flies every mission from drop to wheels-stop and the
// results are compared with published X-15 figures.
import { Vehicle, DT } from '../src/physics/vehicle.js';
import { Guidance } from '../src/physics/autopilot.js';
import { startMission } from '../src/start.js';
import { MISSIONS } from '../src/missions.js';
import { bakeSync, terrainFrom } from '../src/geo.js';
import { FT, KT, DEG, PSF, G0 } from '../src/physics/constants.js';

const terrain = terrainFrom(bakeSync());     // the same ground the game uses
const verbose = process.argv.includes('-v'), only = process.argv.find(a => MISSIONS[a]), offNominal = process.argv.includes('offnominal');
export function fly(id, tweak = {}, log = verbose, perturb) {
  const m = { ...MISSIONS[id], ...tweak }, v = new Vehicle(terrain), g = new Guidance(m);
  startMission(v, m); if (perturb) perturb(v);
  v.captive = false;
  const r = { id, phases: [] }; let next = 0, last = '';
  for (let i = 0; i < 1500 / DT && !v.stopped && !v.failure; i++) {
    if (i % 4 === 0) { g.update(v, DT * 4); g.fly(v, DT * 4); }
    v.step(DT);
    for (const e of v.events) { if (e.type === 'burnout' || e.type === 'shutdown') r.bo = { t: v.burn, h: v.h / FT, V: v.V / FT, M: v.M, gamma: v.gamma / DEG, nx: v.max.nx }; if (e.type === 'touchdown') r.td = e; }
    v.events.length = 0;
    if (g.phase !== last) { last = g.phase; if (last === 'glide' && !r.gl) r.gl = { M: v.M, h: v.h, toGo: g.toGo, exc: g.excess }; r.phases.push([last, +v.t.toFixed(1)]); if (log) console.log('--', last); }
    if (g.phase === 'entry' && v.nz > 3) { r.entryA = Math.max(r.entryA || 0, v.alpha / DEG); }
    if (g.phase === 'coast' && v.nz < 0.05 && v.qbar < 100) r.zeroG = (r.zeroG || 0) + DT;
    if (log && v.t >= next) { next += g.phase === 'flare' ? 1 : g.phase === 'final' ? 2 : 10; console.log(row(v, g)); }
    if (!Number.isFinite(v.h)) throw new Error('NaN at t=' + v.t);
  }
  r.max = v.max; r.failure = v.failure; r.v = v; r.g = g; r.time = v.t; r.peakG = g.peakG;
  if (r.td) { const [x, y] = [v, 0] && g.local({ N: r.td.N, E: r.td.E }); r.tx = x / FT; r.ty = y / FT; const [x2] = g.local(v); r.slide = (x2 - x) / FT; }
  return r;
}
const f = (x, w = 7, d = 0) => x.toFixed(d).padStart(w);
function row(v, g) { return `t${f(v.t, 6, 1)} h${f(v.h / FT)} agl${f(v.agl / FT)} V${f(v.V / FT, 6)} M${f(v.M, 5, 2)} KIAS${f(v.kias, 4)} vs${f(v.vs / FT, 6)} th${f(v.theta / DEG, 6, 1)} a${f(v.alpha / DEG, 6, 1)}/${f((g.cue.alpha || 0) / DEG, 5, 1)} b${f(v.beta / DEG, 5, 1)} phi${f(v.phi / DEG, 6, 1)}/${f(g.cue.phi / DEG, 5, 1)} n${f(v.nz, 5, 2)} q${f(v.qbar / PSF, 5)} br${f(v.brakePos, 4, 2)} rng${f(g.range / 1852, 6, 1)} toGo${f(g.toGo / 1852, 6, 1)} exc${f(g.excess / FT, 7)} arc${f((g.arc || 0) / DEG, 5)} T${f(v.skin * 1.8 - 460, 5)}F`; }

if (process.argv[1]?.endsWith('fly.mjs')) {
  let bad = 0;
  const check = (name, val, lo, hi, d = 0) => { const ok = val >= lo && val <= hi; if (!ok) bad++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(34)} ${Number(val).toFixed(d).padStart(9)}   [${lo} .. ${hi}]`); };
  for (const id of Object.keys(MISSIONS)) {
    if (offNominal || (only && id !== only)) continue;
    const r = fly(id);
    console.log(`\n${MISSIONS[id].name}: ${r.failure ?? 'landed'} after ${(r.time / 60).toFixed(1)} min   ${r.phases.map(p => p.join('@')).join(' ')}`);
    check('no failure', r.failure ? 1 : 0, 0, 0);
    if (r.bo) { check('burn time s', r.bo.t, MISSIONS[id].burn - 1, MISSIONS[id].burn + 1.5, 1); console.log(`       burnout h ${r.bo.h.toFixed(0)} ft, V ${r.bo.V.toFixed(0)} ft/s, M ${r.bo.M.toFixed(2)}, gamma ${r.bo.gamma.toFixed(1)}, nx ${r.bo.nx.toFixed(2)}`); check('thrust g at burnout', r.bo.nx, 3.3, 4.2, 2); }
    if (id === 'altitude') check('apogee ft (250,000)', r.max.h / FT, 240000, 262000);
    if (id === 'record') { check('apogee ft (354,200)', r.max.h / FT, 340000, 368000); check('max Mach (5.58)', r.max.M, 5.2, 5.9, 2); }
    if (id === 'speed') { check('max Mach (6.0-6.7)', r.max.M, 5.8, 6.7, 2); check('skin temp F (<1350)', r.max.skin * 1.8 - 460, 700, 1350); }
    if (r.bo && id !== 'speed') { check('entry peak g (5)', r.peakG, 4.3, 5.8, 2); check('entry alpha deg (15-26)', r.entryA, 15, 26.5, 1); }
    if (r.td) { check('touchdown KIAS (avg 185)', r.td.kias, 160, 215); check('sink ft/s (avg 4)', r.td.sink / FT, 0, 7, 1); check('touchdown alpha deg (avg 7)', r.td.alpha / DEG, 3, 12, 1); check('along-runway miss ft', r.tx, -4000, 4000); check('cross-runway miss ft', r.ty, -150, 150); check('slideout ft', r.slide, 2500, 9000); }
    console.log(`       max q ${(r.max.q / PSF).toFixed(0)} psf, max nz ${r.max.nz.toFixed(1)}, skin ${(r.max.skin * 1.8 - 460).toFixed(0)} F, weightless ${(r.zeroG || 0).toFixed(0)} s, RCS left ${(r.v.rcs / 113.4 * 100).toFixed(0)}%`);
  }
  if (offNominal || !only) {
    console.log('\nBoost against the typical mission in AIAA-93-0309 fig 5');
    const d = fly('altitude', { climb: 40 * DEG, burn: 85 }, false).bo;
    check('burnout altitude ft (158,000)', d.h, 150000, 166000); check('burnout velocity fps (5,400)', d.V, 5130, 5670);
    console.log('\nOff-nominal flights: guidance must still land them');
    for (const [id, tw, p] of [['altitude', { climb: 36 * DEG }], ['altitude', { climb: 42 * DEG }], ['altitude', { burn: 76 }], ['altitude', { burn: 82 }], ['altitude', { burn: 85 }], ['altitude', { burn: 85, climb: 36 * DEG }], ['altitude', { burn: 85, climb: 42 * DEG }], ['approach', {}, v => { v.h -= 2600; }], ['record', { climb: 44 * DEG }], ['record', { climb: 49 * DEG }], ['record', { entryAlpha: 18 * DEG }],
      ['speed', { burn: 80 }], ['speed', { climb: 33 * DEG }], ['approach', {}, v => { v.h += 1200; }], ['approach', {}, v => { v.h -= 1500; }], ['approach', {}, v => { v.E += 2500; }], ['approach', {}, v => { v.E -= 3000; v.h += 600; }]]) {
      const r = fly(id, tw, false, p);
      check(`${id} ${Object.entries(tw).map(([k, x]) => k + ' ' + (x > 3 ? x : (x / DEG).toFixed(0))).join(' ') || String(p).slice(7, -3)}`.slice(0, 34), r.failure || !r.td ? 0 : 1, 1, 1);
      if (r.failure) console.log('       ' + r.failure); else console.log(`       miss ${r.tx.toFixed(0)}, ${r.ty.toFixed(0)} ft at ${r.td.kias.toFixed(0)} KIAS, ${(r.td.sink / FT).toFixed(1)} ft/s`);
    }
  }
  if (offNominal || !only) {
    console.log('\nHands off: engine lit, then nobody touches anything');
    const v = new Vehicle(terrain); startMission(v, MISSIONS.altitude); v.captive = false; v.ctl.engine = true; let finite = 1;
    for (let i = 0; i < 1500 / DT && !v.stopped && !v.failure; i++) { if (v.t > 15 && v.t < 15 + DT) v.thetaRef = 39 * DEG; v.step(DT); if (![v.h, v.V, v.alpha, v.w[0], v.w[1], v.w[2], v.skin].every(Number.isFinite)) { finite = 0; break; } }
    check('state stays finite', finite, 1, 1); check('flight ends', v.failure || v.stopped ? 1 : 0, 1, 1); console.log(`       ${v.failure ?? 'stopped'} after ${v.t.toFixed(0)} s, peak ${(v.max.h / FT).toFixed(0)} ft`);
  }
  console.log(bad ? `\n${bad} check(s) failed` : '\nAll checks passed'); process.exit(bad ? 1 : 0);
}
