'use strict';
// Lista los perfiles TOP (para la matriz de tarea-b).
const fs = require('fs');
const path = require('path');
const Crypto = require('./crypto.js');
const KEY = process.env.STATE_KEY || '';
if (!KEY) { console.error('config'); process.exit(1); }
const ESTADO = path.join(__dirname, '..', 'estado', 'registro.enc');
const estado = JSON.parse(Crypto.decrypt(fs.readFileSync(ESTADO, 'utf8'), KEY));
const nombres = Object.keys(estado.perfiles || {});
const solo = (process.env.SOLO_PERFIL || '').trim().toLowerCase();
const arr = [];
nombres.forEach((u, idx) => {
  const p = estado.perfiles[u];
  if (!p || !p.top) return;
  if (!Object.keys(p.unidades || {}).length) return;
  if (solo && u.toLowerCase() !== solo) return;
  arr.push({ i: String(idx + 1) });
});
console.log('Perfiles top:', arr.length);
if (process.env.GITHUB_OUTPUT) {
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `matriz=${JSON.stringify(arr)}\n`);
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `total=${arr.length}\n`);
}
