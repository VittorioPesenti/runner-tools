'use strict';
// Cifrado simétrico (PBKDF2-SHA256 200k + AES-256-CBC, formato OpenSSL "Salted__").
const fs = require('fs');
const crypto = require('crypto');
function getKey() {
  const key = process.env.STATE_KEY || '';
  if (!key) throw new Error('config');
  return key;
}
function decrypt(rawB64, key = getKey()) {
  const buf = Buffer.from(String(rawB64).replace(/\s+/g, ''), 'base64');
  if (buf.length < 24 || buf.slice(0, 8).toString('latin1') !== 'Salted__') throw new Error('formato');
  const salt = buf.slice(8, 16), ct = buf.slice(16);
  const kiv = crypto.pbkdf2Sync(key, salt, 200000, 48, 'sha256');
  const d = crypto.createDecipheriv('aes-256-cbc', kiv.slice(0, 32), kiv.slice(32, 48));
  return Buffer.concat([d.update(ct), d.final()]).toString('utf8');
}
function encrypt(text, key = getKey()) {
  const salt = crypto.randomBytes(8);
  const kiv = crypto.pbkdf2Sync(key, salt, 200000, 48, 'sha256');
  const c = crypto.createCipheriv('aes-256-cbc', kiv.slice(0, 32), kiv.slice(32, 48));
  const ct = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return Buffer.concat([Buffer.from('Salted__'), salt, ct]).toString('base64');
}
module.exports = { decrypt, encrypt };
