/* Polyglot app: editor, settings tabs, profile switching and sharing. */
(function () {
'use strict';
const P = window.Polyglot, Pr = P.Profiles;
const $ = s => document.querySelector(s);
const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props || {}); kids.forEach(k => e.append(k)); return e; };
const clone = o => JSON.parse(JSON.stringify(o));
const GUEST_KEY = 'polyglot.v1.guest';

let user = null;                                   // display name, or null for Guest
let settings = loadGuest();
let program = { id: null, name: 'Untitled', author: null, semantics: null, ast: null };
let lastGood = null;                               // last program tree that parsed cleanly
let checkTimer = null;

function loadGuest() { try { return P.normalize(JSON.parse(localStorage.getItem(GUEST_KEY))); } catch (e) { return P.defaultSettings('python'); } }
function persistSettings() {
  try { if (user) Pr.saveSettings(user, settings); else localStorage.setItem(GUEST_KEY, JSON.stringify(settings)); } catch (e) { /* storage blocked */ }
}
// In-page yes/no question (browser pop-ups are blocked in some hosts).
function ask(title, msg, yes) {
  return new Promise(resolve => {
    const d = $('#askDlg'); $('#askTitle').textContent = title; $('#askMsg').textContent = msg || ''; $('#askYes').textContent = yes || 'OK';
    d.onclose = () => resolve(d.returnValue === 'yes');
    d.returnValue = ''; d.showModal();
  });
}
const framed = (() => { try { return window.self !== window.top; } catch (e) { return true; } })();
function showText(title, text, hint) {
  $('#textTitle').textContent = title; $('#textBody').value = text;
  $('#textHint').textContent = hint || 'Copy the text below and paste it into a file or message.';
  $('#textDlg').showModal();
}
$('#textCopy').onclick = async () => {
  try { await navigator.clipboard.writeText($('#textBody').value); $('#textCopy').textContent = 'Copied ✓'; setTimeout(() => { $('#textCopy').textContent = 'Copy'; }, 1500); }
  catch (e) { $('#textBody').select(); }
};
const draftKey = () => 'polyglot.v1.draft.' + (user ? user.toLowerCase() : 'guest');

