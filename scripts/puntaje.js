'use strict';
// Puntaje de "futuro ideal" CALIBRADO por Monte Carlo con el motor real.
// Metodología: 4 contextos equilibrados (~50% winrate) vs 60 rivales aleatorios Nv5:
//   fue (espadón), agi (cuchillo), unarmed (sin armas), heavy (martillo).
// Para cada habilidad se mide Δwinrate(pp) al añadirla; peso = Δ × 0.65 (redondeado).
// Habilidades 19-23 y 25-26 no existen en el motor clásico: peso estimado por su texto/efecto.
const VAL = {
  // aumentadores de stat
  0: 16, 1: 15, 2: 10, 3: 17, 4: 7, 24: 13,
  // pasivas clásicas
  5: 10, 6: 26, 7: 4, 8: 8, 9: 9, 10: 10, 11: 20, 12: 9, 13: 18, 14: 14, 15: 13, 16: 5, 17: 4, 18: 7,
  // pasivas nuevas (estimadas)
  19: 4, 20: 8, 21: 7, 22: 7, 23: 6, 25: 12, 26: 6,
  // súpers
  27: 21, 28: 6, 29: 7, 30: 2, 31: 6, 32: 19, 33: 1, 34: 3, 35: 1, 36: 3,
};
// Armas: Δwinrate medio (fue/agi) relativo a espadón/cuchillo × 0.35 (redondeado, mín 1)
const WVAL = { 1: 1, 2: 2, 3: 3, 4: 1, 5: 5, 6: 2, 8: 10, 13: 2, 14: 7, 15: 1 };
// Mascotas: perro +11.4pp, pantera +40pp, oso +30.5pp (con coste de vida incluido) × 0.65
const PETBASE = { 3: 26, 4: 20, 0: 7 };
const PETFACT = (l) => l <= 10 ? 1 : l <= 15 ? 0.8 : l <= 20 ? 0.62 : l <= 30 ? 0.4 : l <= 45 ? 0.2 : l <= 80 ? 0.07 : 0;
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
        const v = (PETBASE[b.id] || 12) * PETFACT(l);
        if (v > 0.4) { score += v; rasgos.push({ c: 'V' + b.id, n: l, v: +v.toFixed(1) }); }
      } else {
        const v = PETBASE[0] * PETFACT(l);
        if (v > 0.4) score += v;
      }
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
  // Sinergias (calibradas): Vitalidad+Inmortal midió +11.35pp extra; Escudo+Contra razonada
  if (has('S', 3) && has('S', 4)) score += 7;
  if (has('S', 10) && has('S', 25)) score += 5;
  let arq = 'MIX';
  if (has('S', 1) && has('S', 6)) arq = 'AGI';
  else if (has('S', 0) && (has('S', 5) || has('S', 16) || nArmas > 0)) arq = 'FUE';
  else if (has('S', 2) || has('S', 24)) arq = 'VEL';
  else if ((has('S', 3) || has('S', 4)) && (has('S', 10) || has('S', 12))) arq = 'TANQ';
  else if (has('S', 1)) arq = 'AGI';
  rasgos.sort((a, b) => b.v - a.v);
  return { score: +score.toFixed(1), arq, rasgos: rasgos.slice(0, 8) };
}
module.exports = { puntuar, VAL, WVAL, PETBASE, FACT };
