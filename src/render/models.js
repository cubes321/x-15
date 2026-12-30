// Aircraft built from the three-view in NASA TN D-3343 (dimensions in feet, fuselage station s measured from the nose).
import * as THREE from 'three';
import { FT, clamp, smooth } from '../physics/constants.js';

const CG = 28;                                              // station of the centre of gravity
const P = (s, y, z) => new THREE.Vector3(y * FT, z * FT, (s - CG) * FT);   // y right, z up
const lerp = (a, b, t) => a + (b - a) * t;
const prof = (tab, s) => { if (s <= tab[0][0]) return tab[0][1]; for (let i = 1; i < tab.length; i++) if (s <= tab[i][0]) return lerp(tab[i - 1][1], tab[i][1], (s - tab[i - 1][0]) / (tab[i][0] - tab[i - 1][0])); return tab[tab.length - 1][1]; };

function grid(nu, nv, fn, flip) {                           // surface from a function (u,v in 0..1) -> Vector3
  const g = new THREE.BufferGeometry(), p = [], uv = [], idx = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const q = fn(i / nu, j / nv); p.push(q.x, q.y, q.z); uv.push(i / nu, j / nv); }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; flip ? idx.push(a, b, c, b, d, c) : idx.push(a, c, b, b, c, d); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
// Solid from polygonal cross-sections: list of rings, each a closed list of points; ends capped
function loft(rings) {
  const p = [], tri = (a, b, c) => p.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z), n = rings[0].length;
  for (let j = 1; j < rings.length; j++) for (let i = 0; i < n; i++) { const a = rings[j - 1][i], b = rings[j - 1][(i + 1) % n], c = rings[j][i], d = rings[j][(i + 1) % n]; tri(a, c, b); tri(b, c, d); }
  for (const [r, f] of [[rings[0], 0], [rings[rings.length - 1], 1]]) for (let i = 1; i < n - 1; i++) f ? tri(r[0], r[i + 1], r[i]) : tri(r[0], r[i], r[i + 1]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals(); return g;
}
const mesh = (g, m) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; return o; };
const canvasTex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
const label = (text, w, h, o = {}) => canvasTex(w, h, (g) => { if (o.bg) { g.fillStyle = o.bg; g.fillRect(0, 0, w, h); } g.fillStyle = o.fg || '#e8e4d8'; g.font = `${o.weight || 700} ${o.size || h * .8}px "Bahnschrift","DIN Alternate","Arial Narrow",Arial,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + h * .04, w * .96); });
const star = () => canvasTex(512, 256, (g, w, h) => {
  g.fillStyle = '#e9e6da'; g.fillRect(8, 92, 496, 72); g.fillStyle = '#1d2a55'; g.beginPath(); g.arc(256, 128, 112, 0, 7); g.fill(); g.strokeStyle = '#1d2a55'; g.lineWidth = 8; g.strokeRect(8, 92, 496, 72);
  g.fillStyle = '#9e2420'; g.fillRect(16, 118, 136, 20); g.fillRect(360, 118, 136, 20); g.fillStyle = '#e9e6da'; g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 41 : 106; g.lineTo(256 + Math.cos(a) * r, 128 + Math.sin(a) * r); } g.fill();
});
const decal = t => new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: .7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide });

// ---- X-15 -----------------------------------------------------------------
const RAD = [[0, .2], [.25, .38], [1, .55], [3, 1.02], [6, 1.52], [10, 1.98], [14, 2.22], [18, 2.33], [44, 2.33], [47, 2.25], [49.4, 2.02]];
const FAIR = s => 3.67 * smooth(11.5, 21, s) * (1 - .06 * smooth(46, 48.6, s));
function hull(s, th) {                                      // radius of the fuselage plus side fairings; th = 0 to the right, +90 deg up
  const r = prof(RAD, s), w = s > 12 && s < 48.5 ? FAIR(s) : 0; if (w <= .01) return r;
  const f = 1 / Math.pow(Math.pow(Math.abs(Math.cos(th)) / w, 4) + Math.pow(Math.abs(Math.sin(th)) / 1.12, 4), .25); return Math.pow(r ** 9 + f ** 9, 1 / 9);   // filleted join
}
const onHull = (s, th, off = 0) => { const r = hull(s, th) + off; return P(s, r * Math.cos(th), r * Math.sin(th)); };
function surface(rootLE, rootTE, tipLE, tipTE, y0, y1, z0, z1, t0, t1, blunt = .08) {   // thin slab wing with sharp-ish leading edge
  const ring = (le, te, y, z, t) => { const c = te - le, q = (f, k) => P(le + c * f, y, z + k * t / 2); return [q(0, 0), q(.12, .62), q(.45, 1), q(1, blunt), q(1, -blunt), q(.45, -1), q(.12, -.62)]; };
  const a = ring(rootLE, rootTE, y0, z0, t0), b = ring(tipLE, tipTE, y1, z1, t1); return loft(y1 > y0 ? [a, b] : [b, a]);
}
function wedgeFin(s0, s1, te, z0, z1) {                     // 10-degree wedge section, blunt trailing edge
  const k = Math.tan(5 * Math.PI / 180), ring = (le, z) => { const h = (te - le) * k; return [P(le, 0, z), P(te, h, z), P(te, -h, z)]; };
  const a = ring(s0, z0), b = ring(s1, z1); return loft(z1 > z0 ? [b, a] : [a, b]);
}

export function buildX15() {
  const g = new THREE.Group(); g.name = 'X-15';
  const skin = new THREE.MeshStandardMaterial({ color: 0x232428, metalness: .5, roughness: .42, envMapIntensity: .9 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x08080a, metalness: .3, roughness: .85 }), steel = new THREE.MeshStandardMaterial({ color: 0x77736b, metalness: .85, roughness: .38 });
  const flat = skin.clone(); flat.flatShading = true; flat.side = THREE.DoubleSide;
  const glass = new THREE.MeshStandardMaterial({ color: 0x0c1418, metalness: .2, roughness: .08, envMapIntensity: 1.6 });
  g.add(mesh(grid(180, 130, (u, v) => { const s = 49.4 * Math.pow(v, 1.15); return onHull(s, u * Math.PI * 2); }), skin));
  const nose = mesh(new THREE.SphereGeometry(.42 * FT, 20, 14), steel); nose.position.copy(P(.12, 0, 0)); g.add(nose);
  // canopy: a low blister with two flat elongated panes in a vee
  const can = (u, v) => { const s = 6.7 + 8.9 * v, a = Math.PI * u, hgt = 1.12 * Math.sin(Math.PI * Math.pow(v, .62)) ** .8, wid = .98 * Math.sin(Math.PI * Math.pow(v, .72)) ** .55, r = prof(RAD, s); return P(s, Math.cos(a) * wid, r * .82 + Math.sin(a) ** .8 * (hgt + r * .18)); };
  g.add(mesh(grid(24, 30, can, true), skin));
  for (const k of [-1, 1]) { const w = mesh(grid(8, 8, (u, v) => { const q = can(k > 0 ? .17 + .25 * u : .83 - .25 * u, .13 + .19 * v); return q.add(new THREE.Vector3(k * .012, .014, -.006)); }, k > 0), glass); w.material.side = THREE.DoubleSide; g.add(w); }
  // wings, flaps
  const parts = {};
  for (const k of [-1, 1]) {
    g.add(mesh(surface(25.9, 36.6, 31.7, 34.4, 3.3 * k, 11.18 * k, 0, 0, .55, .16), flat));
    const flap = new THREE.Group(); flap.position.copy(P(34.7, 0, 0)); const f = mesh(surface(34.7, 37, 34.7, 35.7, 3.7 * k, 8.2 * k, 0, 0, .24, .13), flat); f.position.sub(flap.position); flap.add(f); g.add(flap); parts[k < 0 ? 'flapL' : 'flapR'] = flap;
    // all-moving tail, 15 degrees of anhedral
    const piv = new THREE.Group(), dz = -Math.tan(15 * Math.PI / 180); piv.position.copy(P(45.2, 3.4 * k, -.3)); const t = mesh(surface(40.3, 47.1, 46.5, 48.3, 3.45 * k, 9.04 * k, -.3, -.3 + dz * 5.6, .36, .12), flat); t.position.sub(piv.position); piv.add(t); g.add(piv); parts[k < 0 ? 'tailL' : 'tailR'] = piv;
  }
  // vertical tails: fixed root with speed brakes, moving outer section
  g.add(mesh(wedgeFin(38.2, 39.4, 48.4, 1.9, 3.3), flat)); g.add(mesh(wedgeFin(38.5, 39.4, 48.4, -1.9, -3.6), flat));
  const up = new THREE.Group(); up.position.copy(P(45, 0, 0)); const fu = mesh(wedgeFin(39.45, 41.1, 48.4, 3.36, 5.94), flat); fu.position.sub(up.position); up.add(fu); g.add(up); parts.fin = up;
  const lo = new THREE.Group(); lo.position.copy(P(45, 0, 0)); const fl = mesh(wedgeFin(39.45, 40.8, 48.4, -3.66, -5.85), flat); fl.position.sub(lo.position); lo.add(fl); g.add(lo); parts.ventral = lo;
  parts.brakes = [];
  for (const top of [1, -1]) for (const k of [-1, 1]) {
    const h = new THREE.Group(), z = top > 0 ? 2.75 : -2.85; h.position.copy(P(45.1, .58 * k, z)); const b = mesh(new THREE.BoxGeometry(.07 * FT, 1.05 * FT, 3.36 * FT), flat); b.position.set(.05 * k * FT, 0, 1.68 * FT); h.rotation.y = k * .087; h.add(b); h.userData.k = k; g.add(h); parts.brakes.push(h);
  }
  // tail pipe
  const pipe = mesh(new THREE.CylinderGeometry(1.64 * FT, 1.25 * FT, 1.7 * FT, 32, 1, true), steel); pipe.rotation.x = Math.PI / 2; pipe.position.copy(P(49.2, 0, 0)); pipe.material.side = THREE.DoubleSide; g.add(pipe);
  const base = mesh(new THREE.CircleGeometry(2.0 * FT, 32), dark); base.position.copy(P(49.38, 0, 0)); g.add(base);
  const glow = parts.nozzle = new THREE.Mesh(new THREE.CircleGeometry(1.2 * FT, 24), new THREE.MeshBasicMaterial({ color: 0xffe0b0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); glow.position.copy(P(49.45, 0, 0)); g.add(glow);
  // landing gear
  parts.skids = [];
  for (const k of [-1, 1]) {
    const p = new THREE.Group(); p.position.copy(P(43.2, 2.2 * k, -1.4));
    const len = Math.hypot(1.5, 4.6), strut = mesh(new THREE.CylinderGeometry(.13 * FT, .17 * FT, len * FT, 10), steel); strut.position.set(.78 * k * FT, -2.36 * FT, .6 * FT); strut.rotation.z = Math.atan2(1.5 * k, 4.6); p.add(strut);
    const skid = mesh(new THREE.BoxGeometry(.56 * FT, .2 * FT, 3.2 * FT), steel); skid.position.set(1.55 * k * FT, -4.72 * FT, .7 * FT); p.add(skid); g.add(p); parts.skids.push(p);
  }
  const ng = parts.noseGear = new THREE.Group(); ng.position.copy(P(5.2, 0, -1.0)); const ns = mesh(new THREE.CylinderGeometry(.12 * FT, .15 * FT, 3.8 * FT, 10), steel); ns.position.y = -1.9 * FT; ng.add(ns);
  for (const k of [-1, 1]) { const w = mesh(new THREE.CylinderGeometry(.72 * FT, .72 * FT, .42 * FT, 20), dark); w.rotation.z = Math.PI / 2; w.position.set(.36 * k * FT, -3.75 * FT, 0); ng.add(w); } g.add(ng);
  // markings
  const patch = (s0, s1, t0, t1, tex, mir) => { const m = new THREE.Mesh(grid(12, 6, (u, v) => onHull(lerp(s0, s1, mir ? u : 1 - u), lerp(t0, t1, v), .015), mir), decal(tex)); g.add(m); };
  const D = Math.PI / 180, usaf = label('U.S. AIR FORCE', 1024, 96);
  patch(16.6, 27.5, 34 * D, 55 * D, usaf, false); patch(16.6, 27.5, 146 * D, 125 * D, usaf, true);
  // right side reads nose to the right, so mirror the station axis there
  const st = star(); patch(28.8, 33.6, 32 * D, 62 * D, st, false); patch(28.8, 33.6, 148 * D, 118 * D, st, true);
  const x15 = label('X-15', 512, 160, { weight: 800 }); patch(5.6, 8.6, -14 * D, 14 * D, x15, false); patch(5.6, 8.6, 194 * D, 166 * D, x15, true);
  const nasa = label('NASA', 512, 128, { bg: '#f0b400', fg: '#141414', weight: 800, size: 112 }), num = label('66670', 512, 128, { size: 104 });
  for (const k of [-1, 1]) for (const [tex, s0, s1, z0, z1] of [[nasa, 41.6, 48.3, 4.75, 5.5], [num, 42.6, 47.8, 3.65, 4.45]]) {
    const hw = s => (s - lerp(39.45, 41.1, (0.5 * (z0 + z1) - 3.36) / 2.58)) * Math.tan(5 * D) + .03, a = k > 0 ? s1 : s0, b = k > 0 ? s0 : s1;
    const m = new THREE.Mesh(grid(1, 1, (u, v) => { const s = lerp(a, b, u); return P(s, k * hw(s), lerp(z0, z1, v)); }, k < 0 ? false : false), decal(tex)); m.position.sub(up.position); up.add(m);
  }
  const top = y => lerp(.275, .08, (Math.abs(y) - 3.3) / 7.88) + .03, wingMark = (s0, s1, y0, y1, tex) => { const mt = decal(tex); mt.side = THREE.FrontSide; g.add(new THREE.Mesh(grid(6, 1, (u, v) => { const y = lerp(y0, y1, u); return P(lerp(s0, s1, v), y, top(y)); }), mt)); };
  wingMark(34.0, 31.8, -9.8, -5.4, st);
  wingMark(34.0, 32.2, 5.4, 9.4, label('USAF', 512, 200, { weight: 800 }));

  g.userData = parts;
  parts.update = v => {
    const d = Math.PI / 180;
    parts.flapL.rotation.x = parts.flapR.rotation.x = v.flapPos * 30 * d;
    parts.tailL.rotation.x = -v.tail - v.diff; parts.tailR.rotation.x = -v.tail + v.diff;
    parts.fin.rotation.y = v.rud; parts.ventral.rotation.y = v.rud; parts.ventral.visible = v.ventral;
    for (const b of parts.brakes) b.rotation.y = b.userData.k * (.087 + v.brakePos * 35 * d);
    for (const s of parts.skids) { s.rotation.x = (1 - v.gearPos) * 1.42; s.visible = v.gearPos > .01; }
    ng.rotation.x = -(1 - v.gearPos) * 1.5; ng.visible = v.gearPos > .02;
    glow.material.opacity = v.thrustFrac;
  };
  return g;
}

// ---- NB-52 mothership -----------------------------------------------------
export function buildB52() {
  const g = new THREE.Group(), al = new THREE.MeshStandardMaterial({ color: 0xb9bdc0, metalness: .75, roughness: .36 }), dk = new THREE.MeshStandardMaterial({ color: 0x23262a, metalness: .3, roughness: .7 }), or = new THREE.MeshStandardMaterial({ color: 0xd8501c, roughness: .55, metalness: .1 });
  al.side = or.side = THREE.DoubleSide; const alF = al.clone(); alF.flatShading = true;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);        // metres: x right, y up, z aft of the wing root quarter-chord
  const fr = [[-21, .35, .35], [-20.2, .8, .85], [-18, 1.25, 1.5], [-15, 1.48, 1.75], [12, 1.48, 1.75], [20, 1.1, 1.4], [25.5, .55, .8], [26.6, .25, .4]];
  const rx = z => prof(fr.map(a => [a[0], a[1]]), z), ry = z => prof(fr.map(a => [a[0], a[2]]), z);
  g.add(mesh(grid(36, 80, (u, v) => { const z = -21 + 47.6 * v, a = u * 6.28319, c = Math.cos(a), s = Math.sin(a), e = .78; return V(rx(z) * Math.sign(c) * Math.abs(c) ** e, ry(z) * Math.sign(s) * Math.abs(s) ** e + (z > 12 ? (z - 12) * .035 : 0), z); }), al));
  g.add(mesh(grid(12, 4, (u, v) => { const a = lerp(.32, 2.82, u), z = -19.2 + 1.7 * v; return V(rx(z) * Math.cos(a) * 1.02, ry(z) * Math.sin(a) * 1.03, z); }), dk));
  const slab = (r, t, th0, th1, mat) => { const ring = (q, th) => { const c = q.te - q.le; return [[0, 0], [.1, .55], [.4, 1], [1, .05], [1, -.05], [.4, -.7], [.1, -.45]].map(([f, k]) => V(q.x, q.y + k * th / 2, q.le + c * f)); }; const a = ring(r, th0), b = ring(t, th1); return mesh(loft(t.x > r.x ? [a, b] : [b, a]), mat); };
  for (const k of [-1, 1]) {
    // wing droops slightly when loaded; notch for the X-15's fin is left as a gap in the inboard right trailing edge
    const root = { x: 1.2 * k, y: 1.25, le: -7.2, te: 4.0 }, mid = { x: 11 * k, y: 1.15, le: .2, te: 8.4 }, tip = { x: 28.2 * k, y: 1.5, le: 13.0, te: 16.2 };
    g.add(slab(root, mid, 1.5, .95, alF)); g.add(slab(mid, tip, .95, .35, alF));
    for (const [x, z] of [[10.4, -2.0], [18.3, 4.2]]) {
      const y = 1.1 - 1.7; const pyl = slab({ x: x * k, y: 0, le: z + .6, te: z + 6 }, { x: (x + .01) * k, y: 0, le: z + .6, te: z + 6 }, .1, .1, alF); const fin = mesh(new THREE.BoxGeometry(.2, 1.0, 3.2), alF); fin.position.set(x * k, y + .7, z + 2.6); g.add(fin);
      for (const o of [-.62, .62]) { const c = mesh(new THREE.CylinderGeometry(.56, .46, 4.6, 20), al); c.rotation.x = -Math.PI / 2; c.position.set(x * k + o, y - .25, z + .4); g.add(c); const f = mesh(new THREE.CircleGeometry(.47, 20), dk); f.rotation.y = Math.PI; f.position.set(x * k + o, y - .25, z - 1.92); g.add(f); const e = mesh(new THREE.CylinderGeometry(.2, .36, 1.0, 16), dk); e.rotation.x = Math.PI / 2; e.position.set(x * k + o, y - .25, z + 3.1); g.add(e); }
    }
    const tank = mesh(new THREE.SphereGeometry(.55, 18, 12), al); tank.scale.set(1, 1, 6); tank.position.set(24.5 * k, .55, 11.2); g.add(tank);
    g.add(slab({ x: .5 * k, y: .9, le: 19.6, te: 25.2 }, { x: 7.9 * k, y: .9, le: 24.2, te: 26.6 }, .6, .25, or));
  }
  const finRing = (y, le, te, t) => [V(0, y, le), V(t, y, le + (te - le) * .35), V(t * .2, y, te), V(-t * .2, y, te), V(-t, y, le + (te - le) * .35)];
  g.add(mesh(loft([finRing(12.6, 21.4, 24.8, .12), finRing(1.6, 15.4, 24.9, .42)]), or));
  // launch pylon under the right wing between fuselage and inboard engines
  const pyl = mesh(new THREE.BoxGeometry(.5, .9, 8.4), alF); pyl.position.set(B52_PYLON.x, .35, .4); g.add(pyl);
  const st = star(), D = decal(st), wl = new THREE.Mesh(new THREE.PlaneGeometry(5, 2.5), D); wl.rotation.x = -Math.PI / 2; wl.rotation.z = .3; wl.position.set(-19, 1.62, 9.6); g.add(wl);
  for (const k of [-1, 1]) { const t = new THREE.Mesh(new THREE.PlaneGeometry(11, 1.1), decal(label('U.S. AIR FORCE', 1024, 110, { fg: '#20242a' }))); t.rotation.y = k * Math.PI / 2; t.position.set(1.5 * k, .55, -11.6); g.add(t); }
  return g;
}
export const B52_PYLON = { x: 5.6, y: -1.35, z: .5 };        // X-15 centre of gravity relative to the B-52 origin (three.js axes)

// ---- Effects ---------------------------------------------------------------
export function buildPlume() {
  const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uT: { value: 0 }, uPow: { value: 0 }, uExp: { value: 0 } },
    vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      uniform float uExp, uPow; varying float vZ; varying vec3 vN, vV; varying float vR;
      void main() { float z = uv.y; vZ = z; float w = mix(0.42 + 0.35 * sin(min(z * 3.4, 3.14)) , 0.45 + 5.5 * pow(z, 0.62), uExp) * (1.0 - 0.55 * z * (1.0 - uExp)); float len = mix(13.0, 46.0, uExp) * (0.35 + 0.65 * uPow);
        vec3 p = vec3(position.x * w, position.y * w, z * len); vec4 mv = modelViewMatrix * vec4(p, 1.0); vN = normalize(normalMatrix * vec3(position.xy, 0.0)); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `#include <logdepthbuf_pars_fragment>
      uniform float uT, uPow, uExp; varying float vZ; varying vec3 vN, vV;
      void main() {
        #include <logdepthbuf_fragment>
        float f = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
        float dia = 0.5 + 0.5 * cos(vZ * 46.0 - 1.0); dia = mix(pow(dia, 5.0) * exp(-vZ * 4.0) * 1.6, 0.0, uExp);
        float fl = 0.93 + 0.07 * sin(uT * 91.0 + vZ * 40.0) * sin(uT * 57.0);
        vec3 c = mix(vec3(1.0, 0.80, 0.50), vec3(1.0, 0.36, 0.10), smoothstep(0.0, 0.55, vZ)); c = mix(c, vec3(0.75, 0.72, 0.85), uExp * 0.6);
        float a = f * (pow(1.0 - vZ, mix(1.5, 3.2, uExp)) * mix(1.35, 0.42, uExp) + dia) * fl * uPow;
        gl_FragColor = vec4(c * a * 0.52, a);
        #include <colorspace_fragment>
      }` });
  const m = new THREE.Mesh(grid(40, 48, (u, v) => new THREE.Vector3(Math.cos(u * 6.28319), Math.sin(u * 6.28319), v)), mat); m.frustumCulled = false; m.renderOrder = 20; m.position.copy(P(49.4, 0, 0));
  const g = new THREE.Group(); g.add(m); const core = m.clone(); core.scale.set(.5, .5, .6); g.add(core);
  g.userData.update = (t, pow, p) => { g.visible = pow > .02; mat.uniforms.uT.value = t; mat.uniforms.uPow.value = pow; mat.uniforms.uExp.value = clamp(1 - Math.log10(Math.max(p, .01) + 1) / 4.35, 0, 1) ** .9; };
  return g;
}
const puffTex = () => canvasTex(64, 64, g => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.4, 'rgba(255,255,255,.45)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });

// Hydrogen-peroxide thrusters: thin steam that is bright at the nozzle, spreads fast and fades to nothing
const JET_VERT = `#include <common>
  #include <logdepthbuf_pars_vertex>
  uniform float uSpread; varying float vD; varying vec3 vN, vV;
  void main() { float d = uv.y; vD = d; float r = 0.035 + uSpread * pow(d, 0.8); vec3 p = vec3(position.x * r, -d * 3.4, position.z * r);
    vec4 mv = modelViewMatrix * vec4(p, 1.0); vN = normalize(normalMatrix * vec3(position.x, 0.0, position.z)); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv;
    #include <logdepthbuf_vertex>
  }`, JET_FRAG = `#include <logdepthbuf_pars_fragment>
  uniform float uA; varying float vD; varying vec3 vN, vV;
  void main() {
    #include <logdepthbuf_fragment>
    float soft = pow(abs(dot(normalize(vN), normalize(vV))), 2.5);          // no visible edge: thickest through the middle
    float a = soft * exp(-vD * 5.0) * (1.0 - vD) * uA;
    gl_FragColor = vec4(vec3(0.86, 0.92, 1.0) * a, a);
    #include <colorspace_fragment>
  }`;
export function buildRCS() {
  const g = new THREE.Group(), jets = [], geo = grid(20, 16, (u, v) => new THREE.Vector3(Math.cos(u * 6.28319), -v, Math.sin(u * 6.28319)));
  const add = (axis, sign, pos, dir) => {
    const jet = new THREE.Group(), mats = [[.62, .55], [.2, .8]].map(([spread, gain]) => {      // wide haze around a narrow core
      const mat = new THREE.ShaderMaterial({ vertexShader: JET_VERT, fragmentShader: JET_FRAG, uniforms: { uA: { value: 0 }, uSpread: { value: spread } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      mat.userData.gain = gain; const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.renderOrder = 20; jet.add(m); return mat;
    });
    jet.position.copy(pos); jet.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.normalize()); g.add(jet); jets.push({ axis, sign, jet, mats });
  };
  const v = (x, y, z) => new THREE.Vector3(x, y, z);
  add(1, 1, P(4.6, .5, -1.1), v(.15, -1, 0)); add(1, 1, P(4.6, -.5, -1.1), v(-.15, -1, 0)); add(1, -1, P(4.6, .5, 1.1), v(.15, 1, 0)); add(1, -1, P(4.6, -.5, 1.1), v(-.15, 1, 0));
  add(2, 1, P(5.2, -1.3, 0), v(-1, 0, 0)); add(2, -1, P(5.2, 1.3, 0), v(1, 0, 0));
  add(0, 1, P(33, -10.6, -.1), v(0, -1, 0)); add(0, 1, P(33, 10.6, .1), v(0, 1, 0)); add(0, -1, P(33, 10.6, -.1), v(0, -1, 0)); add(0, -1, P(33, -10.6, .1), v(0, 1, 0));
  g.userData.update = f => { for (const j of jets) { const a = clamp(f[j.axis] * j.sign, 0, 1); j.jet.visible = a > .02; if (!j.jet.visible) continue; j.jet.scale.setScalar(.55 + a * .45); for (const m of j.mats) m.uniforms.uA.value = m.userData.gain * Math.sqrt(a) * (.85 + .15 * Math.random()); } };
  return g;
}

// Camera-facing particles kept in map coordinates (double precision) and re-projected every frame
export class Particles {
  constructor(scene, max) {
    this.max = max; this.list = []; this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 4); this.size = new Float32Array(max);
    const g = this.geo = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 4)); g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    this.mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uTex: { value: puffTex() }, uH: { value: 800 } },
      vertexShader: `#include <common>
        #include <logdepthbuf_pars_vertex>
        attribute vec4 aCol; attribute float aSize; uniform float uH; varying vec4 vC; void main() { vC = aCol; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = min(aSize * uH * projectionMatrix[1][1] * 0.5 / max(-mv.z, 0.1), 900.0);
        #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `#include <logdepthbuf_pars_fragment>
        uniform sampler2D uTex; varying vec4 vC; void main() {
        #include <logdepthbuf_fragment>
        gl_FragColor = vec4(vC.rgb, vC.a * texture2D(uTex, gl_PointCoord).a);
        #include <colorspace_fragment>
        }` });
    this.pts = new THREE.Points(g, this.mat); this.pts.frustumCulled = false; this.pts.renderOrder = 10; scene.add(this.pts);
  }
  clear() { this.list.length = 0; }
  add(p) { if (this.list.length >= this.max) this.list.shift(); this.list.push({ age: 0, ...p }); }
  update(dt, world, height) {
    const o = new THREE.Vector3(); let n = 0; this.mat.uniforms.uH.value = height;
    this.list = this.list.filter(p => (p.age += dt) < p.life);
    for (const p of this.list) {
      p.N += (p.vN || 0) * dt; p.E += (p.vE || 0) * dt; p.h += (p.vh || 0) * dt; world.place(o, p.N, p.E, p.h);
      const k = p.age / p.life, a = p.a * Math.min(1, p.age * 8) * (1 - k) ** 1.5; this.pos.set([o.x, o.y, o.z], n * 3); this.col.set([...p.c, a], n * 4); this.size[n] = p.s0 + (p.s1 - p.s0) * Math.sqrt(k); n++;
    }
    this.geo.setDrawRange(0, n); for (const a of ['position', 'aCol', 'aSize']) this.geo.attributes[a].needsUpdate = true;
  }
}

// Inside of the canopy for the pilot's view: a shell with two window openings, cut in the shader
export function buildCockpit() {
  const m = new THREE.Mesh(new THREE.SphereGeometry(.62, 64, 48), new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: { uLight: { value: 1 } },
    vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `#include <logdepthbuf_pars_fragment>
      uniform float uLight; varying vec3 vP;
      float box(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
      void main() {
        #include <logdepthbuf_fragment>
        vec3 d = normalize(vP); float az = degrees(atan(d.x, -d.z)), el = degrees(asin(d.y)), s = abs(az);
        float x = s - 34.0; float y = el + 3.0 + x * 0.10; float w = box(vec2(x, y), vec2(31.5, 19.0 - x * 0.10), 8.0);
        if (w < 0.0) discard;
        float rim = smoothstep(2.6, 0.4, w), bolt = 0.0; 
        vec3 c = mix(vec3(0.030, 0.032, 0.033), vec3(0.115, 0.118, 0.115), rim) * (0.75 + 0.25 * smoothstep(-30.0, 40.0, el));
        c += vec3(0.05) * smoothstep(0.55, 0.0, abs(w - 3.3)) ; c *= mix(1.0, 0.55, smoothstep(8.0, 30.0, w));
        gl_FragColor = vec4(c * uLight, 1.0);
        #include <colorspace_fragment>
      }` })); m.frustumCulled = false; m.renderOrder = 30; return m;
}
export const EYE = P(9.4, 0, 2.55);