/* ---------------- editor ---------------- */
const code = $('#code'), gutter = $('#gutter');
function setCode(text) { code.value = text; updateGutter(); }
function updateGutter() {
  const n = code.value.split('\n').length;
  let s = ''; for (let i = 1; i <= n; i++) s += i + '\n';
  gutter.textContent = s; gutter.scrollTop = code.scrollTop;
}
code.addEventListener('scroll', () => { gutter.scrollTop = code.scrollTop; });
code.addEventListener('input', () => { updateGutter(); clearTimeout(checkTimer); checkTimer = setTimeout(check, 350); });
code.addEventListener('keydown', e => {
  const unit = settings.syntax.indentUnit === 'tab' ? '\t' : ' '.repeat(+settings.syntax.indentUnit || 4);
  if (e.key === 'Tab') { e.preventDefault(); document.execCommand('insertText', false, unit); }
  if (e.key === 'Enter' && !e.shiftKey) {
    const before = code.value.slice(0, code.selectionStart);
    const line = before.slice(before.lastIndexOf('\n') + 1);
    let ind = (line.match(/^[ \t]*/) || [''])[0];
    if (/[:{]\s*$/.test(line)) ind += unit;
    e.preventDefault(); document.execCommand('insertText', false, '\n' + ind);
  }
});

function status(msg, kind) { const s = $('#status'); s.textContent = msg || ''; s.className = 'status' + (kind ? ' ' + kind : ''); }
function parseEditor(quiet) {
  try {
    const ast = P.parse(code.value, settings);
    lastGood = ast; program.ast = ast;
    if (!quiet) status('');
    return ast;
  } catch (e) {
    status((e.line ? 'Line ' + e.line + ': ' : '') + e.message, 'err');
    return null;
  }
}
function check() {
  const ast = parseEditor();
  if (ast) { saveDraft(); updatePeek(); status('✓ Reads fine', 'ok'); }
}
function saveDraft() {
  try { localStorage.setItem(draftKey(), JSON.stringify({ name: $('#progName').value, author: program.author, semantics: program.semantics, ast: program.ast, id: program.id })); } catch (e) { /* storage full */ }
}
function show(ast) { if (ast) setCode(P.render(ast, settings)); updatePeek(); }
// Rewrites the editor in new settings. Reads the text with the OLD settings first.
function applySettings(next) {
  const ast = parseEditor(true) || lastGood;
  settings = P.normalize(next);
  persistSettings();
  if (ast) show(ast);
  else status('The editor has an error, so it was not rewritten. Fix it and press “Tidy to my style”.', 'err');
  refreshRows();
  updateRunWith();
}
function loadProgram(p, note) {
  program = { id: p.id || null, name: p.name || 'Untitled', author: p.author || null, semantics: p.semantics || null, ast: p.ast };
  lastGood = p.ast;
  $('#progName').value = program.name;
  show(p.ast);
  const n = $('#notice');
  if (note) { n.innerHTML = ''; n.append(note); n.hidden = false; } else n.hidden = true;
  $('#output').textContent = '';
  updateRunWith(); saveDraft(); status('');
}

/* ---------------- running ---------------- */
function updateRunWith() {
  const foreign = program.semantics && JSON.stringify(program.semantics) !== JSON.stringify(settings.semantics);
  $('#runWithBox').hidden = !foreign;
}
function outLine(text, cls) { const o = $('#output'); o.append(el('span', { className: cls || '', textContent: text + '\n' })); o.scrollTop = o.scrollHeight; }
$('#btnRun').onclick = () => {
  const ast = parseEditor();
  if (!ast) return;
  $('#output').textContent = '';
  const useAuthor = program.semantics && $('#runWith').value === 'author' && !$('#runWithBox').hidden;
  const runSettings = clone(settings);
  if (useAuthor) runSettings.semantics = P.normalize({ semantics: program.semantics }).semantics;
  const t0 = performance.now();
  try {
    const answers = $('#inputLines').value.split('\n'); if (answers[answers.length - 1] === '') answers.pop();
    P.run(ast, { settings: runSettings, out: s => outLine(s), input: q => answers.length ? answers.shift() : (window.prompt(q || 'Input:') || '') });
    outLine('— finished in ' + Math.round(performance.now() - t0) + ' ms' + (useAuthor ? ' (author\'s inner workings)' : ''), 'sys');
  } catch (e) {
    outLine((e.line ? 'Line ' + e.line + ': ' : '') + e.message, 'err');
  }
  saveDraft();
};
$('#btnClear').onclick = () => { $('#output').textContent = ''; };
$('#btnTidy').onclick = () => { const ast = parseEditor(); if (ast) { show(ast); status('Rewritten in your style', 'ok'); } };
$('#btnNew').onclick = async () => {
  if (code.value.trim() && !await ask('Start a new program?', 'Unsaved changes in the editor will be lost.', 'Start new')) return;
  loadProgram({ name: 'Untitled', ast: { type: 'Program', body: [] } });
};
$('#btnSave').onclick = () => {
  if (!user) { status('Sign in (or create a profile) to save programs.', 'err'); openLogin(); return; }
  const ast = parseEditor(); if (!ast) return;
  const saved = Pr.saveProgram(user, { id: program.id, name: $('#progName').value || 'Untitled', author: program.author || user,
    semantics: program.semantics, ast });
  program.id = saved.id; program.author = saved.author;
  status('Saved “' + saved.name + '”', 'ok'); renderPrograms();
};
$('#progName').addEventListener('change', () => { program.name = $('#progName').value; saveDraft(); });

P.EXAMPLES.forEach((ex, i) => $('#exampleSelect').append(el('option', { value: i, textContent: ex.name })));
$('#exampleSelect').onchange = e => {
  const ex = P.EXAMPLES[e.target.value]; e.target.value = '';
  if (!ex) return;
  try {
    loadProgram({ name: ex.name, ast: P.parse(ex.src, P.defaultSettings(ex.lang)) },
      'This example was written in ' + P.LANG_NAME[ex.lang] + ' style. It is shown here in your style.');
  } catch (err) { status('Example failed to load: ' + err.message, 'err'); }
};

P.LANGS.forEach(l => $('#peekSelect').append(el('option', { value: l.id, textContent: l.name })));
$('#peekSelect').onchange = updatePeek;
function updatePeek() {
  const lang = $('#peekSelect').value;
  $('#peekWrap').hidden = !lang;
  if (!lang || !lastGood) return;
  $('#peekName').textContent = P.LANG_NAME[lang] + ' style';
  try { $('#peek').textContent = P.render(lastGood, P.defaultSettings(lang)); } catch (e) { $('#peek').textContent = e.message; }
}

/* ---------------- settings tabs ---------------- */
function sampleNode(s) {
  if (/^".*"$/.test(s)) return { type: 'Str', value: s.slice(1, -1) };
  if (/^-?\d+$/.test(s)) return { type: 'Num', value: +s, isFloat: false };
  return { type: 'Ident', name: s };
}
function formExample(b, f) {
  const tmp = clone(settings); tmp.builtins[b.op] = f.id;
  const node = { type: 'Builtin', op: b.op, args: b.sample.map(sampleNode), nl: true, sep: ' ' };
  try { return P.render({ type: 'Program', body: [{ type: 'ExprStmt', expr: node }] }, tmp).trim().replace(/;$/, ''); }
  catch (e) { return f.name; }
}
const langList = ids => ids.length ? ids.map(i => P.LANG_NAME[i]).join(', ') : 'other languages';
function buildRows(container, items, part) {
  container.innerHTML = ''; let group = null;
  items.forEach(item => {
    if (item.hidden) return;
    if (item.group && item.group !== group) { group = item.group; container.append(el('div', { className: 'group', textContent: group })); }
    const key = item.key || item.op;
    const opts = item.options || item.forms;
    const sel = el('select', { 'aria-label': item.label });
    sel.dataset.part = part; sel.dataset.key = key;
    opts.forEach(o => sel.append(el('option', { value: o.id, textContent: part === 'builtins' ? formExample(item, o) + '   — ' + langList(o.langs) : o.label })));
    const langs = el('div', { className: 'langs' });
    sel.onchange = () => { const next = clone(settings); next[part][key] = sel.value; applySettings(next); };
    const lbl = el('div', { className: 'lbl', textContent: item.label });
    const ctl = el('div', { className: 'ctl' }, sel, langs);
    lbl.dataset.search = ctl.dataset.search = (item.label + ' ' + opts.map(o => o.name || o.label).join(' ')).toLowerCase();
    container.append(lbl, ctl);
  });
}
function refreshRows() {
  document.querySelectorAll('.rows select').forEach(sel => {
    const part = sel.dataset.part, key = sel.dataset.key;
    if (part === 'builtins') {
      const b = P.BY_OP[key];
      Array.from(sel.options).forEach((o, i) => { o.textContent = formExample(b, b.forms[i]) + '   — ' + langList(b.forms[i].langs); });
    }
    sel.value = settings[part][key];
    const list = part === 'builtins' ? P.BY_OP[key].forms : (part === 'syntax' ? P.SYNTAX : P.SEMANTICS).find(f => f.key === key).options;
    const chosen = list.find(o => o.id === sel.value);
    sel.nextSibling.textContent = chosen ? 'Used by: ' + langList(chosen.langs) : '';
  });
}
buildRows($('#syntaxRows'), P.SYNTAX, 'syntax');
buildRows($('#builtinRows'), P.BUILTINS, 'builtins');
buildRows($('#semanticRows'), P.SEMANTICS.map(s => Object.assign({ group: 'Behaviour' }, s)), 'semantics');
document.querySelectorAll('.presets').forEach(span => {
  const part = span.dataset.part;
  P.LANGS.forEach(l => span.append(el('button', { textContent: l.name, onclick: () => {
    const next = clone(settings); next[part] = P.defaultSettings(l.id)[part]; if (part === 'syntax') next.base = l.id; applySettings(next);
    status(l.name + ' ' + (part === 'syntax' ? 'syntax' : part === 'builtins' ? 'function names' : 'inner workings') + ' applied', 'ok');
  } })));
});
$('#fnSearch').addEventListener('input', e => {
  const q = e.target.value.trim().toLowerCase();
  document.querySelectorAll('#builtinRows .lbl, #builtinRows .ctl').forEach(x => x.classList.toggle('hidden', !!q && !x.dataset.search.includes(q)));
  document.querySelectorAll('#builtinRows .group').forEach(g => g.classList.toggle('hidden', !!q));
});

/* ---------------- tabs ---------------- */
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => {
  document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x === b));
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', t.id === 'tab-' + b.dataset.tab));
  if (b.dataset.tab === 'share') $('#shareCode').value = '';
});

