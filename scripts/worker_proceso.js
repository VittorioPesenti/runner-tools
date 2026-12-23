'use strict';
// Procesa todas las unidades guardadas en estado/registro.enc (cifrado).
const fs = require('fs');
const path = require('path');
const api = require('./net.js');
const L = require('./lib.js');
const Crypto = require('./crypto.js');

const env = process.env;
const PASS = env.APP_PASS || '';
const KEY = env.STATE_KEY || '';
const RAIZ = path.join(__dirname, '..');
const ESTADO = path.join(RAIZ, 'estado', 'registro.enc');
const bool = (v, def) => v === undefined || v === '' ? def : !/^(0|no|false|off)$/i.test(String(v));
const EXTRA = bool(env.USAR_EXTRA, true);
const MAX_R = Number(env.MAX_RONDAS || 20);
const MUESTRAS = Number(env.MUESTRAS || 100);
const SOLO = (env.SOLO_PERFIL || '').trim();
const SOLO_ESTADO = bool(env.SOLO_ESTADO, false);
const SOLO_TOP = bool(env.SOLO_TOP, true);

(async () => {
  if (!PASS || !KEY) throw new Error('config');
  if (!fs.existsSync(ESTADO)) { console.log('sin registro'); return; }
  const estado = JSON.parse(Crypto.decrypt(fs.readFileSync(ESTADO, 'utf8'), KEY));
  const sim = await L.cargarSim();
  const perfiles = Object.entries(estado.perfiles || {});
  let pi = 0;
  for (const [usuario, p] of perfiles) {
    pi++;
    if (SOLO && SOLO.toLowerCase() !== usuario.toLowerCase()) continue;
    if (SOLO_TOP && !p.top) continue;
    const nombres = Object.keys(p.unidades || {});
    if (!nombres.length) continue;
    let cli;
    try { cli = await api.conectar(usuario, PASS); } catch (e) { console.log(`P${pi}: error de sesión (${e.status || '?'})`); continue; }
    console.log(`P${pi}: ${nombres.length} unidad/es`);
    let ui = 0;
    for (const nombre of nombres) {
      ui++;
      const br = p.unidades[nombre];
      let st;
      try { st = await cli.get(api.EP.unit + encodeURIComponent(nombre)); } catch (e) { console.log(`  [P${pi}U${ui}] error estado`); continue; }
      const build = br.build || L.buildInicial(sim, st);
      build.name = nombre;
      L.sincronizar(build, st);
      console.log(`  [P${pi}U${ui}] inicio N${st.level} ${st.hp}hp ${st.str}/${st.agi}/${st.spd} xp ${st.xp}/${st.xpNeeded} rest ${st.fights} fallos ${st.wounds} pend ${st.pendingUp} | ${st.wins}-${st.losses}`);
      const ev = await L.registrarEvento(cli, nombre);
      let r = { estado: st, hist: [], picks: [] };
      if (!SOLO_ESTADO) {
        try { r = await L.procesarUnidad(cli, sim, nombre, build, { usarExtra: EXTRA, maxRondas: MAX_R, muestras: MUESTRAS, log: (s) => console.log(s), tag: `P${pi}U${ui}` }); }
        catch (e) { console.log(`  [P${pi}U${ui}] error: ${e.message}`); estado.errores = estado.errores || []; estado.errores.push(`P${pi}U${ui}: ${e.message}`); }
      }
      br.build = build; br.ultimo = r.estado || st; br.ultima = new Date().toISOString(); br.evento = ev;
      br.procesos = br.procesos || [];
      if (r.picks.length || r.hist.length) {
        const w = r.hist.filter(x => x.ok).length;
        br.procesos.push({ fecha: br.ultima, picks: r.picks.map(x => ({ nivel: x.nivel, pick: x.pick, motivo: x.motivo, bonus: (x.bonus || []).map(y => y.name) })), resumen: { rondas: r.hist.length, ok: w, no: r.hist.length - w, estado: { level: r.estado.level, hp: r.estado.hp, str: r.estado.str, agi: r.estado.agi, spd: r.estado.spd, xp: r.estado.xp, xpNeeded: r.estado.xpNeeded, wins: r.estado.wins, losses: r.estado.losses, wounds: r.estado.wounds, fights: r.estado.fights } } });
      }
      p.candidatos = p.candidatos;
      const e = br.ultimo;
      console.log(`  [P${pi}U${ui}] fin N${e.level} ${e.hp}hp ${e.str}/${e.agi}/${e.spd} ${e.wins}-${e.losses} rest ${e.fights} fallos ${e.wounds} meta=${build.metaHecha || 'pendiente'}`);
    }
  }
  fs.writeFileSync(ESTADO, Crypto.encrypt(JSON.stringify(estado, null, 2), KEY) + '\n');
  let unidades = 0, m3 = 0, m4 = 0;
  for (const p of Object.values(estado.perfiles || {})) for (const u of Object.values(p.unidades || {})) { unidades++; if (u.build && u.build.metaHecha === 'V3') m3++; if (u.build && u.build.metaHecha === 'V4') m4++; }
  console.log(`Resumen: perfiles ${Object.keys(estado.perfiles || {}).length} | unidades ${unidades} | V3 ${m3} V4 ${m4}`);
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, `### Resumen\n- perfiles: ${Object.keys(estado.perfiles || {}).length}\n- unidades: ${unidades}\n- metas: V3 ${m3} · V4 ${m4}\n`);
})().catch(e => { console.error('ERROR:', e && e.stack || e); process.exit(1); });
