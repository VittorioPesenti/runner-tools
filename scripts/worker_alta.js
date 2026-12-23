'use strict';
// Proceso por lote: crea 1 perfil nuevo, evalúa los candidatos del día, busca una variante
// objetivo temprana, da de alta la mejor y (opcional) la procesa.
// La salida se cifra con STATE_KEY: el artefacto no contiene texto legible.
const fs = require('fs');
const path = require('path');
const api = require('./net.js');
const { evaluar } = require('./evaluar.js');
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
  return { genero: c.genero, n: c.n, id: c.id, look: c.look, stats1: { hp: c.hp, str: c.str, agi: c.agi, spd: c.spd }, score: +(c.hp / 12 + c.str + c.agi + c.spd).toFixed(2), pets: e.pets, grandes: e.grandes, primerGrande: e.primerGrande, primerGrandeTipo: e.primerGrandeTipo, ruta };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const ip = await getIp();
  const out = { lote: ID, ip, inicio: new Date().toISOString(), limite: false, error: null, perfil: null, candidatos: [], hallazgo: null, unidad: null, errores: [] };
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

    // 2) candidatos y evaluación del destino de cada id
    const g0 = await cli.get(api.EP.list0);
    const g1 = await cli.get(api.EP.list1);
    const cands = [...(g0.candidates || []).map(c => ({ ...c, genero: 0 })), ...(g1.candidates || []).map(c => ({ ...c, genero: 1 }))];
    out.candidatos = cands.map(resumenCandidato);
    const conMeta = out.candidatos.filter(c => c.primerGrande).sort((a, b) => a.primerGrande - b.primerGrande || b.score - a.score);
    out.hallazgo = conMeta[0] || null;
    console.log(`L${ID}: candidatos ${out.candidatos.length} | V3/V4 ${conMeta.length}` + (out.hallazgo ? ` | mejor ${out.hallazgo.primerGrandeTipo}@N${out.hallazgo.primerGrande} (${out.hallazgo.stats1.hp}hp ${out.hallazgo.stats1.str}/${out.hallazgo.stats1.agi}/${out.hallazgo.stats1.spd})` : ''));
    if (conMeta.length > 1) console.log(`L${ID}: otros ${conMeta.slice(1, 5).map(c => `${c.primerGrandeTipo}@N${c.primerGrande}`).join(', ')}`);
    guardar();

    // 3) alta de la mejor variante si cumple el límite de nivel
    if (ALTA && out.hallazgo && out.hallazgo.primerGrande <= NIVEL_MAX) {
      const sim = await L.cargarSim();
      const cand = out.candidatos.find(c => c.id === out.hallazgo.id);
      const look = cand.look.split(';');
      const style = { hair: +look[3], face: +look[4], c1: +look[13], c2: +look[14] };
      let alta = null, nombre = '';
      for (let intento = 0; intento < 15 && !alta; intento++) {
        nombre = aliasUnidad();
        try { const r = await cli.post(api.EP.create, { gender: cand.genero, n: cand.n, name: nombre, style }); if (r && r.ok) alta = { name: r.name || nombre }; }
        catch (e) { out.errores.push('alta ' + e.status + ': ' + e.message); if (e.status === 429) break; }
      }
      if (alta) {
        const st = await cli.get(api.EP.unit + encodeURIComponent(alta.name));
        const build = L.buildInicial(sim, st);
        build.name = st.name; build.objetivo = out.hallazgo.primerGrandeTipo; build.nivelObjetivo = out.hallazgo.primerGrande;
        out.unidad = { nombre: st.name, id: st.id, look: st.look, meta: build.objetivo, nivelMeta: build.nivelObjetivo, build, inicio: { level: st.level, hp: st.hp, str: st.str, agi: st.agi, spd: st.spd, sk: st.sk } };
        const ev = await L.registrarEvento(cli, st.name);
        console.log(`L${ID}: alta OK (${build.objetivo}@N${build.nivelObjetivo}) | inicio ${st.hp}hp ${st.str}/${st.agi}/${st.spd} | evento=${ev}`);
        guardar();
        if (PROC) {
          const log = (s) => console.log('L' + ID + s);
          try {
            const r = await L.procesarUnidad(cli, sim, st.name, build, { usarExtra: EXTRA, maxRondas: MAX_R, muestras: MUESTRAS, log, tag: 'u1' });
            out.unidad.build = build; out.unidad.proceso = { estado: r.estado, hist: r.hist, picks: r.picks };
            const e = r.estado;
            console.log(`L${ID}: fin N${e.level} ${e.wins}-${e.losses} ${e.hp}hp ${e.str}/${e.agi}/${e.spd} meta=${build.metaHecha || 'pendiente'}`);
          } catch (e) { out.errores.push('proc: ' + e.message); console.log('L' + ID + ': error proceso: ' + e.message); out.unidad.build = build; }
        }
      } else { out.errores.push('sin alta'); }
    }
  } catch (e) { out.error = (e && e.message) || String(e); out.errores.push(out.error); console.log(`L${ID}: error ${out.error}`); }
  out.fin = new Date().toISOString();
  try { guardar(); } catch (e) {}
  try {
    let md = `### Lote ${ID}\n- perfil: ${out.perfil ? 'nuevo' : 'no'}\n- candidatos: ${out.candidatos.length} · V3/V4: ${out.candidatos.filter(c => c.primerGrande).length}\n`;
    if (out.hallazgo) md += `- mejor: ${out.hallazgo.primerGrandeTipo}@N${out.hallazgo.primerGrande} (${out.hallazgo.stats1.hp}hp ${out.hallazgo.stats1.str}/${out.hallazgo.stats1.agi}/${out.hallazgo.stats1.spd})\n`;
    if (out.unidad) { const e = out.unidad.proceso && out.unidad.proceso.estado; md += e ? `- unidad: N${e.level} ${e.wins}-${e.losses} | meta: ${out.unidad.build.metaHecha || 'pendiente'}\n` : `- unidad: alta OK (${out.unidad.meta}@N${out.unidad.nivelMeta})\n`; }
    if (out.error) md += `- aviso: ${out.error}\n`;
    if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, md);
  } catch (e) {}
})();
