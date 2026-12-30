// Fly each mission once, headless, to draw the planned track on the plotting board.
import { Vehicle, DT } from './physics/vehicle.js';
import { Guidance } from './physics/autopilot.js';
import { startMission } from './start.js';
import { FIELD } from './missions.js';
import { FT } from './physics/constants.js';
export function nominal(m) {
  const v = new Vehicle(() => ({ h: FIELD, lake: true })), g = new Guidance(m), out = []; startMission(v, m); v.captive = false;
  for (let i = 0; i < 1200 / DT && !v.stopped && !v.failure; i++) { if (i % 4 === 0) { g.update(v, DT * 4); g.fly(v, DT * 4); if (i % 480 === 0) out.push([g.range / 1852, v.h / FT, v.t]); } v.step(DT); v.events.length = 0; }
  return out;
}