/* ---------------- profiles ---------------- */
function refreshProfileUI() {
  const sel = $('#profileSelect'); sel.innerHTML = '';
  sel.append(el('option', { value: '', textContent: 'Guest (not saved)' }));
  Pr.list().forEach(n => sel.append(el('option', { value: n, textContent: n + (Pr.isUnlocked(n) ? '' : '  🔒') })));
  sel.value = user || '';
  $('#btnSignOut').hidden = !user;
  $('#profileInfo').textContent = user
    ? 'Signed in as ' + user + '. Style based on ' + P.LANG_NAME[settings.base || 'python'] + ', with your own changes.'
    : 'You are a guest. Your style is kept on this device but programs cannot be saved. Create a profile to save programs.';
  ['#btnExportProfile', '#btnChangePw', '#btnDeleteProfile'].forEach(s => { $(s).disabled = !user; });
  renderPrograms();
}
// Switch profile: read the editor with the old settings, show it with the new.
function switchTo(name) {
  const ast = parseEditor(true) || lastGood;
  if (ast) { program.ast = ast; saveDraft(); }
  user = name || null;
  settings = user ? P.normalize(Pr.get(user).settings) : loadGuest();
  if (user) Pr.switchTo(user); else Pr.signOutCurrent();
  if (ast) show(ast);
  refreshRows(); refreshProfileUI(); updateRunWith();
  status(user ? 'Switched to ' + user + ' — the program now uses their presets' : 'Switched to Guest', 'ok');
}
$('#profileSelect').onchange = e => {
  const name = e.target.value;
  if (!name) return switchTo(null);
  if (Pr.isUnlocked(name)) return switchTo(name);
  e.target.value = user || '';
  unlock(name);
};
function unlock(name) {
  const d = $('#pwDlg'); $('#pwTitle').textContent = 'Unlock ' + name; $('#pwPass').value = ''; $('#pwMsg').textContent = '';
  d.onclose = null;
  $('#pwForm').onsubmit = async ev => {
    if (ev.submitter && ev.submitter.value === 'cancel') return;
    ev.preventDefault();
    try { await Pr.login(name, $('#pwPass').value); d.close(); switchTo(name); }
    catch (err) { $('#pwMsg').textContent = err.message; }
  };
  d.showModal(); $('#pwPass').focus();
}
P.LANGS.forEach(l => $('#lgStart').append(el('option', { value: l.id, textContent: l.name })));
function openLogin() { $('#lgMsg').textContent = ''; $('#lgPass').value = ''; $('#loginDlg').showModal(); $('#lgUser').focus(); }
$('#btnSignIn').onclick = openLogin;
$('#loginForm').onsubmit = async ev => {
  const action = ev.submitter && ev.submitter.value;
  if (action === 'cancel') return;
  ev.preventDefault();
  const name = $('#lgUser').value.trim(), pw = $('#lgPass').value;
  try {
    if (action === 'register') {
      const start = $('#lgStart').value;
      const s = start === 'current' ? clone(settings) : P.defaultSettings(start);
      const u = await Pr.register(name, pw, s); $('#loginDlg').close(); switchTo(u.display);
    } else { const u = await Pr.login(name, pw); $('#loginDlg').close(); switchTo(u.display); }
  } catch (err) { $('#lgMsg').textContent = err.message; }
};
$('#btnSignOut').onclick = () => { Pr.lock(user); switchTo(null); };

