// Real-world geography of the High Range, simplified: approximate positions of ranges, basins, playas and water
// baked into two height maps shared by the renderer and the collision model. No DOM: also used by the tests.
import { clamp, smooth, DEG } from './physics/constants.js';
import { toNE, FIELD, ORIGIN } from './missions.js';

const xy = (lat, lon) => { const [n, e] = toNE(lat, lon); return [n / 1000, e / 1000]; };   // km

const COAST = [[56, -125], [48, -124.6], [44, -124.1], [42, -124.3], [40.4, -124.4], [39, -123.7], [38, -123.0], [37.5, -122.5], [36.6, -121.9], [35.6, -121.15], [34.9, -120.65], [34.46, -120.47],
  [34.38, -119.6], [34.1, -119.1], [34.0, -118.5], [33.72, -118.3], [33.6, -117.9], [33.0, -117.3], [32.5, -117.12], [31, -116.4], [28, -114.2], [20, -109]];
const BASE = [[35, -117.8, 700], [34.9, -116.8, 600], [35.3, -116, 500], [36.2, -116.85, 100], [36.6, -118.05, 1120], [37.4, -118.4, 1250], [38, -117, 1550], [39.3, -117.5, 1750], [38.45, -115.75, 1440],
  [37.3, -114.95, 1400], [40, -117, 1400], [40, -119, 1200], [36.2, -115.2, 650], [35.5, -114.7, 400], [34, -114.5, 120], [33.3, -115.8, -40], [33.5, -113, 350], [36, -113, 1300], [37.5, -112.5, 1900],
  [39, -113, 1450], [40.7, -112.5, 1290], [34, -111.5, 1200], [35.3, -111.7, 2100], [35.3, -119.1, 110], [35.9, -119.4, 80], [36.7, -120.1, 70], [37.7, -121, 20], [39, -121.8, 20], [40.2, -122.2, 80], [34, -118.1, 80],
  [33.8, -117.3, 420], [36.3, -121.2, 60], [35.3, -120.2, 500], [39.5, -119.8, 1350], [41.5, -120.8, 1350], [43, -115, 900], [43.5, -119.5, 1300], [43, -122.5, 900], [38, -110.5, 1500],
  [32.5, -112, 300], [30, -112, 200], [41, -111, 2000], [34.55, -117.4, 850], [35.6, -117.6, 700], [34.7, -118.2, 720]];
