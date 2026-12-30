// 2-D overlay: instrument panel, flight director, control-room plotting board, prompts and captions.
import { DEG, FT, KT, PSF, MASS, EST, clamp } from '../physics/constants.js';
import { PATTERN, RUNWAY, FIELD, HIGH_KEY } from '../missions.js';
import { playas } from '../geo.js';

const INK = '#e9e6da', DIM = '#8f9088', AMBER = '#f2b705', RED = '#ff5a1f', PANEL = '#1a1c1c';
const FONT = '"Bahnschrift","DIN Alternate","Roboto Condensed","Arial Narrow",Arial,sans-serif';
const TAU = Math.PI * 2;
const fmt = (x, d = 0) => (Math.abs(x) < .5 * 10 ** -d ? 0 : x).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });

export class Hud {
  constructor(canvas) { this.c = canvas; this.g = canvas.getContext('2d'); this.faces = new Map(); this.caption = null; this.show = true; }

  resize() {
    const r = Math.min(window.devicePixelRatio || 1, 2), W = window.innerWidth, H = window.innerHeight;
    if (this.W !== W || this.H !== H || this.r !== r) { this.W = W; this.H = H; this.r = r; this.c.width = W * r; this.c.height = H * r; this.faces.clear(); }
    this.u = clamp(Math.min(W / 1560, H / 840), .6, 1.5); this.wide = W >= 1430 * this.u;
    this.panelH = 214 * this.u;
  }

  text(s, x, y, size, o = {}) {
    const g = this.g; g.font = `${o.w || 400} ${size}px ${FONT}`; g.textAlign = o.a || 'left'; g.textBaseline = o.b || 'alphabetic';
    if (o.halo) { g.lineWidth = Math.max(3, size * .22); g.strokeStyle = 'rgba(10,12,14,.62)'; g.lineJoin = 'round'; g.strokeText(s, x, y); }
    g.fillStyle = o.c || INK; g.fillText(s, x, y);
  }

  // Static dial faces are drawn once and cached
  face(key, r, draw) {
    let f = this.faces.get(key);
    if (!f) { const p = 6, s = Math.ceil((r + p) * 2 * this.r); f = document.createElement('canvas'); f.width = f.height = s; const g = f.getContext('2d'); g.scale(this.r, this.r); g.translate(r + p, r + p); draw(g, r); f.pad = r + p; this.faces.set(key, f); }
    return f;
  }
  dial(key, x, y, r, o, value, bug) {
    const map = o.map || (v => (v - o.min) / (o.max - o.min)), ang = v => (o.a0 ?? -225) * DEG + map(clamp(v, o.min, o.max)) * (o.sweep ?? 270) * DEG;
    const f = this.face(key, r, g => {
      const gr = g.createRadialGradient(0, -r * .3, r * .2, 0, 0, r); gr.addColorStop(0, '#191b1b'); gr.addColorStop(1, '#0d0e0e');
      g.fillStyle = '#34383a'; g.beginPath(); g.arc(0, 0, r + 4, 0, TAU); g.fill(); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
      for (const [a, b, c] of o.zones || []) { g.strokeStyle = c; g.lineWidth = r * .07; g.beginPath(); g.arc(0, 0, r * .93, ang(a), ang(b)); g.stroke(); }
      g.strokeStyle = INK; g.fillStyle = INK; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `600 ${r * .2}px ${FONT}`;
      for (const v of o.minor || []) { const a = ang(v); g.lineWidth = 1; g.beginPath(); g.moveTo(Math.cos(a) * r * .97, Math.sin(a) * r * .97); g.lineTo(Math.cos(a) * r * .88, Math.sin(a) * r * .88); g.stroke(); }
      for (const v of o.major) { const a = ang(v); g.lineWidth = 2; g.beginPath(); g.moveTo(Math.cos(a) * r * .97, Math.sin(a) * r * .97); g.lineTo(Math.cos(a) * r * .82, Math.sin(a) * r * .82); g.stroke(); g.fillText(o.lab ? o.lab(v) : v, Math.cos(a) * r * .66, Math.sin(a) * r * .66); }
      
    });
    const g = this.g; g.drawImage(f, x - f.pad, y - f.pad, f.pad * 2, f.pad * 2);
    if (o.window !== false) { const s = o.window ?? fmt(value), w = r * 1.06, h = r * .34; g.fillStyle = '#050606'; g.fillRect(x - w / 2, y + r * .36, w, h); g.strokeStyle = '#3c4042'; g.lineWidth = 1; g.strokeRect(x - w / 2, y + r * .36, w, h); this.text(s, x, y + r * .36 + h * .55, r * .30, { a: 'center', b: 'middle', w: 600, c: o.alert ? RED : INK }); }
    if (bug != null) { const a = ang(bug); g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = AMBER; g.beginPath(); g.moveTo(r * .80, 0); g.lineTo(r * 1.0, -r * .09); g.lineTo(r * 1.0, r * .09); g.fill(); g.restore(); }
    this.text(o.title, x, this.H - 13 * this.u, Math.max(9.5, 11.5 * this.u), { a: 'center', w: 600, c: DIM });
    const a = ang(value); g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = o.alert ? RED : INK; g.beginPath(); g.moveTo(-r * .16, -r * .035); g.lineTo(r * .78, -r * .018); g.lineTo(r * .86, 0); g.lineTo(r * .78, r * .018); g.lineTo(-r * .16, r * .035); g.fill(); g.fillStyle = '#4a4f51'; g.beginPath(); g.arc(0, 0, r * .085, 0, TAU); g.fill(); g.restore();
  }

