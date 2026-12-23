'use strict';
// Puntúa el "futuro" de una unidad según su ruta de sorteos: boosters de stat tempranos,
// pasivas/súpers clave, sinergias, armas útiles y mascotas grandes tempranas.
const VAL = {
  0: 26, 1: 28, 2: 16, 3: 16, 4: 14, 24: 18,
  6: 20, 10: 14, 12: 11, 7: 14, 9: 11, 8: 8, 17: 10, 13: 8, 25: 11, 23: 14, 21: 8, 20: 8,
  5: 10, 16: 7, 18: 8, 14: 5, 15: 5, 22: 5, 26: 6, 11: 5,
  27: 5, 28: 17, 29: 7, 30: 7, 31: 6, 32: 8, 33: 4, 34: 4, 35: 4, 36: 5,
};
const WVAL = { 1: 4, 2: 6, 4: 4, 5: 4, 8: 5, 13: 3 };
const FACT = (l) => l <= 10 ? 1 : l <= 15 ? 0.75 : l <= 20 ? 0.55 : l <= 25 ? 0.4 : l <= 30 ? 0.28 : l <= 40 ? 0.15 : l <= 60 ? 0.06 : 0.02;

function puntuar(e, stats1) {
  const s = stats1 || e.stats1;
  let score = s.hp / 12 + s.str + s.agi + s.spd;
  const nv = e.niveles || {};
  const first = {}; const seen = new Set(); const rasgos = []; let nArmas = 0;
  for (let l = 1; l <= 80; l++) {
    const n = nv[l]; if (!n || !n.bonus) continue;
    const b = n.bonus; if (!b) continue;
    const key = b.k + ':' + b.id;
    if (seen.has(key)) continue; seen.add(key);
    if (b.k === 'P') {
      if (b.id >= 3) {
        const v = l <= 10 ? 42 : l <= 15 ? 34 : l <= 20 ? 26 : l <= 30 ? 16 : l <= 45 ? 8 : l <= 80 ? 3 : 0;
        if (v) { score += v; rasgos.push({ c: 'V' + b.id, n: l, v }); }
      } else if (l <= 20) { score += l <= 10 ? 4 : 2; }
      continue;
    }
    if (b.k === 'W') {
      nArmas++;
      if (nArmas <= 3) { const v = (WVAL[b.id] || 2) * FACT(l); score += v; rasgos.push({ c: 'W' + b.id, n: l, v: +v.toFixed(1) }); }
      continue;
    }
    const base = VAL[b.id];
    if (base) { const v = base * FACT(l); score += v; first[b.k + b.id] = l; rasgos.push({ c: b.k + b.id, n: l, v: +v.toFixed(1) }); }
  }
  const has = (k, id) => first[k + id] !== undefined;
  if (has('S', 1) && has('S', 6)) score += 12;
  if (has('S', 1) && has('S', 9)) score += 5;
  if (has('S', 10) && has('S', 25)) score += 8;
  if (has('S', 0) && (has('S', 5) || has('S', 16) || nArmas > 0)) score += 6;
  if (has('S', 3) && has('S', 4)) score += 5;
  if (has('S', 1) && has('S', 0)) score += 4;
  let arq = 'MIX';
  if (has('S', 1) && has('S', 6)) arq = 'AGI';
  else if (has('S', 0) && (has('S', 5) || has('S', 16) || nArmas > 0)) arq = 'FUE';
  else if (has('S', 2) || has('S', 24)) arq = 'VEL';
  else if ((has('S', 3) || has('S', 4)) && (has('S', 10) || has('S', 12))) arq = 'TANQ';
  else if (has('S', 1)) arq = 'AGI';
  rasgos.sort((a, b) => b.v - a.v);
  return { score: +score.toFixed(1), arq, rasgos: rasgos.slice(0, 8) };
}
module.exports = { puntuar };
