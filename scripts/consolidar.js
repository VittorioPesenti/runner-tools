'use strict';
// Consolida los artefactos cifrados (lotes res_N, compañeros res_c_N, top res_p_N, escaneo res_s_N)
// en estado/registro.enc (cifrado).
const fs = require('fs');
const path = require('path');
const Crypto = require('./crypto.js');

const OUT = process.env.OUT_DIR || '.trabajo';
const ART = path.join(OUT, 'artefactos');
const RAIZ = path.join(__dirname, '..');
const ESTADO = path.join(RAIZ, 'estado', 'registro.enc');
const KEY = process.env.STATE_KEY || '';

function buscar(dir) {
  const res = [];
  if (!fs.existsSync(dir)) return res;
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) res.push(...buscar(p));
    else if (/^res_(?:c_|p_|s_)?\d+\.json$/.test(f.name)) res.push(p);
  }
  return res;
}
function compactar(h) { const w = h.filter(x => x.ok).length; return { rondas: h.length, ok: w, no: h.length - w }; }

function agregarUnidad(p, b, fin) {
  const pr = b.proceso || null;
  const reg = p.unidades[b.nombre] || { nombre: b.nombre, id: b.id, look: b.look, meta: b.meta, nivelMeta: b.nivelMeta, procesos: [] };
  if (b.id != null) reg.id = b.id;
  reg.look = b.look || reg.look; reg.meta = b.meta || reg.meta; reg.nivelMeta = b.nivelMeta != null ? b.nivelMeta : reg.nivelMeta;
  reg.via = b.via || reg.via; reg.puntos = b.puntos != null ? b.puntos : reg.puntos; reg.arq = b.arq || reg.arq; reg.rasgos = b.rasgos || reg.rasgos;
  reg.build = b.build || reg.build;
  reg.ultimo = pr && pr.estado ? pr.estado : (b.inicio || reg.ultimo);
  if (pr) {
    reg.procesos = reg.procesos || [];
    reg.procesos.push({ fecha: fin || new Date().toISOString(), picks: (pr.picks || []).map(x => ({ nivel: x.nivel, pick: x.pick, motivo: x.motivo, bonus: (x.bonus || []).map(y => y.name) })), resumen: compactar(pr.hist || []) });
  }
  p.unidades[b.nombre] = reg;
  return reg;
}

