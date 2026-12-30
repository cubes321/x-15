// Six-degree-of-freedom X-15. No DOM, no renderer: runs identically in Node and the browser.
// Frames: navigation = North/East/Down over a flat map with spherical-earth gravity terms;
// body = x forward, y right, z down. Quaternion [w,x,y,z] rotates body -> NED.
import { FT, DEG, G0, RE, RHO0, GEOM, MASS, ENGINE, EST, KT, clamp, smooth, wrapPi } from './constants.js';
import { atmosphere, indicated } from './atmosphere.js';
import { coefficients, derivatives, clAlpha, flapLift } from './aero.js';

export const DT = 1 / 240;
const { S, b, c } = GEOM;

export function newControls() {
  return { pitch: 0, roll: 0, yaw: 0, throttle: 1, engine: false, brake: 0, flaps: false, gear: false, ventral: true, alphaHold: false, wheel: 0 };
}

export class Vehicle {
  constructor(terrain) {
    this.terrain = terrain;                      // (N, E) -> { h, lake }
    this.ctl = newControls();
    this.reset({ N: 0, E: 0, h: 13716, V: 236, heading: Math.PI, gamma: 0, theta: 2 * DEG, propellant: 1 });
  }

  reset(o) {
    this.N = o.N; this.E = o.E; this.h = o.h;
    const cg = Math.cos(o.gamma || 0);
    this.vN = o.V * cg * Math.cos(o.heading); this.vE = o.V * cg * Math.sin(o.heading); this.vD = -o.V * Math.sin(o.gamma || 0);
    this.setEuler(o.bank || 0, o.theta || 0, o.heading);
    this.w = [0, 0, 0];
    this.prop = MASS.propellant * (o.propellant ?? 1);
    this.rcs = EST.rcsMass;
    this.captive = !!o.captive;
    this.engineState = 'off'; this.thrustFrac = 0; this.burn = 0;
    this.tail = 0; this.diff = 0; this.rud = 0;
    this.brakePos = 0; this.flapPos = 0; this.gearPos = 0; this.ventral = true;
    this.t = 0; this.onGround = false; this.noseDown = false; this.stopped = false; this.failure = null;
    this.touch = null; this.events = [];
    this.thetaRef = o.theta || 0; this.phiRef = 0; this.alphaRef = 0;
    this.skin = 250; this.rcsFire = [0, 0, 0];
    this.acc = [0, 0, 0]; this.nz = 1; this.nx = 0; this.ny = 0;
    this.max = { h: 0, M: 0, V: 0, nz: 0, q: 0, skin: 0, nx: 0 };
    this.derive();
  }

  setEuler(phi, theta, psi) {
    const cr = Math.cos(phi / 2), sr = Math.sin(phi / 2), cp = Math.cos(theta / 2), sp = Math.sin(theta / 2), cy = Math.cos(psi / 2), sy = Math.sin(psi / 2);
    this.q = [cr * cp * cy + sr * sp * sy, sr * cp * cy - cr * sp * sy, cr * sp * cy + sr * cp * sy, cr * cp * sy - sr * sp * cy];
  }

  get mass() { return MASS.dry + this.prop; }

  derive() {
    const [w, x, y, z] = this.q;
    const R = this.R = [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
      2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
      2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
    this.phi = Math.atan2(R[7], R[8]); this.theta = Math.asin(clamp(-R[6], -1, 1)); this.psi = Math.atan2(R[3], R[0]);
    const { vN, vE, vD } = this;
    this.u = R[0] * vN + R[3] * vE + R[6] * vD; this.v = R[1] * vN + R[4] * vE + R[7] * vD; this.wb = R[2] * vN + R[5] * vE + R[8] * vD;
    this.V = Math.hypot(vN, vE, vD) || 1e-6;
    this.alpha = this.V > 2 ? Math.atan2(this.wb, this.u) : 0;
    this.beta = this.V > 2 ? Math.asin(clamp(this.v / this.V, -1, 1)) : 0;
    this.gamma = Math.asin(clamp(-vD / this.V, -1, 1)); this.chi = Math.atan2(vE, vN);
    const at = this.atm = atmosphere(this.h);
    this.M = this.V / at.a; this.qbar = 0.5 * at.rho * this.V * this.V;
    this.kias = indicated(this.M, at.p) / KT;
    this.ground = this.terrain(this.N, this.E);
    this.agl = this.h - this.ground.h;
    this.vs = -vD;
  }

  toNED(v) { const R = this.R; return [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]]; }
  toBody(v) { const R = this.R; return [R[0] * v[0] + R[3] * v[1] + R[6] * v[2], R[1] * v[0] + R[4] * v[1] + R[7] * v[2], R[2] * v[0] + R[5] * v[1] + R[8] * v[2]]; }

