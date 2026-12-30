import * as THREE from 'three';
import { Vehicle, DT } from './physics/vehicle.js';
import { Guidance } from './physics/autopilot.js';
import { MISSIONS, FIELD, RUNWAY, PATTERN, LAUNCH } from './missions.js';
import { startMission } from './start.js';
import { nominal } from './nominal.js';
import { bake, terrainFrom } from './geo.js';
import { DEG, FT, KT, PSF, clamp, smooth, RE } from './physics/constants.js';
import { atmosphere } from './physics/atmosphere.js';
import { World, SUN } from './render/world.js';
import { buildX15, buildB52, buildPlume, buildRCS, buildCockpit, Particles, B52_PYLON, EYE } from './render/models.js';
import { Hud } from './ui/hud.js';
import { Sound } from './audio.js';
import { keyStick } from './keystick.js';
import { promptKeys } from './prompts.js';

const $ = id => document.getElementById(id), store = (k, v) => v === undefined ? localStorage.getItem('x15.' + k) : localStorage.setItem('x15.' + k, v);
const KEYS = [['↓ ↑ or S W', 'Pull up, push down'], ['← → or A D', 'Roll'], ['Q E', 'Rudder / yaw'], ['Space', 'Drop, then light the engine'], ['I', 'Engine on / off'], ['= −', 'Throttle, 50 to 100%'], ['B', 'Speed brakes'], ['[ ]', 'Brakes, 10% steps'],
  ['X', 'Hold angle of attack'], ['V', 'Jettison ventral fin'], ['F', 'Flaps'], ['G', 'Landing gear'], ['C', 'Change camera'], ['Mouse', 'Look around, zoom'], ['T', 'Speed up time'], ['P', 'Pause'], ['O', 'Autopilot on / off'], ['Y', 'Reverse pitch keys'], ['M', 'Sound'], ['N', 'Spoken radio'], ['J', 'Flight-path marks'], ['H', 'Hide instruments'], ['Esc', 'Controls, end flight']];

// ---- Scene -----------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = .5; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 1, .08, 4e6);
const sun = new THREE.DirectionalLight(0xfff3e2, 9); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0006; sun.shadow.normalBias = .02; scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0x9fc4ff, 0xb89a72, 1.5); scene.add(hemi);
{ // reflections: a plain sky-over-desert sphere
  const s = new THREE.Scene(); s.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: { uSun: { value: SUN } }, vertexShader: 'varying vec3 p; void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'varying vec3 p; uniform vec3 uSun; void main(){vec3 d=normalize(p); vec3 c=d.y>0.?mix(vec3(1.5,1.75,2.1),vec3(.18,.38,.95),pow(d.y,.45)):mix(vec3(1.3,1.1,.85),vec3(.75,.58,.42),pow(-d.y,.4)); c+=vec3(1.,.93,.82)*pow(max(dot(d,uSun),0.),220.)*26.; gl_FragColor=vec4(c,1.);}' })));
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(s, 0, .1, 100).texture;
}
const ship = new THREE.Group(), x15 = buildX15(), plume = buildPlume(), rcs = buildRCS(), cockpit = buildCockpit(), b52 = buildB52(); ship.add(x15, plume, rcs); cockpit.position.copy(EYE); ship.add(cockpit); scene.add(ship, b52);
const trail = new Particles(scene, 2600), dust = new Particles(scene, 900), hud = new Hud($('hud')), sound = new Sound();
let world, terrain, v, g, m, mid = store('mission') || 'altitude', plans = {}, mode = 'menu', auto = false, warp = 1, paused = false, aids = true, invert = store('invert') === '1';
let acc = 0, gAcc = 0, clock = 0, b = null, trace = [], track = [], caption = null, said = new Set(), endT = null, view = 'chase', look = { yaw: 0, pitch: 0, zoom: 1 }, cam = { N: 0, E: 0, h: 1000 }, camDir = null, stick = { p: 0, r: 0, y: 0 }, flash = 0, bestPitchHint = 0;
if (!MISSIONS[mid]) mid = 'altitude';

function begin(id, autopilot) {
  mid = id; store('mission', id); m = MISSIONS[id]; v = new Vehicle(terrain); g = new Guidance(m); startMission(v, m); v.derive();
  auto = !!autopilot; warp = 1; paused = false; acc = gAcc = 0; trace = []; track = []; caption = null; said.clear(); endT = null; stick = { p: 0, r: 0, y: 0 }; look = { yaw: 0, pitch: 0, zoom: 1 }; camDir = null; trail.clear(); dust.clear(); ship.visible = true;
  b = m.approach ? null : { N: v.N, E: v.E, h: v.h, chi: v.psi, bank: 0, t: 0 }; if (b) mate(); b52.visible = !!b;
}
function mate() {                                            // hold the X-15 on the pylon
  const c = Math.cos(b.chi), s = Math.sin(b.chi), r = B52_PYLON.x, a = -B52_PYLON.z;
  v.N = b.N + a * c - r * s; v.E = b.E + a * s + r * c; v.h = b.h + B52_PYLON.y; v.vN = LAUNCH.V * c; v.vE = LAUNCH.V * s; v.vD = 0; v.setEuler(0, 1.2 * DEG, b.chi); v.thetaRef = 1.2 * DEG; v.derive();
}
function startFlight(autopilot) { sound.start(); begin(mid, autopilot); mode = 'fly'; view = 'chase'; for (const i of ['menu', 'debrief', 'help']) $(i).hidden = true; document.activeElement?.blur(); }
function toMenu() { begin(m && plans[mid] ? mid : 'altitude'); mode = 'menu'; $('debrief').hidden = $('help').hidden = true; $('menu').hidden = false; pick(mid); }