(async () => {
  if (!KEY) throw new Error('config');
  let estado;
  if (fs.existsSync(ESTADO)) estado = JSON.parse(Crypto.decrypt(fs.readFileSync(ESTADO, 'utf8'), KEY));
  else estado = { perfiles: {}, hallazgos: [], errores: [] };
  estado.perfiles = estado.perfiles || {}; estado.hallazgos = estado.hallazgos || []; estado.errores = estado.errores || [];

  const archivos = buscar(ART).sort();
  console.log('Artefactos:', archivos.length);
  for (const f of archivos) {
    let out; try { out = JSON.parse(Crypto.decrypt(fs.readFileSync(f, 'utf8'), KEY)); } catch (e) { console.log('  artefacto ilegible'); continue; }
    const lote = out.lote || '?';
    const fin = out.fin || new Date().toISOString();

    // --- escaneo diario de candidatos (multi-perfil en un artefacto) ---
    if (out.tipo === 'scan' && Array.isArray(out.perfiles)) {
      let hits = 0, mejor = 0, n = 0;
      for (const blk of out.perfiles) {
        const u = blk.usuario; const p = estado.perfiles[u]; if (!p) continue;
        if (Array.isArray(blk.candidatos)) p.candidatos = blk.candidatos;
        p.ultima = fin;
        if (blk.topNuevo && !p.top) { p.top = true; p.topMotivo = blk.topMotivo || 'scan'; p.topDesde = new Date().toISOString(); }
        if (typeof blk.mejor === 'number' && blk.mejor > mejor) mejor = blk.mejor;
        for (const b of (blk.unidades || [])) { agregarUnidad(p, b, fin); hits++; }
        estado.perfiles[u] = p; n++;
      }
      console.log(`  S${lote}: ${n} perfiles | mejor ${mejor} | hits ${hits}`);
      continue;
    }

    const compa = out.tipo === 'compa' || out.tipo === 'top';
    const etiqueta = compa ? 'P' + out.idx : 'L' + lote;
    if (out.error && !out.perfil) { estado.errores.push(`${etiqueta}: ${out.error}`); console.log(`  ${etiqueta}: sin perfil`); continue; }
    if (!out.perfil || !out.perfil.usuario) { console.log(`  ${etiqueta}: sin perfil`); continue; }
    const u = out.perfil.usuario;
    const p = estado.perfiles[u] || { usuario: u, creado: out.perfil.creado || fin, unidades: {} };
    if (out.perfil.clave) {
      let clave = out.perfil.clave;
      try { clave = Crypto.decrypt(clave, KEY); } catch (e) { clave = p.clave || null; }
      p.clave = clave || p.clave || null;
    }
    if (out.perfil.coins != null) p.coins = out.perfil.coins;
    if (!compa) p.origen = `L${lote}`;
    p.ultima = fin;
    p.unidades = p.unidades || {};
    if (Array.isArray(out.candidatos)) p.candidatos = out.candidatos.map(x => ({ id: x.id, g: x.genero, n: x.n, s: x.stats1, score: x.score, pet: x.primerGrandeTipo || null, petNv: x.primerGrande || null, pts: x.puntos, arq: x.arq }));
    const unidades = out.unidades || (out.unidad ? [out.unidad] : []);
    if (out.hallazgo) {
      const h = estado.hallazgos.find(h => h.perfil === u && h.id === out.hallazgo.id);
      const uni = unidades.find(x => x.id === out.hallazgo.id);
      if (!h) estado.hallazgos.push({ perfil: u, id: out.hallazgo.id, tipo: out.hallazgo.primerGrandeTipo, nivel: out.hallazgo.primerGrande, stats1: out.hallazgo.stats1, unidad: uni ? uni.nombre : null, fecha: fin });
      else if (uni && !h.unidad) h.unidad = uni.nombre;
    }
    for (const b of unidades) agregarUnidad(p, b, fin);
    estado.perfiles[u] = p;
    const resTxt = unidades.map(x => { const e = p.unidades[x.nombre].ultimo; return `unidad N${e.level} ${e.wins}-${e.losses} pts=${x.puntos} meta=${(x.build && x.build.metaHecha) || 'pendiente'}`; }).join(' + ');
    console.log(`  ${etiqueta}: ${unidades.length ? resTxt : (out.hallazgo ? 'hallazgo ' + out.hallazgo.primerGrandeTipo + '@N' + out.hallazgo.primerGrande : 'sin hallazgo')}`);
  }

  // Marcar automáticamente como "top" todo perfil cuyo mejor registro sea 20-0 o 19-1
  for (const p of Object.values(estado.perfiles)) {
    const us = Object.values(p.unidades || {});
    const mejor = us.slice().sort((a, b) => (b.ultimo.wins - a.ultimo.wins) || (a.ultimo.losses - b.ultimo.losses))[0];
    if (!mejor) continue;
    const w = mejor.ultimo.wins, l = mejor.ultimo.losses;
    if ((w === 20 && l === 0) || (w === 19 && l === 1)) { if (!p.top) { p.top = true; p.topMotivo = w + '-' + l; p.topDesde = new Date().toISOString(); } }
  }
  fs.mkdirSync(path.dirname(ESTADO), { recursive: true });
  fs.writeFileSync(ESTADO, Crypto.encrypt(JSON.stringify(estado, null, 2), KEY) + '\n');

  const ps = Object.values(estado.perfiles);
  let total = 0, tops = 0;
  for (const p of ps) { if (p.top) tops++; total += Object.keys(p.unidades || {}).length; }
  const md = `### Resumen\n- perfiles totales: ${ps.length}\n- perfiles top: ${tops}\n- unidades totales: ${total}\n`;
  console.log(`Resumen: perfiles ${ps.length} | top ${tops} | unidades ${total}`);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
})().catch(e => { console.error('ERROR:', e && e.message || e); process.exit(1); });
