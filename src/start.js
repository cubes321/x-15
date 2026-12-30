import { DEG } from './physics/constants.js';
import { LAUNCH, MISSIONS, PATTERN, HIGH_KEY, FIELD, RUNWAY, toNE } from './missions.js';

// Put the vehicle at the beginning of a mission: on the B-52's pylon, or at high key.
export function startMission(v, m) {
  if (m.approach) {
    // over the tangent point on the inbound course, about to begin the 360-degree overhead turn
    const c = Math.cos(RUNWAY.heading), s = Math.sin(RUNWAY.heading), x = -PATTERN.tangent - 1500;
    v.reset({ N: x * c, E: x * s, h: FIELD + HIGH_KEY + 550, V: 262, heading: RUNWAY.heading, gamma: -14 * DEG, theta: -8 * DEG, propellant: 0 });
    v.engineState = 'empty';
    return;
  }
  const [N, E] = toNE(m.lat, m.lon);
  v.reset({ N, E, h: LAUNCH.h, V: LAUNCH.V, heading: Math.atan2(-E, -N), theta: 2 * DEG, propellant: 1, captive: true });
}