// ---- Radio -----------------------------------------------------------------
function say(who, text, key) { if (key) { if (said.has(key)) return; said.add(key); } caption = { who, text, left: 2.2 + text.length * .055 }; sound.radio(text); }
function radio() {
  const p = g.phase, t = v.t, h = v.h / FT, ft = x => Math.round(x / 1000) + ',000';
  if (p === 'captive') { if (b.t > 2.5) say('B-52', 'Lake is clear, chase is in position. Drop on your call.', 'cap'); return; }
  if (p === 'drop' && t > 5 && !v.ctl.engine) say('NASA 1', 'No light yet. Get the engine started.', 'nolight');
  if (p === 'boost') {
    if (v.burn > 3) say('NASA 1', 'Good light. Bring the nose up.', 'light');
    if (v.burn > 34) say('NASA 1', m.level ? 'On profile. Get ready to push over.' : 'On track, on profile.', 'b2'); if (v.burn > 62) say('NASA 1', `${ft(h)} feet. Stand by for shutdown.`, 'b3');
  }
  if (p === 'coast') { if (v.vs > 0) say('NASA 1', `We have shutdown. Expect a peak near ${ft(v.h / FT + (v.vs * v.vs / 2 / 9.5) / FT)} feet.`, 'sd'); else say('NASA 1', `Over the top. Set ${Math.round(m.entryAlpha / DEG)} degrees angle of attack for re-entry.`, 'top'); }
  if (p === 'entry' && v.nz > 1.2) say('NASA 1', 'You have g building. Hold about five.', 'ent');
  if (p === 'glide') { if (!m.level || v.M < 5.5) say('NASA 1', g.excess > 9000 ? 'You are high on energy. Speed brakes.' : 'Looking good. Head for the lake.', 'gl'); if (g.range < 60000) say('NASA 1', 'You should have the lakebed in sight.', 'lk'); }
  if (p === 'pattern') { say('NASA 1', m.approach ? 'High key. Start your left turn.' : 'Coming up on high key. Runway one eight, wind calm.', 'hk'); if (g.arc < 3.3 && Math.abs(g.excess) < 700) say('CHASE', 'Low key, looks good.', 'lkey'); }
  if (p === 'final') say('CHASE', v.ventral ? 'On final. Do not forget the ventral.' : 'On final.', 'fin');
  if (p === 'flare') { if (v.agl < 90 && !v.ctl.gear) say('CHASE', 'Gear! Gear!', 'gear'); else if (v.gearPos === 1 && v.agl < 25) say('CHASE', 'Gear is down. Ease it on.', 'gd'); }
  if (v.onGround && v.noseDown && !v.failure) say('NASA 1', 'Very nice. Welcome home.', 'home');
}

