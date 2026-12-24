'use strict';
// Selecciona los perfiles objetivo (unidad principal 19-1 o 18-2) y con cupo de altas.
const fs = require('fs');
const path = require('path');
const Crypto = require('./crypto.js');
const KEY = process.env.STATE_KEY || '';
if (!KEY) { console.error('config'); process.exit(1); }
const MAX_UNIDADES = Math.max(1, Number(process.env.MAX_UNIDADES || '3'));
const ESTADO = path.join(__dirname, '..', 'estado', 'registro.enc');
const estado = JSON.parse(Crypto.decrypt(fs.readFileSync(ESTADO, 'utf8'), KEY));
const nombres = Object.keys(estado.perfiles || {});
const arr = [];
nombres.forEach((u, idx) => {
  const p = estado.perfiles[u];
  const us = Object.values(p.unidades || {});
  const top = us.slice().sort((a, b) => (b.ultimo.wins - a.ultimo.wins) || (a.ultimo.losses - b.ultimo.losses))[0];
  if (!top) return;
  const w = top.ultimo.wins, l = top.ultimo.losses;
  const califica = p.top === true || (w === 20 && l === 0) || (w === 19 && l === 1);
  if (califica && us.length < MAX_UNIDADES) arr.push({ i: String(idx + 1) });
});
console.log('Perfiles objetivo:', arr.length);
if (process.env.GITHUB_OUTPUT) {
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `matriz=${JSON.stringify(arr)}\n`);
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `total=${arr.length}\n`);
}