// [half-width west km, half-width east km, [lat, lon, crest m]...]
const RANGES = [
  [75, 17, [35.2, -118.55, 1900], [35.8, -118.3, 2700], [36.58, -118.3, 4300], [37.1, -118.62, 4200], [37.75, -119.2, 3900], [38.5, -119.8, 3300], [39.3, -120.35, 2700], [40.0, -121.0, 2200], [40.5, -121.5, 2900], [41.4, -122.2, 3000]],
  [15, 13, [34.85, -118.95, 2100], [35.05, -118.55, 2200], [35.4, -118.2, 2000]],
  [13, 13, [36.4, -117.8, 2900], [37, -118.1, 3300], [37.6, -118.25, 4200]],
  [11, 11, [35.75, -117.03, 1800], [36.15, -117.1, 3200], [36.75, -117.35, 2300]],
  [9, 9, [35.85, -116.5, 1500], [36.4, -116.75, 1900], [37, -117.1, 2300]],
  [9, 9, [35.7, -117.47, 1700], [36.25, -117.62, 2500]],
  [14, 14, [35.9, -115.5, 2300], [36.3, -115.7, 3500], [36.6, -115.9, 2200]],
  [10, 10, [36.5, -115.2, 2300], [36.95, -115.2, 2900]],
  [16, 16, [34.55, -118.6, 1500], [34.35, -118.05, 2300], [34.3, -117.62, 3000]],
  [16, 16, [34.25, -117.3, 1800], [34.1, -116.85, 3400], [34.05, -116.4, 1500]],
  [13, 13, [33.85, -116.7, 3200], [33.2, -116.5, 1900], [32.6, -116.3, 1400]],
  [22, 20, [34.8, -119.0, 2600], [34.7, -119.7, 2000], [34.55, -120.2, 1100]],
  [26, 22, [34.95, -119.9, 1300], [35.8, -120.9, 1100], [36.5, -121.3, 1500], [37.3, -121.7, 1200], [38.2, -122.4, 900], [39.5, -123, 1900], [41, -123.3, 2300], [43, -123.6, 900]],
  [5, 5, [35.32, -117.68, 1350], [35.42, -117.5, 1250]], [4, 4, [35.38, -118.0, 1400], [35.47, -117.78, 1450]],
  [2.6, 2.6, [34.95, -117.70, 960], [34.90, -117.66, 980]], [2.2, 2.2, [34.98, -118.17, 1080], [34.96, -118.05, 850]],
  [4, 4, [34.72, -117.52, 1230], [34.78, -117.35, 1200]], [3, 3, [35.08, -117.6, 950], [35.12, -117.48, 1020]],
  [16, 16, [38.6, -117.35, 3100], [39.3, -117.1, 3300]], [12, 12, [38.6, -116.85, 3300], [39.4, -116.7, 2800]], [10, 10, [38.0, -115.6, 2900], [38.9, -115.45, 3200]],
  [12, 12, [38.7, -114.2, 3300], [39.2, -114.3, 3600]], [30, 30, [37.6, -112.8, 3100], [39.5, -111.4, 3100], [41, -111.6, 3000]],
];
// [lat, lon, half-length NS km, half-width EW km, elevation m, rotation deg, salt 0..1]
export const PLAYAS = [
  [34.935, -117.825, 8.6, 4.4, FIELD, -4, .25], [34.872, -117.848, 6.2, 4.6, FIELD, 0, .25], [34.99, -117.862, 4.6, 3.3, FIELD, 0, .25],
  [34.83, -118.07, 4.4, 5.4, 693, 0, .4], [34.835, -117.965, 1.2, 2.6, 693, 0, .2], [35.28, -117.47, 4.4, 2.4, 775, 0, .3], [35.03, -117.28, 3.2, 5, 615, 0, .4], [34.64, -117.6, 1.9, 4.8, 865, 0, .3],
  [35.33, -117.88, 2, 6, 582, -25, .5], [35.73, -117.62, 5, 3, 660, 0, .5], [35.72, -117.35, 8, 4.4, 493, 0, .9], [36.43, -117.95, 13, 7, 1085, 0, .8], [35.35, -116.1, 8, 2.4, 276, 0, .5],
  [36.0, -117.23, 9, 2.4, 317, 0, .5], [36.2, -116.83, 26, 4.8, -80, -12, 1], [37.87, -117.07, 4.6, 4, 1585, 0, .3], [39.32, -117.48, 8, 3.6, 1750, 12, .4], [37.33, -114.95, 4, 2, 1385, 0, .3], [35.99, -115.88, 3, 1.6, 800, 0, .3],
  [38.45, -115.75, 13, 4.6, 1437, 12, .4], [35.57, -115.39, 9, 2.2, 795, 10, .3], [40.75, -113.85, 36, 15, 1285, 0, 1], [39.9, -118.4, 20, 16, 1180, 0, .8], [40.85, -119.1, 24, 9, 1190, 25, .6], [37.25, -115.8, 3, 2.5, 1360, 0, .3],
  [38.05, -117.95, 8, 5, 1390, 0, .6], [39.75, -118.0, 12, 5, 1100, 20, .6], [36.9, -115.95, 5, 3, 940, 0, .3],
];
const WATERS = [[38.01, -119.01, 8, 10, 1945, 0], [39.1, -120.04, 17, 9, 1897, 0], [40.05, -119.57, 19, 6, 1155, 15], [38.7, -118.72, 12, 4.5, 1200, 0], [36.12, -114.55, 8, 20, 370, 20], [36.4, -114.35, 14, 3, 370, 0],
  [33.3, -115.85, 25, 10, -70, -40], [41.1, -112.5, 58, 22, 1280, -15], [35.66, -118.43, 4, 3, 790, 0], [31.0, -114.2, 80, 45, 0, -30], [29, -112.8, 160, 60, 0, -38], [34.55, -118.12, .5, 1.6, 850, 20]];

