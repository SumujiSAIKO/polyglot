/* Polyglot lexer: turns source text into tokens. Every token remembers its
   line, the indentation of its line, and whether it is the first on its line,
   so the parser can handle both {braces} and Python-style indentation. */
(function (G) {
'use strict';
const P = G.Polyglot = G.Polyglot || {};

class PolySyntaxError extends Error {
  constructor(msg, line) { super(msg); this.line = line; this.name = 'SyntaxError'; }
}

const OPS = ['===', '!==', '**=', '//=', '...', '==', '!=', '<=', '>=', '&&', '||', '++', '--', '+=', '-=',
  '*=', '/=', '%=', '**', '//', '<<', '::', '->', '=>'];
const SINGLE = '+-*/%=<>!?:.,;()[]{}&|^~@';
const ESC = { n: '\n', t: '\t', r: '\r', '0': '\0', '\\': '\\', '"': '"', "'": "'", '`': '`', '$': '$', '{': '{', '}': '}' };

function lex(src, opts) {
  opts = opts || {};
  const floorOp = !!opts.floorDivOp;             // "//" is an operator, not a comment
  const toks = [], comments = [];
  const n = src.length;
  let i = 0, line = 1, lineStart = 0, atLineStart = true, curIndent = 0, tokStart = 0;

  function indentOf(pos) {
    let w = 0;
    for (let j = lineStart; j < pos; j++) w += src[j] === '\t' ? 4 : 1;
    return w;
  }
  function push(t, v, extra) {
    const first = atLineStart;
    if (atLineStart) { curIndent = indentOf(tokStart); atLineStart = false; }
    const tok = Object.assign({ t, v, line, ind: curIndent, first }, extra || {});
    toks.push(tok); return tok;
  }
  function readString(q, startLine) {
    let s = '';
    while (i < n && src[i] !== q) {
      if (src[i] === '\n') throw new PolySyntaxError('Text is missing its closing ' + q, startLine);
      if (src[i] === '\\' && i + 1 < n) { const c = src[i + 1]; s += c in ESC ? ESC[c] : c; i += 2; continue; }
      s += src[i++];
    }
    if (i >= n) throw new PolySyntaxError('Text is missing its closing ' + q, startLine);
    i++; return s;
  }
  // Template text: f"..{x}..", $"..{x}..", `..${x}..`
  function readTemplate(q, dollarBrace) {
    const parts = []; let s = ''; const startLine = line;
    while (i < n && src[i] !== q) {
      const c = src[i];
      if (c === '\\' && i + 1 < n) { const d = src[i + 1]; s += d in ESC ? ESC[d] : d; i += 2; continue; }
      if (!dollarBrace && c === '{' && src[i + 1] === '{') { s += '{'; i += 2; continue; }
      if (!dollarBrace && c === '}' && src[i + 1] === '}') { s += '}'; i += 2; continue; }
      const open = dollarBrace ? (c === '$' && src[i + 1] === '{') : c === '{';
      if (open) {
        i += dollarBrace ? 2 : 1;
        let depth = 1, e = '';
        while (i < n && depth > 0) {
          if (src[i] === '{') depth++; else if (src[i] === '}') { depth--; if (!depth) break; }
          e += src[i++];
        }
        i++;
        if (s) parts.push(s); s = '';
        parts.push({ expr: e, line });
        continue;
      }
      if (c === '\n') { line++; lineStart = i + 1; }
      s += c; i++;
    }
    if (i >= n) throw new PolySyntaxError('Text is missing its closing ' + q, startLine);
    i++;
    if (s || !parts.length) parts.push(s);
    return parts;
  }

  while (i < n) {
    const c = src[i];
    if (c === '\n') { i++; line++; lineStart = i; atLineStart = true; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    // comments
    if (c === '#' || (c === '/' && src[i + 1] === '/' && !floorOp)) {
      const start = i; while (i < n && src[i] !== '\n') i++;
      let text = src.slice(start, i).replace(/^(#|\/\/)\s?/, '');
      if (/^#\s*(include|define|pragma)\b/.test(src.slice(start, i))) continue;   // C/C++ preprocessor: ignore
      comments.push({ line, text: text.replace(/\s+$/, ''), trailing: !atLineStart, indent: indentOf(start) });
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end < 0 ? n : end + 2;
      for (let j = i; j < stop; j++) if (src[j] === '\n') { line++; lineStart = j + 1; atLineStart = true; }
      i = stop; continue;
    }
    const startLine = line;
    tokStart = i;
    // numbers
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      let s = '';
      while (i < n && /[0-9_.eE]/.test(src[i])) {
        if ((src[i] === 'e' || src[i] === 'E') && /[+-]/.test(src[i + 1])) { s += src[i] + src[i + 1]; i += 2; continue; }
        if (src[i] === '.' && !/[0-9]/.test(src[i + 1] || '')) break;
        s += src[i++];
      }
      while (i < n && /[fFdDlLmM]/.test(src[i])) i++;      // 1.5f, 10L, 2.0m suffixes
      s = s.replace(/_/g, '');
      push('num', Number(s), { isFloat: /[.eE]/.test(s) });
      continue;
    }
    // template strings
    if ((c === 'f' || c === 'F') && (src[i + 1] === '"' || src[i + 1] === "'")) {
      const tok = push('tpl', null); const q = src[i + 1]; i += 2; tok.v = readTemplate(q, false); continue;
    }
    if (c === '$' && src[i + 1] === '"') { const tok = push('tpl', null); i += 2; tok.v = readTemplate('"', false); continue; }
    if (c === '`') { const tok = push('tpl', null); i += 1; tok.v = readTemplate('`', true); continue; }
    // identifiers
    if (/[A-Za-z_$]/.test(c)) {
      let s = ''; while (i < n && /[A-Za-z0-9_$]/.test(src[i])) s += src[i++];
      push('id', s); continue;
    }
    // strings
    if (c === '"' || c === "'") {
      const tok = push('str', null); i++; tok.v = readString(c, startLine); continue;
    }
    // operators
    let op = null;
    for (const cand of OPS) if (src.startsWith(cand, i)) { op = cand; break; }
    if (op === '//' && !floorOp) op = null;
    if (!op && SINGLE.includes(c)) op = c;
    if (!op) throw new PolySyntaxError('Unexpected character "' + c + '"', line);
    push('op', op); i += op.length;
  }
  toks.push({ t: 'eof', v: null, line: line + 1, ind: 0, first: true });
  const blanks = new Set();
  src.split('\n').forEach((l, k) => { if (!l.trim()) blanks.add(k + 1); });
  return { toks, comments, blanks };
}

Object.assign(P, { lex, PolySyntaxError });
})(typeof window !== 'undefined' ? window : globalThis);
