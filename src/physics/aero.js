import { DEG, GEOM, lerpTable, smooth } from './constants.js';

// Trimmed lift-curve slope, per degree. TN D-3343 fig 8 (M > 1), TN D-1057 fig 4 (approach speeds).
const CLA = [[0.3, .056], [0.6, .058], [0.8, .064], [0.95, .075], [1.05, .076], [1.2, .067], [1.4, .059], [1.8, .048], [2.1, .0435],
  [2.5, .038], [3, .032], [3.5, .029], [4, .027], [4.5, .025], [5, .024], [6, .0225], [7, .0215]];
// Zero-lift drag, power off. TN D-3343 fig 9.
const CD0 = [[0.6, .066], [0.8, .067], [0.92, .072], [1.0, .105], [1.1, .125], [1.4, .102], [1.8, .084], [2.2, .073], [2.6, .067],
  [3, .060], [3.4, .053], [3.8, .048], [4.2, .044], [4.6, .041], [5, .038], [5.4, .036], [6, .033], [7, .031]];
// Trimmed drag-due-to-lift factor. TN D-3343 fig 10 (basic configuration above M 2).
const K = [[0.5, .205], [0.8, .23], [1, .24], [1.2, .28], [1.5, .38], [2, .55], [2.5, .68], [3, .80], [3.5, .89], [4, .96], [5, 1.07], [6, 1.15], [7, 1.2]];
// Full speed-brake increment. TN D-3343 fig 19.
const CDSB = [[0.9, .118], [1.1, .113], [1.4, .097], [1.7, .088], [2, .080], [2.5, .071], [3, .064], [3.5, .060], [4, .058], [5, .0555], [6, .054]];
// Base drag as a fraction of CD0 (TN D-3343 fig 14); the lit nozzle fills about a quarter of the base.
const BASE = [[0.6, .45], [1, .60], [2, .55], [3, .50], [4, .45], [5, .40], [6, .35]];

export const clAlpha = M => lerpTable(CLA, M) / DEG;     // per radian
export const cd0 = M => lerpTable(CD0, M);
export const kFactor = M => lerpTable(K, M);
export const stallAlpha = M => lerpTable([[0.5, 16], [0.9, 15], [1.2, 20], [2, 27], [3, 31], [7, 34]], M) * DEG;

const FLAP_CL = 0.20, FLAP_CD = 0.012, GEAR_CD = 0.023, VENTRAL_CD = 0.005;  // TN D-1057 figs 4, 5

// Lift, drag and side-force coefficients at any attitude.
export function coefficients(M, alpha, beta, cfg) {
  const sa = Math.sin(alpha), ca = Math.cos(alpha), sb = Math.sin(beta);
  const as = stallAlpha(M), w = smooth(as - 3 * DEG, as + 9 * DEG, Math.abs(alpha));
  const flapCL = FLAP_CL * cfg.flaps * smooth(1.1, 0.8, M);
  // attached flow
  const CLlin = clAlpha(M) * alpha + flapCL;
  const base = cd0(M) * (1 - (cfg.power ? 0.25 * lerpTable(BASE, M) : 0));
  const extra = cdExtra(M, cfg);
  const CDlin = base + kFactor(M) * CLlin * CLlin;
  // separated flow: flat plate normal force, bounded at every angle
  const CN = 1.9 * sa, CLsep = CN * ca, CDsep = base + CN * sa;
  return {
    CL: CLlin * (1 - w) + CLsep * w,
    CD: CDlin * (1 - w) + CDsep * w + extra + 1.6 * sb * sb,
    CY: -1.3 * sb,
  };
}
export const cdExtra = (M, cfg) => lerpTable(CDSB, M) * cfg.brake + FLAP_CD * cfg.flaps + GEAR_CD * cfg.gear - (cfg.ventral ? 0 : VENTRAL_CD);
export const flapLift = f => FLAP_CL * f;

// Moment derivatives, per radian. ESTIMATED: scaled from tail geometry and the lift-curve slope.
export function derivatives(M, cfg) {
  const s = clAlpha(M) / clAlpha(0.6), v = cfg.ventral ? 1 : 0.7;
  return {
    Cma: -0.40 * s, Cmq: -7 * s, Cmd: 1.35 * s,        // Cmd: nose-up per rad of trailing-edge-up tail
    Cnb: 0.45 * s * v, Cnr: -1.3 * s, Cnd: 0.42 * s * v,
    Clb: -0.04 * s, Clp: -0.30 * s, Cld: 0.11 * s,
  };
}
export const { S, b, c } = GEOM;
