'use strict';
// Núcleo: construcción del modelo de una unidad, política de mejoras y ejecución de rondas.
const path = require('path');
const { pathToFileURL } = require('url');
const D = require('./datos.js');
const { EP } = require('./net.js');

const ARMAS = D.armas, SUPERS = D.supers, BOOST = D.boost, BUENA = D.buena, UTIL = D.util, TAL = D.talentos, EF = D.efectos, T = D.t;
let SIM = null;
async function cargarSim() { if (!SIM) SIM = await import(pathToFileURL(path.join(__dirname, 'sim.mjs')).href); return SIM; }

function sincronizar(build, st) {
  build.level = st.level; build.str = st.str; build.agi = st.agi; build.spd = st.spd; build.hp = st.hp;
  if (Array.isArray(st.sk)) build.skills = st.sk.slice();
  return build;
}

const RIVAL_PERFIL = new Map();
const esperar = (ms) => new Promise(r => setTimeout(r, ms));
async function perfilRival(api, nombre) {
  if (RIVAL_PERFIL.has(nombre)) return RIVAL_PERFIL.get(nombre);
  for (let t = 0; t < 2; t++) {
    try { const p = await api.get(EP.brute + encodeURIComponent(nombre)); if (RIVAL_PERFIL.size < 4000) RIVAL_PERFIL.set(nombre, p); return p; }
    catch (e) { if (t === 0) await esperar(350); }
  }
  return null;
}
function specRivalPublico(sim, r, p) {
  const gen = sim.buildBrute(r.id, r.level);
  const b = {
    id: r.id, name: r.name, level: p.level, str: p.str, agi: p.agi, spd: p.spd, hp: p.hp,
    weapons: (gen.weapons || []).slice(), supers: [], pets: [], damageCoef: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    armor: 0, armorLevel: 0, counter: 0, riposte: 0, combo: 0, parry: 0, dodge: 0, disarm: 0, accuracy: 0, shield: 0,
    vandal: false, heavy: false, survival: false,
  };
  if (p.big !== null && p.big !== undefined) b.pets.push(p.big === 1 ? 4 : 3);
  for (let i = 0; i < (p.dogs || 0); i++) b.pets.push(0);
  for (const id of (p.sk || [])) { const nm = D.skn[id]; if (nm) aplicarBonus(b, { kind: '', name: nm }); }
  return sim.makeSpec(b);
}

function buildInicial(sim, state) {
  const g = sim.buildBrute(state.id, 1);
  const b = {
    id: state.id, level: state.level, str: state.str, agi: state.agi, spd: state.spd, hp: state.hp,
    weapons: g.weapons.slice(), supers: g.supers.slice(), pets: g.pets.slice(), damageCoef: g.damageCoef.slice(),
    armor: g.armor, armorLevel: g.armorLevel || 0, counter: g.counter, riposte: g.riposte, combo: g.combo,
    parry: g.parry, dodge: g.dodge, disarm: g.disarm, accuracy: g.accuracy, shield: g.shield,
    vandal: !!g.vandal, heavy: !!g.heavy, survival: !!g.survival, skills: (state.sk || []).slice(),
  };
  if (b.pets.includes(3)) b.metaHecha = 'V3';
  if (b.pets.includes(4)) b.metaHecha = 'V4';
  return b;
}

