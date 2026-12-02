/* Round-trip harness. Run with:  jsc js/*.js tests/harness.js  (see run-tests.command)
   For every example, in every language AND in many random mixed profiles:
   - showing the program and reading it back gives the same text (stable)
   - the program prints exactly the same output as the original            */
(function () {
const P = globalThis.Polyglot;
const log = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0;
function runOut(ast, semSettings) {
  const lines = [];
  try { P.run(ast, { settings: semSettings, out: s => lines.push(s), input: () => 'Tester' }); }
  catch (e) { lines.push('!! ' + e.message); }
  return lines.join('\n');
}
// Simple seeded random so failures are repeatable
let seed = 12345; const rnd = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
function randomSettings() {
  const s = P.defaultSettings('python');
  P.SYNTAX.forEach(f => { s.syntax[f.key] = f.options[rnd(f.options.length)].id; });
  P.BUILTINS.forEach(b => { s.builtins[b.op] = b.forms[rnd(b.forms.length)].id; });
  return s;
}
function check(label, ast0, expectOut, sem, view) {
  let txt, ast1, txt2, out1;
  try {
    txt = P.render(ast0, view);
    ast1 = P.parse(txt, view);
    txt2 = P.render(ast1, view);
    // run with the ORIGINAL semantics but this profile's way of displaying True/None
    const runSettings = P.normalize(JSON.parse(JSON.stringify(sem)));
    runSettings.syntax.bools = sem.syntax.bools; runSettings.syntax.nullWord = sem.syntax.nullWord;
    out1 = runOut(ast1, runSettings);
  } catch (e) {
    fail++; log('FAIL ' + label + ': ' + e.message + (e.line ? ' (line ' + e.line + ')' : '') + '\n' + (txt || '')); return;
  }
  if (txt !== txt2) { fail++; log('FAIL ' + label + ': not stable\n--- first ---\n' + txt + '\n--- second ---\n' + txt2); return; }
  if (out1 !== expectOut) { fail++; log('FAIL ' + label + ': output differs\n' + txt + '\n--- expected ---\n' + expectOut + '\n--- got ---\n' + out1); return; }
  pass++;
}
for (const ex of P.EXAMPLES) {
  const sem = P.defaultSettings(ex.lang);
  let ast0;
  try { ast0 = P.parse(ex.src, sem); } catch (e) { fail++; log('FAIL parse ' + ex.name + ': ' + e.message + ' line ' + e.line); continue; }
  const out0 = runOut(ast0, sem);
  if (globalThis.SHOW) log('=== ' + ex.name + ' ===\n' + out0);
  for (const L of P.LANGS) check(ex.name + ' -> ' + L.name, ast0, out0, sem, P.defaultSettings(L.id));
  for (let k = 0; k < 40; k++) check(ex.name + ' -> random#' + k, ast0, out0, sem, randomSettings());
}
log('\n' + pass + ' passed, ' + fail + ' failed');
})();
