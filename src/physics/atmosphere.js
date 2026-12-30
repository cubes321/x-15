// US Standard Atmosphere 1976: exact layers to 86 km, log-interpolated table above.
import { G0, RE, GAMMA, RGAS, RHO0, P0 } from './constants.js';

const LAYERS = [[0, 288.15, -0.0065], [11000, 216.65, 0], [20000, 216.65, 0.001], [32000, 228.65, 0.0028],
  [47000, 270.65, 0], [51000, 270.65, -0.0028], [71000, 214.65, -0.002]];
const PB = [P0];
for (let i = 1; i < LAYERS.length; i++) PB[i] = layerP(i - 1, LAYERS[i][0]);
function layerP(i, H) {
  const [Hb, Tb, L] = LAYERS[i], k = G0 / RGAS;
  return L === 0 ? PB[i] * Math.exp(-k * (H - Hb) / Tb) : PB[i] * Math.pow(Tb / (Tb + L * (H - Hb)), k / L);
}
// geometric altitude (m), density, temperature
const UP = [[86000, 6.958e-6, 186.87], [90000, 3.416e-6, 186.87], [100000, 5.604e-7, 195.08], [110000, 9.708e-8, 240],
  [120000, 2.222e-8, 360], [150000, 2.076e-9, 634], [200000, 2.541e-10, 855], [400000, 2.803e-12, 996]];

export function atmosphere(h) {
  let T, p, rho;
  if (h < 86000) {
    const H = RE * h / (RE + h);
    let i = 0;
    while (i < LAYERS.length - 1 && H >= LAYERS[i + 1][0]) i++;
    T = LAYERS[i][1] + LAYERS[i][2] * (H - LAYERS[i][0]);
    p = layerP(i, H); rho = p / (RGAS * T);
  } else {
    let i = 1;
    while (i < UP.length - 1 && h > UP[i][0]) i++;
    const a = UP[i - 1], b = UP[i], f = Math.min(1.5, (h - a[0]) / (b[0] - a[0]));
    rho = a[1] * Math.pow(b[1] / a[1], f); T = a[2] + (b[2] - a[2]) * f; p = rho * RGAS * T;
  }
  return { T, p, rho, a: Math.sqrt(GAMMA * RGAS * T) };
}

// Altitude at which density equals rho (bisection; used by glide guidance)
export function altitudeForDensity(rho) {
  let lo = 0, hi = 150000;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; atmosphere(m).rho > rho ? lo = m : hi = m; }
  return (lo + hi) / 2;
}

// Indicated airspeed (m/s) as a perfect pitot-static instrument would show it.
const impact = M => M < 1 ? Math.pow(1 + 0.2 * M * M, 3.5) - 1
  : 166.9216 * Math.pow(M, 7) / Math.pow(7 * M * M - 1, 2.5) - 1;
export function indicated(M, p) {
  const r = impact(M) * p / P0, a0 = Math.sqrt(GAMMA * P0 / RHO0);
  if (r < 0.89293) return a0 * Math.sqrt(5 * (Math.pow(r + 1, 2 / 7) - 1));
  let lo = 1, hi = 12;
  for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; impact(m) < r ? lo = m : hi = m; }
  return a0 * lo;
}