  // Local gravity less centrifugal relief from flying around a round earth
  gravity() { const r = RE + this.h; return G0 * (RE / r) ** 2 - (this.vN ** 2 + this.vE ** 2) / r; }

  emit(type, data) { this.events.push({ type, t: this.t, ...data }); }

  engine(dt) {
    const k = this.ctl;
    if (k.engine && this.prop > 0 && this.engineState === 'off') { this.engineState = 'start'; this.startT = 0; this.emit('ignition'); }
    if (!k.engine && (this.engineState === 'run' || this.engineState === 'start')) { this.engineState = 'off'; this.emit('shutdown'); }
    if (this.engineState === 'start' && (this.startT += dt) > 0.9) this.engineState = 'run';
    const target = this.engineState === 'run' ? clamp(k.throttle, ENGINE.minThrottle, 1) : 0;
    this.thrustFrac += clamp(target - this.thrustFrac, -4 * dt, 1.4 * dt);
    if (this.thrustFrac > 0 && this.prop > 0) {
      this.prop -= this.thrustFrac * MASS.propellant / ENGINE.burnTime * dt; this.burn += dt;
      if (this.prop <= 0) { this.prop = 0; this.thrustFrac = 0; this.engineState = 'empty'; k.engine = false; this.emit('burnout'); }
    }
    return this.thrustFrac * Math.max(0, ENGINE.thrustVac - ENGINE.exitArea * this.atm.p);
  }

  // Damper / rate-command attitude-hold system. Returns the demanded body rates.
  sas(dt) {
    const k = this.ctl, { alpha, beta, phi, theta, V, qbar } = this, [p, q, r] = this.w;
    const aero = this.aeroBlend = smooth(60, 700, qbar);          // 1 = tail effective, 0 = thrusters only
    const A = this.toBody(this.acc), Vs = Math.max(V, 30);
    const ca = Math.cos(alpha), sa = Math.sin(alpha);
    const qPath = this.qPath = clamp(-(ca * A[2] - sa * A[0]) / Vs, -0.5, 0.5);   // pitch rate that holds alpha
    const cphi = Math.cos(phi), cs = Math.abs(cphi) < 0.35 ? 0.35 * (cphi < 0 ? -1 : 1) : cphi;
    this.turnComp = clamp(r * Math.sin(phi) / cs, -0.3, 0.3);
    const qMax = (4 + 6 * aero) * DEG, ka = 0.45 + 1.15 * aero;
    this.qMax = qMax; this.kAlpha = ka;
    let qc;
    if (Math.abs(k.pitch) > 0.02) {
      if (k.alphaHold && qbar > 20) { this.alphaRef += k.pitch * 5 * DEG * dt; qc = ka * (this.alphaRef - alpha) + qPath; }
      else { qc = k.pitch * qMax + this.turnComp; this.alphaRef = alpha; }
      this.thetaRef = theta + q * cphi / (ka + 0.6);
    } else if (k.alphaHold) { qc = ka * (this.alphaRef - alpha) + qPath; this.thetaRef = theta; }
    else { qc = clamp(ka * (this.thetaRef - theta) / cs, -qMax, qMax) + this.turnComp; this.alphaRef = alpha; }
    // angle-of-attack and load-factor limiting
    const nPerAlpha = qbar * S * clAlpha(this.M) / (this.mass * G0), a0 = -flapLift(this.flapPos) / clAlpha(this.M);
    const aHi = Math.min((this.M > 1.5 ? 26 : 15) * DEG, a0 + 6.5 / Math.max(nPerAlpha, 1e-3));
    const aLo = Math.max(-10 * DEG, a0 - 2.5 / Math.max(nPerAlpha, 1e-3));
    this.alphaMax = aHi;
    if (qbar > 100) { this.alphaRef = clamp(this.alphaRef, aLo, aHi); qc = clamp(qc, ka * (aLo - alpha) + qPath, ka * (aHi - alpha) + qPath); }

    const pMax = (15 + 55 * aero) * DEG;
    let pc;
    if (Math.abs(k.roll) > 0.02) { pc = k.roll * pMax; this.phiRef = phi + p / (1.5 + 3 * aero); }
    else {
      if (Math.abs(this.phiRef) < (this.agl < 300 ? 7 : 4) * DEG) this.phiRef = 0;      // wings-level detent
      pc = clamp((0.5 + 1.3 * aero) * wrapPi(this.phiRef - phi), -pMax, pMax);
    }
    this.pMax = pMax;
    // roll about the velocity vector while steering sideslip to zero (this is what coordinates turns)
    const cSafe = Math.max(Math.abs(ca), 0.3) * (ca < 0 ? -1 : 1);
    const betaRef = -k.yaw * 5 * DEG * aero, kb = 0.35 + 1.0 * aero;
    const rc = clamp((pc * sa + A[1] / Vs + kb * (beta - betaRef)) / cSafe, -0.35, 0.35);
    const lim = (x, m) => clamp(x, -m, m), m = (5 + 60 * aero) * DEG;
    return [lim(pc * ca, (12 + 60 * aero) * DEG), lim(qc, m), lim(rc + (1 - aero) * k.yaw * 4 * DEG, m)];
  }