// ---- What to do next --------------------------------------------------------
function prompt() {
  const p = g.phase, d = x => Math.round(x / DEG) + '°', L = [], K = []; let title = '';
  const landingKeys = () => { for (const k of promptKeys(g, v)) K.push([k, { V: 'Drop the ventral fin', F: 'Flaps', G: 'Landing gear' }[k]]); };
  const a = Math.round((m.entryAlpha || 0) / DEG);
  switch (p) {
    case 'captive': title = 'Under the wing'; L.push(`45,000 ft over ${m.launch}, Mach 0.80`, `Plan: climb at ${d(m.climb)}, shut down at ${m.burn} s, ` + (m.level ? 'level at 102,000 ft' : `peak ${m.target.toLocaleString('en-US')} ft`)); K.push(['SPACE', 'Drop'], ['ESC', 'Controls']); break;
    case 'drop': title = 'You are falling'; L.push('Light the engine before you lose more height'); K.push(['SPACE', 'Light the engine']); break;
    case 'boost': {
      const left = m.burn - v.burn;
      if (g.levelling) { title = 'Push over'; L.push('Level off at 102,000 ft and hold it', 'The yellow needles show how hard to push'); }
      else if (v.theta < m.climb - 3 * DEG) { title = `Pull up to ${d(m.climb)}`; L.push(`Nose is at ${d(v.theta)}. Keep angle of attack under 12°`); K.push([invert ? '↑' : '↓', 'Pull']); }
      else { title = `Hold ${d(m.climb)}`; L.push(`Nose is at ${d(v.theta)}. Let go and it stays there`); }
      L.push(left > 0 ? `Shut down in ${Math.ceil(left)} s` : 'Shut down now'); if (left < 8) K.push(['I', 'Shut down']); break;
    }
    case 'coast': title = v.vs > 0 ? 'Coasting up' : 'Over the top'; L.push('No air out here: the tail does nothing, thrusters turn you', `Before you fall through 200,000 ft, set ${a}° angle of attack`); if (!v.ctl.alphaHold) K.push(['X', `Hold ${a}° angle of attack`]); if (warp === 1) K.push(['T', 'Speed up time']); break;
    case 'entry': title = 'Re-entry'; L.push(`Hold ${a}° until the g builds, then keep it near 5 g`, 'Ease off as the descent levels out'); if (!v.ctl.alphaHold && v.nz < 1.5) K.push(['X', `Hold ${a}° angle of attack`]); break;
    case 'glide': title = 'Glide to Rogers'; if (v.ctl.alphaHold) K.push(['X', 'Release angle-of-attack hold']); L.push('Follow the yellow needles on the ball'); if (g.excess > 7600 && v.brakePos < .5) { L.push('Too much energy to stop at the lake'); K.push(['B', 'Open the speed brakes']); } else if (g.excess < 1500 && v.brakePos > .2) { L.push('Energy is getting low'); K.push(['B', 'Close the speed brakes']); } if (warp === 1 && v.M > 1.5) K.push(['T', 'Speed up time']); break;
    case 'pattern': title = g.arc > 5.2 ? 'High key' : g.arc > 2.2 ? 'Overhead turn' : 'Base leg'; { const off = (Math.round(Math.abs(g.excess) / FT / 100) * 100).toLocaleString('en-US'); if (g.excess < -2600) L.push('Too low to reach the runway', 'Pick flat ground ahead, gear down, and flare as usual'); else L.push('Left turn, about 45° of bank, 300 knots', Math.abs(g.excess) < 450 ? 'On the glide path' : g.excess > 0 ? `${off} ft high: brakes out, steepen` : `${off} ft low: brakes in, tighten the turn`); } break;
    case 'final': title = 'Final approach'; L.push('Put the green marker on the AIM cross', `Hold 300 knots with the brakes. You have ${Math.round(v.kias)}`); landingKeys(); break;
    case 'flare': title = 'Flare'; L.push(v.vs < -14 ? 'Pull smoothly, about 2 g' : 'Hold it off. Let the speed bleed to 190 knots'); landingKeys(); break;
    case 'rollout': title = 'Skids down'; L.push(`${Math.round(v.V / KT)} knots. No brakes, no steering, just friction`); break;
  }
  return { title, lines: L, keys: auto ? [['O', 'Take over from the autopilot']] : K };
}

