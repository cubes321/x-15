// Guidance. Produces an angle-of-attack or pitch-attitude target plus a bank target, then flies them
// through the same stick, brake, flap and gear controls the player has. The targets double as the flight director.
import { DEG, FT, G0, RE, RHO0, KT, GEOM, MASS, clamp, smooth, wrapPi, lerpTable } from './constants.js';
import { altitudeForDensity, atmosphere } from './atmosphere.js';
import { clAlpha, cd0, kFactor, flapLift } from './aero.js';
import { RUNWAY, PATTERN, FIELD, HIGH_KEY, patternHeight } from '../missions.js';

const S = GEOM.S;
const EASREF = [[0.5, 300], [0.9, 300], [1.5, 285], [2.5, 290], [4, 320], [6, 345]];   // glide airspeed schedule, KEAS
export const PHASES = ['captive', 'drop', 'boost', 'coast', 'entry', 'glide', 'pattern', 'final', 'flare', 'rollout'];

export class Guidance {
  constructor(mission) { this.m = mission; this.phase = mission.approach ? 'pattern' : 'captive'; this.arc = null; this.R = PATTERN.radius; this.cue = { theta: 0, phi: 0 }; this.brake = 0; this.tDrop = 0; this.peakG = 0; }

  // Position in runway axes: x along landing direction (negative before touchdown), y right of centreline
  local(v) { const c = Math.cos(RUNWAY.heading), s = Math.sin(RUNWAY.heading); return [v.N * c + v.E * s, -v.N * s + v.E * c]; }

  update(v, dt) {
    const m = this.m;
    if (v.stopped || v.failure) return;
    const [x, y] = this.local(v);
    this.x = x; this.y = y; this.range = Math.hypot(x, y); this.agl = v.h - FIELD;
    this.trackPattern(v, x, y, dt);
    switch (this.phase) {
      case 'captive': if (!v.captive) { this.phase = 'drop'; this.tDrop = v.t; } break;
      case 'drop': if (v.thrustFrac > 0.2) this.phase = 'boost'; else if (v.t - this.tDrop > 45) this.phase = 'glide'; break;
      case 'boost': if (v.burn > 5 && v.thrustFrac === 0 && (v.prop === 0 || !v.ctl.engine)) this.phase = m.level ? 'glide' : 'coast'; break;
      case 'coast': if (v.vs < 0 && v.qbar > 150) this.phase = 'entry'; break;
      case 'entry': if (v.nz > 0.6 && (v.vs > -60 || (v.gamma > -6 * DEG && v.M < 4) || v.M < 1.6)) this.phase = 'glide'; break;
      case 'glide': if (this.dCircle < 2.2 * PATTERN.radius + 2500 && v.M < 1.5 && this.agl < HIGH_KEY + 5000) this.phase = 'pattern'; break;
      case 'pattern': if (this.arc !== null && this.arc < 6 * DEG) this.phase = 'final'; break;
      case 'final': this.tau = 5.8 * clamp(-v.vs / 52, 1, 1.7); if (this.agl < Math.max(170, -v.vs * this.tau)) this.phase = 'flare'; break;   // steeper dive, earlier flare
      case 'flare': if (v.onGround) this.phase = 'rollout'; break;
    }
    if (v.onGround && v.touch) this.phase = 'rollout';
    if (this.phase === 'entry') this.peakG = Math.max(this.peakG, v.nz);
    this.energy(v);
    this.command(v, dt);
  }