  moments(dt, wc, I) {
    const [p, q, r] = this.w, { qbar, alpha, beta } = this, V2 = 2 * Math.max(this.V, 30);
    const D = derivatives(this.M, { ventral: this.ventral }), Q = qbar * S;
    const sAl = Math.sin(clamp(alpha, -1.57, 1.57)), sBe = Math.sin(beta);
    const Ma = [Q * b * (D.Clb * sBe + D.Clp * p * b / V2), Q * c * (D.Cma * sAl + D.Cmq * q * c / V2), Q * b * (D.Cnb * sBe + D.Cnr * r * b / V2)];
    const gy = [(I[2] - I[1]) * q * r, (I[0] - I[2]) * p * r, (I[1] - I[0]) * p * q];
    const kw = 1.2 + 3.3 * this.aeroBlend;
    const req = [0, 1, 2].map(i => I[i] * kw * (wc[i] - this.w[i]) + gy[i] - Ma[i]);
    const eff = [Q * b * D.Cld, Q * c * D.Cmd, Q * b * D.Cnd];
    const lims = [[-GEOM.tailDiff, GEOM.tailDiff], [-GEOM.tailUp, GEOM.tailDown], [-GEOM.fin, GEOM.fin]];
    const act = [this.diff, this.tail, this.rud].map((d, i) => {
      const cmd = eff[i] > 1 ? clamp(req[i] / eff[i], lims[i][0], lims[i][1]) : 0;
      return d + clamp((cmd - d) * 20, -EST.tailRate * (i === 0 ? 2 : 1), EST.tailRate * (i === 0 ? 2 : 1)) * dt;
    });
    [this.diff, this.tail, this.rud] = act;
    const M = Ma.map((m, i) => m + eff[i] * act[i]);
    // Hydrogen-peroxide thrusters pick up what the tail cannot deliver at low dynamic pressure
    const rmax = [EST.rcsRoll, EST.rcsPitch, EST.rcsYaw];
    this.rcsFire = [0, 0, 0];
    if (qbar < 4800 && this.rcs > 0 && !this.onGround) for (let i = 0; i < 3; i++) {
      let f = clamp((req[i] - eff[i] * act[i]) / rmax[i], -1, 1);
      if (Math.abs(f) < 0.03) f = 0;
      this.rcsFire[i] = f; M[i] += f * rmax[i];
      this.rcs -= Math.abs(f) * [80, 226, 226][i] * 4.448 / (EST.rcsIsp * G0) * dt;
    }
    return M;
  }

