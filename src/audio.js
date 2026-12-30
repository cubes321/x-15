// Everything is synthesised: no sound files.
export class Sound {
  constructor() { this.on = localStorage.getItem('x15.mute') !== '1'; this.voice = localStorage.getItem('x15.voice') === '1'; this.pop = 0; }
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return; const c = this.ctx = new C();
    this.master = c.createGain(); this.master.gain.value = this.on ? .7 : 0; const cp = c.createDynamicsCompressor(); this.master.connect(cp); cp.connect(c.destination);
    const b = c.createBuffer(1, c.sampleRate * 4, c.sampleRate), d = b.getChannelData(0); let l = 0; for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; this.white = b;
    const br = c.createBuffer(1, c.sampleRate * 4, c.sampleRate), e = br.getChannelData(0); for (let i = 0; i < e.length; i++) { l = l * .985 + (Math.random() * 2 - 1) * .07; e[i] = l * 2.2; }
    const loop = (buf, type, f, q) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; s.loopEnd = 3.97; const bi = c.createBiquadFilter(); bi.type = type; bi.frequency.value = f; bi.Q.value = q || .7; const g = c.createGain(); g.gain.value = 0; s.connect(bi); bi.connect(g); g.connect(this.master); s.start(0, Math.random() * 3); return { g: g.gain, f: bi.frequency }; };
    this.rumble = loop(br, 'lowpass', 190); this.roar = loop(b, 'bandpass', 420, .5); this.air = loop(b, 'bandpass', 900, .6); this.jets = loop(b, 'highpass', 2600); this.scrape = loop(b, 'bandpass', 1700, 1.4); this.eng = loop(br, 'lowpass', 120);
    const o = c.createOscillator(), og = c.createGain(); o.type = 'sawtooth'; o.frequency.value = 96; og.gain.value = 0; const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420; o.connect(lp); lp.connect(og); og.connect(this.master); o.start(); this.whine = og.gain;
  }
  mute() { this.on = !this.on; localStorage.setItem('x15.mute', this.on ? '0' : '1'); if (this.master) this.master.gain.value = this.on ? .7 : 0; return this.on; }
  burst(f, dur, vol, type = 'lowpass') { const c = this.ctx; if (!c) return; const s = c.createBufferSource(); s.buffer = this.white; const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; const g = c.createGain(), t = c.currentTime; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur); s.connect(b); b.connect(g); g.connect(this.master); s.start(t, Math.random() * 2, dur); }
  tone(f, dur, vol) { const c = this.ctx; if (!c) return; const o = c.createOscillator(), g = c.createGain(), t = c.currentTime; o.frequency.value = f; g.gain.setValueAtTime(vol, t); g.gain.setValueAtTime(vol, t + dur * .8); g.gain.linearRampToValueAtTime(0, t + dur); o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur); }
  radio(text) { this.burst(1900, .12, .14, 'bandpass'); if (this.voice && this.on && window.speechSynthesis) { const u = new SpeechSynthesisUtterance(text); u.rate = 1.08; u.pitch = .85; u.volume = .9; speechSynthesis.cancel(); speechSynthesis.speak(u); } }
  event(t) { if (t === 'drop') { this.burst(160, .5, 1.1); this.burst(900, .08, .5); } else if (t === 'ignition') this.burst(300, .9, .7); else if (t === 'touchdown') { this.burst(240, .7, 1.1); this.burst(2400, .25, .3, 'bandpass'); } else if (t === 'nosedown') this.burst(140, .6, 1.2); else if (t === 'gearlock' || t === 'ventral') this.burst(210, .25, .7); else if (t === 'failure') this.burst(420, 2.4, 1.5); else if (t === 'burnout' || t === 'shutdown') this.burst(260, .5, .5); }
  update(v, s, dt) {
    if (!this.ctx) return; const t = this.ctx.currentTime, set = (p, x) => p.setTargetAtTime(s.quiet ? 0 : x, t, .08), inside = s.cockpit ? 1 : .8;
    const q = v.qbar / 47.88, thin = Math.min(1, v.atm.p / 9000);                    // outside, thin air carries no sound; inside, the airframe does
    const heard = s.cockpit ? 1 : .15 + .85 * Math.sqrt(thin), T = v.thrustFrac;
    set(this.rumble.g, T * 1.5 * heard); set(this.roar.g, T * .34 * heard * (s.cockpit ? .55 : 1)); set(this.air.g, Math.min(.42, q / 2600) * inside * (v.captive ? .5 : 1) + (v.brakePos * Math.min(q, 700) / 700) * .14);
    this.air.f.setTargetAtTime(500 + Math.min(1700, v.V * .9), t, .2); set(this.jets.g, Math.max(...v.rcsFire.map(Math.abs)) * .10); set(this.scrape.g, v.onGround ? Math.min(.5, v.V / 160) : 0);
    set(this.eng.g, s.b52 * .9); set(this.whine, s.b52 * .035);
    // "The airplane crackled like a hot stove"
    if (s.cockpit && v.heatRate > 1.2 && !v.captive) { this.pop -= dt * Math.min(5, v.heatRate); if (this.pop < 0) { this.pop = .4 + Math.random() * 2.2; this.burst(1200 + Math.random() * 1500, .035, .5, 'bandpass'); } }
    if (v.nz > 6.3 && !v.onGround && !v.captive && (this.warn = (this.warn || 0) - dt) < 0) { this.warn = .3; this.tone(880, .15, .12); }
  }
}
