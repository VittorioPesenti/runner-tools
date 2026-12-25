'use strict';
// Da de alta compañeros (hasta MAX_UNIDADES por perfil) en un perfil objetivo, eligiendo
// los mejores futuros disponibles del día, y los procesa. Salida cifrada.
const fs = require('fs');
const path = require('path');
const api = require('./net.js');
const { evaluar } = require('./evaluar.js');
const { puntuar } = require('./puntaje.js');
const { aliasUnidad } = require('./alias.js');
const L = require('./lib.js');
const Crypto = require('./crypto.js');

const env = process.env;
const IDX = Number(env.PERFIL_IDX || '0');
const PASS = env.APP_PASS || '';
const KEY = env.STATE_KEY || '';
const OUT = env.OUT_DIR || '.trabajo';
const bool = (v, def) => v === undefined || v === '' ? def : !/^(0|no|false|off)$/i.test(String(v));
const MAX_UNIDADES = Number(env.MAX_UNIDADES || 3);
const PROC = bool(env.PROCESAR, true);
const EXTRA = bool(env.USAR_EXTRA, true);
const MAX_R = Number(env.MAX_RONDAS || 20);
const MUESTRAS = Number(env.MUESTRAS || 100);
const RESERVA = Number(env.COLCHON_MONEDAS || 30);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function conectarReintento(usuario) {
  let last;
  for (let t = 0; t < 4; t++) {
    try { return await api.conectar(usuario, PASS); }
    catch (e) { last = e; if (e.status === 429 || /ocupado/i.test(e.message)) { await sleep(7000 + Math.floor(Math.random() * 5000)); continue; } throw e; }
  }
  throw last;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const out = { tipo: 'compa', idx: IDX, inicio: new Date().toISOString(), perfil: null, unidades: [], errores: [], error: null };
  const guardar = () => fs.writeFileSync(path.join(OUT, `res_c_${IDX}.json`), Crypto.encrypt(JSON.stringify(out), KEY));
  try {
    if (!PASS || !KEY) throw new Error('config');
    const estado = JSON.parse(Crypto.decrypt(fs.readFileSync(path.join(__dirname, '..', 'estado', 'registro.enc'), 'utf8'), KEY));
    const nombres = Object.keys(estado.perfiles || {});
    const usuario = nombres[IDX - 1];
    if (!usuario) throw new Error('idx');
    out.perfil = { usuario };
    const cli = await conectarReintento(usuario);
    const g0 = await cli.get(api.EP.list0);
    const g1 = await cli.get(api.EP.list1);
    const team = await cli.get(api.EP.team);
    const actuales = team.brutes || [];
    const left = g0.left != null ? g0.left : 0;
    const need = Math.max(0, Math.min(MAX_UNIDADES - actuales.length, left));
    if (need <= 0) { out.fin = new Date().toISOString(); guardar(); console.log(`P${IDX}: sin cupo (unidades ${actuales.length}, cupo ${left})`); return; }
    const cands = [...(g0.candidates || []).map(c => ({ ...c, genero: 0 })), ...(g1.candidates || []).map(c => ({ ...c, genero: 1 }))].filter(c => !c.taken);
    const evaluados = cands.map(c => {
      const e = evaluar(c.id, 80);
      const p = puntuar(e, { hp: c.hp, str: c.str, agi: c.agi, spd: c.spd });
      return { c, puntos: p.score, arq: p.arq, rasgos: p.rasgos.map(x => x.c + '@' + x.n), primerGrande: e.primerGrande, primerGrandeTipo: e.primerGrandeTipo };
    }).sort((a, b) => b.puntos - a.puntos);
    console.log(`P${IDX}: unidades ${actuales.length} | cupo ${left} | libres ${evaluados.length} | altas ${need} | top ${evaluados.slice(0, need).map(x => x.puntos + ' ' + x.arq).join(', ')}`);
    const sim = await L.cargarSim();
    let k = 0;
    for (const el of evaluados.slice(0, need)) {
      k++;
      const cand = el.c; const look = cand.look.split(';');
      const style = { hair: +look[3], face: +look[4], c1: +look[13], c2: +look[14] };
      let alta = null, nombre = '';
      for (let intento = 0; intento < 15 && !alta; intento++) {
        nombre = aliasUnidad();
        try { const r = await cli.post(api.EP.create, { gender: cand.genero, n: cand.n, name: nombre, style }); if (r && r.ok) alta = { name: r.name || nombre }; }
        catch (e) { out.errores.push('alta ' + e.status + ': ' + e.message); if (e.status === 429) break; }
      }
      if (!alta) { out.errores.push('sin alta'); continue; }
      const st = await cli.get(api.EP.unit + encodeURIComponent(alta.name));
      const build = L.buildInicial(sim, st);
      build.name = st.name; build.objetivo = el.primerGrandeTipo || null; build.nivelObjetivo = el.primerGrande || null; build.puntos = el.puntos; build.arq = el.arq;
      const u = { nombre: st.name, id: st.id, look: st.look, meta: build.objetivo, nivelMeta: build.nivelObjetivo, via: 'compa', puntos: el.puntos, arq: el.arq, rasgos: el.rasgos, build, inicio: { level: st.level, hp: st.hp, str: st.str, agi: st.agi, spd: st.spd, sk: st.sk } };
      const ev = await L.registrarEvento(cli, st.name);
      out.unidades.push(u); guardar();
      console.log(`P${IDX}: compa #${k} OK pts=${u.puntos} ${u.arq} meta=${u.meta || '-'}@N${u.nivelMeta || '-'} | inicio ${st.hp}hp ${st.str}/${st.agi}/${st.spd} | evento=${ev}`);
      if (PROC) {
        const log = (s) => console.log('P' + IDX + s);
        try {
          const r = await L.procesarUnidad(cli, sim, st.name, build, { usarExtra: EXTRA, maxRondas: MAX_R, muestras: MUESTRAS, reserva: RESERVA, log, tag: 'c' + k });
          u.build = build; u.proceso = { estado: r.estado, hist: r.hist, picks: r.picks };
          const e2 = r.estado;
          console.log(`P${IDX}: compa #${k} fin N${e2.level} ${e2.wins}-${e2.losses} ${e2.hp}hp ${e2.str}/${e2.agi}/${e2.spd} meta=${build.metaHecha || 'pendiente'}`);
        } catch (e) { out.errores.push('proc: ' + e.message); u.build = build; console.log('P' + IDX + ': error compa #' + k + ': ' + e.message); }
        guardar();
      }
    }
  } catch (e) { out.error = (e && e.message) || String(e); console.log(`P${IDX}: error ${out.error}`); }
  out.fin = new Date().toISOString();
  try { guardar(); } catch (e) {}
})();