// ---- Input -------------------------------------------------------------------
const down = new Set(); let dragging = false;
function action(code) {
  const k = v.ctl;
  switch (code) {
    case 'Space': if (v.captive) drop(); else if (!k.engine && v.prop > 0 && v.burn < 1) k.engine = true; break;
    case 'KeyI': if (!v.captive && v.prop > 0) k.engine = !k.engine; break;
    case 'Equal': case 'NumpadAdd': k.throttle = Math.min(1, k.throttle + .1); break; case 'Minus': case 'NumpadSubtract': k.throttle = Math.max(.5, k.throttle - .1); break;
    case 'KeyB': k.brake = k.brake > .05 ? 0 : 1; break; case 'BracketRight': k.brake = clamp(k.brake + .1, 0, 1); break; case 'BracketLeft': k.brake = clamp(k.brake - .1, 0, 1); break;
    case 'KeyX': k.alphaHold = !k.alphaHold; v.alphaRef = k.alphaHold && ['coast', 'entry'].includes(g.phase) ? m.entryAlpha : v.alpha; v.thetaRef = v.theta; break;
    case 'KeyV': if (!v.captive) { if (v.agl > 6000) say('NASA 1', 'Keep the ventral on until final.', null); else k.ventral = false; } break;
    case 'KeyF': k.flaps = !k.flaps; break;
    case 'KeyG': if (!v.captive) { if (v.kias > 340 || v.M > .8) say('NASA 1', 'Too fast for the gear.', null); else k.gear = true; } break;
    case 'KeyC': { const o = ['chase', 'cockpit', 'remote']; view = o[(o.indexOf(view) + 1) % 3]; look = { yaw: 0, pitch: 0, zoom: 1 }; camDir = null; break; }
    case 'KeyT': warp = v.captive ? 1 : warp >= 4 ? 1 : warp * 2; break; case 'KeyP': paused = !paused; break; case 'KeyM': sound.mute(); break; case 'KeyJ': aids = !aids; break; case 'KeyH': hud.show = !hud.show; break;
    case 'KeyN': sound.voice = !sound.voice; store('voice', sound.voice ? '1' : '0'); if (!sound.voice) window.speechSynthesis?.cancel(); say('RADIO', sound.voice ? 'Spoken radio on.' : 'Spoken radio off.'); break;
    case 'KeyY': invert = !invert; store('invert', invert ? '1' : '0'); say('CONTROLS', invert ? 'Up arrow now pulls the nose up.' : 'Down arrow now pulls the nose up.'); break;
    case 'KeyO': auto = !auto; if (!auto) { k.pitch = k.roll = k.yaw = 0; v.thetaRef = v.theta; v.phiRef = v.phi; } say('AUTOPILOT', auto ? 'Autopilot has it.' : 'You have the airplane.'); break;
    case 'Escape': if ($('help').hidden) { $('help').hidden = false; $('resume').focus(); } else $('help').hidden = true; break;
  }
}
function drop() { v.captive = false; v.w = [.10, -.02, 0]; v.t = 0; sound.event('drop'); say('B-52', 'Three, two, one, drop.', 'drop'); }
addEventListener('keydown', e => { if (mode !== 'fly' || e.metaKey || e.altKey || e.ctrlKey) return; if (!$('help').hidden && e.code !== 'Escape') return; if (/^(Arrow|Space|Tab)/.test(e.code)) e.preventDefault(); if (!e.repeat || /Bracket|Equal|Minus/.test(e.code)) { if (!e.repeat) down.add(e.code); action(e.code); } });
addEventListener('keyup', e => down.delete(e.code)); addEventListener('blur', () => down.clear());
document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'fly' && !location.hash.includes('nopause')) paused = true; });
$('view').addEventListener('pointerdown', e => { dragging = true; $('view').setPointerCapture(e.pointerId); }); addEventListener('pointerup', () => { dragging = false; });
$('view').addEventListener('pointermove', e => { if (!dragging) return; look.yaw += e.movementX * .005; look.pitch = clamp(look.pitch + e.movementY * .004, -1.3, 1.3); }); $('view').addEventListener('dblclick', () => { look = { yaw: 0, pitch: 0, zoom: 1 }; });
$('view').addEventListener('wheel', e => { look.zoom = clamp(look.zoom * Math.exp(e.deltaY * .001), .35, 6); }, { passive: true });
let padPrev = [];
function fly(dt) {
  const has = (...c) => c.some(x => down.has(x)) ? 1 : 0, s = invert ? -1 : 1;
  let p = (has('ArrowDown', 'KeyS') - has('ArrowUp', 'KeyW')) * s, r = has('ArrowRight', 'KeyD') - has('ArrowLeft', 'KeyA'), y = has('KeyE') - has('KeyQ');
  const pad = [...(navigator.getGamepads?.() || [])].find(q => q && q.connected); let analog = false;
  if (pad) {
    const dz = x => Math.abs(x) < .1 ? 0 : (x - .1 * Math.sign(x)) / .9; const ax = [dz(pad.axes[1] || 0), dz(pad.axes[0] || 0), dz(pad.axes[2] || 0)];
    if (ax.some(x => x)) { analog = true; stick = { p: ax[0] * s, r: ax[1], y: ax[2] }; } const bt = i => pad.buttons[i]?.pressed, map = { 0: 'Space', 1: 'KeyB', 2: 'KeyG', 3: 'KeyF', 4: 'KeyV', 5: 'KeyX', 8: 'KeyO', 9: 'KeyP', 11: 'KeyC' };
    for (const i in map) { if (bt(i) && !padPrev[i]) action(map[i]); padPrev[i] = bt(i); } const tr = (pad.buttons[7]?.value || 0) - (pad.buttons[6]?.value || 0); if (Math.abs(tr) > .1) v.ctl.brake = clamp(v.ctl.brake + tr * dt, 0, 1);
  }
  if (!analog) keyStick(stick, { p, r, y }, dt, v);
  Object.assign(v.ctl, { pitch: stick.p, roll: stick.r, yaw: stick.y });
}