// Periodic value noise
const NN = 256, rnd = new Float32Array(NN * NN);
{ let s = 1234567; for (let i = 0; i < rnd.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; rnd[i] = s / 4294967296; } }
export function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = (yi & 255) * NN, b = ((yi + 1) & 255) * NN, c = xi & 255, d = (xi + 1) & 255;
  return (rnd[a + c] * (1 - u) + rnd[a + d] * u) * (1 - v) + (rnd[b + c] * (1 - u) + rnd[b + d] * u) * v;
}
const fbm = (x, y, o) => { let s = 0, a = .5; for (let i = 0; i < o; i++) { s += a * noise(x, y); x = x * 2.03 + 17.3; y = y * 2.03 + 9.1; a *= .5; } return s; };
const ridged = (x, y, o) => { let s = 0, a = .55; for (let i = 0; i < o; i++) { s += a * (1 - Math.abs(2 * noise(x, y) - 1)); x = x * 2.1 + 31.7; y = y * 2.1 + 5.3; a *= .5; } return s; };

const coast = COAST.map(p => xy(...p)), base = BASE.map(([a, b, h]) => [...xy(a, b), h]);
const ranges = RANGES.map(([w, e, ...p]) => {
  const pts = p.map(([a, b, h]) => [...xy(a, b), h]), m = Math.max(w, e) * 1.9 + 16;
  return { w, e, pts, box: [Math.min(...pts.map(q => q[0])) - m, Math.max(...pts.map(q => q[0])) + m, Math.min(...pts.map(q => q[1])) - m, Math.max(...pts.map(q => q[1])) + m] };
});
const blob = a => a.map(([la, lo, l, w, h, r = 0, salt = 0]) => { const [n, e] = xy(la, lo); return { n, e, l, w, h, c: Math.cos(r * DEG), s: Math.sin(r * DEG), salt, m: Math.max(l, w) * 1.9 }; });
export const playas = blob(PLAYAS), waters = blob(WATERS);
export const ell = (b, n, e) => { const dn = n - b.n, de = e - b.e; if (Math.abs(dn) > b.m || Math.abs(de) > b.m) return 9; const x = dn * b.c + de * b.s, y = -dn * b.s + de * b.c; return Math.hypot(x / b.l, y / b.w) * (.88 + .24 * noise(n / 1.7 + 91, e / 1.7 + 13)); };

function coastDist(n, e) {                        // km inland of the shoreline (negative = ocean)
  let best = 1e9, sign = 1;
  for (let i = 1; i < coast.length; i++) {
    const a = coast[i - 1], b = coast[i], dn = b[0] - a[0], de = b[1] - a[1], t = clamp(((n - a[0]) * dn + (e - a[1]) * de) / (dn * dn + de * de), 0, 1);
    const d = Math.hypot(n - a[0] - t * dn, e - a[1] - t * de);
    if (d < best) best = d;
    if (n <= a[0] && n > b[0]) sign = e > a[1] + (n - a[0]) / dn * de ? 1 : -1;
  }
  return best * sign;
}
function baseHeight(n, e) { let s = 0, w = 0; for (const [bn, be, h] of base) { const d2 = (n - bn) ** 2 + (e - be) ** 2 + 60, k = 1 / (d2 * d2); s += h * k; w += k; } return s / w; }

