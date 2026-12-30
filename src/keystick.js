// Turns on/off keys into a stick. Deflection ramps like a hand moving, centres quickly, and full travel is geared
// down for keys: gentler in roll everywhere, and gentler in both axes close to the ground.
import { clamp, smooth } from './physics/constants.js';
export function gearing(v) { const up = smooth(60, 900, v.agl), air = smooth(100, 700, v.qbar); return { p: 1 - air * (.55 - .30 * up), r: 1 - air * (.72 - .30 * up), y: 1 }; }
export function keyStick(stick, want, dt, v) {
  const g = gearing(v);
  for (const a in stick) { const to = (want[a] || 0) * g[a], rate = to === 0 || Math.sign(to) !== Math.sign(stick[a]) ? 7 : 1.9; stick[a] += clamp(to - stick[a], -rate * dt, rate * dt); }
  return stick;
}
