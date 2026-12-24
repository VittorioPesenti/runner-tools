'use strict';
// Escaneo diario de candidatos de un bloque de perfiles: evalúa los 16 candidatos de cada cuenta
// con el modelo calibrado; si alguno supera UMBRAL, lo recluta, entrena y marca la cuenta como TOP.
const fs = require('fs');
const path = require('path');
const api = require('./net.js');
const L = require('./lib.js');
const Crypto = require('./crypto.js');
const { evaluar } = require('./evaluar.js');
const { puntuar } = require('./puntaje.js');
const { aliasUnidad } = require('./alias.js');

const env = process.env;
const BLOQUE = String(env.BLOQUE || '1');
const DESDE = Number(env.DESDE || '1');
const HASTA = Number(env.HASTA || '1');
const PASS = env.APP_PASS || '';
const KEY = env.STATE_KEY || '';
const OUT = env.OUT_DIR || '.trabajo';
const UMBRAL = Number(env.UMBRAL || 166.9);
const bool = (v, def) => v === undefined || v === '' ? def : !/^(0|no|false|off)$/i.test(String(v));
const PROC = bool(env.PROCESAR, true);
const EXTRA = bool(env.USAR_EXTRA, true);
const MAX_R = Number(env.MAX_RONDAS || 20);
const MUESTRAS = Number(env.MUESTRAS || 100);
const LOG_MIN = Number(env.LOG_MIN || 150);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function conectarReintento(usuario) {
  let last;
  for (let t = 0; t < 3; t++) {
    try { return await api.conectar(usuario, PASS); }
    catch (e) { last = e; if (e.status === 429 || /ocupado/i.test(e.message)) { await sleep(7000 + Math.floor(Math.random() * 5000)); continue; } throw e; }
  }
  throw last;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const out = { tipo: 'scan', lote: BLOQUE, inicio: new Date().toISOString(), perfiles: [], errores: [] };
  const guardar = () => fs.writeFileSync(path.join(OUT, `res_s_${BLOQUE}.json`), Crypto.encrypt(JSON.stringify(out), KEY));
  try {
    if (!PASS || !KEY) throw new Error('config');
    const estado = JSON.parse(Crypto.decrypt(fs.readFileSync(path.join(__dirname, '..', 'estado', 'registro.enc'), 'utf8'), KEY));
    const nombres = Object.keys(estado.perfiles || {});
    const sim = await L.cargarSim();
    let ok = 0, err = 0, hits = 0;
    for (let idx = DESDE; idx <= HASTA; idx++) {
      const usuario = nombres[idx - 1];
      if (!usuario) continue;
      try {
        const cli = await conectarReintento(usuario);
        const g0 = await cli.get(api.EP.list0);
        const g1 = await cli.get(api.EP.list1);
        const cands = [...(g0.candidates || []).map(c => ({ ...c, genero: 0 })), ...(g1.candidates || []).map(c => ({ ...c, genero: 1 }))];
        const evs = cands.map(c => {
          const ev = evaluar(c.id, 80);
          const p = puntuar(ev, { hp: c.hp, str: c.str, agi: c.agi, spd: c.spd });
          return { c, pts: p.score, arq: p.arq, rasgos: p.rasgos.map(x => x.c + '@' + x.n), primerGrande: ev.primerGrande, primerGrandeTipo: ev.primerGrandeTipo };
        });
        const compactos = evs.map(x => ({ id: x.c.id, g: x.c.genero, n: x.c.n, s: { hp: x.c.hp, str: x.c.str, agi: x.c.agi, spd: x.c.spd }, score: +(x.c.hp / 12 + x.c.str + x.c.agi + x.c.spd).toFixed(2), pet: x.primerGrandeTipo || null, petNv: x.primerGrande || null, pts: x.pts, arq: x.arq }));
        const libres = evs.filter(x => !x.c.taken).sort((a, b) => b.pts - a.pts);
        const mejor = libres[0] || null;
        const mejorPts = mejor ? mejor.pts : 0;
        const left = g0.left != null ? g0.left : 0;
        const blk = { usuario, candidatos: compactos, mejor: +mejorPts.toFixed(1), unidades: [], topNuevo: false };
        if (mejor && mejor.pts > UMBRAL && left > 0 && !g0.full) {
          const cand = mejor.c; const look = cand.look.split(';');
          const style = { hair: +look[3], face: +look[4], c1: +look[13], c2: +look[14] };
          let alta = null, nombre = '';
          for (let t = 0; t < 15 && !alta; t++) {
            nombre = aliasUnidad();
            try { const r = await cli.post(api.EP.create, { gender: cand.genero, n: cand.n, name: nombre, style }); if (r && r.ok) alta = { name: r.name || nombre }; }
            catch (er) { if (er.status === 409) continue; out.errores.push('alta ' + er.status); if (er.status === 429) break; }
          }
          if (alta) {
            const st = await cli.get(api.EP.unit + encodeURIComponent(alta.name));
            const build = L.buildInicial(sim, st);
            build.name = st.name; build.objetivo = mejor.primerGrandeTipo || null; build.nivelObjetivo = mejor.primerGrande || null; build.puntos = mejor.pts; build.arq = mejor.arq;
            const evt = await L.registrarEvento(cli, st.name);
            let r = { estado: st, hist: [], picks: [] };
            if (PROC) { try { r = await L.procesarUnidad(cli, sim, st.name, build, { usarExtra: EXTRA, maxRondas: MAX_R, muestras: MUESTRAS, log: (s) => console.log(`S${BLOQUE}` + s), tag: 'h1' }); } catch (e) { out.errores.push('proc: ' + e.message); } }
            const e2 = r.estado || st;
            blk.unidades.push({ nombre: st.name, id: st.id, look: st.look, meta: build.objetivo, nivelMeta: build.nivelObjetivo, via: 'ideal', puntos: mejor.pts, arq: mejor.arq, rasgos: mejor.rasgos, build, inicio: { level: st.level, hp: st.hp, str: st.str, agi: st.agi, spd: st.spd, sk: st.sk, league: st.league, wins: st.wins, losses: st.losses, fights: st.fights, wounds: st.wounds, xp: st.xp, xpNeeded: st.xpNeeded, coins: st.coins }, proceso: { estado: r.estado, hist: r.hist, picks: r.picks } });
            blk.topNuevo = true; blk.topMotivo = (+mejor.pts.toFixed(1)) + ' ' + mejor.arq;
            hits++;
            console.log(`S${BLOQUE}: HIT P${idx} pts=${mejor.pts} ${mejor.arq} -> N${e2.level} ${e2.wins}-${e2.losses} evento=${evt}`);
          }
        }
        ok++;
        if (mejorPts >= LOG_MIN && !(mejor && mejor.pts > UMBRAL)) console.log(`S${BLOQUE}: P${idx} top ${mejorPts.toFixed(1)} ${mejor.arq} (no supera ${UMBRAL})`);
        out.perfiles.push(blk);
        if (ok % 10 === 0) guardar();
      } catch (e) { err++; out.errores.push('idx ' + idx + ': ' + e.message); }
    }
    out.fin = new Date().toISOString(); guardar();
    console.log(`S${BLOQUE}: perfiles ${ok}/${HASTA - DESDE + 1} | errores ${err} | hits ${hits}`);
    if (out.errores.length) console.log(`S${BLOQUE}: muestra errores: ${out.errores.slice(0, 2).join(' | ').slice(0, 200)}`);
  } catch (e) { out.error = (e && e.message) || String(e); out.fin = new Date().toISOString(); try { guardar(); } catch (_) {} console.log('S' + BLOQUE + ' error ' + out.error); }
})();
