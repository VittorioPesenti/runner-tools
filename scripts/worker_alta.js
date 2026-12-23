'use strict';
// Proceso por lote: crea 1 perfil nuevo, evalúa los candidatos del día con puntaje de "futuro ideal"
// y variantes objetivo (V3/V4), da de alta hasta MAX_ALTAS unidades buenas y (opcional) las procesa.
// La salida se cifra con STATE_KEY: el artefacto no contiene texto legible.
const fs = require('fs');
const path = require('path');
const api = require('./net.js');
const { evaluar } = require('./evaluar.js');
const { puntuar } = require('./puntaje.js');
const { aliasPerfil, aliasUnidad } = require('./alias.js');
const L = require('./lib.js');
const Crypto = require('./crypto.js');

const env = process.env;
const ID = String(env.ID_LOTE || '1');
const PASS = env.APP_PASS || '';
const KEY = env.STATE_KEY || '';
const OUT = env.OUT_DIR || '.trabajo';
const bool = (v, def) => v === undefined || v === '' ? def : !/^(0|no|false|off)$/i.test(String(v));
const ALTA = bool(env.MODO_ALTA, true);
const NIVEL_MAX = Number(env.NIVEL_MAX || 20);
const PUNTOS_MIN = Number(env.PUNTOS_MIN || 150);
const MAX_ALTAS = Number(env.MAX_ALTAS || 2);
const PROC = bool(env.PROCESAR, true);
const EXTRA = bool(env.USAR_EXTRA, true);
const MAX_R = Number(env.MAX_RONDAS || 20);
const MUESTRAS = Number(env.MUESTRAS || 100);
const ALIAS_FIJO = (env.ALIAS_PERFIL || '').trim();

