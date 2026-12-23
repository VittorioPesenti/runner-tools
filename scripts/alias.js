'use strict';
// Generador de alias ficticios poco comunes.
const crypto = require('crypto');
const rnd = (n) => crypto.randomInt(0, n);
const pick = (a) => a[rnd(a.length)];
const PERFIL_PRE = ['Aether', 'Nyx', 'Drak', 'Kael', 'Obsy', 'Syl', 'Vael', 'Ereb', 'Morv', 'Zeph', 'Aure', 'Thory', 'Xanth', 'Vhal', 'Dusk', 'Kryth', 'Elar', 'Nere', 'Pyrr', 'Solmy', 'Astar', 'Veyr', 'Ilyr', 'Ombr', 'Zarath', 'Thal', 'Vex', 'Yorv', 'Quel', 'Ryn', 'Draug', 'Hald', 'Myr', 'Skar', 'Tyr', 'Ulfr', 'Vorg', 'Wraith', 'Xer', 'Ymir', 'Zor'];
const PERFIL_SUF = ['ys', 'ath', 'or', 'ion', 'yx', 'ar', 'is', 'os', 'ax', 'ir', 'en', 'ael', 'oth', 'yr', 'ux', 'eth', 'iel', 'orn', 'ath', 'ys'];
function aliasPerfil() {
  let n = pick(PERFIL_PRE) + pick(PERFIL_SUF);
  if (rnd(100) < 30) n += pick(['', '7', '13', '27', '42', '77', '88', '99', 'X', '_']);
  return n.replace(/[^A-Za-z0-9_]/g, '').slice(0, 20);
}
const UNIDAD_PRE = ['Vael', 'Mor', 'Zer', 'Kael', 'Nyx', 'Drav', 'Thal', 'Gor', 'Ur', 'Syl', 'Pyr', 'Vor', 'Xan', 'Kry', 'Ereb', 'Mal', 'Fen', 'Rav', 'Tor', 'Dag', 'Bran', 'Harg', 'Ory', 'Skar', 'Vex', 'Ygg', 'Zul', 'Ith', 'Orm', 'Draug', 'Ash', 'Bal', 'Cor', 'Dur', 'Fyr', 'Grim', 'Hex', 'Ign', 'Jor', 'Kor'];
const UNIDAD_SUF = ['thor', 'gath', 'rion', 'morn', 'drax', 'vyn', 'thul', 'kar', 'zir', 'dan', 'thak', 'ghast', 'myr', 'xas', 'rond', 'gul', 'tar', 'vok', 'noth', 'rim', 'dor', 'lith', 'fang', 'claw', 'gorn', 'ius', 'ax', 'or', 'ul', 'eth'];
function aliasUnidad() {
  let n = pick(UNIDAD_PRE) + pick(UNIDAD_SUF);
  if (rnd(100) < 35) n += pick(['', '', '', 'X', '_', '7', '9']);
  n = n.replace(/[^A-Za-z0-9_]/g, '').slice(0, 16);
  if (n.length < 4) n += 'or';
  return n;
}
module.exports = { aliasPerfil, aliasUnidad };
