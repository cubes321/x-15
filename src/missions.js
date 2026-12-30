import { DEG, FT } from './physics/constants.js';

// Map origin (N = E = 0) is the aim point for touchdown on Rogers Dry Lake.
export const ORIGIN = { lat: 34.945, lon: -117.825 };
export const FIELD = 2270 * FT;                      // lakebed elevation
export const RUNWAY = { heading: 187 * DEG, length: 12000, width: 90, before: 3500 };
export const toNE = (lat, lon) => [(lat - ORIGIN.lat) * 111195, (lon - ORIGIN.lon) * 111320 * Math.cos((lat + ORIGIN.lat) / 2 * DEG)];

export const LAUNCH = { h: 45000 * FT, V: 236 };     // 45,000 ft, Mach 0.8

export const MISSIONS = {
  altitude: {
    name: 'Altitude mission', short: 'ALT', launch: 'Railroad Valley, Nevada', lat: 38.45, lon: -115.75,
    blurb: 'The bread-and-butter flight. Climb at 39°, shut down after 79 seconds, coast over the top near 250,000 ft and glide the rest of the 270 miles home.',
    climb: 39 * DEG, burn: 79, entryAlpha: 20 * DEG, target: 250000, profile: 'altitude',
  },
  record: {
    name: 'Flight 91', short: '91', launch: 'Smith Ranch Lake, Nevada', lat: 39.32, lon: -117.48,
    blurb: 'Joe Walker, 22 August 1963. Pull steeper and ride it to 354,200 ft: about three minutes weightless, then a hard re-entry.',
    climb: 46.7 * DEG, burn: 85, entryAlpha: 23 * DEG, target: 354200, profile: 'altitude',
  },
  speed: {
    name: 'Speed mission', short: 'SPD', launch: 'Delamar Lake, Nevada', lat: 37.33, lon: -114.95,
    blurb: 'Climb, push over and level off near 100,000 ft, then hold it there while the engine takes you to Mach 6. Watch the skin temperature.',
    climb: 28 * DEG, burn: 85, level: 102000 * FT, entryAlpha: 10 * DEG, target: 102000, profile: 'speed',
  },
  approach: {
    name: 'Approach and landing', short: 'APP', launch: 'High key, Rogers Dry Lake', approach: true,
    blurb: 'Start at high key, 36,000 ft over the lakebed with the engine cold. One turn, one flare, one chance. The place to learn the landing.',
    target: 36000, profile: 'approach',
  },
};

// Overhead pattern: circle tangent to final, flown to the left. Distances in metres, heights above the lakebed.
export const PATTERN = { radius: 3700, tangent: 7300, aim: 2700, slope: Math.tan(19 * DEG), turnSlope: Math.tan(21.5 * DEG), kias: 300 };
export const patternHeight = s => {                  // s = path distance to go to touchdown
  const f = Math.max(0, Math.min(s, PATTERN.tangent) - PATTERN.aim) * PATTERN.slope;
  return f + Math.max(0, s - PATTERN.tangent) * PATTERN.turnSlope;
};
export const HIGH_KEY = patternHeight(PATTERN.tangent + 2 * Math.PI * PATTERN.radius);
