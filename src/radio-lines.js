// Every radio call, in one place: the game shows and plays them, tools/voices.mjs records them.
// id: [speaker, caption, spoken form if it differs]
import { MISSIONS } from './missions.js';
import { DEG } from './physics/constants.js';

const LINES = {
  cap: ['B-52', 'Lake is clear, chase is in position. Drop on your call.'],
  drop: ['B-52', 'Drop! X-15 is away.', 'Drop! X fifteen is away.'],
  nolight: ['NASA 1', 'No light yet. Get the engine started.'],
  light: ['NASA 1', 'Good light. Bring the nose up.'],
  track: ['NASA 1', 'On track, on profile.'],
  pushover: ['NASA 1', 'On profile. Get ready to push over.'],
  standby: ['NASA 1', 'Stand by for shutdown.'],
  peak: ['NASA 1', 'We have shutdown. Expect a peak near', 'We have shutdown. Expect a peak near,'],
  ent: ['NASA 1', 'You have g building. Hold about five.', 'You have gee building. Hold about five.'],
  brakes: ['NASA 1', 'You are high on energy. Speed brakes.'],
  good: ['NASA 1', 'Looking good. Head for the lake.'],
  lake: ['NASA 1', 'You should have the lakebed in sight.'],
  hkturn: ['NASA 1', 'High key. Start your left turn.'],
  hk: ['NASA 1', 'Coming up on high key. Runway one eight, wind calm.'],
  lowkey: ['CHASE', 'Low key, looks good.'],
  finv: ['CHASE', 'On final. Do not forget the ventral.'],
  fin: ['CHASE', 'On final.'],
  gear: ['CHASE', 'Gear! Gear!'],
  geardown: ['CHASE', 'Gear is down. Ease it on.'],
  home: ['NASA 1', 'Very nice. Welcome home.'],
  keepv: ['NASA 1', 'Keep the ventral on until final.'],
  toofast: ['NASA 1', 'Too fast for the gear.'],
  trucks: ['CHASE', 'Fire trucks are rolling.'],
  lost: ['NASA 1', 'We have lost telemetry.'],
};
const TENS = ['', 'ten', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const DIGITS = ['', 'one', 'two', 'three', 'four', 'five', 'six'];
const LOW = 3, HIGH = 60;                                    // altitudes in tens of thousands of feet
for (let k = LOW; k <= HIGH; k++) {
  const words = [k >= 10 ? DIGITS[Math.floor(k / 10)] + ' hundred' : '', TENS[k % 10]].filter(Boolean).join(' ');
  LINES['n' + k] = ['NASA 1', `${k * 10},000 feet.`, `${words[0].toUpperCase() + words.slice(1)} thousand feet.`];
}
for (const m of Object.values(MISSIONS)) if (m.profile === 'altitude') {
  const a = Math.round(m.entryAlpha / DEG); LINES['top' + a] = ['NASA 1', `Over the top. Set ${a} degrees angle of attack for re-entry.`];
}
export { LINES };

const URGENT = new Set(['drop', 'nolight', 'gear', 'trucks', 'lost', 'keepv', 'toofast']);
export const call = (...ids) => ({ who: LINES[ids[0]][0], text: ids.map(i => LINES[i][1]).join(' '), clips: ids, urgent: URGENT.has(ids[0]) });
const alt = ft => 'n' + Math.max(LOW, Math.min(HIGH, Math.round(ft / 1e4)));
export const peakCall = ft => call('peak', alt(ft));
export const standbyCall = ft => call(alt(ft), 'standby');
export const overTopCall = m => call('top' + Math.round(m.entryAlpha / DEG));
