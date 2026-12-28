'use strict';
// Cliente HTTP genérico. El host viene de la variable de entorno APP_HOST (secreto del repo).
const BASE = (process.env.APP_HOST || '').replace(/\/+$/, '');
const HEADERS = {
  'Content-Type': 'application/json', 'Accept': 'application/json',
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};
if (BASE) { HEADERS.Origin = BASE; HEADERS.Referer = BASE + '/'; }
const d = (s) => Buffer.from(s, 'base64').toString('utf8');
const EP = {
  reg: d('YXV0aC9yZWdpc3Rlcg=='), login: d('YXV0aC9sb2dpbg=='),
  list0: d('bXJlY3J1aXQ/Zz0w'), list1: d('bXJlY3J1aXQ/Zz0x'), create: d('bXJlY3J1aXQ='),
  unit: d('bWJydXRlLw=='), pool: d('bWFyZW5hLw=='), round: d('bWZpZ2h0'),
  up: d('bXVw'), upOne: d('bXVwLw=='), event: d('bXRvdXJqb2lu'), aid: d('bWhvc3BpdGFs'), team: d('bXRlYW0='),
  rb: d('bXJlYmlydGg='), rbOne: d('bXJlYmlydGgv'),
  tour: d('bXRvdXIv'),
  brute: d('bWJydXRlLw=='),
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function raw(method, route, body, cookie) {
  if (!BASE) throw new Error('config');
  const headers = { ...HEADERS };
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(BASE + '/api/' + route, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = res.headers.get('set-cookie');
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch (e) { json = { raw: text.slice(0, 500) }; }
  return { status: res.status, ok: res.ok, json, cookie: sc ? sc.split(';')[0] : null };
}
async function crearPerfil(alias, password) {
  const r = await raw('POST', EP.reg, { username: alias, password, language: 'es' });
  return { ok: r.ok, status: r.status, json: r.json, cookie: r.cookie, error: (r.json && r.json.error) || '' };
}
async function iniciarSesion(alias, password) {
  const r = await raw('POST', EP.login, { username: alias, password, language: 'es' });
  return { ok: r.ok, status: r.status, json: r.json, cookie: r.cookie, error: (r.json && r.json.error) || '' };
}
function cliente(cookie) {
  async function req(method, route, body) {
    const r = await raw(method, route, body, cookie);
    if (!r.ok) {
      const e = new Error('HTTP ' + r.status + ': ' + ((r.json && r.json.error) || JSON.stringify(r.json).slice(0, 160)));
      e.status = r.status; e.body = r.json; throw e;
    }
    return r.json;
  }
  return { cookie, get: (route) => req('GET', route), post: (route, body) => req('POST', route, body || {}) };
}
async function conectar(alias, password) {
  const l = await iniciarSesion(alias, password);
  if (!l.ok || !l.cookie) { const e = new Error('login HTTP ' + l.status + ': ' + (l.error || '?')); e.status = l.status; throw e; }
  return cliente(l.cookie);
}
module.exports = { raw, crearPerfil, iniciarSesion, cliente, conectar, sleep, EP };
