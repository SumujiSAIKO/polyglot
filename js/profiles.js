/* Polyglot profiles: username + password profiles stored on this device,
   quick switching, saved programs, and share files/codes. */
(function (G) {
'use strict';
const P = G.Polyglot = G.Polyglot || {};
const KEY = 'polyglot.v1.users', UNLOCKED = 'polyglot.v1.unlocked', CURRENT = 'polyglot.v1.current';
const ITER = 150000;

const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
const store = users => { try { localStorage.setItem(KEY, JSON.stringify(users)); } catch (e) { throw new Error('This browser is not letting Polyglot save (private window or storage blocked).'); } };
const ss = {
  get: k => { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
  set: (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) { /* blocked */ } },
  del: k => { try { sessionStorage.removeItem(k); } catch (e) { /* blocked */ } } };
const hex = buf => Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
const unhex = h => new Uint8Array(h.match(/../g).map(x => parseInt(x, 16)));
const canon = u => String(u || '').trim().toLowerCase();

async function hashPassword(password, saltHex, iter) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(saltHex), iterations: iter }, key, 256);
  return hex(bits);
}
const sessionList = () => { try { return JSON.parse(ss.get(UNLOCKED)) || []; } catch (e) { return []; } };

const Profiles = {
  list() { return Object.values(load()).map(u => u.display).sort((a, b) => a.localeCompare(b)); },
  exists(name) { return !!load()[canon(name)]; },
  async register(name, password, settings) {
    const id = canon(name);
    if (!/^[a-z0-9_.\- ]{2,32}$/.test(id)) throw new Error('Usernames are 2–32 letters, numbers, spaces, dots, dashes or underscores.');
    if (String(password).length < 4) throw new Error('Pick a password of at least 4 characters.');
    const users = load();
    if (users[id]) throw new Error('That username is already registered on this device.');
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    users[id] = { display: String(name).trim(), salt, iter: ITER, hash: await hashPassword(password, salt, ITER),
      settings: P.normalize(settings), programs: {}, created: new Date().toISOString() };
    store(users); this.unlock(id); return users[id];
  },
  async login(name, password) {
    const id = canon(name), u = load()[id];
    if (!u) throw new Error('No profile called "' + name + '" on this device.');
    if (await hashPassword(password, u.salt, u.iter) !== u.hash) throw new Error('Wrong password.');
    this.unlock(id); return u;
  },
  async changePassword(name, oldPw, newPw) {
    await this.login(name, oldPw);
    const users = load(), u = users[canon(name)];
    u.salt = hex(crypto.getRandomValues(new Uint8Array(16))); u.hash = await hashPassword(newPw, u.salt, u.iter);
    store(users);
  },
  unlock(id) { const l = sessionList(); if (!l.includes(id)) l.push(id); ss.set(UNLOCKED, JSON.stringify(l)); ss.set(CURRENT, id); },
  isUnlocked(name) { return sessionList().includes(canon(name)); },
  lock(name) { const id = canon(name); ss.set(UNLOCKED, JSON.stringify(sessionList().filter(x => x !== id))); if (ss.get(CURRENT) === id) ss.del(CURRENT); },
  lockAll() { ss.del(UNLOCKED); ss.del(CURRENT); },
  current() { const id = ss.get(CURRENT); return id && this.isUnlocked(id) ? (load()[id] || null) : null; },
  switchTo(name) { if (!this.isUnlocked(name)) return null; ss.set(CURRENT, canon(name)); return load()[canon(name)]; },
  signOutCurrent() { ss.del(CURRENT); },
  get(name) { return load()[canon(name)] || null; },
  saveSettings(name, settings) { const users = load(), u = users[canon(name)]; if (!u) return; u.settings = settings; store(users); },
  remove(name) { const users = load(); delete users[canon(name)]; store(users); },

  /* programs */
  programs(name) { const u = this.get(name); return u ? Object.values(u.programs).sort((a, b) => b.saved.localeCompare(a.saved)) : []; },
  saveProgram(name, prog) {
    const users = load(), u = users[canon(name)]; if (!u) throw new Error('Sign in to save programs.');
    prog.id = prog.id || 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    prog.saved = new Date().toISOString();
    u.programs[prog.id] = prog; store(users); return prog;
  },
  deleteProgram(name, id) { const users = load(), u = users[canon(name)]; if (u) { delete u.programs[id]; store(users); } },

  /* moving a profile to another device */
  exportProfile(name) { const u = this.get(name); return JSON.stringify({ format: 'polyglot-profile', version: 1, profile: u }, null, 1); },
  importProfile(text) {
    const d = JSON.parse(text);
    if (d.format !== 'polyglot-profile' || !d.profile || !d.profile.hash) throw new Error('That is not a Polyglot profile file.');
    const users = load(), id = canon(d.profile.display);
    if (users[id]) throw new Error('A profile called "' + d.profile.display + '" already exists on this device.');
    d.profile.settings = P.normalize(d.profile.settings); users[id] = d.profile; store(users);
    return d.profile.display;
  },
};

/* ---- sharing programs: a .poly file or a copy-paste code ---- */
function packProgram(prog) {
  return { format: 'polyglot-program', version: 1, name: prog.name, author: prog.author || 'guest',
    semantics: prog.semantics, ast: prog.ast, saved: new Date().toISOString() };
}
function toCode(prog) {
  const json = JSON.stringify(packProgram(prog));
  const bytes = new TextEncoder().encode(json); let bin = '';
  bytes.forEach(b => { bin += String.fromCharCode(b); });
  return 'POLYGLOT1:' + btoa(bin);
}
function readShared(text) {
  text = String(text || '').trim();
  let json = text;
  if (text.startsWith('POLYGLOT1:')) {
    const bin = atob(text.slice(10).replace(/\s+/g, ''));
    json = new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
  }
  const d = JSON.parse(json);
  if (d.format !== 'polyglot-program' || !d.ast || d.ast.type !== 'Program') throw new Error('That is not a Polyglot program.');
  return d;
}

Object.assign(P, { Profiles, packProgram, toCode, readShared });
})(typeof window !== 'undefined' ? window : globalThis);
