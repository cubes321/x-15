// Can a person with a keyboard fly it? A deliberately clumsy pilot: keys are on/off, 250 ms behind,
// ignores small errors, chases the yellow needles, and presses the same keys the prompts ask for.
import { Vehicle, DT } from '../src/physics/vehicle.js';
import { Guidance } from '../src/physics/autopilot.js';
import { startMission } from '../src/start.js';
import { MISSIONS } from '../src/missions.js';
import { bakeSync, terrainFrom } from '../src/geo.js';
import { keyStick } from '../src/keystick.js';
import { promptKeys } from '../src/prompts.js';
import { FT, DEG, clamp, wrapPi } from '../src/physics/constants.js';
const terrain = terrainFrom(bakeSync()); let bad = 0;
const only = process.argv[2];
for (const id of Object.keys(MISSIONS)) if (!only || id === only) for (const [lag, dead, screenOnly] of [[.25, 1.5], [.4, 2.5], [.3, 2, true]]) {
  const m = MISSIONS[id], v = new Vehicle(terrain), g = new Guidance(m); startMission(v, m); v.captive = false;
  const st = { p: 0, r: 0 }, seen = []; let t0 = 0, key = { p: 0, r: 0 }, brakeT = 0; const k = v.ctl, h = 1 / 60;
  for (let i = 0; i < 1300 * 60 && !v.stopped && !v.failure; i++) {
    g.update(v, h);
    seen.push([g.cue.theta - v.theta, wrapPi(g.cue.phi - v.phi), v.w[1], v.w[0]]); if (seen.length > lag * 60) seen.shift();
    const [ep, er, q, p] = seen[0], db = dead * DEG;
    // press while the needle is off centre, let go a little early as it swings back
    const want = (e, w, d) => Math.abs(e) < d ? 0 : Math.abs(e) < 6 * d && Math.sign(e) === Math.sign(w) && Math.abs(w) > Math.abs(e) * 1.0 ? 0 : Math.sign(e);
    key = { p: want(ep, q, g.phase === 'flare' ? db * .5 : db), r: want(er, p, db * 2) };
    keyStick(st, key, h, v);
    k.pitch = st.p; k.roll = st.r;
    if (g.phase === 'drop' && v.t > 2.5) k.engine = true; if (g.phase === 'boost' && v.burn > m.burn + .6) k.engine = false;
    if (['coast', 'entry'].includes(g.phase) && (v.vs < 0 || v.h < 40000) && !m.level) { if (!k.alphaHold) { k.alphaHold = true; v.alphaRef = m.entryAlpha; } if (v.nz < 4.5) k.pitch = 0; } else k.alphaHold = false;
    if ((brakeT += h) > 2) { brakeT = 0; k.brake = ['pattern', 'final'].includes(g.phase) ? Math.round(g.brake * 10) / 10 : g.phase === 'glide' ? (g.excess > 7600 ? 1 : g.excess < 1500 ? 0 : k.brake) : g.phase === 'entry' ? k.brake : 0; }
    if (screenOnly) {                                       // no inside knowledge: only what the display says, the moment it says it
      if (['pattern', 'final'].includes(g.phase) && brakeT === 0) k.brake = g.phase === 'pattern' && g.excess > 450 ? 1 : v.kias > 312 ? Math.min(1, k.brake + .1) : v.kias < 292 ? Math.max(0, k.brake - .1) : k.brake > .5 ? .1 : k.brake;
      const pr = promptKeys(g, v); if (pr.includes('V')) k.ventral = false; if (pr.includes('F')) k.flaps = true; if (pr.includes('G') && !(v.kias > 340 || v.M > .8)) k.gear = true;
    } else if (g.phase === 'final' && v.agl < 1000) k.ventral = false; if (g.phase === 'flare') k.brake = screenOnly ? k.brake : 0; if (g.phase === 'flare' && !screenOnly) { k.ventral = false; if (v.agl < 90) k.flaps = true; if (v.agl < 60) k.gear = true; }
    for (let j = 0; j < 4; j++) v.step(DT); v.events.length = 0;
  }
  const t = v.touch, ok = !v.failure && v.stopped; if (!ok) bad++; const [x, y] = t ? g.local(t) : [NaN, NaN];
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${id.padEnd(9)} lag ${lag}s dead ${dead}°${screenOnly ? ' screen only' : ''}: ${v.failure ?? 'landed'}, bank ${t ? (t.phi / DEG).toFixed(0) : '-'}°, apogee ${(v.max.h / FT / 1000).toFixed(0)}k, max ${v.max.nz.toFixed(1)} g, touchdown ${t ? `${t.kias.toFixed(0)} KIAS ${(t.sink / FT).toFixed(1)} ft/s at ${(x / FT).toFixed(0)}, ${(y / FT).toFixed(0)} ft` : '-'} phase ${g.phase}`);
}
process.exit(bad ? 1 : 0);