async function getIp() {
  try { const r = await fetch('https://api.ipify.org?format=json', { signal: AbortSignal.timeout(8000) }); const j = await r.json(); return j.ip || '?'; }
  catch (e) { return '?'; }
}
function resumenCandidato(c) {
  const e = evaluar(c.id, 80);
  const ruta = [];
  for (let l = 1; l <= 14; l++) {
    const n = e.niveles[l]; if (!n) continue;
    ruta.push({ nivel: l, stat: n.stat && n.stat.name, bonus: n.bonus && { k: n.bonus.k, id: n.bonus.id, name: n.bonus.name } });
  }
  const p = puntuar(e, { hp: c.hp, str: c.str, agi: c.agi, spd: c.spd });
  return { genero: c.genero, n: c.n, id: c.id, look: c.look, stats1: { hp: c.hp, str: c.str, agi: c.agi, spd: c.spd }, score: +(c.hp / 12 + c.str + c.agi + c.spd).toFixed(2), pets: e.pets, grandes: e.grandes, primerGrande: e.primerGrande, primerGrandeTipo: e.primerGrandeTipo, ruta, puntos: p.score, arq: p.arq, rasgos: p.rasgos.map(x => x.c + '@' + x.n) };
}
function rasgosTxt(c) { return '[' + ((c && c.rasgos) || []).slice(0, 6).join(' ') + ']'; }

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const ip = await getIp();
  const out = { lote: ID, ip, inicio: new Date().toISOString(), limite: false, error: null, perfil: null, candidatos: [], hallazgo: null, mejorIdeal: null, unidades: [], errores: [] };
  const guardar = () => fs.writeFileSync(path.join(OUT, `res_${ID}.json`), Crypto.encrypt(JSON.stringify(out), KEY));
  try {
    if (!PASS || !KEY) throw new Error('config');
    // 1) perfil nuevo
    let reg = null, alias = '';
    for (let intento = 0; intento < 12 && !reg; intento++) {
      alias = intento === 0 && ALIAS_FIJO ? ALIAS_FIJO : aliasPerfil();
      const r = await api.crearPerfil(alias, PASS);
      if (r.ok) { reg = r; break; }
      if (r.status === 429) { out.limite = true; out.error = r.error || 'HTTP 429'; out.errores.push('reg 429: ' + out.error); break; }
      out.errores.push(`reg ${r.status}: ${r.error}`);
      await api.sleep(800);
    }
    if (!reg) { guardar(); console.log(`L${ID}: sin perfil (${out.error || 'errores'})`); return; }
    const cli = api.cliente(reg.cookie);
    const clave = reg.json.recoveryCode || '';
    out.perfil = { usuario: reg.json.username || alias, clave: clave ? Crypto.encrypt(clave, KEY) : null, coins: reg.json.coins != null ? reg.json.coins : 15, creado: new Date().toISOString() };
    console.log(`L${ID}: perfil nuevo`);
    guardar();

    // 2) candidatos: destino + puntaje de futuro ideal
    const g0 = await cli.get(api.EP.list0);
    const g1 = await cli.get(api.EP.list1);
    const cands = [...(g0.candidates || []).map(c => ({ ...c, genero: 0 })), ...(g1.candidates || []).map(c => ({ ...c, genero: 1 }))];
    out.candidatos = cands.map(resumenCandidato);
    const conMeta = out.candidatos.filter(c => c.primerGrande).sort((a, b) => a.primerGrande - b.primerGrande || b.puntos - a.puntos);
    const porPuntos = out.candidatos.slice().sort((a, b) => b.puntos - a.puntos);
    out.hallazgo = conMeta[0] || null;
    out.mejorIdeal = porPuntos[0] || null;
    console.log(`L${ID}: candidatos ${out.candidatos.length} | V3/V4 ${conMeta.length}` + (out.hallazgo ? ` | mejor pet ${out.hallazgo.primerGrandeTipo}@N${out.hallazgo.primerGrande} pts=${out.hallazgo.puntos} ${out.hallazgo.arq} ${rasgosTxt(out.hallazgo)}` : ''));
    if (out.mejorIdeal) console.log(`L${ID}: top ideal pts=${out.mejorIdeal.puntos} ${out.mejorIdeal.arq} (${out.mejorIdeal.stats1.hp}hp ${out.mejorIdeal.stats1.str}/${out.mejorIdeal.stats1.agi}/${out.mejorIdeal.stats1.spd}) ${rasgosTxt(out.mejorIdeal)}`);
    guardar();

    // 3) elegir hasta MAX_ALTAS: mejor con mascota grande temprana + mejor por puntaje
    const elegidos = [];
    if (ALTA) {
      if (out.hallazgo && out.hallazgo.primerGrande <= NIVEL_MAX) elegidos.push({ cand: out.hallazgo, via: 'meta' });
      if (elegidos.length < MAX_ALTAS) {
        const top = porPuntos[0];
        if (top && top.puntos >= PUNTOS_MIN && !elegidos.some(x => x.cand.id === top.id)) { elegidos.unshift({ cand: top, via: 'ideal' }); elegidos.length = Math.min(elegidos.length, MAX_ALTAS); }
      }
    }
    if (elegidos.length) {
      const sim = await L.cargarSim();
      let k = 0;
      for (const el of elegidos) {
        k++;
        const cand = el.cand; const look = cand.look.split(';');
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
        build.name = st.name; build.objetivo = cand.primerGrandeTipo || null; build.nivelObjetivo = cand.primerGrande || null; build.puntos = cand.puntos; build.arq = cand.arq;
        const u = { nombre: st.name, id: st.id, look: st.look, meta: build.objetivo, nivelMeta: build.nivelObjetivo, via: el.via, puntos: cand.puntos, arq: cand.arq, rasgos: cand.rasgos, build, inicio: { level: st.level, hp: st.hp, str: st.str, agi: st.agi, spd: st.spd, sk: st.sk } };
        const ev = await L.registrarEvento(cli, st.name);
        console.log(`L${ID}: alta #${k} OK (${u.meta || 'sin meta'}@N${u.nivelMeta || '-'}, via ${u.via}, pts=${u.puntos} ${u.arq}) | inicio ${st.hp}hp ${st.str}/${st.agi}/${st.spd} | evento=${ev}`);
        out.unidades.push(u); guardar();
        if (PROC) {
          const log = (s) => console.log('L' + ID + s);
          try {
            const r = await L.procesarUnidad(cli, sim, st.name, build, { usarExtra: EXTRA, maxRondas: MAX_R, muestras: MUESTRAS, log, tag: 'u' + k });
            u.build = build; u.proceso = { estado: r.estado, hist: r.hist, picks: r.picks };
            const e = r.estado;
            console.log(`L${ID}: fin #${k} N${e.level} ${e.wins}-${e.losses} ${e.hp}hp ${e.str}/${e.agi}/${e.spd} meta=${build.metaHecha || 'pendiente'}`);
          } catch (e) { out.errores.push('proc: ' + e.message); console.log('L' + ID + ': error proceso #' + k + ': ' + e.message); u.build = build; }
          guardar();
        }
      }
    }
  } catch (e) { out.error = (e && e.message) || String(e); out.errores.push(out.error); console.log(`L${ID}: error ${out.error}`); }
  out.fin = new Date().toISOString();
  try { guardar(); } catch (e) {}
  try {
    let md = `### Lote ${ID}\n- perfil: ${out.perfil ? 'nuevo' : 'no'}\n- candidatos: ${out.candidatos.length} · V3/V4: ${out.candidatos.filter(c => c.primerGrande).length}\n`;
    if (out.hallazgo) md += `- mejor pet: ${out.hallazgo.primerGrandeTipo}@N${out.hallazgo.primerGrande} (${out.hallazgo.stats1.hp}hp ${out.hallazgo.stats1.str}/${out.hallazgo.stats1.agi}/${out.hallazgo.stats1.spd}) pts ${out.hallazgo.puntos}\n`;
    if (out.mejorIdeal) md += `- top ideal: ${out.mejorIdeal.puntos} pts · ${out.mejorIdeal.arq}\n`;
    for (const u of out.unidades) { const e = u.proceso && u.proceso.estado; md += e ? `- unidad: N${e.level} ${e.wins}-${e.losses} | pts ${u.puntos} ${u.arq} | meta: ${u.build.metaHecha || 'pendiente'}\n` : `- unidad: alta OK (pts ${u.puntos} ${u.arq})\n`; }
    if (out.error) md += `- aviso: ${out.error}\n`;
    if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, md);
  } catch (e) {}
})();