// Everything about one spot. n, e in km. Returns [height m, playa(+)/water(-) edge field, forest, farmland, salt]
export function sample(n, e, out, baseH) {
  let h = baseH ?? baseHeight(n, e);
  const cd = coastDist(n, e) + (fbm(n / 14, e / 14, 3) - .45) * 9;
  let rise = 0, sierra = 0;
  const wob = (fbm(n / 22 + 7, e / 22, 3) - .45) * 14;
  for (const r of ranges) {
    if (n < r.box[0] || n > r.box[1] || e < r.box[2] || e > r.box[3]) continue;
    let best = 1e9, bh = 0, side = 1;
    for (let i = 1; i < r.pts.length; i++) {
      const a = r.pts[i - 1], b = r.pts[i], dn = b[0] - a[0], de = b[1] - a[1], t = clamp(((n - a[0]) * dn + (e - a[1]) * de) / (dn * dn + de * de), 0, 1);
      const pn = n - a[0] - t * dn, pe = e - a[1] - t * de, d = Math.hypot(pn, pe);
      if (d < best) { best = d; bh = a[2] + t * (b[2] - a[2]); side = pe; }
    }
    const wd = r.w + (r.e - r.w) * smooth(-14, 14, side), x = Math.max(0, best + wob * Math.min(1, wd / 30)) / wd;
    if (x < 1.9) { const f = Math.exp(-2.1 * x * x), k = (bh - h) * f * (.62 + .62 * ridged(n / 9, e / 9, 4)); if (k > rise) rise = k; if (r.w === 75) sierra = f; }
  }
  // Basin-and-range country: parallel north-south ridges across Nevada and western Utah
  const nev = smooth(-90, 40, n - 130 + (e - 60) * .1) * smooth(-130, -40, e + 30 + n * .12) * smooth(560, 420, e) * (1 - sierra);
  if (nev > 0) {
    const u = (e * .97 - n * .2) / 27 + (fbm(n / 60, e / 60, 2) - .4) * 1.6, rid = Math.pow(.5 + .5 * Math.cos(6.2832 * u), 3) * smooth(.28, .6, noise(n / 34 + 3, e / 27));
    rise = Math.max(rise, nev * rid * 1100 * (.55 + .7 * ridged(n / 8, e / 8, 4)));
  }
  // scattered desert hills
  const hills = smooth(.60, .86, noise(n / 11 + 40, e / 9)) * smooth(-10, 40, cd);
  rise = Math.max(rise, hills * 420 * (.4 + ridged(n / 4, e / 4, 4)) * (1 - nev * .5));
  h += rise + (fbm(n / 6, e / 6, 4) - .45) * (30 + rise * .16);

  let edge = 0, salt = 0;
  for (const p of playas) { const k = ell(p, n, e); if (k > 1.9) continue; h = p.h + (h - p.h) * smooth(1.0, 1.85, k); const g = clamp(.5 + (1 - k) * p.w * .8, 0, 1); if (g > edge) { edge = g; salt = p.salt; } }
  for (const p of waters) { const k = ell(p, n, e); if (k > 1.6) continue; h = p.h + (h - p.h) * smooth(1.0, 1.6, k); const g = clamp(.5 + (1 - k) * Math.min(p.w, p.l) * .5, 0, 1); if (g > -edge) edge = -g; }
  const isle = Math.max(...[[33.98, -119.75, 9, 19], [33.4, -118.42, 6, 14], [33.0, -118.5, 14, 5], [33.25, -119.5, 4, 7]].map(([a, b, l, w]) => { const [cn, ce] = xy(a, b); return 1 - Math.hypot((n - cn) / l, (e - ce) / w); }));
  if (cd < 8 && isle < 0) { h = h * smooth(0, 8, cd); if (cd < 1.5) edge = -clamp(.5 - cd * .33, 0, 1); }
  const valley = smooth(330, 230, h) * smooth(2, 25, cd) * smooth(-190, -100, -e - 60) * (e < -60 ? 1 : 0) * smooth(-10, 25, n - 5 - (e + 60) * .1);
  const imperial = Math.hypot((n + 235) / 45, (e - 215) / 28) < 1 ? .9 : 0;
  const forest = smooth(1300 + 700 * smooth(150, 320, e), 2100 + 500 * smooth(150, 320, e), h) * smooth(3500, 3000, h) * clamp(.25 + sierra * 1.1 + smooth(-60, -120, e) * .6 + smooth(320, 460, e) * .4, 0, 1) + smooth(60, 10, cd) * smooth(200, 900, h) * .6;
  out[0] = h; out[1] = edge; out[2] = clamp(forest * (.4 + 1.1 * noise(n / 5, e / 5)), 0, 1); out[3] = clamp(valley + imperial, 0, 1); out[4] = salt;
  return out;
}