  // Skid, nose-wheel and belly contact: spring-damper normal force with friction
  contact(F, M) {
    this.contactLoad = 0;
    if (this.agl > 12) { this.onGround = false; return; }
    const g = this.gearPos, z = EST.gearZ * g + 3.0 * FT * (1 - g);
    const pts = g > 0.95 ? [[EST.skidX, -EST.skidY, z, 4e5, 4.5e4, EST.skidMu, 's'], [EST.skidX, EST.skidY, z, 4e5, 4.5e4, EST.skidMu, 's'],
      [EST.noseX, 0, z - 0.25, 3e5, 3e4, EST.noseMu, 'n']] : [];
    pts.push([-20 * FT, 0, 2.6 * FT, 9e5, 6e4, EST.bellyMu, 'b'], [22 * FT, 0, 2.2 * FT, 9e5, 6e4, EST.bellyMu, 'b'],
      [-3 * FT, -11.1 * FT, 0.3, 5e5, 4e4, EST.bellyMu, 'w'], [-3 * FT, 11.1 * FT, 0.3, 5e5, 4e4, EST.bellyMu, 'w']);
    if (this.ventral) pts.push([-19 * FT, 0, 6.6 * FT, 6e5, 4e4, EST.bellyMu, 'v']);
    let any = false, nose = false;
    for (const [x, y, zz, ks, cs, mu, id] of pts) {
      const r = this.toNED([x, y, zz]), pen = -(this.h - r[2] - this.ground.h);
      if (pen <= 0) continue;
      const [p, q, rr] = this.w;
      const vb = [this.u + q * zz - rr * y, this.v + rr * x - p * zz, this.wb + p * y - q * x], v = this.toNED(vb);
      const N = Math.max(0, ks * pen + cs * v[2]);
      if (!any && !this.touch) this.landed(id);
      any = true; if (id === 'n') nose = true;
      if ((id === 'b' || id === 'w' || id === 'v') && !this.failure && this.V > 15 && N > 2e4)
        this.fail(id === 'w' ? 'A wingtip dug in' : g < 0.95 ? 'Landed with the gear up' : id === 'v' ? 'The ventral fin struck the lakebed' : 'The fuselage struck the lakebed');
      const vh = Math.hypot(v[0], v[1]), f = mu * N * Math.tanh(vh / 0.4) / Math.max(vh, 1e-3);
      let fn = [-f * v[0], -f * v[1], -N];
      if (id === 'n') {                                     // castoring wheel: rolls freely, resists sideways slip
        const cy = Math.cos(this.psi), sy = Math.sin(this.psi), al = v[0] * cy + v[1] * sy, la = -v[0] * sy + v[1] * cy;
        const fa = -mu * N * Math.tanh(al), fl = -0.03 * N * Math.tanh(la / 2);
        fn = [fa * cy - fl * sy, fa * sy + fl * cy, -N];
      }
      const fb = this.toBody(fn);
      for (let i = 0; i < 3; i++) F[i] += fb[i];
      M[0] += y * fb[2] - zz * fb[1]; M[1] += zz * fb[0] - x * fb[2]; M[2] += x * fb[1] - y * fb[0];
      this.contactLoad += N;
    }
    if (nose && !this.noseDown) { this.noseDown = true; this.emit('nosedown'); }
    this.onGround = any;
  }

  landed(id) {
    // Sink rate at the skids includes the contribution of pitch rate about the centre of gravity
    const sink = this.vD, on = this.ground.lake;
    this.touch = { sink, kias: this.kias, alpha: this.alpha, theta: this.theta, phi: this.phi, N: this.N, E: this.E, gear: this.gearPos > 0.95, lake: on, V: this.V, t: this.t, chi: this.chi };
    this.emit('touchdown', this.touch);
    if (sink > 5.2) this.fail('Hit the ground at ' + Math.round(sink / FT) + ' ft/s');
    else if (!on) this.fail('Touched down off the lakebed');
    else if (this.gearPos > 0.95 && sink > 3.9) this.fail('Landing gear collapsed at ' + Math.round(sink / FT) + ' ft/s sink');
    else if (Math.abs(this.phi) > 14 * DEG) this.fail('A wingtip dug in');
  }

  fail(why) { if (!this.failure) { this.failure = why; this.emit('failure', { why }); } }

  heating(dt) {
    // Lumped thin-skin balance for a point near the wing leading edge: convective in, radiative out
    const Taw = this.atm.T * (1 + 0.18 * this.M * this.M), T = this.skin;
    const hc = 0.75 * Math.sqrt(this.atm.rho) * Math.pow(this.V, 0.95), C = 2.4e4;
    this.skin += (hc * (Taw - T) - 0.9 * 5.67e-8 * (T ** 4 - 240 ** 4)) / C * dt;
    this.heatRate = hc * (Taw - T) / C;
  }