// ---- Simulation tick -----------------------------------------------------------
function simulate(dt) {
  if (b) { b.t += dt; const turn = v.captive || b.t < 0 ? 0 : clamp((v.t - 5) / 6, 0, 1); b.bank = -turn * 22 * DEG; b.chi -= turn * .017 * dt; b.N += LAUNCH.V * Math.cos(b.chi) * dt; b.E += LAUNCH.V * Math.sin(b.chi) * dt; }
  if (v.captive) { mate(); g.update(v, dt); return; }
  acc += dt; let n = 0;
  while (acc >= DT && n++ < 200) {
    acc -= DT; gAcc -= DT;
    if (gAcc <= 0) { gAcc += DT * 4; g.update(v, DT * 4); if (auto) g.fly(v, DT * 4); }
    v.step(DT);
  }
  if (v.t - (track.t || 0) > .25 || v.t < (track.t || 0)) { track.t = v.t; track.push([v.N, v.E]); trace.push([g.range / 1852, v.h / FT]); if (track.length > 3000) track.shift(); }
  effects(dt);
  for (const e of v.events.splice(0)) {
    sound.event(e.type);
    if (e.type === 'failure') { flash = 1; warp = 1; endT = clock + 3.2; say(v.onGround ? 'CHASE' : 'NASA 1', v.onGround ? 'Fire trucks are rolling.' : 'We have lost telemetry.'); if (!v.onGround) { ship.visible = false; for (let i = 0; i < 60; i++) trail.add({ N: v.N, E: v.E, h: v.h, vN: v.vN * .8 + (Math.random() - .5) * 90, vE: v.vE * .8 + (Math.random() - .5) * 90, vh: v.vs * .8 + (Math.random() - .5) * 90, s0: 3, s1: 40, a: .8, life: 4 + Math.random() * 3, c: i % 3 ? [.25, .23, .22] : [1, .55, .2] }); } }
    if (e.type === 'stopped') endT = clock + 2.5;
  }
  if (warp > 1 && ((g.phase === 'entry' && v.qbar > 500) || ['pattern', 'final', 'flare', 'rollout', 'boost'].includes(g.phase))) warp = 1;
}
let emit = 0;
function effects(dt) {
  const T = v.thrustFrac, p = v.atm.p;
  if (T > .2 && p > 900) {
    emit += v.V * dt; const step = 22;
    while (emit > step) { emit -= step; const b_ = v.toNED([-9 - emit, 0, 0]), thick = smooth(900, 9000, p); trail.add({ N: v.N + b_[0], E: v.E + b_[1], h: v.h - b_[2], vN: (Math.random() - .5) * 2, vE: (Math.random() - .5) * 2, vh: 0, s0: 2.6, s1: 26 + 70 * (1 - thick), a: .10 + .42 * thick, life: 26, c: [.93, .94, .96] }); }
  }
  if (v.onGround && v.V > 6 && Math.random() < dt * 90) for (const s of [-1, 1]) { const q = v.toNED([-5, s * 1.3, 1.8]); dust.add({ N: v.N + q[0], E: v.E + q[1], h: v.ground.h + .4, vN: v.vN * .25 + (Math.random() - .5) * 3, vE: v.vE * .25 + (Math.random() - .5) * 3, vh: 1 + Math.random() * 2.5, s0: 1.2, s1: 9 + v.V * .07, a: .34 * clamp(v.V / 60, .2, 1), life: 3 + Math.random() * 2, c: [.72, .62, .48] }); }
}