  ball(x, y, r, v, cue) {
    const g = this.g, px = r / (32 * DEG);
    g.save(); g.beginPath(); g.arc(x, y, r, 0, TAU); g.clip(); g.translate(x, y); g.rotate(-v.phi);
    const y0 = v.theta * px;
    g.fillStyle = '#9da6aa'; g.fillRect(-r * 1.5, -r * 9, r * 3, r * 9 + y0); g.fillStyle = '#191a1b'; g.fillRect(-r * 1.5, y0, r * 3, r * 9);
    g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(-r * 1.5, y0); g.lineTo(r * 1.5, y0); g.stroke();
    g.textBaseline = 'middle'; g.textAlign = 'center'; g.font = `700 ${r * .13}px ${FONT}`;
    for (let p = -85; p <= 85; p += 5) { if (!p) continue; const yy = y0 - p * DEG * px; if (Math.abs(yy) > r) continue; const w = p % 10 ? r * .14 : r * .3; g.strokeStyle = g.fillStyle = p > 0 ? '#121415' : INK; g.lineWidth = 1.4; g.beginPath(); g.moveTo(-w, yy); g.lineTo(w, yy); g.stroke(); if (p % 10 === 0) { g.fillText(Math.abs(p), -w - r * .13, yy); g.fillText(Math.abs(p), w + r * .13, yy); } }
    g.restore();
    const sh = g.createRadialGradient(x - r * .25, y - r * .35, r * .2, x, y, r); sh.addColorStop(0, 'rgba(255,255,255,.10)'); sh.addColorStop(.65, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,.55)'); g.fillStyle = sh; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    g.strokeStyle = '#34383a'; g.lineWidth = r * .09; g.beginPath(); g.arc(x, y, r * 1.045, 0, TAU); g.stroke();
    // bank index
    for (const b of [-60, -30, 0, 30, 60]) { const a = (b - 90) * DEG; g.strokeStyle = INK; g.lineWidth = b ? 1.5 : 2.5; g.beginPath(); g.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r); g.lineTo(x + Math.cos(a) * r * 1.09, y + Math.sin(a) * r * 1.09); g.stroke(); }
    g.save(); g.translate(x, y); g.rotate(-v.phi); g.fillStyle = INK; g.beginPath(); g.moveTo(0, -r * .98); g.lineTo(-r * .06, -r * .86); g.lineTo(r * .06, -r * .86); g.fill(); g.restore();
    if (cue) {                                              // director needles: fly toward them
      const dy = clamp(-(cue.theta - v.theta) * px, -r * .72, r * .72), dx = clamp((cue.phi - v.phi) / (30 * DEG), -1, 1) * r * .62;
      g.lineWidth = r * .035; g.strokeStyle = AMBER; g.beginPath(); g.moveTo(x - r * .62, y + dy); g.lineTo(x + r * .62, y + dy); g.moveTo(x + dx, y - r * .62); g.lineTo(x + dx, y + r * .62); g.stroke();
    }
    g.strokeStyle = '#0a0a0a'; g.lineWidth = r * .075; const wings = () => { g.beginPath(); g.moveTo(x - r * .5, y); g.lineTo(x - r * .18, y); g.lineTo(x - r * .1, y + r * .09); g.moveTo(x + r * .5, y); g.lineTo(x + r * .18, y); g.lineTo(x + r * .1, y + r * .09); g.stroke(); }; wings(); g.strokeStyle = '#fff'; g.lineWidth = r * .04; wings(); g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, r * .03, 0, TAU); g.fill();
    // sideslip
    const bx = x + clamp(v.beta / (10 * DEG), -1, 1) * r * .3, by = y + r * 1.0; g.fillStyle = '#0b0c0c'; g.fillRect(x - r * .38, by - r * .06, r * .76, r * .13); g.strokeStyle = DIM; g.lineWidth = 1; g.strokeRect(x - r * .07, by - r * .06, r * .14, r * .13); g.fillStyle = INK; g.beginPath(); g.arc(bx, by + r * .005, r * .05, 0, TAU); g.fill();
  }

  tape(x, y, w, h, frac, label, val, col) {
    const g = this.g; g.fillStyle = '#0a0b0b'; g.fillRect(x, y, w, h); g.fillStyle = col || INK; const f = clamp(frac, 0, 1); g.fillRect(x + 2, y + h - 2 - (h - 4) * f, w - 4, (h - 4) * f); g.strokeStyle = '#3c4042'; g.lineWidth = 1; g.strokeRect(x, y, w, h);
    for (let i = 1; i < 4; i++) { g.fillStyle = 'rgba(120,125,120,.8)'; g.fillRect(x + w, y + h * i / 4, 3, 1); }
    this.text(label, x + w / 2, y - 5 * this.u, Math.max(9, 10 * this.u), { a: 'center', c: DIM, w: 600 }); this.text(val, x + w / 2, y + h + 13 * this.u, Math.max(10, 12 * this.u), { a: 'center', w: 600 });
  }

  panel(v, s) {
    const { g, W, H, u } = this, h = this.panelH, y0 = H - h, cy = H - h * .52, cx = W / 2, wide = this.wide;
    const half = Math.min(W / 2, (wide ? 715 : 400) * u);
    const gr = g.createLinearGradient(0, y0, 0, H); gr.addColorStop(0, '#2a2d2d'); gr.addColorStop(.06, PANEL); gr.addColorStop(1, '#111212');
    g.fillStyle = gr; g.beginPath(); g.moveTo(cx - half, H); g.lineTo(cx - half, y0 + 40 * u); g.lineTo(cx - half + 34 * u, y0 + 14 * u); g.lineTo(cx - 150 * u, y0 + 14 * u); g.lineTo(cx - 118 * u, y0 - 18 * u); g.lineTo(cx + 118 * u, y0 - 18 * u); g.lineTo(cx + 150 * u, y0 + 14 * u); g.lineTo(cx + half - 34 * u, y0 + 14 * u); g.lineTo(cx + half, y0 + 40 * u); g.lineTo(cx + half, H); g.fill();
    g.strokeStyle = 'rgba(233,230,218,.13)'; g.lineWidth = 1; g.stroke();
    const range = (a, b, st) => { const o = []; for (let i = a; i <= b + 1e-6; i += st) o.push(+i.toFixed(3)); return o; };
    const r = 63 * u, nzA = v.captive ? 1 : v.nz, cue = s.cue;
    this.ball(cx, cy - 9 * u, 88 * u, v, cue);
    this.dial('aoa', cx - 176 * u, cy, r, { min: -10, max: 30, major: range(-10, 30, 10), minor: range(-10, 30, 2), title: 'ANGLE OF ATTACK', window: v.qbar < 2 ? '--' : fmt(v.alpha / DEG, 1), zones: [[26, 30, RED]] }, v.alpha / DEG, cue && cue.useAlpha ? cue.alpha / DEG : null);
    this.dial('ias', cx - 322 * u, cy, r, { min: 0, max: 700, major: range(0, 700, 100), minor: range(0, 700, 20), lab: x => x / 100, title: 'KNOTS × 100', window: `M ${v.M.toFixed(2)}` }, v.kias, s.kiasBug);
    this.dial('alt', cx + 176 * u, cy, r, { min: 0, max: 400000, major: range(0, 400000, 50000), minor: range(0, 400000, 10000), lab: x => x / 1000, title: 'ALTITUDE FT', window: fmt(v.h / FT) }, v.h / FT, s.altBug);
    const cl = x => .5 + Math.sign(x) * Math.sqrt(Math.abs(x) / 4000) * .5;
    this.dial('vs', cx + 322 * u, cy, r, { min: -4000, max: 4000, map: cl, a0: -315, major: [-4000, -2000, -500, 0, 500, 2000, 4000], minor: [-3000, -1000, -250, 250, 1000, 3000], lab: x => Math.abs(x) >= 1000 ? Math.abs(x) / 1000 + 'k' : Math.abs(x), title: 'CLIMB FT/S', window: fmt(v.vs / FT) }, v.vs / FT);
    if (!wide) return;
    const q = v.qbar / PSF;
    this.dial('g', cx - 452 * u, cy, 50 * u, { min: -2, max: 8, major: range(-2, 8, 2), minor: range(-2, 8, 1), title: 'NORMAL G', window: fmt(nzA, 1), zones: [[6.5, 8, RED]], alert: nzA > 6.5 }, nzA);
    this.dial('q', cx - 562 * u, cy, 50 * u, { min: 0, max: 2500, major: range(0, 2500, 500), minor: range(0, 2500, 100), lab: x => x / 100, title: 'PSF × 100', window: fmt(q), zones: [[2000, 2500, RED]], alert: q > 2000 }, q);
    this.dial('vel', cx + 452 * u, cy, 50 * u, { min: 0, max: 7000, major: range(0, 7000, 1000), minor: range(0, 7000, 500), lab: x => x / 1000, title: 'FT/S × 1,000', window: fmt(v.V / FT) }, v.V / FT);
    const ty = y0 + 46 * u, th = 112 * u;
    this.tape(cx - 688 * u, ty, 17 * u, th, v.prop / MASS.propellant, 'FUEL', fmt(v.prop / MASS.propellant * 100) + '%', v.prop / MASS.propellant < .12 ? AMBER : INK);
    this.tape(cx - 645 * u, ty, 17 * u, th, v.thrustFrac, 'THRUST', fmt(v.thrustFrac * 100) + '%', v.thrustFrac > 0 ? RED : INK);
    const lx = cx + 520 * u, lw = 86 * u, lh = 27 * u, k = v.ctl;
    const lamps = [['ENGINE', v.thrustFrac > 0, RED], ['α HOLD', k.alphaHold, AMBER], ['BRAKES ' + fmt(v.brakePos * 100), v.brakePos > .02, AMBER], ['FLAPS', v.flapPos > .02, v.flapPos >= 1 ? '#9fc98a' : AMBER], ['VENTRAL', v.ventral, INK], ['GEAR', v.gearPos > 0, v.gearPos >= 1 ? '#9fc98a' : AMBER], ['THRUSTERS', Math.max(...v.rcsFire.map(Math.abs)) > .05, INK], [s.auto ? 'AUTOPILOT' : 'MANUAL', s.auto, AMBER]];
    lamps.forEach(([t, on, c], i) => { const x = lx + (i % 2) * (lw + 6 * u), y = y0 + 38 * u + (i >> 1) * (lh + 6 * u); g.fillStyle = on ? c : '#0d0e0e'; g.fillRect(x, y, lw, lh); g.strokeStyle = '#3c4042'; g.strokeRect(x, y, lw, lh); this.text(t, x + lw / 2, y + lh * .55, 11.5 * u, { a: 'center', b: 'middle', w: 700, c: on ? '#111' : '#6d706a' }); });
    this.text(`SKIN ${fmt(v.skin * 1.8 - 460)}°F`, lx, H - 22 * u, 12.5 * u, { w: 600, c: v.skin > 900 ? RED : DIM }); this.text(`H₂O₂ ${fmt(v.rcs / EST.rcsMass * 100)}%`, lx + lw + 6 * u, H - 22 * u, 12.5 * u, { w: 600, c: v.rcs < 20 ? RED : DIM });
  }

  // Control-room plotting board: planned track in pencil, live track in red ink
  board(v, s) {
    const { g, W, u } = this, w = 372 * u, h = 216 * u, x0 = W - w - 18 * u, y0 = (W < 880 * u ? 150 : 18) * u, pat = s.g.range < 42000 && v.h < 32000 && !v.captive;
    g.fillStyle = 'rgba(232,229,214,.94)'; g.fillRect(x0, y0, w, h);
    const L = x0 + 40 * u, R = x0 + w - 14 * u, T = y0 + 30 * u, B = y0 + h - 26 * u, ink = '#2a2f33', f = Math.max(9.5, 11 * u);
    g.save(); g.beginPath(); g.rect(x0, y0, w, h); g.clip();
    if (!pat) {
      const xm = s.board.x, ym = s.board.h, X = d => R - d / xm * (R - L), Y = z => B - z / ym * (B - T);
      g.strokeStyle = 'rgba(60,110,120,.26)'; g.lineWidth = 1; g.beginPath(); for (let d = 0; d <= xm; d += 10) { g.moveTo(X(d), T); g.lineTo(X(d), B); } for (let z = 0; z <= ym; z += 10000) { g.moveTo(L, Y(z)); g.lineTo(R, Y(z)); } g.stroke();
      g.strokeStyle = 'rgba(60,110,120,.55)'; g.beginPath(); for (let d = 0; d <= xm; d += 50) { g.moveTo(X(d), T); g.lineTo(X(d), B); } for (let z = 0; z <= ym; z += 50000) { g.moveTo(L, Y(z)); g.lineTo(R, Y(z)); } g.stroke();
      for (let d = 0; d <= xm; d += 50) this.text(d, X(d), B + f * 1.2, f, { a: 'center', c: ink }); for (let z = 0; z <= ym; z += s.board.h > 200000 ? 100000 : 50000) this.text(z / 1000, L - 5 * u, Y(z), f, { a: 'right', b: 'middle', c: ink });
      this.text('1,000 FT   /   NAUTICAL MILES TO ROGERS LAKE', L, y0 + 19 * u, f, { c: ink, w: 600 });
      const path = (a, st, lw, dash) => { g.strokeStyle = st; g.lineWidth = lw; g.setLineDash(dash); g.beginPath(); a.forEach((p, i) => i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1]))); g.stroke(); g.setLineDash([]); };
      path(s.nominal, ink, 1.3, [5, 4]); path(s.trace, '#c22a12', 2.2, []);
      g.fillStyle = '#c22a12'; g.beginPath(); g.arc(X(s.g.range / 1852), Y(v.h / FT), 4 * u, 0, TAU); g.fill();
    } else {
      // plan view, north up
      const sc = (h - 40 * u) / 30000, cx = x0 + w * .52, cy = y0 + h * .60, X = e => cx + e * sc, Y = n => cy - n * sc;
      g.fillStyle = '#d3ccb2'; for (const p of playas.slice(0, 5)) { g.beginPath(); g.ellipse(X(p.e * 1000), Y(p.n * 1000), p.w * 1000 * sc, p.l * 1000 * sc, 0, 0, TAU); g.fill(); }
      const c = Math.cos(RUNWAY.heading), sn = Math.sin(RUNWAY.heading), rw = (x, y) => [X(x * sn + y * c), Y(x * c - y * sn)];
      g.strokeStyle = ink; g.lineWidth = 3.2 * u; g.beginPath(); g.moveTo(...rw(-3500, 0)); g.lineTo(...rw(8500, 0)); g.stroke();
      g.lineWidth = 1.2; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(...rw(0, 0)); g.lineTo(...rw(-PATTERN.tangent, 0)); g.stroke(); g.beginPath(); const [hx, hy] = rw(-PATTERN.tangent, -s.g.R); g.arc(hx, hy, s.g.R * sc, 0, TAU); g.stroke(); g.setLineDash([]);
      g.strokeStyle = '#c22a12'; g.lineWidth = 2.2; g.beginPath(); let on = false; for (const p of s.track) { on ? g.lineTo(X(p[1]), Y(p[0])) : g.moveTo(X(p[1]), Y(p[0])); on = true; } g.stroke();
      g.save(); g.translate(X(v.E), Y(v.N)); g.rotate(v.chi); g.fillStyle = '#c22a12'; g.beginPath(); g.moveTo(0, -8 * u); g.lineTo(5 * u, 6 * u); g.lineTo(-5 * u, 6 * u); g.fill(); g.restore();
      this.text('OVERHEAD PATTERN, NORTH UP', x0 + 12 * u, y0 + 19 * u, f, { c: ink, w: 600 });
      if (['pattern', 'final'].includes(s.g.phase)) { const d = s.g.excess / FT; this.text(`${fmt(Math.abs(d))} FT ${d >= 0 ? 'HIGH' : 'LOW'}`, x0 + 12 * u, y0 + h - 12 * u, f * 1.25, { c: Math.abs(d) > 2500 ? '#b3260e' : ink, w: 700 }); }
    }
    g.restore();
    const e = s.g.excess / FT, below = y0 + h + 20 * u;
    const line = [`${fmt(s.g.range / 1852, s.g.range < 18520 ? 1 : 0)} NM TO ROGERS`]; if (!pat && s.showEnergy) line.push(e > 25000 ? 'ENERGY HIGH: USE BRAKES' : e < -8000 ? 'ENERGY LOW: STRETCH IT' : 'ENERGY GOOD');
    this.text(line.join('   '), x0 + w, below, 14 * u, { a: 'right', halo: true, w: 600, c: s.showEnergy && e < -8000 && !pat ? RED : INK });
  }

  prompt(s) {
    const { u } = this; let y = 42 * u; const x = 22 * u;
    this.text(s.title, x, y, 27 * u, { w: 700, halo: true }); y += 27 * u;
    for (const l of s.lines) { this.text(l, x, y, 16.5 * u, { halo: true, w: 500, c: '#f4f1e6' }); y += 22 * u; }
    y += 4 * u; for (const [k, t] of s.keys) { const g = this.g; g.font = `700 ${13 * u}px ${FONT}`; const w = g.measureText(k).width + 14 * u; g.fillStyle = AMBER; g.fillRect(x, y - 13 * u, w, 19 * u); this.text(k, x + w / 2, y + 1 * u, 13 * u, { a: 'center', w: 700, c: '#141414' }); this.text(t, x + w + 9 * u, y + 1 * u, 14.5 * u, { halo: true, w: 500 }); y += 25 * u; }
  }

  // Marks fixed to the outside world, positioned by the caller's projector
  world(v, s, project) {
    const g = this.g, u = this.u;
    const mark = (p, fn) => { if (p && p[2]) { g.save(); g.translate(p[0], p[1]); fn(); g.restore(); } };
    if (s.aids && !v.captive && v.V > 20) {
      mark(project.dir(v.vN, v.vE, v.vD), () => { for (const [c, w] of [['rgba(10,12,14,.6)', 4.5], ['#bfe8c9', 2]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.arc(0, 0, 8 * u, 0, TAU); g.moveTo(-8 * u, 0); g.lineTo(-20 * u, 0); g.moveTo(8 * u, 0); g.lineTo(20 * u, 0); g.moveTo(0, -8 * u); g.lineTo(0, -15 * u); g.stroke(); } });
      if (s.g.range < 150000 && !v.onGround) mark(project.point(0, 0, FIELD), () => { g.strokeStyle = AMBER; g.lineWidth = 2; g.beginPath(); g.moveTo(0, -9 * u); g.lineTo(9 * u, 0); g.lineTo(0, 9 * u); g.lineTo(-9 * u, 0); g.closePath(); g.stroke(); this.text(`RUNWAY ${fmt(s.g.range / 1852, 1)}`, 14 * u, 4 * u, 12.5 * u, { halo: true, w: 600, c: AMBER }); });
      if (['final', 'flare'].includes(s.g.phase)) mark(project.point(-PATTERN.aim * Math.cos(RUNWAY.heading), -PATTERN.aim * Math.sin(RUNWAY.heading), FIELD), () => { g.strokeStyle = INK; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-10 * u, 0); g.lineTo(10 * u, 0); g.moveTo(0, -10 * u); g.lineTo(0, 10 * u); g.stroke(); this.text('AIM', 13 * u, 4 * u, 12 * u, { halo: true, w: 600 }); });
    }
    if (!v.captive && v.agl < 1600 && !v.onGround && s.g.range < 40000) {
      const x = this.W / 2, y = this.H - this.panelH - 62 * u; this.text(`${fmt(Math.max(0, v.agl / FT - 6))} FT`, x - 14 * u, y, 25 * u, { a: 'right', w: 700, halo: true }); this.text(`${fmt(v.kias)} KT`, x + 14 * u, y, 25 * u, { w: 700, halo: true, c: v.kias < 180 ? RED : INK });
      this.text(`SINK ${fmt(-v.vs / FT)} FT/S`, x, y + 21 * u, 15 * u, { a: 'center', w: 600, halo: true, c: v.agl < 30 && -v.vs / FT > 9 ? RED : INK });
    }
  }

  draw(v, s, project) {
    this.resize(); const g = this.g; g.setTransform(this.r, 0, 0, this.r, 0, 0); g.clearRect(0, 0, this.W, this.H);
    if (!this.show) return;
    this.world(v, s, project); this.panel(v, s); this.board(v, s); this.prompt(s);
    if (s.warp > 1) this.text(`TIME ×${s.warp}`, this.W / 2, 34 * this.u, 19 * this.u, { a: 'center', w: 700, halo: true, c: AMBER });
    if (s.paused) this.text('PAUSED', this.W / 2, this.H * .36, 40 * this.u, { a: 'center', w: 700, halo: true });
    if (s.caption) { const a = clamp(s.caption.left / .5, 0, 1); g.globalAlpha = a; const y = this.H - this.panelH - 32 * this.u + (v.agl < 1600 && !v.captive && !v.onGround ? -78 * this.u : 0); this.text(s.caption.who, this.W / 2, y - 21 * this.u, 12.5 * this.u, { a: 'center', w: 700, halo: true, c: AMBER }); this.text(s.caption.text, this.W / 2, y, 18.5 * this.u, { a: 'center', w: 500, halo: true }); g.globalAlpha = 1; }
  }
}
