'use strict';
// Consulta el estado de torneo de las unidades de un perfil (salida cifrada).
const fs = require('fs');
const path = require('path');
const api = require('./net.js');
const Crypto = require('./crypto.js');

const env = process.env;
const IDX = Number(env.PERFIL_IDX || '0');
const PASS = env.APP_PASS || '';
const KEY = env.STATE_KEY || '';
const OUT = env.OUT_DIR || '.trabajo';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function conectar(usuario) {
  let last;
  for (let t = 0; t < 4; t++) {
    try { return await api.conectar(usuario, PASS); }
    catch (e) { last = e; if (e.status === 429 || /ocupado|intentos/i.test(e.message)) { await sleep(7000 + Math.floor(Math.random() * 5000)); continue; } throw e; }
  }
  throw last;
}
function conTimeout(p, ms) {
  let timer;
  const to = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), ms); });
  return Promise.race([p, to]).finally(() => clearTimeout(timer));
}
function compactarBracket(B) {
  if (!B) return null;
  return {
    id: B.id, date: B.date, league: B.league, size: B.size, entrants: B.entrants,
    rounds: (B.rounds || []).map(r => ({
      round: r.round, hour: r.hour, at: r.at, shown: r.shown,
      matches: (r.matches || []).map(m => ({
        idx: m.idx, bye: !!m.bye,
        a: m.a ? { name: m.a.name, level: m.a.level } : null,
        b: m.b ? { name: m.b.name, level: m.b.level } : null,
        win: m.win, r: m.r,
      })),
    })),
  };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const out = { tipo: 'tour', idx: IDX, inicio: new Date().toISOString(), perfil: null, unidades: [], brackets: {}, error: null, errores: [] };
  const guardar = () => fs.writeFileSync(path.join(OUT, `res_t_${IDX}.json`), Crypto.encrypt(JSON.stringify(out), KEY));
  try {
    if (!PASS || !KEY) throw new Error('config');
    const estado = JSON.parse(Crypto.decrypt(fs.readFileSync(path.join(__dirname, '..', 'estado', 'registro.enc'), 'utf8'), KEY));
    const nombres = Object.keys(estado.perfiles || {});
    const usuario = nombres[IDX - 1];
    const p = estado.perfiles[usuario];
    if (!p) throw new Error('idx');
    out.perfil = { usuario };
    if (!p.top) { out.fin = new Date().toISOString(); guardar(); console.log(`P${IDX}: no top`); return; }
    const cli = await conectar(usuario);
    for (const nombre of Object.keys(p.unidades || {})) {
      let j = null, err = null;
      for (let t = 0; t < 3 && !j; t++) {
        try { j = await conTimeout(cli.get(api.EP.tour + encodeURIComponent(nombre)), 20000); }
        catch (e) { err = e; if (t < 2) await sleep(2500 + Math.floor(Math.random() * 2000)); }
      }
      if (!j) { out.errores.push('unidad: ' + ((err && (err.status || err.message)) || 'err')); continue; }
      const B = compactarBracket(j.bracket);
      out.unidades.push({ nombre, level: j.level, next: j.next, registered: j.registered, paused: j.paused, bracketId: B ? B.id : null });
      if (B) out.brackets[B.id] = B;
    }
    console.log(`P${IDX}: unidades ${out.unidades.length} | brackets ${Object.keys(out.brackets).length} | errores ${out.errores.length}`);
  } catch (e) { out.error = (e && e.message) || String(e); console.log(`P${IDX}: error`); }
  out.fin = new Date().toISOString();
  try { guardar(); } catch (e) {}
})();
