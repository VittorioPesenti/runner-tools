'use strict';
// Divide todos los perfiles en bloques para el escaneo diario de candidatos (tarea-d).
const fs = require('fs');
const path = require('path');
const Crypto = require('./crypto.js');
const KEY = process.env.STATE_KEY || '';
if (!KEY) { console.error('config'); process.exit(1); }
// 12 por bloque: el servidor limita ~20 logins por IP en poco tiempo (con 40 fallaba la mitad)
const TAM = Math.max(5, Math.min(100, Number(process.env.TAM_LOTE || 12)));
const ESTADO = path.join(__dirname, '..', 'estado', 'registro.enc');
const estado = JSON.parse(Crypto.decrypt(fs.readFileSync(ESTADO, 'utf8'), KEY));
const nombres = Object.keys(estado.perfiles || {});
const arr = [];
let j = 0;
for (let a = 0; a < nombres.length; a += TAM) { j++; arr.push({ j: String(j), a: String(a + 1), b: String(Math.min(nombres.length, a + TAM)) }); }
console.log('Perfiles:', nombres.length, '| bloques:', arr.length, '| tam', TAM);
if (process.env.GITHUB_OUTPUT) {
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `matriz=${JSON.stringify(arr)}\n`);
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `total=${arr.length}\n`);
}