  step(dt = DT) {
    if (this.stopped) return;
    const k = this.ctl;
    this.t += dt;
    const move = (x, to, rate) => x + clamp(to - x, -rate * dt, rate * dt);
    this.brakePos = move(this.brakePos, clamp(k.brake, 0, 1), 0.7);
    this.flapPos = move(this.flapPos, k.flaps ? 1 : 0, 1 / 6);
    const g0 = this.gearPos; this.gearPos = move(this.gearPos, k.gear ? 1 : this.gearPos, 1 / 1.6);   // free-fall gear: no retraction in flight
    if (g0 < 1 && this.gearPos === 1) this.emit('gearlock');
    if (!k.ventral && this.ventral) { this.ventral = false; this.emit('ventral'); }
    if (this.captive) return;

    const T = this.engine(dt), m = this.mass, full = this.prop / MASS.propellant;
    const I = [EST.Ix * (1 + (EST.fullIx - 1) * full), EST.Iy * (1 + (EST.fullIy - 1) * full), EST.Iz * (1 + (EST.fullIy - 1) * full)];
    const C = coefficients(this.M, this.alpha, this.beta, { flaps: this.flapPos, brake: this.brakePos, gear: this.gearPos, ventral: this.ventral, power: this.thrustFrac > 0.3 });
    const Q = this.qbar * S, ca = Math.cos(this.alpha), sa = Math.sin(this.alpha), cb = Math.cos(this.beta), sb = Math.sin(this.beta);
    const ge = 1 + 0.12 * Math.exp(-Math.max(this.agl, 0) / 2.5);        // ground effect on lift
    const L = Q * C.CL * ge, Dr = Q * C.CD, Y = Q * C.CY;
    this.lift = L; this.drag = Dr; this.ld = L / Math.max(Dr, 1e-6);
    const F = [-Dr * ca * cb - Y * ca * sb + L * sa + T, -Dr * sb + Y * cb, -Dr * sa * cb - Y * sa * sb - L * ca];

    const M = this.moments(dt, this.onGround ? this.groundRates() : this.sas(dt), I);
    this.contact(F, M);

    this.nx = F[0] / (m * G0); this.ny = F[1] / (m * G0); this.nz = -F[2] / (m * G0);
    const a = this.toNED([F[0] / m, F[1] / m, F[2] / m]); a[2] += this.gravity();
    this.acc = a;
    this.N += this.vN * dt + 0.5 * a[0] * dt * dt; this.E += this.vE * dt + 0.5 * a[1] * dt * dt; this.h -= this.vD * dt + 0.5 * a[2] * dt * dt;
    this.vN += a[0] * dt; this.vE += a[1] * dt; this.vD += a[2] * dt;

    const [p, q, r] = this.w;
    this.w = [p + (M[0] - (I[2] - I[1]) * q * r) / I[0] * dt, q + (M[1] - (I[0] - I[2]) * p * r) / I[1] * dt, r + (M[2] - (I[1] - I[0]) * p * q) / I[2] * dt];
    const [wx, wy, wz] = this.w, [q0, q1, q2, q3] = this.q, h = 0.5 * dt;
    let nq = [q0 + h * (-q1 * wx - q2 * wy - q3 * wz), q1 + h * (q0 * wx + q2 * wz - q3 * wy), q2 + h * (q0 * wy - q1 * wz + q3 * wx), q3 + h * (q0 * wz + q1 * wy - q2 * wx)];
    const n = Math.hypot(...nq); this.q = nq.map(x => x / n);

    this.derive(); this.heating(dt); this.limits();
  }

  groundRates() {
    const k = this.ctl;
    this.sas(0);
    return [clamp(-2 * this.phi, -0.3, 0.3), k.pitch * 6 * DEG, k.yaw * 5 * DEG];
  }

  limits() {
    const x = this.max;
    x.h = Math.max(x.h, this.h); x.M = Math.max(x.M, this.M); x.V = Math.max(x.V, this.V); x.q = Math.max(x.q, this.qbar);
    x.skin = Math.max(x.skin, this.skin); if (!this.onGround) x.nz = Math.max(x.nz, this.nz); x.nx = Math.max(x.nx, this.nx);
    if (!this.onGround) {
      if (Math.abs(this.nz) > EST.gLimit || Math.abs(this.ny) > 4) this.fail('Structural failure at ' + Math.abs(this.nz).toFixed(1) + ' g');
      if (this.qbar > EST.qLimit) this.fail('Broke up from excessive dynamic pressure');
      if (this.agl < -8) this.fail('Flew into the ground');
    }
    if (this.onGround && this.V < 0.6) { this.stopped = true; this.emit('stopped'); }
  }
}
