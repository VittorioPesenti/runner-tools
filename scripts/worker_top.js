'use strict';
// Procesa un perfil TOP (por índice): entrena a sus unidades, gestiona subidas de nivel,
// renacer (mismo futuro) si ganó un torneo, hospital y registro en el torneo.
const fs = require('fs');
const path = require('path');
const api = require('./net.js');
const L = require('./lib.js');
const Crypto = require('./crypto.js');

const env = process.env;
const IDX = Number(env.PERFIL_IDX || '0');
const PASS = env.APP_PASS || '';
const KEY = env.STATE_KEY || '';
const OUT = env.OUT_DIR || '.trabajo';
const bool = (v, def) => v === undefined || v === '' ? def : !/^(0|no|false|off)$/i.test(String(v));
const EXTRA = bool(env.USAR_EXTRA, true);
const MAX_R = Number(env.MAX_RONDAS || 20);
const MUESTRAS = Number(env.MUESTRAS || 100);
const SOLO_ESTADO = bool(env.SOLO_ESTADO, false);
const SOLO_UNIDAD = String(env.UNIDAD || '').trim();
const RIVAL_DEBIL = bool(env.RIVAL_DEBIL, false);
const PERFIL_RIVAL = bool(env.PERFIL_RIVAL, true);
const SOLO_ELIMINADOS = bool(env.SOLO_ELIMINADOS, false);
const SOLO_DESPUES_FINAL = bool(env.SOLO_DESPUES_FINAL, false);
const FORZAR = bool(env.FORZAR, false);
const RESERVA = Number(env.COLCHON_MONEDAS || 30);
const MAX_TOP_GASTO = Math.max(1, Number(env.MAX_TOP_GASTO || 2));
const LIGAS = Buffer.from('UGFkYXdhbnxHb2xwZWFkb3IgZGVsIERlc2llcnRvfEFycmFuY2Fkb3IgZGUgVGlyaXRhc3xCb2ZldGFkYSBkZSBOb3JyaXN8UHXDsW8gZGUgQWNlcm98TGxhbWEgVmVuZ2Fkb3JhfEFsbWEgZGUgQmVyc2Vya3xIZW1vZ29ibGlufFRyYWfDs24gZGUgU2FibGVzfELDrWNlcHMgZGUgU2F0w6FufERlbnRpc3RhIGRlbCBDYW9zfExleWVuZGEgQnJ1dGFs', 'base64').toString('utf8').split('|');
const rangoLiga = (l) => { const i = LIGAS.indexOf(l); return i < 0 ? 0 : i; };
const claveUnidad = (br) => { const s = br.ultimo || {}; return [rangoLiga(s.league), s.level || 0, (s.wins || 0) - (s.losses || 0), s.wins || 0, br.puntos || 0]; };
const compararClave = (a, b) => { for (let i = 0; i < a.length; i++) { if (a[i] !== b[i]) return b[i] - a[i]; } return 0; };

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const out = { tipo: 'top', idx: IDX, inicio: new Date().toISOString(), perfil: null, unidades: [], errores: [], error: null };
  const guardar = () => fs.writeFileSync(path.join(OUT, `res_p_${IDX}.json`), Crypto.encrypt(JSON.stringify(out), KEY));
  try {
    if (!PASS || !KEY) throw new Error('config');
    const estado = JSON.parse(Crypto.decrypt(fs.readFileSync(path.join(__dirname, '..', 'estado', 'registro.enc'), 'utf8'), KEY));
    const nombres = Object.keys(estado.perfiles || {});
    const usuario = nombres[IDX - 1];
    const p = estado.perfiles[usuario];
    if (!p) throw new Error('idx');
    out.perfil = { usuario };
    if (!p.top) { out.fin = new Date().toISOString(); guardar(); console.log(`P${IDX}: no top`); return; }
    if (SOLO_DESPUES_FINAL && !FORZAR && !SOLO_ELIMINADOS) {
      const ahora = new Date();
      const mins = ahora.getUTCHours() * 60 + ahora.getUTCMinutes();
      if (mins < 16 * 60 + 5) {
        console.log(`P${IDX}: fuera de horario (${ahora.toISOString().slice(11, 16)} UTC), no entrena`);
        return;
      }
    }
    const cli = env.COOKIE ? api.cliente(env.COOKIE) : await api.conectar(usuario, PASS);
    const sim = await L.cargarSim();
    const evitar = new Set();
    for (const pp of Object.values(estado.perfiles || {})) for (const nn of Object.keys(pp.unidades || {})) evitar.add(nn);
    const prioridad = (br) => { const t = br.titulos || 0, s = br.subcampeonatos || 0; return [t > 0 ? 2 : 0, t, s > 0 ? 1 : 0, s]; };
    const cmpUnidad = (a, b) => {
      const pa = prioridad(a.br), pb = prioridad(b.br);
      for (let i = 0; i < pa.length; i++) { if (pa[i] !== pb[i]) return pb[i] - pa[i]; }
      return compararClave(claveUnidad(a.br), claveUnidad(b.br));
    };
    const ordenados = Object.entries(p.unidades || {}).map(([n, br]) => ({ n, br })).sort(cmpUnidad);
    const topGasto = ordenados.slice(0, MAX_TOP_GASTO).map(x => x.n);
    let k = 0;
    for (const { n: nombre, br } of ordenados) {
      if (SOLO_UNIDAD && nombre !== SOLO_UNIDAD) continue;
      k++;
      try {
        if (SOLO_ELIMINADOS) {
          if (br.sinTorneo) { console.log(`P${IDX}: u${k} fuera de torneo, no entrena ahora`); continue; }
          let vivo = true;
          try {
            const tj = await cli.get(api.EP.tour + encodeURIComponent(nombre));
            const B = tj && tj.bracket;
            if (!B) vivo = false;
            else {
              vivo = false;
              for (const r of (B.rounds || [])) for (const m of (r.matches || [])) {
                if ((m.a && m.a.name === nombre) || (m.b && m.b.name === nombre)) { if (m.win == null) vivo = true; }
              }
            }
          } catch (e) { vivo = true; }
          if (vivo) { console.log(`P${IDX}: u${k} sigue vivo, no entrena ahora`); continue; }
        }
        const st = await cli.get(api.EP.unit + encodeURIComponent(nombre));
        const build = br.build || L.buildInicial(sim, st);
        build.name = nombre;
        L.sincronizar(build, st);
        const inicio = { level: st.level, hp: st.hp, str: st.str, agi: st.agi, spd: st.spd, sk: st.sk, league: st.league, wins: st.wins, losses: st.losses, fights: st.fights, wounds: st.wounds, xp: st.xp, xpNeeded: st.xpNeeded, coins: st.coins, rebirth: !!st.rebirth };
        let ev = await L.registrarEvento(cli, nombre, !br.sinTorneo);
        if (br.sinTorneo) ev = false;
        const posTop = topGasto.indexOf(nombre);
        const usarExtraUnidad = EXTRA && posTop >= 0;
        const r = SOLO_ESTADO ? { estado: st, hist: [], picks: [] } : await L.procesarUnidad(cli, sim, nombre, build, { usarExtra: usarExtraUnidad, maxRondas: MAX_R, muestras: MUESTRAS, reserva: posTop === 0 ? 0 : RESERVA, elegirDebil: RIVAL_DEBIL, perfilRival: PERFIL_RIVAL, evitar, log: (s) => console.log(`P${IDX}` + s), tag: 'u' + k });
        if (!br.sinTorneo) ev = await L.registrarEvento(cli, nombre);
        const e = r.estado || st;
        console.log(`P${IDX}: u${k} fin N${e.level} ${e.hp}hp ${e.str}/${e.agi}/${e.spd} ${e.wins}-${e.losses} liga=${e.league} reb=${!!e.rebirth} extra=${e.coins} evento=${ev}`);
        out.unidades.push({ nombre, id: br.id, look: br.look, meta: br.meta, nivelMeta: br.nivelMeta, via: br.via, puntos: br.puntos, arq: br.arq, rasgos: br.rasgos, build, inicio, proceso: { estado: r.estado, hist: r.hist, picks: r.picks } });
      } catch (e) { out.errores.push(nombre + ': ' + e.message); console.log(`P${IDX}: u${k} error ${e.message}`); }
      guardar();
    }
  } catch (e) { out.error = (e && e.message) || String(e); console.log(`P${IDX}: error ${out.error}`); }
  out.fin = new Date().toISOString();
  try { guardar(); } catch (e) {}
  try {
    if (env.GITHUB_STEP_SUMMARY) {
      let md = `### P${IDX}\n- unidades: ${out.unidades.length}\n`;
      for (const u of out.unidades) { const e = (u.proceso && u.proceso.estado) || u.inicio || {}; md += `- N${e.level} ${e.wins}-${e.losses} liga ${e.league || '?'}${e.rebirth ? ' · renacer pendiente' : ''}\n`; }
      if (out.error) md += `- ${out.error}\n`;
      fs.appendFileSync(env.GITHUB_STEP_SUMMARY, md);
    }
  } catch (e) {}
})();