export const MAP_A = { size: 1024, cell: 2, n0: 250, e0: 0 };        // whole range, 2 km posts
export const MAP_B = { size: 1024, cell: .16, n0: -2, e0: 0 };       // Edwards area, 160 m posts
const span = m => m.size * m.cell;

export function* bake() {
  const maps = [];
  for (const m of [MAP_A, MAP_B]) {
    const data = new Float32Array(m.size * m.size * 4), o = [0, 0, 0, 0, 0], half = span(m) / 2;
    const cg = 33, bh = new Float32Array(cg * cg);
    const coarse = m === MAP_A ? 129 : cg, cb = m === MAP_A ? new Float32Array(coarse * coarse) : bh;
    for (let j = 0; j < coarse; j++) for (let i = 0; i < coarse; i++) cb[j * coarse + i] = baseHeight(m.n0 - half + j / (coarse - 1) * span(m), m.e0 - half + i / (coarse - 1) * span(m));
    for (let j = 0; j < m.size; j++) {
      const n = m.n0 - half + (j + .5) * m.cell, fj = (j + .5) / m.size * (coarse - 1), j0 = Math.floor(fj), tj = fj - j0;
      for (let i = 0; i < m.size; i++) {
        const e = m.e0 - half + (i + .5) * m.cell, fi = (i + .5) / m.size * (coarse - 1), i0 = Math.floor(fi), ti = fi - i0, a = j0 * coarse + i0;
        const b = (cb[a] * (1 - ti) + cb[a + 1] * ti) * (1 - tj) + (cb[a + coarse] * (1 - ti) + cb[a + coarse + 1] * ti) * tj;
        sample(n, e, o, b);
        const k = (j * m.size + i) * 4;
        data[k] = o[0]; data[k + 1] = o[1]; data[k + 2] = o[2]; data[k + 3] = o[3] > .02 ? o[3] : -o[4] * (o[1] > 0 ? 1 : 0);
      }
      if (j % 32 === 31) yield (maps.length + j / m.size) / 2;
    }
    maps.push(data);
  }
  return maps;
}
export function bakeSync() { const g = bake(); let r; while (!(r = g.next()).done); return r.value; }

function bil(m, d, n, e) {
  const x = clamp((e - m.e0 + span(m) / 2) / m.cell - .5, 0, m.size - 1.001), y = clamp((n - m.n0 + span(m) / 2) / m.cell - .5, 0, m.size - 1.001);
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, k = (j * m.size + i) * 4, w = m.size * 4;
  return (d[k] * (1 - fx) + d[k + 4] * fx) * (1 - fy) + (d[k + w] * (1 - fx) + d[k + w + 4] * fx) * fy;
}
// Collision surface: metres north/east of the origin -> height and whether it is dry lake
export function terrainFrom([A, B]) {
  const half = span(MAP_B) / 2;
  return (N, E) => {
    const n = N / 1000, e = E / 1000, edge = Math.max(Math.abs(n - MAP_B.n0), Math.abs(e - MAP_B.e0)) / half;
    let h; const w = smooth(.86, .97, edge);
    if (w < 1) h = bil(MAP_B, B, n, e); if (w > 0) h = w < 1 ? h * (1 - w) + bil(MAP_A, A, n, e) * w : bil(MAP_A, A, n, e);
    let lake = false; for (const p of playas) if (ell(p, n, e) < 1.02) { lake = true; break; }
    return { h, lake };
  };
}