  // Remaining distance along the overhead pattern
  trackPattern(v, x, y, dt) {
    const P = PATTERN;
    if (this.phase === 'pattern' && this.arc > 2 && this.straight != null) {   // arriving low: tighten the circle to shorten the path
      const s = P.tangent + (this.agl - patternHeight(P.tangent)) / P.turnSlope, fit = clamp((s - this.straight - P.tangent) / this.arc, 2500, P.radius);
      this.R += clamp(fit - this.R, -45 * dt, 45 * dt);
    }
    const R = this.R;
    // left turn while heading "up" the runway: centre lies to the left of the final approach course
    const dx = x + P.tangent, dy = y + R, d = this.dCircle = Math.hypot(dx, dy);
    if (this.phase === 'final' || this.phase === 'flare' || this.phase === 'rollout') { this.toGo = Math.max(0, -x); this.tangentChi = RUNWAY.heading; return; }
    // tangent from present position to a counter-clockwise circle
    const ang = Math.atan2(dy, dx);                             // bearing of aircraft from centre (0 = down-runway side, +90 = right)
    const lead = d > R ? Math.acos(R / d) : 0, touchAng = ang - lead;   // angle decreases as we fly a left-hand circle
    const straight = d > R ? Math.sqrt(d * d - R * R) : 0;
    let arc = touchAng - Math.PI / 2; arc = ((arc % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    if (this.arc === null) this.arc = arc < Math.PI ? arc + 2 * Math.PI : arc;          // plan on an overhead turn
    else { let dA = wrapPi(arc - this.arc % (2 * Math.PI)); this.arc += dA; if (this.phase !== 'pattern' && this.arc < Math.PI) this.arc += 2 * Math.PI; if (this.arc > 3.1 * Math.PI) this.arc -= 2 * Math.PI; }
    this.straight = straight; this.toGo = straight + this.arc * R + P.tangent;
    this.tangentChi = RUNWAY.heading + touchAng - Math.PI / 2;
    // Too low for a full overhead turn: drop it while there is still a choice
    const lowBy = patternHeight(this.toGo) - this.agl;
    if (this.phase === 'pattern' && this.arc > 2 * Math.PI && lowBy > 4500) this.arc -= 2 * Math.PI;
  }

  // Energy state: metres of height above (+) or below (-) what is needed to reach high key
  energy(v) {
    const E = this.agl + (v.V * v.V - 165 * 165) / (2 * G0);
    const sHK = PATTERN.tangent + 2 * Math.PI * PATTERN.radius;
    if (['pattern', 'final', 'flare', 'rollout'].includes(this.phase)) { this.need = patternHeight(this.toGo); this.excess = this.agl - this.need; this.reach = null; return; }
    const V165 = 240, toHK = Math.max(0, this.toGo - sHK), Ehk = HIGH_KEY + (V165 * V165 - 165 * 165) / (2 * G0);
    // average L/D achievable without brakes, softened for turns and dispersion; includes centrifugal relief
    const relief = 1 / Math.max(0.6, 1 - 0.5 * v.V * v.V / (G0 * RE));
    const LDc = 2.15 * relief;
    this.reach = Math.max(0, (E - Ehk)) * LDc; this.toHK = toHK;
    this.excess = (E - Ehk) - toHK / LDc; this.need = null;
  }

  liftToAlpha(v, L) { return (L / Math.max(v.qbar * S, 1) - flapLift(v.flapPos)) / clAlpha(v.M); }

  command(v, dt) {
    const m = this.m, g = v.gravity(), mass = v.mass, cphi = Math.max(0.35, Math.cos(v.phi));
    let theta = null, alpha = null, phi = 0, brake = 0;
    const toAlpha = aVert => this.liftToAlpha(v, mass * (g * Math.max(0.2, Math.cos(v.gamma)) + aVert) / cphi);
    const steer = (chi, k, lim) => clamp(k * wrapPi(chi - v.chi), -lim, lim);

    switch (this.phase) {
      case 'captive': theta = v.theta; break;
      case 'drop': theta = clamp(v.gamma + 8 * DEG, 0, 10 * DEG); phi = 0; break;
      case 'boost': {
        phi = steer(this.tangentChi, 1.5, 12 * DEG);
        if (m.level && v.vs > Math.sqrt(2 * 5.5 * Math.max(0, m.level - v.h)) || this.levelling) {
          this.levelling = true;
          const dh = m.level - v.h, vsRef = Math.min(Math.abs(dh) * 0.06, Math.sqrt(2 * 5.5 * Math.abs(dh))) * Math.sign(dh);
          alpha = clamp(toAlpha((vsRef - v.vs) * 0.15), -4 * DEG, 12 * DEG);
        } else {
          theta = m.climb;
          const lim = clamp(11 * DEG, 0, v.alphaMax ?? 1);
          if (theta - v.gamma > lim) alpha = lim;           // rotate at about 2 g, then hold attitude
        }
        break;
      }
      case 'coast': alpha = v.vs > 0 || v.qbar < 25 ? (v.vs > -250 ? 2 * DEG : m.entryAlpha) : m.entryAlpha; break;
      case 'entry': {
        brake = v.qbar > 1200 ? clamp(this.excess / 9000, 0, 1) : 0;
        const lim = this.liftToAlpha(v, 4.4 * G0 * mass);      // 5 g on the meter once drag's share is added
        // hold the entry angle of attack until 5 g, then hold 5 g; ease off as the path levels
        const ease = smooth(-2 * DEG, -14 * DEG, v.gamma);
        alpha = Math.min(m.entryAlpha, lim) * ease + (1 - ease) * clamp(toAlpha((-40 - v.vs) * 0.08), 0, 12 * DEG);
        phi = steer(this.tangentChi, 1.2, 20 * DEG) * (1 - ease);
        break;
      }
      case 'glide': {
        const push = 1 + 1.1 * clamp((this.excess - 4000) / 25000, 0, 1) * smooth(1.4, 2.2, v.M);   // surplus energy: fly lower and faster
        const eas = lerpTable(EASREF, v.M) * KT * push, qRef = 0.5 * RHO0 * eas * eas;
        const hRef = altitudeForDensity(2 * qRef / (v.V * v.V)), H = 6900;
        const vdot = -v.drag / mass - g * Math.sin(v.gamma), hdRef = clamp(2 * H * vdot / v.V, -260, 20);
        const wn = 0.045 + 0.05 * smooth(3, 1, v.M);
        const a = clamp(wn * wn * (hRef - v.h) + 1.7 * wn * (hdRef - v.vs), -0.6 * g, 2.2 * g);
        alpha = clamp(toAlpha(a), 0, 13 * DEG);
        phi = steer(this.tangentChi, 1.6 + 1.2 * smooth(3, 1, v.M), 50 * DEG);
        brake = v.M < 5 ? clamp(this.excess / 5500, 0, 1) : 0;
        if (v.qbar < 1200) brake = 0;
        break;
      }
      case 'pattern': case 'final': {
        const P = PATTERN, R = this.R, err = this.excess;
        const onArc = this.phase === 'pattern' && this.dCircle < R * 1.06;
        const slope = this.toGo > P.tangent ? P.turnSlope : P.slope;
        const vsRef = -slope * v.V * Math.cos(v.gamma) - clamp(err * 0.10, -30, 40);
        // protect airspeed: never stretch the glide below 240 KIAS or dive above 345
        const vsLo = -(0.37 + clamp((345 - v.kias) * 0.004, -0.2, 0.2 * smooth(500, 2200, v.agl))) * v.V, vsHi = -(0.10 + clamp((255 - v.kias) * 0.012, 0, 0.35)) * v.V;
        alpha = clamp(toAlpha(clamp((clamp(vsRef, vsLo, vsHi) - v.vs) * 0.45, -0.7 * g, 1.6 * g)), -1 * DEG, 12 * DEG);
        if (this.phase === 'final') phi = clamp(1.8 * wrapPi(RUNWAY.heading - Math.atan(this.y / 700) - v.chi), -45 * DEG, 45 * DEG);
        else if (onArc) {
          const dx = this.x + P.tangent, dy = this.y + R, c = Math.cos(RUNWAY.heading), s = Math.sin(RUNWAY.heading);
          const rdot = ((v.vN * c + v.vE * s) * dx + (-v.vN * s + v.vE * c) * dy) / this.dCircle;
          phi = -clamp(Math.atan(v.V * v.V * Math.cos(v.gamma) ** 2 / (g * R)) + (this.dCircle - R) * 0.0009 + rdot * 0.012, 0, 62 * DEG);
        } else phi = steer(this.tangentChi, 2, 50 * DEG);
        brake = clamp(0.12 + (v.kias - P.kias) * 0.012 + err * 0.0006, 0, 1);
        break;
      }
      case 'flare': {
        const hh = Math.max(0, v.agl - 6.2 * FT);
        // exponential flare, then hold off a few feet up until the speed is gone
        const hold = smooth(190, 205, v.kias), T = this.tau || 5.8, vsRef = hh > 10 ? -(hh / T + 1.0) : -(hh * 0.28) * hold - (hh / T + 1.0) * (1 - hold);
        alpha = clamp(toAlpha(clamp((vsRef - v.vs) * 1.1 + -vsRef / T * 0.9 , -0.5 * g, 1.6 * g)), -2 * DEG, 13 * DEG);
        phi = clamp(1.2 * wrapPi(RUNWAY.heading - Math.atan(this.y / 900) - v.chi), -12 * DEG, 12 * DEG) * smooth(0, 12, hh);
        break;
      }
      case 'rollout': theta = v.theta; break;
    }
    if (theta === null) theta = v.theta + (alpha - v.alpha);
    this.cue.theta = theta; this.cue.phi = phi; this.cue.alpha = alpha ?? v.alpha; this.cue.useAlpha = alpha !== null; this.brake = brake;
  }

  // Fly the cues through the player's controls
  fly(v, dt) {
    const k = v.ctl, m = this.m;
    k.alphaHold = false; k.yaw = 0;
    if (this.phase === 'captive') return;
    if (this.phase === 'drop' && v.t - this.tDrop > 1.5) k.engine = true;
    if (this.phase === 'boost') { k.throttle = 1; if (v.burn >= m.burn) k.engine = false; }
    if (this.phase === 'rollout') { k.pitch = 0; k.roll = 0; k.brake = 0; return; }
    const { cue } = this, soft = 1 - smooth(200, 2000, v.qbar);
    let qc;
    if (cue.useAlpha) qc = v.kAlpha * 1.1 * (cue.alpha - v.alpha) + v.qPath - v.turnComp;
    else qc = (0.9 - 0.45 * soft) * (cue.theta - v.theta);
    const st = x => { x = clamp(x, -1, 1); return Math.abs(x) < 0.022 ? 0.022 * (x < 0 ? -1 : 1) : x; };   // stay out of the hold deadband
    k.pitch = st((qc || 0) / (v.qMax || 0.1));
    k.roll = st((2.0 - 1.5 * soft) * wrapPi(cue.phi - v.phi) / (v.pMax || 1));
    k.brake = this.brake;
    if (this.phase === 'final' && v.agl < 1500) k.ventral = false;
    if (this.phase === 'flare') { k.brake = 0; k.ventral = false; if (v.agl < 110 && v.kias < 275) k.flaps = true; if (v.agl < 75) k.gear = true; }
  }
}
