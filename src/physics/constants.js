// All internal quantities are SI. Source data is quoted in its original units.
export const FT = 0.3048, LBF = 4.4482216153, LBM = 0.45359237, KT = 0.514444;
export const PSF = 47.880259, SLUGFT2 = 1.3558179619, DEG = Math.PI / 180;
export const G0 = 9.80665, RE = 6371000, RHO0 = 1.225, P0 = 101325, GAMMA = 1.4, RGAS = 287.053;

// ---- Sourced -------------------------------------------------------------
// [A] NASA TN D-3343 (Saltzman & Garringer 1966), Table I and figs 8-11, 19
// [B] NASA TN D-1057 (Matranga 1961), Table I and figs 4-6
// [C] AIAA-93-0309 (Dana 1993)
export const GEOM = {
  S: 200 * FT * FT,          // [A] wing area
  b: 22.36 * FT,             // [A] span
  c: 10.27 * FT,             // [A] mean aerodynamic chord
  length: 49.5 * FT,         // [A]
  tailUp: 15 * DEG,          // [A] horizontal tail travel, trailing edge down (nose-down)
  tailDown: 35 * DEG,        // [A] nose-up travel
  tailDiff: 15 * DEG,        // [A] pilot roll authority
  fin: 7.5 * DEG,            // [A] movable vertical tail
};
export const MASS = {
  dry: 15000 * LBM,          // [C] weight "when empty" of propellant
  propellant: 18000 * LBM,   // [C] 18,000 lb burned in 85 s
};
export const ENGINE = {
  thrustVac: 57900 * LBF,    // [A] ~58,000 lb over most of the powered trajectory
  exitArea: 3.7 * FT * FT,   // effective: fits 50,000 lb at sea level, 57,000 lb at 45,000 ft
  burnTime: 85,              // [A][C]
  minThrottle: 0.5,          // 50-100 percent
};

// ---- Estimated (no legible primary source; chosen for plausible response) --
export const EST = {
  Ix: 3650 * SLUGFT2, Iy: 80000 * SLUGFT2, Iz: 82000 * SLUGFT2,   // burnout, ~0.26 L radius of gyration
  fullIx: 1.5, fullIy: 1.3,                                       // full-propellant multipliers
  rcsPitch: 226 * LBF * 22 * FT, rcsYaw: 226 * LBF * 22 * FT, rcsRoll: 80 * LBF * 8 * FT,
  rcsMass: 250 * LBM, rcsIsp: 140,
  tailRate: 25 * DEG,
  skidX: -16 * FT, skidY: 4 * FT, noseX: 23 * FT, gearZ: 6.2 * FT,
  skidMu: 0.32, noseMu: 0.04, bellyMu: 0.45,
  gLimit: 9.5,               // ultimate load factor used for structural failure
  qLimit: 2900 * PSF,        // dynamic pressure used for structural failure
};

export function lerpTable(tab, x) {
  const n = tab.length;
  if (x <= tab[0][0]) return tab[0][1];
  if (x >= tab[n - 1][0]) return tab[n - 1][1];
  let i = 1;
  while (tab[i][0] < x) i++;
  const [x0, y0] = tab[i - 1], [x1, y1] = tab[i];
  return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
}
export const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const wrapPi = a => { a = (a + Math.PI) % (2 * Math.PI); return (a < 0 ? a + 2 * Math.PI : a) - Math.PI; };