// ---- Cameras ---------------------------------------------------------------------
const q3 = new THREE.Quaternion(), tmp = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
function shipQuat(q) { return q3.set(q[2], -q[3], -q[1], q[0]); }
function pose(dt) {
  let fov = 48, rel = null, aim = null, cockpitOn = false; const cd = Math.cos, sd = Math.sin;
  const smoothTo = (want, rate) => { if (!camDir) camDir = { ...want }; else { const k = 1 - Math.exp(-rate * dt); camDir.yaw += (((want.yaw - camDir.yaw) + Math.PI * 3) % (2 * Math.PI) - Math.PI) * k; camDir.pitch += (want.pitch - camDir.pitch) * k; camDir.dist += (want.dist - camDir.dist) * k; } return camDir; };
  let vw = view; const near = b && Math.hypot(b.N - v.N, b.E - v.E, b.h - v.h) < 2600;
  if (mode === 'menu') { vw = 'orbit'; look.yaw += dt * .05; }
  if (vw === 'cockpit') {
    cockpitOn = true; fov = clamp(68 * look.zoom, 25, 90); const e = v.toNED([-EYE.z, EYE.x, -EYE.y]); cam = { N: v.N + e[0], E: v.E + e[1], h: v.h - e[2] }; camera.up.set(0, 1, 0);
    camera.quaternion.copy(shipQuat(v.q)).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-.02 - look.pitch, -look.yaw, 0, 'YXZ')));
  } else {
    if (vw === 'remote' && near) {                          // from the B-52's observer window
      const c = cd(b.chi), s = sd(b.chi), f = -4, r = 2.2; cam = { N: b.N + f * c - r * s, E: b.E + f * s + r * c, h: b.h - 2.4 }; fov = clamp(2 * Math.atan(14 / Math.max(18, Math.hypot(v.N - cam.N, v.E - cam.E, v.h - cam.h))) / DEG, 2.5, 62) * look.zoom; aim = [v.N, v.E, v.h];
    } else if (vw === 'remote' && g.range < 45000 && v.h < 14000) {   // tracking camera beside the touchdown point
      const c = cd(RUNWAY.heading), s = sd(RUNWAY.heading), x = 500, y = 230; cam = { N: x * c - y * s, E: x * s + y * c, h: FIELD + 3.2 }; const d = Math.hypot(v.N - cam.N, v.E - cam.E, v.h - cam.h); fov = clamp(2 * Math.atan(17 / d) / DEG, .8, 40) * clamp(look.zoom, .5, 3); aim = [v.N, v.E, v.h];
    } else {
      const slow = v.V < 40, head = mode === 'menu' ? v.psi : slow ? v.psi : v.chi, base = v.captive || mode === 'menu' ? { yaw: head - .72, pitch: .07, dist: 36 } : { yaw: head, pitch: clamp((slow || v.qbar < 500 ? v.theta : v.gamma) * .8, -.75, .75) - .15, dist: 25 };
      if (vw === 'remote') { base.yaw += 1.9; base.dist = 30; base.pitch = .05; }
      const low = v.captive || mode === 'menu' ? 0 : smooth(1100, 250, v.agl); base.pitch += (clamp(v.gamma, -.3, .3) * .3 - .10 - base.pitch) * low;      // keep the horizon in view near the ground
      const d = smoothTo(base, v.captive ? 4 : 3.2), yaw = d.yaw + look.yaw, pit = clamp(d.pitch - look.pitch, -1.4, 1.4), D = d.dist * look.zoom;
      const dir = [cd(pit) * cd(yaw), cd(pit) * sd(yaw), sd(pit)]; const up = v.captive ? .5 : 1.2; cam = { N: v.N - dir[0] * D, E: v.E - dir[1] * D, h: v.h - dir[2] * D + up }; cam.h = Math.max(cam.h, terrain(cam.N, cam.E).h + 1.2); aim = [v.N, v.E, v.h + up * .9]; if (mode === 'menu') { fov = 40; }
    }
    world.cam = cam; world.place(tmp, ...aim); camera.up.copy(UP); camera.position.set(0, 0, 0); camera.lookAt(tmp);
    if (mode === 'menu' && innerWidth > 900) camera.rotateY(.16); if (v.captive && mode === 'fly') camera.rotateY(-.05);
  }
  // buffet: high dynamic pressure, brakes and slideout shake the camera
  const sh = v.captive ? 0 : clamp(v.qbar / PSF / 2200, 0, 1) * .0016 + v.brakePos * clamp(v.qbar / PSF / 900, 0, 1) * .0012 + v.thrustFrac * .0009 + (v.onGround ? clamp(v.V / 90, 0, 1) * .004 : 0);
  if (sh && !paused) { camera.rotateX((Math.random() - .5) * sh); camera.rotateY((Math.random() - .5) * sh); }
  camera.fov = fov; camera.near = cockpitOn ? .05 : .3;
  if (mode === 'fly' && hud.show && hud.panelH) camera.setViewOffset(innerWidth, innerHeight, 0, hud.panelH * (cockpitOn ? .5 : .5), innerWidth, innerHeight); else camera.clearViewOffset();
  camera.updateProjectionMatrix(); return cockpitOn;
}
const project = {
  at(p) { const c = p.clone().applyMatrix4(camera.matrixWorldInverse); if (c.z > -.1) return null; c.applyMatrix4(camera.projectionMatrix); return [(c.x + 1) / 2 * innerWidth, (1 - c.y) / 2 * innerHeight, true]; },
  dir(n, e, d) { return this.at(new THREE.Vector3(e, -d, -n).normalize().multiplyScalar(5000)); }, point(N, E, h) { return this.at(world.place(new THREE.Vector3(), N, E, h)); },
};

