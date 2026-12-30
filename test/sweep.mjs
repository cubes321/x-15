import { fly } from './fly.mjs';
import { FT, DEG } from '../src/physics/constants.js';
const sites = { mud: [37.87, -117.07], delamar: [37.33, -114.95], railroad: [38.45, -115.75], smith: [39.32, -117.48], hidden: [35.99, -115.88] };
const [id, sitesArg, climbs, burns, alphas] = process.argv.slice(2);
for (const s of sitesArg.split(',')) for (const c of climbs.split(',')) for (const b of burns.split(',')) for (const a of (alphas || '20').split(',')) {
  const r = fly(id, { lat: sites[s][0], lon: sites[s][1], climb: c * DEG, burn: +b, entryAlpha: a * DEG }, false);
  console.log(`${s.padEnd(9)} th${c} burn${b} a${a}  BO h${(r.bo.h/1000).toFixed(0)}k V${r.bo.V.toFixed(0)} M${r.max.M.toFixed(2)} apo ${(r.max.h/FT/1000).toFixed(0)}k entry ${r.peakG.toFixed(1)}g glide@M ${r.gl?.M.toFixed(1)} h${(r.gl?.h/FT/1000).toFixed(0)}k toGo ${(r.gl?.toGo/1852).toFixed(0)}nm exc ${(r.gl?.exc/FT/1000).toFixed(0)}k | ${r.failure ?? 'LANDED'} miss ${r.tx?.toFixed(0)},${r.ty?.toFixed(0)} kias ${r.td?.kias.toFixed(0)} sink ${(r.td?.sink/FT).toFixed(1)} q${(r.max.q/47.88).toFixed(0)} T${(r.max.skin*1.8-460).toFixed(0)}`);
}
