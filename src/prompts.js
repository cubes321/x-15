// Which landing keys the on-screen prompt offers right now (shared by the game and the keyboard test).
export function promptKeys(g, v) {
  const k = [];
  if (g.phase !== 'final' && g.phase !== 'flare') return k;
  if (v.ventral) k.push('V');
  if (g.phase === 'flare') { if (!v.ctl.flaps) k.push('F'); if (!v.ctl.gear) k.push('G'); }
  return k;
}