// ---- Frame ----------------------------------------------------------------------
function resize() { const w = innerWidth, h = innerHeight, r = Math.min(devicePixelRatio || 1, 2); renderer.setPixelRatio(r); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
function render(dt) {
  const inside = pose(dt); world.cam = cam;
  world.place(ship.position, v.N, v.E, v.h); ship.quaternion.copy(shipQuat(v.q)); x15.visible = !inside; cockpit.visible = inside; x15.userData.update(v);
  plume.userData.update(clock, v.thrustFrac, v.atm.p); plume.visible &&= !inside; rcs.userData.update(v.rcsFire); rcs.visible = !inside;
  if (b) { world.place(b52.position, b.N, b.E, b.h); b52.rotation.set(0, -b.chi, -b.bank, 'YXZ'); b52.visible = Math.hypot(b.N - v.N, b.E - v.E) < 60000; }
  const f = new THREE.Vector3(0, 0, -1).applyQuaternion(ship.quaternion), r = new THREE.Vector3(1, 0, 0).applyQuaternion(ship.quaternion);
  world.update(camera, cam, { pos: ship.position, f, r, shadow: ship.visible ? .85 * smooth(900, 500, v.agl) : 0 });
  const S = v.captive || mode === 'menu' ? 36 : 11, sc = sun.shadow.camera; if (sc.right !== S) { sc.left = sc.bottom = -S; sc.right = sc.top = S; sc.near = 5; sc.far = 160; sc.updateProjectionMatrix(); }
  sun.position.copy(ship.position).addScaledVector(SUN, 80); sun.target.position.copy(ship.position);
  const air = clamp(v.atm.p / 101325, 0, 1) ** .35; hemi.intensity = 1.6 + 2.2 * air; scene.environmentIntensity = .9 + .5 * air; cockpit.material.uniforms.uLight.value = .55 + .45 * air;
  trail.update(paused ? 0 : dt * warp, world, renderer.domElement.height); dust.update(paused ? 0 : dt * warp, world, renderer.domElement.height);
  renderer.render(scene, camera);
  hud.show ||= mode !== 'fly'; if (mode === 'fly' && $('debrief').hidden && $('help').hidden) {
    const pr = prompt(), nom = plans[mid]; if (caption && !paused) { caption.left -= dt; if (caption.left < 0) caption = null; }
    hud.draw(v, { ...pr, g, auto, warp, paused, aids, caption, nominal: nom.path, trace, track, board: nom.board, cue: g.phase === 'captive' || g.phase === 'rollout' ? null : g.cue, showEnergy: ['glide'].includes(g.phase) || (g.phase === 'entry' && v.nz > 2), kiasBug: ['pattern', 'final'].includes(g.phase) ? 300 : g.phase === 'flare' ? 190 : null, altBug: ['boost', 'coast'].includes(g.phase) ? m.target : null }, project);
  } else { hud.resize(); hud.g.setTransform(1, 0, 0, 1, 0, 0); hud.g.clearRect(0, 0, hud.c.width, hud.c.height); }
}
let last = 0;
function tick(dt) {
  clock += dt; const halted = paused || !$('help').hidden;
  if (mode === 'menu') { if (b) { b.N += LAUNCH.V * Math.cos(b.chi) * dt; b.E += LAUNCH.V * Math.sin(b.chi) * dt; mate(); } }
  else if (mode === 'fly' && !halted && $('debrief').hidden) { if (!auto) fly(dt); if (!v.failure || v.onGround) simulate(dt * warp); else effects(dt); radio(); if (endT !== null && clock > endT) debrief(); }
  sound.update(v, { cockpit: view === 'cockpit', quiet: halted || mode !== 'fly' || !$('debrief').hidden, b52: b ? clamp(1 - Math.hypot(b.N - v.N, b.E - v.E, b.h - v.h) / 400, 0, 1) : 0 }, dt);
}
function frame(t) { requestAnimationFrame(frame); const dt = Math.min(.05, (t - last) / 1000 || 0); last = t; tick(dt); render(dt); }

// ---- Debrief ----------------------------------------------------------------------
function debrief() {
  endT = null; const t = v.touch, x = v.max, n = (a, d = 0) => a.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d }), rows = [], add = (...r) => rows.push(r);
  if (!m.approach) { add('Peak altitude', n(x.h / FT) + ' ft', mid === 'record' ? '354,200 ft' : m.level ? 'about 100,000 ft' : '250,000 ft design'); add('Top speed', `Mach ${x.M.toFixed(2)}, ${n(x.V / .44704)} mph`, mid === 'record' ? 'Mach 5.58' : m.level ? 'Mach 6.70 record' : '3,700 mph typical'); add('Peak g', x.nz.toFixed(1), '5 typical'); add('Peak skin temperature', n(x.skin * 1.8 - 460) + ' °F', '1,350 °F highest'); }
  let miss = 0; if (t) { const [lx, ly] = g.local({ N: t.N, E: t.E }); miss = Math.hypot(lx, ly); add('Touchdown speed', n(t.kias) + ' knots', '185 average'); add('Sink rate at touchdown', (t.sink / FT).toFixed(1) + ' ft/s', '4 average'); add('Distance from the mark', `${n(Math.abs(lx) / FT)} ft ${lx < 0 ? 'short' : 'long'}`, 'within 1,000 ft'); const [sx] = g.local(v); if (v.stopped) add('Slideout', n((sx - lx) / FT) + ' ft', ''); }
  const good = !v.failure && v.stopped, wings = x.h > 50 * 1609.34, s = t ? t.sink / FT : 0;
  $('dTitle').textContent = v.failure ? v.failure : s < 4 && miss < 600 ? 'A landing to be proud of' : 'Down and stopped';
  $('dSub').textContent = `${m.name}, ${Math.floor(v.t / 60)} min ${Math.round(v.t % 60)} s from ${m.approach ? 'high key' : 'drop'}${auto ? ', autopilot flying' : ''}`;
  $('dRows').innerHTML = rows.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join('');
  const why = !v.failure ? '' : /gear up/.test(v.failure) ? 'Lower the gear with G once you are below 340 knots, just after the flare.' : /ventral/.test(v.failure) ? 'The lower fin hangs below the skids. Drop it with V on final.' : /ft\/s/.test(v.failure) ? 'Start the flare near 800 ft at 300 knots, about 2 g, and be level by 50 ft.' : /lakebed/.test(v.failure) ? 'Follow the yellow needles during the glide, and keep the brakes in when the board says energy is low.' : /g$/.test(v.failure) ? 'Let go of the stick or push when the g meter passes 6.' : /pressure/.test(v.failure) ? 'You were too fast too low. Pull up sooner and open the speed brakes.' : 'Practise the last two minutes with the approach mission.';
  $('dNote').textContent = good && wings ? 'You flew above 50 miles, which earned X-15 pilots astronaut wings.' : why;
  $('debrief').hidden = false; $('again').focus();
}