function specDe(sim, b) {
  return sim.makeSpec({
    id: b.id, name: b.name || 'x', level: b.level, force: b.str, agility: b.agi, speed: b.spd, hp: b.hp,
    weapons: b.weapons || [], supers: b.supers || [], pets: b.pets || [],
    damageCoef: b.damageCoef || [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    armor: b.armor || 0, counter: b.counter || 0, riposte: b.riposte || 0, combo: b.combo || 0,
    parry: b.parry || 0, dodge: b.dodge || 0, disarm: b.disarm || 0, accuracy: b.accuracy || 0, shield: b.shield || 0,
    vandal: !!b.vandal, heavy: !!b.heavy, survival: !!b.survival,
  });
}

function aplicarBonus(b, bonus) {
  if (!bonus) return;
  const kind = bonus.kind || ''; const name = bonus.name || '';
  if (kind === T.arma) {
    const id = ARMAS[name];
    if (id !== undefined && !b.weapons.includes(id)) b.weapons.push(id);
    return;
  }
  if (kind === T.fam) {
    let id; const n = name.toLowerCase();
    if (n.includes(T.perro)) id = n.includes(T.perroB) ? 1 : n.includes(T.perroC) ? 2 : 0;
    else if (n.includes(T.m3)) id = 3;
    else if (n.includes(T.m4)) id = 4;
    if (id !== undefined) { b.pets.push(id); if (id === 3) b.metaHecha = 'V3'; if (id === 4) b.metaHecha = 'V4'; }
    return;
  }
  if (BOOST.includes(name)) return;
  const ef = EF[name];
  if (ef === 'dmg1') { b.damageCoef[1] += 0.5; return; }
  if (ef === 'dmg0') { b.damageCoef[0] += 1; return; }
  if (ef === 'armor2') { b.armor += 2; return; }
  if (ef === 'armor5') { b.armor += 5; b.armorLevel = (b.armorLevel || 0) + 1; return; }
  if (ef === 'shield') { b.parry += 45; b.shield = 1; return; }
  if (ef === 'counter') { b.counter += 1; return; }
  if (ef === 'riposte') { b.riposte += 20; return; }
  if (ef === 'combo') { b.combo += 20; return; }
  if (ef === 'accuracy') { b.accuracy += 25; return; }
  if (ef === 'dodge') { b.dodge += 30; return; }
  if (ef === 'vandal') { b.vandal = true; return; }
  if (ef === 'disarm') { b.disarm += 60; return; }
  if (ef === 'heavy') { b.heavy = true; return; }
  if (ef === 'survival') { b.survival = true; return; }
  if (SUPERS[name] !== undefined) { if (!b.supers.includes(SUPERS[name])) b.supers.push(SUPERS[name]); return; }
  if (!TAL.includes(name)) { b.extras = b.extras || []; if (!b.extras.includes(name)) b.extras.push(name); }
}

// Devuelve { pick, motivo } donde motivo es un código corto (no imprime nombres).
// Tope de armas: hasta 4; con 4 o más ya se prefieren habilidades o stats.
const MAX_ARMAS = 4;
function elegirPick(up, build, st) {
  const opts = (up && (up.options || (up.up && up.up.options))) || [];
  const bonusOpt = opts.find(o => o.pick === 'bonus');
  const statOpt = opts.find(o => o.pick === 'stat');
  if (!bonusOpt && !statOpt) return { pick: 'bonus', motivo: 'simple' };
  if (!bonusOpt) return { pick: 'stat', motivo: 'stat' };
  if (!statOpt) return { pick: 'bonus', motivo: 'simple' };
  const bonus = bonusOpt.bonus || [];
  for (const x of bonus) { const nm = (x.name || '').toLowerCase(); if (nm.includes(T.m3) || nm.includes(T.m4)) return { pick: 'bonus', motivo: 'meta' }; }
  for (const x of bonus) if (BOOST.includes(x.name)) return { pick: 'bonus', motivo: 'boost' };
  for (const x of bonus) if ((x.kind || '') === 'Habilidad' || BUENA.includes(x.name) || SUPERS[x.name] !== undefined || UTIL.includes(x.name) || TAL.includes(x.name)) return { pick: 'bonus', motivo: 'hab' };
  const esArma = bonus.length > 0 && bonus.every(x => (x.kind || '') === T.arma);
  if (esArma) {
    const id = ARMAS[bonus[0].name || ''];
    const ya = id !== undefined && (build.weapons || []).includes(id);
    const sinArmas = (st.sk || []).includes(6) || (build.damageCoef && build.damageCoef[0] > 1);
    const n = (build.weapons || []).length;
    if (!ya && n < MAX_ARMAS && !sinArmas) return { pick: 'bonus', motivo: 'arma' };
    return { pick: 'stat', motivo: 'stat' };
  }
  const esPerro = bonus.length > 0 && bonus.every(x => (x.kind || '') === T.fam && (x.name || '').toLowerCase().includes(T.perro));
  if (esPerro) {
    if ((st.dogs || 0) < 1 && build.str >= build.agi) return { pick: 'bonus', motivo: 'comp' };
    return { pick: 'stat', motivo: 'stat' };
  }
  for (const x of bonus) if (UTIL.includes(x.name)) return { pick: 'bonus', motivo: 'extra' };
  return { pick: 'stat', motivo: 'stat' };
}

async function registrarEvento(api, nombre, on = true) {
  try { const r = await api.post(EP.event, { name: nombre, on }); return on ? !!(r && r.registered !== false) : true; } catch (e) { return false; }
}

// Ejecuta las rondas disponibles de una unidad (arena, subidas, recuperación extra).
async function procesarUnidad(api, sim, nombre, build, opts = {}) {
  const enc = encodeURIComponent;
  const log = opts.log || (() => {});
  const tag = opts.tag || 'u';
  const maxRondas = opts.maxRondas != null ? opts.maxRondas : 20;
  const muestras = opts.muestras || 100;
  const reserva = Number(opts.reserva || 0);
  const hist = []; const picks = [];
  let st = await api.get(EP.unit + enc(nombre));
  sincronizar(build, st);
  let rondas = 0, extraLocal = 0, seg = 0;
  while (seg++ < 100) {
    // Campeón de torneo: elegir "mismo futuro" para renacer (vuelve a Nv 1) y seguir su ruta conocida
    if (st.rebirth) {
      try {
        const rb = await api.get(EP.rbOne + enc(nombre));
        if (rb && rb.pending) {
          await api.post(EP.rb, { name: nombre, same: true });
          hist.push({ rival: '(renacer)', rivalId: null, rivalLv: null, id: null, seed: null, est: null, ok: true, renacer: true, level: 1, xp: 0, xpNeeded: 1, wounds: 0, fightsLeft: 10 });
          log(`  [${tag}] campeón: renace con el mismo futuro`);
        }
        st = await api.get(EP.unit + enc(nombre));
        sincronizar(build, st);
        if (rb && rb.pending) continue;
      } catch (e) { log(`  [${tag}] renacer error: ${e.message}`); }
    }
    if (st.pendingUp) {
      const upj = await api.get(EP.upOne + enc(nombre));
      if (!upj || !upj.up) { st = await api.get(EP.unit + enc(nombre)); sincronizar(build, st); continue; }
      const dec = elegirPick(upj.up, build, st);
      const opciones = upj.up.options || [];
      const elegida = opciones.find(o => o.pick === dec.pick) || opciones[0] || {};
      const pk = elegida.pick || dec.pick;
      await api.post(EP.up, { name: nombre, pick: pk });
      if (pk === 'bonus') for (const b of (elegida.bonus || [])) aplicarBonus(build, b);
      st = await api.get(EP.unit + enc(nombre));
      sincronizar(build, st);
      picks.push({ nivel: upj.up.level, pick: pk, motivo: dec.motivo, bonus: elegida.bonus || [], statsOpcion: elegida.stats || [], despues: { hp: st.hp, str: st.str, agi: st.agi, spd: st.spd, sk: st.sk }, meta: build.metaHecha || null });
      log(`  [${tag}] nivel ${upj.up.level}: ${pk} (${dec.motivo}) -> ${st.hp}hp ${st.str}/${st.agi}/${st.spd}`);
      continue;
    }
    if (st.fights > 0 && st.wounds < 3 && !st.shut) {
      if (rondas >= maxRondas) break;
      const me = specDe(sim, build);
      const pool = await api.get(EP.pool + enc(nombre));
      if (!pool.fights) break;
      const cand = pool.rivals.map(r => ({ r, poder: (r.level || 0) * 1000 + ((r.hp || 0) / 12 + (r.str || 0) + (r.agi || 0) + (r.spd || 0)) }));
      let opciones = cand;
      if (opts.evitar && opts.evitar.size) {
        const limpias = cand.filter(c => !opts.evitar.has(c.r.name));
        if (limpias.length) opciones = limpias;
      }
      const perfiles = opts.perfilRival === false ? opciones.map(() => null) : await Promise.all(opciones.map(c => perfilRival(api, c.r.name)));
      for (let i = 0; i < opciones.length; i++) {
        const c = opciones[i]; const p = perfiles[i];
        let g;
        if (p) g = specRivalPublico(sim, c.r, p);
        else {
          g = sim.specFromId(c.r.id, c.r.level, 'x');
          if (c.r.str != null) { g.force = c.r.str; g.agility = c.r.agi; g.speed = c.r.spd; g.lifeMax = ((c.r.hp - 50) / 6) - (g.lvl * 0.25); }
        }
        c.g = g; c.real = !!p;
        c.wr = sim.winrate(me, g, muestras) - (p ? 0 : 0.02);
      }
      // Re-evaluar con más muestras a los mejores candidatos para reducir el ruido del Monte Carlo.
      opciones.sort((a, b) => (b.wr - a.wr) || (a.poder - b.poder));
      const finalistas = opciones.slice(0, Math.min(3, opciones.length));
      const muestrasFin = Math.max(muestras * 3, 300);
      for (const c of finalistas) c.wr = sim.winrate(me, c.g, muestrasFin) - (c.real ? 0 : 0.02);
      finalistas.sort((a, b) => (b.wr - a.wr) || (a.poder - b.poder));
      const top = finalistas[0];
      let res;
      try { res = await api.post(EP.round, { name: nombre, n: top.r.n }); } catch (e) { log(`  [${tag}] error ronda: ${e.message}`); break; }
      const st2 = await api.get(EP.unit + enc(nombre));
      const ok = st2.wins > st.wins;
      hist.push({ rival: top.r.name, rivalId: top.r.id, rivalLv: top.r.level, id: res.fightId, seed: res.seed, est: +top.wr.toFixed(2), ok, level: st2.level, xp: st2.xp, xpNeeded: st2.xpNeeded, wounds: st2.wounds, fightsLeft: st2.fights });
      log(`  [${tag}] ronda: ${ok ? 'OK' : 'NO'} (nv${top.r.level}, est ${(top.wr * 100).toFixed(0)}%) -> N${st2.level} xp ${st2.xp}/${st2.xpNeeded} rest ${st2.fights} fallos ${st2.wounds}`);
      st = st2; sincronizar(build, st); rondas++;
      continue;
    }
    if (opts.usarExtra && st.canHospital && !st.hospUsed && st.coins - st.hospCost >= reserva && extraLocal < 1) {
      try {
        await api.post(EP.aid, { name: nombre });
        extraLocal++; log(`  [${tag}] extra aplicado (${st.hospCost})`);
        st = await api.get(EP.unit + enc(nombre)); sincronizar(build, st); continue;
      } catch (e) { log(`  [${tag}] extra falló: ${e.message}`); break; }
    }
    break;
  }
  return { estado: st, hist, picks };
}

module.exports = { cargarSim, buildInicial, sincronizar, specDe, aplicarBonus, elegirPick, registrarEvento, procesarUnidad };