function download(name, text, type) {
  if (framed) return showText(name, text, 'This page can\'t save files where it is hosted. Copy the text and save it as “' + name + '”.');
  const a = el('a', { href: URL.createObjectURL(new Blob([text], { type: type || 'application/json' })), download: name });
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
const safeName = s => (s || 'program').replace(/[^\w.\- ]+/g, '').trim().replace(/\s+/g, '_') || 'program';
function renderPrograms() {
  const box = $('#programList'); box.innerHTML = '';
  if (!user) { box.append(el('p', { textContent: 'Sign in to save and list your programs.' })); return; }
  const list = Pr.programs(user);
  if (!list.length) { box.append(el('p', { textContent: 'No saved programs yet. Write something in the Editor and press Save.' })); return; }
  const ul = el('ul', { className: 'plist' });
  list.forEach(p => ul.append(el('li', {},
    el('span', { className: 'nm', textContent: p.name }),
    el('span', { className: 'dt', textContent: new Date(p.saved).toLocaleString() + (p.author && p.author !== user ? ' · from ' + p.author : '') }),
    el('button', { textContent: 'Open', onclick: () => { loadProgram(p); document.querySelector('[data-tab=editor]').click(); } }),
    el('button', { textContent: 'Download', onclick: () => download(safeName(p.name) + '.poly', JSON.stringify(P.packProgram(withSem(p)), null, 1)) }),
    el('button', { className: 'ghost', textContent: 'Delete', onclick: async () => { if (await ask('Delete “' + p.name + '”?', 'This cannot be undone.', 'Delete')) { Pr.deleteProgram(user, p.id); renderPrograms(); } } }))));
  box.append(ul);
}
$('#btnExportProfile').onclick = () => download(safeName(user) + '.polyprofile.json', Pr.exportProfile(user));
$('#btnImportProfileLbl').onclick = () => $('#importProfileFile').click();
$('#importProfileFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { const n = Pr.importProfile(await f.text()); refreshProfileUI(); status('Imported profile “' + n + '”. Pick it from the Profile menu and enter its password.', 'ok'); }
  catch (err) { status(err.message, 'err'); }
};
$('#btnChangePw').onclick = () => {
  $('#oldPw').value = ''; $('#newPw').value = ''; $('#newPwMsg').textContent = ''; $('#newPwDlg').showModal();
};
$('#newPwForm').onsubmit = async ev => {
  if (ev.submitter && ev.submitter.value === 'cancel') return;
  ev.preventDefault();
  try { await Pr.changePassword(user, $('#oldPw').value, $('#newPw').value); $('#newPwDlg').close(); status('Password changed.', 'ok'); }
  catch (err) { $('#newPwMsg').textContent = err.message; }
};
$('#btnDeleteProfile').onclick = async () => {
  if (!await ask('Delete profile “' + user + '”?', 'This removes the profile and all its saved programs from this device. It cannot be undone.', 'Delete profile')) return;
  const gone = user; Pr.lock(gone); Pr.remove(gone); switchTo(null); status('Deleted profile ' + gone, 'ok');
};

/* ---------------- sharing ---------------- */
function withSem(p) { return Object.assign({}, p, { semantics: p.semantics || settings.semantics, author: p.author || user || 'guest' }); }
function currentForShare() {
  const ast = parseEditor(); if (!ast) return null;
  return withSem({ name: $('#progName').value || 'Untitled', author: program.author, semantics: program.semantics, ast });
}
$('#btnDownloadPoly').textContent = framed ? 'Show .poly file text' : 'Download .poly file';
$('#btnDownloadPoly').onclick = () => { const p = currentForShare(); if (p) download(safeName(p.name) + '.poly', JSON.stringify(P.packProgram(p), null, 1)); };
$('#btnCopyCode').onclick = async () => {
  const p = currentForShare(); if (!p) { document.querySelector('[data-tab=editor]').click(); return; }
  const c = P.toCode(p); $('#shareCode').value = c;
  try { await navigator.clipboard.writeText(c); $('#btnCopyCode').textContent = 'Copied ✓'; setTimeout(() => { $('#btnCopyCode').textContent = 'Copy share code'; }, 1500); }
  catch (e) { $('#shareCode').select(); }
};
if (navigator.share) {
  $('#btnNativeShare').hidden = false;
  $('#btnNativeShare').onclick = () => { const p = currentForShare(); if (p) navigator.share({ title: p.name + ' (Polyglot program)', text: P.toCode(p) }).catch(() => {}); };
}
function openShared(text) {
  try {
    const d = P.readShared(text);
    const note = 'Shared by ' + (d.author || 'someone') + ' — shown in ' + (user ? user + '’s' : 'your') + ' style.';
    loadProgram({ name: d.name, author: d.author, semantics: d.semantics, ast: d.ast }, note);
    document.querySelector('[data-tab=editor]').click();
  } catch (e) { status('Could not open it: ' + e.message, 'err'); }
}
$('#btnOpenPolyLbl').onclick = () => $('#openPolyFile').click();
$('#openPolyFile').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (f) openShared(await f.text()); };
$('#btnOpenCode').onclick = () => openShared($('#pasteCode').value);

/* ---------------- start up ---------------- */
const cur = Pr.current();
if (cur) { user = cur.display; settings = P.normalize(cur.settings); }
refreshProfileUI(); refreshRows();
let draft = null; try { draft = JSON.parse(localStorage.getItem(draftKey())); } catch (e) { /* none */ }
if (draft && draft.ast) loadProgram(draft);
else loadProgram({ name: P.EXAMPLES[0].name, ast: P.parse(P.EXAMPLES[0].src, P.defaultSettings('python')) },
  'Welcome! Change anything on the Syntax style, Built-in functions or Inner workings tabs and watch this program follow your choices.');
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