// ---- Menu ---------------------------------------------------------------------------
function pick(id) {
  const same = id === mid && v; mid = id; for (const x of $('missions').children) x.setAttribute('aria-pressed', x.dataset.id === id);
  if (!same) begin(id); chart();
}
function chart() {
  const W = 540, H = 170, X = d => 526 - d / 280 * 486, Y = z => 146 - z / 360000 * 134; let s = '';
  for (const z of [0, 100, 200, 300]) s += `<line x1="40" x2="526" y1="${Y(z * 1000)}" y2="${Y(z * 1000)}" stroke="rgba(233,230,218,.16)"/><text x="34" y="${Y(z * 1000) + 4}" text-anchor="end" font-size="12" fill="#a5a69d">${z ? z + 'k' : '0 ft'}</text>`;
  for (const d of [0, 100, 200]) s += `<text x="${X(d)}" y="163" text-anchor="${d ? 'middle' : 'end'}" font-size="12" fill="#a5a69d">${d ? d + ' nm out' : 'Rogers Dry Lake'}</text>`;
  const ids = Object.keys(MISSIONS).sort((a, c) => (a === mid) - (c === mid));
  for (const id of ids) { const on = id === mid; s += `<polyline fill="none" stroke="${on ? '#f2b705' : 'rgba(233,230,218,.4)'}" stroke-width="${on ? 3 : 1.3}" points="${plans[id].path.map(p => X(p[0]).toFixed(1) + ',' + Y(p[1]).toFixed(1)).join(' ')}"/>`; }
  const top = plans[mid].path.reduce((a, p) => p[1] > a[1] ? p : a); s += `<text x="${clamp(X(top[0]), 90, 440)}" y="${Math.max(12, Y(top[1]) - 7)}" text-anchor="middle" font-size="13" font-weight="700" fill="#f2b705">${Math.round(top[1] / 1000)},000 ft</text>`;
  $('chart').innerHTML = s;
}
function buildUi() {
  for (const [id, x] of Object.entries(MISSIONS)) { const e = document.createElement('button'); e.dataset.id = id; e.innerHTML = `<b>${x.name}</b><span>${x.launch}</span><span style="grid-column:1/-1">${x.blurb}</span>`; e.onclick = () => pick(id); e.ondblclick = () => startFlight(false); $('missions').append(e); }
  const kl = a => a.map(([k, t]) => `<dt>${k}</dt><dd>${t}</dd>`).join(''); $('keys').innerHTML = kl(KEYS.slice(0, 14)); $('keys2').innerHTML = kl(KEYS);
  $('fly').onclick = () => startFlight(false); $('watch').onclick = () => startFlight(true); $('again').onclick = () => startFlight(auto); $('back').onclick = toMenu; $('resume').onclick = () => { $('help').hidden = true; document.activeElement?.blur(); }; $('quit').onclick = toMenu;
}

async function boot() {
  const rest = () => new Promise(r => setTimeout(r)), bar = x => { $('bar').firstElementChild.style.width = Math.round(x * 100) + '%'; };
  const gen = bake(); let r, k = 0; while (!(r = gen.next()).done) { bar(r.value * .6); if (k++ % 3 === 0) await rest(); }
  terrain = terrainFrom(r.value); $('loadText').textContent = 'Plotting the flight plans';
  for (const [i, id] of Object.keys(MISSIONS).entries()) { await rest(); const path = nominal(MISSIONS[id]), far = Math.max(...path.map(p => p[0])), hi = Math.max(...path.map(p => p[1])); plans[id] = { path, board: { x: Math.ceil(far / 25 + .4) * 25, h: Math.ceil(hi / 50000 + .15) * 50000 } }; bar(.6 + .1 * (i + 1)); }
  await rest(); world = new World(scene, renderer, r.value); buildUi(); resize(); addEventListener('resize', resize); begin(mid); pick(mid); $('load').remove(); $('menu').hidden = false; requestAnimationFrame(frame);
}
// Test hook: drive the sim deterministically from the console
window.x15 = { get v() { return v; }, get g() { return g; }, start: (id, a) => { mid = id; startFlight(a); }, drop, action, run(s) { for (let i = 0; i < s * 60; i++) { tick(1 / 60); } render(1 / 60); return this.status(); }, view(x, l) { view = x; look = { yaw: 0, pitch: 0, zoom: 1, ...l }; camDir = null; render(.001); }, stick(p, r) { stick.p = p; stick.r = r; }, keys: down, set exposure(x) { renderer.toneMappingExposure = x; }, renderer, scene, camera,
  status: () => ({ phase: g.phase, t: +v.t.toFixed(1), h: Math.round(v.h / FT), agl: Math.round(v.agl / FT), M: +v.M.toFixed(2), kias: Math.round(v.kias), nz: +v.nz.toFixed(2), range: +(g.range / 1852).toFixed(1), fail: v.failure, stopped: v.stopped }) };
boot().catch(e => { $('loadText').textContent = 'Could not start: ' + e.message; console.error(e); });
