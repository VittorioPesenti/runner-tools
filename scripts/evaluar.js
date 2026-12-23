'use strict';
// Evaluación del "destino" de un identificador numérico: qué opciones saldrán nivel a nivel.
const path = require('path');
const D = require('./datos.js');
require(path.join(__dirname, 'modelo.js'));
const K = globalThis.Kit;
const STAT = ['FUE', 'AGI', 'VEL', 'RES'];

function evaluar(id, maxLv = 80) {
  if (Array.isArray(globalThis.__picks)) globalThis.__picks.length = 0; else globalThis.__picks = [];
  K.stats(id, maxLv);
  const picks = globalThis.__picks.slice();
  const niveles = {}; const pets = [];
  for (const [lvl, kind, idx] of picks) {
    if (lvl === 0) continue;
    const n = (niveles[lvl] = niveles[lvl] || { stat: null, bonus: null });
    if (kind === 'stat') { n.stat = { id: idx, name: STAT[idx] }; continue; }
    let b;
    if (kind === 0) b = { k: 'S', id: idx, name: D.skn[idx] || ('S' + idx) };
    else if (kind === 1) b = { k: 'U', id: 27 + idx, name: D.skn[27 + idx] || ('U' + idx) };
    else if (kind === 2) b = { k: 'P', id: idx, name: D.petn[idx] || ('P' + idx) };
    else b = { k: 'W', id: idx, name: 'W' + idx };
    n.bonus = b;
    if (kind === 2) pets.push({ pet: idx, level: lvl });
  }
  const grandes = pets.filter(p => p.pet >= 3).map(p => ({ pet: p.pet, nivel: p.level, tipo: 'V' + p.pet }));
  const s1 = K.stats(id, 1);
  return {
    id, stats1: { hp: s1.hp, str: s1.str, agi: s1.agi, spd: s1.spd }, pets, grandes,
    primerGrande: grandes.length ? grandes[0].nivel : null,
    primerGrandeTipo: grandes.length ? grandes[0].tipo : null,
    niveles,
  };
}
module.exports = { evaluar };
