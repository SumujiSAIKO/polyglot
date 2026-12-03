/* Polyglot parser: reads a program written in ANY mix of the supported styles
   (Python, JavaScript, Java, C#, C++ ...) and builds one language-neutral tree.
   The user's profile is only consulted to settle genuinely ambiguous spellings. */
(function (G) {
'use strict';
const P = G.Polyglot = G.Polyglot || {};
const Err = (msg, tok) => new P.PolySyntaxError(msg, tok ? tok.line : undefined);

const DECL_KW = new Set(['let', 'var', 'const', 'val', 'auto']);
const FUNC_KW = new Set(['def', 'function', 'fun', 'func', 'fn']);
const MODIFIERS = new Set(['public', 'private', 'protected', 'static', 'final', 'readonly', 'constexpr', 'inline', 'unsigned', 'signed', 'const']);
const TYPE_WORDS = new Set(['int', 'long', 'short', 'byte', 'float', 'double', 'decimal', 'bool', 'boolean', 'char', 'string', 'String',
  'void', 'Object', 'object', 'dynamic', 'Integer', 'Double', 'Boolean', 'size_t', 'List', 'ArrayList', 'vector', 'Map', 'HashMap', 'Dictionary']);
const LIST_CLASSES = new Set(['ArrayList', 'List', 'LinkedList', 'vector', 'Array']);
const MAP_CLASSES = new Set(['HashMap', 'Dictionary', 'Map', 'TreeMap', 'LinkedHashMap', 'map', 'unordered_map', 'Object']);
const ASSIGN_OPS = new Set(['=', '+=', '-=', '*=', '/=', '%=', '**=', '//=']);
const LITERALS = { True: true, False: false, true: true, false: false };
const NULLS = new Set(['None', 'null', 'nullptr', 'nil', 'undefined', 'NULL']);
// Words that may come before a class member or a class (public, virtual, override ...)
const MEMBER_MODS = new Set([...MODIFIERS, 'virtual', 'override', 'abstract', 'sealed', 'async', 'explicit', 'internal', 'export', 'partial', 'open']);
// Every language's name for "turn this object into text"
const STR_METHODS = new Set(['__str__', 'toString', 'ToString', 'to_string']);

let TABLES = null;
function tables() {
  if (TABLES) return TABLES;
  const fn = new Map(), method = new Map(), prop = new Map(), neu = new Map();
  const add = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
  for (const b of P.BUILTINS) for (const f of b.forms) {
    if (f.noParse) continue;
    const e = { op: b.op, form: f };
    if (f.k === 'fn') {
      add(fn, f.name, e);
      if (f.noNl) add(fn, f.noNl, { op: b.op, form: f, noNl: true });
      const m = /^(std::|math\.|random\.)(.+)$/.exec(f.name);
      if (m) add(fn, m[2], e);
    } else if (f.k === 'method') add(method, f.name, e);
    else if (f.k === 'prop') add(prop, f.name, e);
    else if (f.k === 'new') add(neu, f.name, e);
  }
  return (TABLES = { fn, method, prop, neu });
}

const N = (type, props, tok) => Object.assign({ type, line: tok ? tok.line : undefined }, props);
const num = v => ({ type: 'Num', value: v, isFloat: false });

function parse(src, settings) {
  settings = P.normalize(settings);
  const floorDivOp = P.formOf(settings, 'floordiv').k === 'op';
  const { toks, comments, blanks } = P.lex(src, { floorDivOp });
  const p = new Parser(toks, comments, settings);
  p.blanks = blanks;
  const body = p.program();
  const prog = { type: 'Program', body };
  resolveClasses(prog);
  resolveUserFunctions(prog, p.funcNames);
  return prog;
}

class Parser {
  constructor(toks, comments, settings) {
    this.toks = toks; this.pos = 0; this.settings = settings;
    this.comments = comments.slice(); this.funcNames = new Set();
    this.scopes = [new Set()];
    this.T = tables();
    this.blanks = new Set(); this.lastLine = null; this.errVars = new Set();
    // Class names are known up front, so  Dog("Rex")  and  Dog d("Rex");  can be read as making an object.
    this.classNames = new Set();
    toks.forEach((t, i) => { if (t.t === 'id' && (t.v === 'class' || t.v === 'struct') && toks[i + 1] && toks[i + 1].t === 'id') this.classNames.add(toks[i + 1].v); });
    this.cls = null; this.method = null;        // the class / method being read
  }
  peek(o) { return this.toks[Math.min(this.pos + (o || 0), this.toks.length - 1)]; }
  next() { return this.toks[this.pos++]; }
  is(v, o) { const t = this.peek(o); return (t.t === 'op' || t.t === 'id') && t.v === v; }
  isId(o) { return this.peek(o).t === 'id'; }
  eat(v) { if (this.is(v)) { return this.next(); } return null; }
  expect(v, what) {
    if (this.is(v)) return this.next();
    const t = this.peek();
    throw Err('Expected "' + v + '"' + (what ? ' ' + what : '') + ' but found ' + desc(t), t);
  }
  ident(what) {
    const t = this.peek();
    if (t.t !== 'id') throw Err('Expected ' + (what || 'a name') + ' but found ' + desc(t), t);
    return this.next().v;
  }
  declare(name) { this.scopes[this.scopes.length - 1].add(name); }
  declared(name) { return this.scopes.some(s => s.has(name)); }

  // Keep one blank line where the author left one.
  gap(out, line) {
    if (!out.length || this.lastLine == null || out[out.length - 1].type === 'Blank') return;
    for (let b = this.lastLine + 1; b < line; b++) if (this.blanks.has(b)) { out.push({ type: 'Blank' }); return; }
  }
  /* ---- comments ---- */
  flushComments(out, beforeLine, minIndent) {
    while (this.comments.length && this.comments[0].line < beforeLine) {
      const c = this.comments[0];
      if (c.trailing) { this.comments.shift(); continue; }
      if (minIndent != null && c.indent < minIndent) return;
      this.comments.shift();
      this.gap(out, c.line);
      out.push({ type: 'Comment', text: c.text, line: c.line });
      this.lastLine = c.line;
    }
  }
  attachTrailing(stmt, line) {
    const c = this.comments.find(c => c.trailing && c.line === line);
    if (c && stmt && !Array.isArray(stmt)) { stmt.trail = c.text; this.comments.splice(this.comments.indexOf(c), 1); }
  }

  program() {
    const body = [];
    while (this.peek().t !== 'eof') {
      this.flushComments(body, this.peek().line);
      this.statementInto(body);
    }
    this.flushComments(body, Infinity);
    return body;
  }
  statementInto(out, fn) {
    this.gap(out, this.peek().line);
    const s = fn ? fn() : this.statement();
    const lastLine = this.toks[this.pos - 1] ? this.toks[this.pos - 1].line : 0;
    this.lastLine = lastLine;
    if (Array.isArray(s)) s.forEach(x => out.push(x)); else if (s) out.push(s);
    if (s) this.attachTrailing(Array.isArray(s) ? s[s.length - 1] : s, lastLine);
  }

  /* ---- blocks: { ... }  or  : + indentation  or a single statement ---- */
  block(header, fn) {
    const body = [];
    if (this.eat('{')) {
      while (!this.is('}')) {
        if (this.peek().t === 'eof') throw Err('Missing a closing } for the block that starts on line ' + header.line, header);
        this.flushComments(body, this.peek().line);
        this.statementInto(body, fn);
      }
      this.flushComments(body, this.peek().line);
      this.next();
      return { body, mode: 'brace' };
    }
    if (this.eat(':')) {
      const t = this.peek();
      if (!t.first || t.t === 'eof') { this.statementInto(body, fn); return { body, mode: 'single' }; }
      const ind = t.ind;
      if (ind <= header.ind) throw Err('Expected an indented block after line ' + header.line, t);
      while (this.peek().t !== 'eof' && this.peek().ind >= ind) {
        const s = this.peek();
        if (s.ind > ind) throw Err('Unexpected indentation', s);
        this.flushComments(body, s.line, ind);
        this.statementInto(body, fn);
      }
      this.flushComments(body, this.peek().line, ind);
      return { body, mode: 'indent' };
    }
    if (this.is(';')) { this.next(); return { body, mode: 'single' }; }
    if (fn) throw Err('Expected { or : to start the body', this.peek());
    this.statementInto(body);
    return { body, mode: 'single' };
  }
  // In indentation mode, "else"/"except" must line up with its "if"/"try".
  continues(word, header, mode) {
    const t = this.peek();
    if (!this.is(word)) return false;
    return mode !== 'indent' || (t.first && t.ind === header.ind);
  }
  endStmt() {
    if (this.eat(';')) return;
    const t = this.peek();
    if (t.t === 'eof' || t.first || this.is('}')) return;
    throw Err('Expected the end of the statement but found ' + desc(t), t);
  }

  /* ---- statements ---- */
  statement() {
    const t = this.peek();
    if (this.is(';')) { this.next(); return null; }
    if (this.is('{')) { const b = this.block(t); return N('Block', { body: b.body }, t); }
    if (t.t === 'id') {
      switch (t.v) {
        case 'if': return this.ifStmt(this.next());
        case 'while': { this.next(); const test = this.expr(); const b = this.block(t); return N('While', { test, body: b.body }, t); }
        case 'for': return this.forStmt(this.next());
        case 'foreach': return this.foreachStmt(this.next());
        case 'return': { this.next(); const pk = this.peek();
          const value = (pk.first || pk.t === 'eof' || this.is(';') || this.is('}')) ? null : this.expr();
          this.endStmt(); return N('Return', { value }, t); }
        case 'break': case 'continue': this.next(); this.endStmt(); return N(t.v === 'break' ? 'Break' : 'Continue', {}, t);
        case 'pass': this.next(); this.endStmt(); return null;
        case 'try': return this.tryStmt(this.next());
        case 'throw': case 'raise': { this.next(); const value = this.expr(); this.endStmt(); return N('Throw', { value }, t); }
        case 'namespace': if (this.isId(1) && (this.is('{', 2) || this.is('.', 2))) { let k = 1; while (k < 40 && !this.is('{', k) && !this.is(';', k)) k++; if (this.is('{', k)) return this.wrapper(t); }
        // falls through
        case 'import': case 'using': case 'package': case 'from':
          while (this.peek().t !== 'eof' && !(this.peek().first && this.peek() !== t) && !this.is(';')) this.next();
          this.eat(';'); return null;
        case 'class': case 'struct': return this.classOrWrapper(t);
        case 'interface': throw Err('Interfaces are not supported yet', t);
        case 'cout': return this.coutStmt();
        case 'std': if (this.is('::', 1) && this.peek(2).v === 'cout') return this.coutStmt(); break;
      }
      if (FUNC_KW.has(t.v) && this.isId(1)) return this.funcDecl(this.next());
      if (DECL_KW.has(t.v) && this.isId(1) && ['=', ';', ':', ','].some(v => this.is(v, 2)) || (DECL_KW.has(t.v) && this.isId(1) && (this.peek(2).first || this.peek(2).t === 'eof'))) {
        this.next(); const decls = this.varDeclList(t, null); this.endStmt(); return decls;
      }
      if (MEMBER_MODS.has(t.v)) { let k = 0; while (this.isId(k) && MEMBER_MODS.has(this.peek(k).v)) k++; if (this.is('class', k) || this.is('struct', k)) { this.pos += k; return this.classOrWrapper(this.peek()); } }
      const typed = this.tryTypedDecl();
      if (typed) return typed;
    }
    return this.simpleStatement(true);
  }

  // Java/C# "class Main { ... }" and "namespace X { ... }": unwrap, keep what is inside.
  wrapper(t) {
    this.next(); while (!this.is('{')) { if (this.peek().t === 'eof') throw Err('Expected {', t); this.next(); }
    const b = this.block(t); this.eat(';');
    return b.body;
  }

  /* ---- classes ---- */
  // "class Main { static void main ... }" only wraps a program (Java/C#): unwrap it. Any other class is real.
  classOrWrapper(t) {
    let k = this.pos + 2, depth = 0;
    while (k < this.toks.length && this.toks[k].v !== '{' && this.toks[k].t !== 'eof' && !(this.toks[k].first && this.toks[k].ind <= t.ind)) k++;
    if (this.toks[k] && this.toks[k].v === '{') {
      for (; k < this.toks.length && this.toks[k].t !== 'eof'; k++) {
        const v = this.toks[k].v;
        if (v === '{') depth++;
        else if (v === '}') { if (--depth === 0) break; }
        else if (depth === 1 && (v === 'main' || v === 'Main') && this.toks[k + 1].v === '(') return this.wrapper(t);
      }
    }
    return this.classDecl(t);
  }
  classDecl(t) {
    this.next();                                     // class / struct
    const name = this.ident('a class name');
    this.classNames.add(name);
    if (this.is('<')) { let d = 0; do { const x = this.next(); if (x.v === '<') d++; else if (x.v === '>') d--; } while (d > 0 && this.peek().t !== 'eof'); }
    let parent = null;
    const readParent = () => { const n = this.type(); if (!parent && !/^(object|Object)$/.test(n)) parent = n; };
    if (this.is('(') && !this.peek().first) {         // Python  class Dog(Animal):
      this.next(); while (!this.is(')')) { readParent(); if (!this.eat(',')) break; } this.expect(')', 'after the parent class');
    } else if (this.eat('extends')) readParent();     // Java / JavaScript
    else if (this.is(':') && this.isId(1) && !this.peek(1).first && !this.is('pass', 1)) {   // C# / C++  class Dog : public Animal
      this.next(); while (this.isId() && /^(public|private|protected|virtual)$/.test(this.peek().v)) this.next();
      readParent(); while (this.eat(',')) this.type();
    }
    if (this.eat('implements')) { this.type(); while (this.eat(',')) this.type(); }
    const saved = [this.cls, this.method];
    this.cls = { name, parent }; this.method = null;
    this.scopes.push(new Set());
    let members;
    try { members = this.block(t, () => this.classMember()).body; }
    finally { this.scopes.pop(); [this.cls, this.method] = saved; }
    this.eat(';');
    // A class written inside another class is kept beside it.
    const nested = members.filter(m => m.type === 'ClassDecl');
    const node = N('ClassDecl', { name, parent, members: members.filter(m => m.type !== 'ClassDecl') }, t);
    return nested.length ? [node].concat(nested) : node;
  }
  classMember() {
    const t = this.peek();
    if (this.is(';')) { this.next(); return null; }
    if (this.is('pass')) { this.next(); this.endStmt(); return null; }
    if (/^(public|private|protected|internal)$/.test(t.v) && this.is(':', 1)) { this.next(); this.next(); return null; }   // C++ public:
    let isStatic = false;
    while (this.is('@')) {                           // Python decorators
      this.next(); const d = this.ident('a decorator name');
      if (d === 'staticmethod' || d === 'classmethod') isStatic = true;
      if (this.is('(') && !this.peek().first) { this.next(); this.args(')'); }
    }
    while (this.isId() && MEMBER_MODS.has(this.peek().v) && this.isId(1) && !this.peek(1).first) {
      if (this.peek().v === 'static') isStatic = true; this.next();
    }
    if (this.is('class') || this.is('struct')) return this.classOrWrapper(this.peek());
    if (this.is('~')) { this.next(); this.ident(); this.scopes.push(new Set()); this.paramList(); this.block(t); this.scopes.pop(); return null; }   // C++ destructor
    if (this.isId() && FUNC_KW.has(t.v) && this.isId(1)) { const kw = this.next().v; return this.methodDecl(this.next().v, kw === 'def', isStatic, t); }
    if (this.isId() && this.is('(', 1)) return this.methodDecl(this.next().v, false, isStatic, t);
    // name = value   /   name: type = value   /   name;   (Python / JavaScript fields)
    if (this.isId() && (this.is('=', 1) || this.is(';', 1) || this.is('}', 1) || this.is(':', 1) || this.peek(1).first || this.peek(1).t === 'eof')) {
      const name = this.next().v;
      if (this.eat(':')) this.type();
      const init = this.eat('=') ? this.expr() : { type: 'Null' };
      this.endStmt(); return N('Field', { name, init }, t);
    }
    // typed:  int count = 0;   std::string name;   Object speak() { ... }
    const typeName = this.type();
    const name = this.ident('a field or method name');
    if (this.is('(')) return this.methodDecl(name, false, isStatic, t);
    const out = [];
    let n = name;
    for (;;) {
      let init;
      if (this.eat('=')) init = this.expr();
      else if (this.is('{') && this.classNames.has(typeName)) { this.next(); init = N('New', { cls: typeName, args: this.args('}').args }, t); }
      else init = defaultFor(typeName);
      out.push(N('Field', { name: n, init }, t));
      if (!this.eat(',')) break;
      n = this.ident('a field name');
    }
    this.endStmt();
    return out.length === 1 ? out[0] : out;
  }
  // The name has been read; the parameter list comes next.
  methodDecl(name, py, isStatic, t) {
    const isCtor = name === '__init__' || name === 'constructor' || name === this.cls.name;
    this.scopes.push(new Set());
    const params = this.paramList();
    let selfName = null;
    if (py && !isStatic) selfName = params.shift() || 'self';     // Python's explicit "self"
    while (this.isId() && /^(const|override|noexcept|final)$/.test(this.peek().v) && !this.peek().first) this.next();
    if (this.eat('throws')) { this.type(); while (this.eat(',')) this.type(); }
    if (this.eat('->')) this.type();
    let superArgs = null; const pre = [];
    // C# ": base(a)"   C++ ": Animal(a), name(n)"
    if (isCtor && !py && this.is(':') && this.isId(1) && !this.peek(1).first && (this.is('(', 2) || this.is('{', 2))) {
      this.next();
      do {
        const id = this.ident('a name in the initializer list');
        const close = this.next().v === '{' ? '}' : ')';
        const { args } = this.args(close);
        if (id === 'base' || id === 'super' || id === this.cls.parent) superArgs = args;
        else pre.push(N('Assign', { target: N('Member', { obj: N('This', {}, t), name: id }, t), op: '=', value: args[0] || { type: 'Null' } }, t));
      } while (this.eat(','));
    }
    let body;
    if (this.is(';') || (this.is('=') && this.peek(1).t === 'num')) {      // abstract / pure virtual:  void speak() = 0;
      if (this.eat('=')) this.next(); this.endStmt(); body = [];
    } else {
      const saved = this.method;
      this.method = { ctor: isCtor, py, selfName };
      try { body = this.block(t).body; } finally { this.method = saved; }
    }
    this.scopes.pop();
    body = pre.concat(body);
    if (isCtor) {
      const k = body.findIndex(s => s.type === 'ExprStmt' && s.expr.type === 'SuperCtor');
      if (k >= 0) { superArgs = body[k].expr.args; body.splice(k, 1); }
      return N('Ctor', { params, body, superArgs, py: py || undefined }, t);
    }
    return N('Method', { name, params, body, static: isStatic || undefined, py: py || undefined }, t);
  }
  // ( int a, std::string& b, c: int )  -> ['a', 'b', 'c'], each declared in the current scope
  paramList() {
    this.expect('(', 'to start the parameter list');
    const params = [];
    while (!this.is(')')) {
      const save = this.pos;
      // optional type before the name (int a, auto a, std::string& s)
      if (this.isId() && (this.isId(1) || this.is('<', 1) || this.is('::', 1) || this.is('&', 1) || this.is('*', 1) || this.is('[', 1) || MODIFIERS.has(this.peek().v))) {
        try { this.type(); } catch (e) { this.pos = save; }
        if (!this.isId()) this.pos = save;
      }
      const pname = this.ident('a parameter name');
      if (this.eat(':')) this.type();                 // Python/TS/Kotlin/Rust: a: int
      params.push(pname); this.declare(pname);
      if (!this.eat(',')) break;
    }
    this.expect(')', 'to close the parameter list');
    return params;
  }

  // Assignment, ++/--, or an expression used as a statement.
  simpleStatement(withEnd) {
    const t = this.peek();
    if (this.is('++') || this.is('--')) {
      const op = this.next().v; const target = this.postfix();
      if (withEnd) this.endStmt();
      return N('IncDec', { target, op }, t);
    }
    const e = this.expr();
    let s;
    if (this.peek().t === 'op' && ASSIGN_OPS.has(this.peek().v)) {
      let op = this.next().v;
      if (!['Ident', 'Index', 'Member'].includes(e.type)) throw Err('Can only assign to a variable, list item or key', t);
      const value = this.expr();
      if (op === '**=' || op === '//=') {
        s = N('Assign', { target: e, op: '=', value: N('Builtin', { op: op === '**=' ? 'pow' : 'floordiv', args: [e, value] }, t) }, t);
      } else if (op === '=' && e.type === 'Ident' && !this.declared(e.name)) {
        this.declare(e.name); s = N('VarDecl', { name: e.name, init: value, implicit: true }, t);
      } else s = N('Assign', { target: e, op, value }, t);
    } else if (this.is('++') || this.is('--')) {
      s = N('IncDec', { target: e, op: this.next().v }, t);
    } else s = N('ExprStmt', { expr: e }, t);
    if (withEnd) this.endStmt();
    return s;
  }

  varDeclList(t, typeName) {
    const out = [];
    do {
      const name = this.ident('a variable name');
      let init = null;
      if (this.eat(':')) this.type();               // TypeScript/Kotlin style  let x: number = 1
      if (this.eat('=')) init = this.expr();
      else if (this.is('{') && typeName && this.classNames.has(typeName)) { const lt = this.next(); init = N('New', { cls: typeName, args: this.args('}').args }, lt); }   // C++  Dog d{"Rex"}
      else if (this.is('{') && typeName) { const lt = this.next(); init = N('List', { items: this.args('}').args }, lt); }   // C++  std::vector<int> v{1,2}
      if (!init) init = defaultFor(typeName);
      this.declare(name);
      out.push(N('VarDecl', { name, init }, t));
    } while (this.eat(','));
    return out.length === 1 ? out[0] : out;
  }

  // int x = 5;   std::string s;   static int add(int a, int b) { ... }
  tryTypedDecl() {
    const save = this.pos; const t = this.peek();
    let sawModifier = false;
    while (this.isId() && MODIFIERS.has(this.peek().v)) { this.next(); sawModifier = true; }
    if (!this.isId()) { this.pos = save; return null; }
    const startsKnown = TYPE_WORDS.has(this.peek().v) || this.is('::', 1) || sawModifier;
    let typeName;
    try { typeName = this.type(); } catch (e) { this.pos = save; return null; }
    const nameTok = this.peek();
    if (nameTok.t !== 'id' || nameTok.first || (!startsKnown && !/^[A-Z]/.test(typeName) && !this.is('(', 1) && !this.is('=', 1))) {
      this.pos = save; return null;
    }
    if (this.is('(', 1) && this.classNames.has(typeName) && !this.funcAhead()) {     // C++  Dog d("Rex");
      const name = this.next().v; this.next();
      const init = N('New', { cls: typeName, args: this.args(')').args }, t);
      this.declare(name); this.endStmt(); return N('VarDecl', { name, init }, t);
    }
    if (this.is('(', 1)) return this.funcDecl(t, true);
    if (this.is('=', 1) || this.is(';', 1) || this.is(',', 1) || this.is('{', 1) || this.peek(1).first || this.peek(1).t === 'eof') {
      const d = this.varDeclList(t, typeName); this.endStmt(); return d;
    }
    this.pos = save; return null;
  }

  // At "name(": is this a function definition (a body follows the parameters)?
  funcAhead() {
    let k = this.pos + 1, depth = 0;
    for (; k < this.toks.length && this.toks[k].t !== 'eof'; k++) {
      if (this.toks[k].v === '(') depth++;
      else if (this.toks[k].v === ')' && --depth === 0) break;
    }
    const nx = this.toks[k + 1];
    return !!nx && (nx.v === '{' || (nx.v === ':' && this.toks[k + 2] && this.toks[k + 2].first) || (nx.t === 'id' && /^(const|override|noexcept)$/.test(nx.v)));
  }
  // Reads a type like  int,  std::vector<std::string>,  List<int>[],  const std::string&
  type() {
    while (this.isId() && MODIFIERS.has(this.peek().v)) this.next();
    let name = this.ident('a type');
    while (this.is('::') || (this.is('.') && this.isId(1))) { this.next(); name += '::' + this.ident('a type'); }
    if (this.is('<')) {
      this.next(); let depth = 1;
      while (depth > 0) {
        const t = this.next();
        if (t.t === 'eof' || (t.first && depth > 0 && t.t !== 'id' && t.v !== '>')) throw Err('Bad type', t);
        if (t.v === '<') depth++; else if (t.v === '>') depth--;
        else if (!(t.t === 'id' || t.v === ',' || t.v === '::' || t.v === '[' || t.v === ']' || t.v === '?')) throw Err('Bad type', t);
      }
    }
    while (this.is('[') && this.is(']', 1)) { this.next(); this.next(); }
    while (this.is('&') || this.is('*') || this.is('?') || this.is('&&')) this.next();
    return name;
  }

  funcDecl(t, typed) {
    if (typed) { /* type already read */ }
    const name = this.ident('a function name');
    this.funcNames.add(name); this.declare(name);
    this.scopes.push(new Set());
    const params = this.paramList();
    if (this.eat('->')) this.type();                 // Python/Rust return type
    else if (this.is(':') && this.isId(1) && this.is('{', 2)) { this.next(); this.type(); }   // Kotlin
    const b = this.block(t);
    this.scopes.pop();
    if (/^main$/i.test(name) && params.length === 1 && params[0] === 'args') params.length = 0;
    return N('FuncDecl', { name, params, body: b.body }, t);
  }

  ifStmt(t) {
    const test = this.expr();
    const b = this.block(t);
    const node = N('If', { test, cons: b.body, alt: null }, t);
    if (this.continues('elif', t, b.mode) || this.continues('elsif', t, b.mode)) {
      const e = this.next(); const inner = this.ifStmt(e); inner.chain = true; node.alt = [inner];
    } else if (this.continues('else', t, b.mode)) {
      const e = this.next();
      if (this.is('if')) { const inner = this.ifStmt(this.next()); inner.chain = true; node.alt = [inner]; }
      else node.alt = this.block(e).body;
    }
    return node;
  }

  forStmt(t) {
    if (this.is('(')) {
      const save = this.pos; this.next();
      // for-each:  for (const x of xs)  for (auto x : xs)  for (String x : xs)  for (x in xs)
      try {
        if (this.isId() && DECL_KW.has(this.peek().v) && this.isId(1)) this.next();
        else if (this.isId() && !this.is('in', 1) && !this.is(':', 1) && !this.is('of', 1)) this.type();
        if (this.isId() && (this.is(':', 1) || this.is('of', 1) || this.is('in', 1))) {
          const name = this.next().v; this.next();
          const iter = this.expr(); this.expect(')', 'to close the loop header');
          this.declare(name);
          return this.finishForIn(t, name, iter);
        }
      } catch (e) { /* not a for-each */ }
      this.pos = save + 1;
      const init = this.is(';') ? null : this.forPart();
      this.expect(';', 'in the loop header');
      const test = this.is(';') ? null : this.expr();
      this.expect(';', 'in the loop header');
      const update = this.is(')') ? null : this.forPart();
      this.expect(')', 'to close the loop header');
      const body = this.block(t).body;
      return simplifyFor(N('CFor', { init, test, update, body }, t));
    }
    const name = this.ident('a loop variable');
    this.expect('in', 'after the loop variable');
    const iter = this.expr();
    this.declare(name);
    return this.finishForIn(t, name, iter);
  }
  forPart() {
    const t = this.peek();
    if (this.isId() && DECL_KW.has(t.v) && this.isId(1)) { this.next(); return this.varDeclList(t, null); }
    const save = this.pos;
    if (this.isId() && this.isId(1)) { const typeName = this.type(); if (this.isId()) return this.varDeclList(t, typeName); this.pos = save; }
    return this.simpleStatement(false);
  }
  finishForIn(t, name, iter) {
    const body = this.block(t).body;
    if (iter.type === 'Builtin' && iter.op === 'range') {
      const a = iter.args;
      const start = a.length > 1 ? a[0] : num(0), end = a.length > 1 ? a[1] : a[0];
      const step = a.length > 2 ? litNum(a[2]) : 1;
      if (step != null && step !== 0) return N('ForRange', { var: name, start, end, step, body }, t);
    }
    return N('ForEach', { var: name, iter, body }, t);
  }
  foreachStmt(t) {
    this.expect('(', 'after foreach');
    if (this.isId() && this.isId(1)) this.type();
    const name = this.ident('a loop variable');
    this.expect('in', 'in the foreach header');
    const iter = this.expr(); this.expect(')', 'to close the foreach header');
    this.declare(name);
    return this.finishForIn(t, name, iter);
  }

  tryStmt(t) {
    const b = this.block(t);
    const node = N('Try', { body: b.body, errVar: null, handler: null, final: null }, t);
    if (this.continues('except', t, b.mode)) {
      const e = this.next();
      if (!this.is(':')) { this.type(); if (this.eat('as')) node.errVar = this.ident(); }
      if (node.errVar) { this.errVars.add(node.errVar); this.declare(node.errVar); }
      node.handler = this.block(e).body;
    } else if (this.continues('catch', t, b.mode)) {
      const e = this.next();
      if (this.eat('(')) {
        if (this.is('...')) this.next();
        else { if (this.isId(1) || this.is('::', 1) || this.is('&', 1) || MODIFIERS.has(this.peek().v)) this.type();
          if (this.isId()) node.errVar = this.next().v; }
        this.expect(')', 'to close catch');
      }
      if (node.errVar) { this.errVars.add(node.errVar); this.declare(node.errVar); }
      node.handler = this.block(e).body;
    }
    if (this.continues('finally', t, b.mode)) { const f = this.next(); node.final = this.block(f).body; }
    if (!node.handler && !node.final) throw Err('A try block needs an except/catch or finally', t);
    if (node.errVar) this.declare(node.errVar);
    return node;
  }

  // std::cout << a << " " << b << std::endl;
  coutStmt() {
    const t = this.peek();
    if (this.eat('std')) this.expect('::');
    this.expect('cout');
    const items = []; let nl = false;
    while (this.eat('<<')) {
      if (this.is('endl') || (this.is('std') && this.is('::', 1) && this.peek(2).v === 'endl')) {
        if (this.eat('std')) this.next(); this.next(); nl = true; continue;
      }
      items.push(this.expr());
    }
    this.endStmt();
    const last = items[items.length - 1];
    if (last && last.type === 'Str' && last.value.endsWith('\n')) {
      nl = true; last.value = last.value.slice(0, -1); if (!last.value) items.pop();
    }
    let args = items, sep = '';
    const spaced = items.length >= 3 && items.length % 2 === 1 &&
      items.every((x, i) => i % 2 === 0 || (x.type === 'Str' && x.value === ' '));
    if (spaced) { args = items.filter((x, i) => i % 2 === 0); sep = ' '; }
    if (args.length <= 1) sep = ' ';
    return N('ExprStmt', { expr: N('Builtin', { op: 'print', args, nl, sep }, t) }, t);
  }

  /* ---- expressions (lowest to highest precedence) ---- */
  expr() { return this.ternary(); }
  ternary() {
    const t = this.peek();
    let e = this.or();
    if (this.is('?') && !this.peek().first) {
      this.next(); const cons = this.ternary(); this.expect(':', 'in the ? : expression'); const alt = this.ternary();
      return N('Ternary', { test: e, cons, alt }, t);
    }
    if (this.is('if') && !this.peek().first) {
      this.next(); const test = this.or(); this.expect('else', 'in the inline if'); const alt = this.ternary();
      return N('Ternary', { test, cons: e, alt }, t);
    }
    return e;
  }
  or() { let e = this.and(); while ((this.is('||') || this.is('or')) && !this.peek().first) { const t = this.next(); e = N('Binary', { op: '||', left: e, right: this.and() }, t); } return e; }
  and() { let e = this.not(); while ((this.is('&&') || this.is('and')) && !this.peek().first) { const t = this.next(); e = N('Binary', { op: '&&', left: e, right: this.not() }, t); } return e; }
  not() { if (this.is('not')) { const t = this.next(); return N('Unary', { op: '!', arg: this.not() }, t); } return this.compare(); }
  compare() {
    let e = this.add();
    for (;;) {
      const t = this.peek(); if (t.first) return e;
      let op = null, negate = false;
      if (t.t === 'op' && ['==', '!=', '===', '!==', '<', '>', '<=', '>='].includes(t.v)) { op = t.v.slice(0, 2); this.next(); }
      else if (this.is('is')) { this.next(); op = this.eat('not') ? '!=' : '=='; }
      else if (this.is('in')) { this.next(); op = 'in'; }
      else if (this.is('not') && this.is('in', 1)) { this.next(); this.next(); op = 'in'; negate = true; }
      else return e;
      const right = this.add();
      if (op === 'in') {
        const c = N('Builtin', { op: 'contains', args: [right, e] }, t);
        e = negate ? N('Unary', { op: '!', arg: c }, t) : c;
      } else e = N('Binary', { op, left: e, right }, t);
    }
  }
  add() { let e = this.mul(); while ((this.is('+') || this.is('-')) && !this.peek().first) { const t = this.next(); e = N('Binary', { op: t.v, left: e, right: this.mul() }, t); } return e; }
  mul() {
    let e = this.unary();
    while ((this.is('*') || this.is('/') || this.is('%') || this.is('//')) && !this.peek().first) {
      const t = this.next(); const right = this.unary();
      e = t.v === '//' ? N('Builtin', { op: 'floordiv', args: [e, right] }, t) : N('Binary', { op: t.v, left: e, right }, t);
    }
    return e;
  }
  unary() {
    const t = this.peek();
    if (this.is('-')) { this.next(); const a = this.unary(); if (a.type === 'Num') return Object.assign(a, { value: -a.value }); return N('Unary', { op: '-', arg: a }, t); }
    if (this.is('+')) { this.next(); return this.unary(); }
    if (this.is('!')) { this.next(); return N('Unary', { op: '!', arg: this.unary() }, t); }
    if (this.is('not')) { this.next(); return N('Unary', { op: '!', arg: this.unary() }, t); }
    return this.power();
  }
  power() {
    const e = this.postfix();
    if (this.is('**') && !this.peek().first) { const t = this.next(); return N('Builtin', { op: 'pow', args: [e, this.unary()] }, t); }
    return e;
  }
  postfix() {
    let e = this.primary();
    for (;;) {
      const t = this.peek();
      if (this.is('.') || this.is('->') || (this.is('?') && this.is('.', 1))) {
        if (this.is('?')) this.next();
        this.next(); const name = this.ident('a name after "."');
        const isCall = this.is('(') && !this.peek().first;
        let args = [], kw = {};
        if (isCall) { this.next(); ({ args, kw } = this.args(')')); }
        if (e.type === 'Super' || (e.type === 'SuperCtor' && e.bare)) {      // super.speak()  super().speak()  base.Speak()  super().__init__(a)
          if (isCall && name === '__init__') e = N('SuperCtor', { args }, t);
          else if (isCall) e = N('SuperMethod', { name, args }, t);
          else e = N('Member', { obj: N('This', {}, t), name }, t);
        } else if (e.type === 'This') e = isCall ? N('MethodCall', { obj: e, name, args }, t) : N('Member', { obj: e, name }, t);
        else e = isCall ? this.callMember(e, name, args, kw, t) : this.member(e, name, t);
        continue;
      }
      if (t.first) return e;
      if (this.is('(')) { this.next(); const { args, kw } = this.args(')'); e = this.call(e, args, kw, t); continue; }
      if (this.is('[')) { this.next(); e = this.indexOrSlice(e, t); continue; }
      return e;
    }
  }
  indexOrSlice(obj, t) {
    let start = null, end = null;
    if (!this.is(':')) start = this.expr();
    if (this.eat(':')) {
      if (!this.is(']')) end = this.expr();
      this.expect(']');
      const args = [obj, start || num(0)]; if (end) args.push(end);
      return N('Builtin', { op: 'slice', args }, t);
    }
    this.expect(']');
    return N('Index', { obj, index: start }, t);
  }
  args(close) {
    const args = [], kw = {};
    while (!this.is(close)) {
      if (this.isId() && this.is('=', 1)) { const k = this.next().v; this.next(); kw[k] = this.expr(); }
      else args.push(this.expr());
      if (!this.eat(',')) break;
    }
    this.expect(close);
    return { args, kw };
  }
  choose(cands, recv, args) {
    let c = cands.filter(x => !x.form.match || x.form.match(recv, args));
    if (!c.length) c = cands;
    return c.find(x => this.settings.builtins[x.op] === x.form.id) || c[0];
  }
  builtinFrom(hit, recv, args, kw, t, src, msrc) {
    const f = hit.form; let a;
    if (f.k === 'method' || f.k === 'prop') {
      const r = f.recv || 0; a = args.slice(); a.splice(r, 0, recv);
    } else if (f.order) { a = []; f.order.forEach((ci, wi) => { a[ci] = args[wi]; }); }
    else a = args.slice();
    if (f.lenArg && a.length > 2) a[2] = addNodes(a[1], a[2]);
    if (f.iterPair && a[0] && a[0].type === 'MethodCall') a = [a[0].obj];
    const node = N('Builtin', { op: hit.op, args: a }, t);
    if (hit.op === 'str' && a.length === 1 && a[0].type === 'Ident' && this.errVars.has(a[0].name)) node.op = 'message';
    if (hit.op === 'print') {
      node.nl = !hit.noNl; node.sep = ' ';
      if (kw.end && kw.end.type === 'Str') node.nl = kw.end.value === '\n';
      if (kw.sep && kw.sep.type === 'Str') node.sep = kw.sep.value;
    }
    if (src) { node.src = src; node.raw = args; }
    // Remember how a method/property was written, in case it turns out to be a user class member.
    if (msrc) { node.msrc = msrc; node.mkind = f.k; node.mrecv = recv; node.mraw = args; }
    return node;
  }
  call(callee, args, kw, t) {
    if (callee.type === 'Super') return N('SuperCtor', { args, bare: !args.length }, t);     // super(a)  /  Python super()
    if (callee.type === 'Ident' && this.classNames.has(callee.name)) return N('New', { cls: callee.name, args }, t);   // Dog("Rex")
    if (callee.type === 'Ident' && callee.name.includes('::')) {            // C++  Animal::speak()  Dog::make()
      const parts = callee.name.split('::');
      if (parts.length === 2 && this.classNames.has(parts[0])) {
        if (this.cls && parts[0] === this.cls.parent) return N('SuperMethod', { name: parts[1], args }, t);
        return N('MethodCall', { obj: N('Ident', { name: parts[0] }, t), name: parts[1], args }, t);
      }
    }
    const name = dotted(callee);
    if (name === 'List::of' || name === 'Arrays::asList' || name === 'list') {
      if (name === 'list' && args.length === 1) return args[0];
      return N('List', { items: args }, t);
    }
    if (name && !this.funcNames.has(name)) {
      const key = name.replace(/::/g, '.').replace(/^std\./, 'std::');
      const hit = this.T.fn.get(key) || this.T.fn.get(name);
      if (hit) return this.builtinFrom(this.choose(hit, null, args), null, args, kw, t, callee.type === 'Ident' ? callee.name : null);
    }
    if (callee.type === 'Ident') return N('Call', { name: callee.name, args }, t);
    throw Err('Unknown function ' + (name ? '"' + name.replace(/::/g, '.') + '"' : ''), t);
  }
  callMember(obj, name, args, kw, t) {
    const full = dotted(obj);
    if (full === 'List' && name === 'of' || full === 'Arrays' && name === 'asList') return N('List', { items: args }, t);
    if (full) {
      const key = (full + '.' + name).replace(/::/g, '.').replace(/^std\./, 'std::');
      const hit = this.T.fn.get(key);
      if (hit) return this.builtinFrom(this.choose(hit, null, args), null, args, kw, t);
      if (/^(Console|System|Math|String|Collections)$/.test(full.split('::')[0]))
        throw Err('Unknown built-in "' + full.replace(/::/g, '.') + '.' + name + '"', t);
    }
    const hit = this.T.method.get(name);
    if (hit) return this.builtinFrom(this.choose(hit, obj, args), obj, args, kw, t, null, name);
    return N('MethodCall', { obj, name, args }, t);
  }
  member(obj, name, t) {
    const hit = this.T.prop.get(name);
    if (hit) return this.builtinFrom(this.choose(hit, obj, []), obj, [], {}, t, null, name);
    return N('Member', { obj, name }, t);
  }

  primary() {
    const t = this.peek();
    if (t.t === 'num') { this.next(); return N('Num', { value: t.v, isFloat: t.isFloat }, t); }
    if (t.t === 'str') { this.next(); return N('Str', { value: t.v }, t); }
    if (t.t === 'tpl') { this.next(); return this.template(t); }
    if (this.is('(')) {
      this.next();
      // C-style cast (int)x / (double)x  -> just the value
      if (this.isId() && TYPE_WORDS.has(this.peek().v) && this.is(')', 1)) { this.next(); this.next(); return this.unary(); }
      const e = this.expr(); this.expect(')'); return e;
    }
    if (this.is('[')) { this.next(); return N('List', { items: this.args(']').args }, t); }
    if (this.is('{')) {
      this.next(); const entries = [];
      while (!this.is('}')) {
        const kt = this.peek(); let key;
        if (kt.t === 'id' && this.is(':', 1)) { this.next(); key = N('Str', { value: kt.v }, kt); }
        else key = this.expr();
        this.expect(':', 'between a key and its value');
        entries.push({ key, value: this.expr() });
        if (!this.eat(',')) break;
      }
      this.expect('}');
      return N('Map', { entries }, t);
    }
    if (t.t === 'id') {
      this.next();
      if (t.v in LITERALS) return N('Bool', { value: LITERALS[t.v] }, t);
      if (NULLS.has(t.v)) return N('Null', {}, t);
      if (t.v === 'new') return this.newExpr(t);
      if (this.cls && (t.v === 'this' || t.v === 'self' || (this.method && t.v === this.method.selfName))) return N('This', {}, t);
      if (this.cls && (t.v === 'super' || t.v === 'base') && (this.is('(') || this.is('.') || this.is('->'))) return N('Super', {}, t);
      let name = t.v;
      while (this.is('::') && this.isId(1)) { this.next(); name += '::' + this.next().v; }
      if (/^(std::)?vector$/.test(name) && (this.is('{') || this.is('<'))) {
        if (this.is('<')) { this.pos--; this.type(); }
        this.expect('{'); return N('List', { items: this.args('}').args }, t);
      }
      return N('Ident', { name }, t);
    }
    throw Err('Unexpected ' + desc(t), t);
  }
  newExpr(t) {
    let name = this.ident('a class name after "new"');
    while (this.is('.') || this.is('::')) { this.next(); name = this.ident(); }
    if (this.is('<')) { this.pos--; this.type(); }
    if (this.classNames.has(name)) {
      const close = this.is('{') ? '}' : ')';
      const args = this.eat('(') || this.eat('{') ? this.args(close).args : [];
      return N('New', { cls: name, args }, t);
    }
    const arr = this.is('[') && this.is(']', 1);
    if (arr) { this.next(); this.next(); }
    if (this.is('{')) { this.next(); return N(MAP_CLASSES.has(name) && !arr ? 'Map' : 'List', MAP_CLASSES.has(name) && !arr ? { entries: [] } : { items: this.args('}').args }, t); }
    let args = [], kw = {};
    if (this.eat('(')) ({ args, kw } = this.args(')'));
    const hit = this.T.neu.get(name);
    if (hit) return this.builtinFrom(this.choose(hit, null, args), null, args, kw, t);
    if (LIST_CLASSES.has(name) || arr) return args.length && !(args[0].type === 'Num') ? args[0] : N('List', { items: [] }, t);
    if (MAP_CLASSES.has(name)) return N('Map', { entries: [] }, t);
    if (/Exception|Error/.test(name)) return N('Builtin', { op: 'error', args }, t);
    throw Err('Unknown class "' + name + '". Define it with  class ' + name + ' { ... }', t);
  }
  template(t) {
    const parts = t.v.map(p => {
      if (typeof p === 'string') return p;
      const sub = P.lex(p.expr, {});
      sub.toks.forEach(x => { x.line = p.line; x.first = false; });
      const sp = new Parser(sub.toks, [], this.settings); sp.scopes = this.scopes; sp.funcNames = this.funcNames; sp.errVars = this.errVars;
      sp.classNames = this.classNames; sp.cls = this.cls; sp.method = this.method;
      return sp.expr();
    });
    return N('Template', { parts }, t);
  }
}

/* ---- helpers ---- */
function desc(t) { return t.t === 'eof' ? 'the end of the program' : t.t === 'str' ? 'text "' + t.v + '"' : '"' + t.v + '"'; }
function dotted(e) {
  if (e.type === 'Ident') return e.name;
  if (e.type === 'Member') { const o = dotted(e.obj); return o ? o + '.' + e.name : null; }
  return null;
}
function litNum(n) {
  if (n.type === 'Num') return n.value;
  if (n.type === 'Unary' && n.op === '-' && n.arg.type === 'Num') return -n.arg.value;
  return null;
}
function addNodes(a, b) {
  const x = litNum(a), y = litNum(b);
  if (x === 0) return b;
  if (x != null && y != null) return num(x + y);
  return { type: 'Binary', op: '+', left: a, right: b };
}
function defaultFor(typeName) {
  const t = (typeName || '').replace(/^std::/, '');
  if (/^(int|long|short|byte|size_t|Integer|unsigned)$/.test(t)) return num(0);
  if (/^(float|double|decimal|Double)$/.test(t)) return { type: 'Num', value: 0, isFloat: true };
  if (/^(string|String)$/.test(t)) return { type: 'Str', value: '' };
  if (/^(bool|boolean|Boolean)$/.test(t)) return { type: 'Bool', value: false };
  if (/^(vector|List|ArrayList)$/.test(t)) return { type: 'List', items: [] };
  if (/^(map|Map|HashMap|Dictionary|unordered_map)$/.test(t)) return { type: 'Map', entries: [] };
  return { type: 'Null' };
}
// for (int i = a; i < b; i++)  ->  counting loop, so it can be shown as range(a, b)
function simplifyFor(f) {
  const init = Array.isArray(f.init) ? (f.init.length === 1 ? f.init[0] : null) : f.init;
  if (!init || !f.test || !f.update) return f;
  let name, start;
  if (init.type === 'VarDecl') { name = init.name; start = init.init; }
  else if (init.type === 'Assign' && init.op === '=' && init.target.type === 'Ident') { name = init.target.name; start = init.value; }
  else return f;
  const u = f.update; let step = null;
  if (u.type === 'IncDec' && u.target.type === 'Ident' && u.target.name === name) step = u.op === '++' ? 1 : -1;
  else if (u.type === 'Assign' && u.target.type === 'Ident' && u.target.name === name && (u.op === '+=' || u.op === '-=')) {
    const k = litNum(u.value); if (k != null && k !== 0) step = u.op === '+=' ? k : -k;
  }
  const t = f.test;
  if (!step || t.type !== 'Binary' || t.left.type !== 'Ident' || t.left.name !== name) return f;
  let end;
  if (step > 0 && t.op === '<') end = t.right;
  else if (step > 0 && t.op === '<=') end = addNodes(num(1), t.right);
  else if (step < 0 && t.op === '>') end = t.right;
  else if (step < 0 && t.op === '>=') end = addNodes(num(-1), t.right);
  else return f;
  if (end.type === 'Binary' && end.left.type === 'Num') end = { type: 'Binary', op: end.left.value < 0 ? '-' : '+', left: end.right, right: num(Math.abs(end.left.value)) };
  return { type: 'ForRange', var: name, start, end, step, body: f.body, line: f.line };
}
/* ---- classes, after the whole program is read ----
   1. obj.add(x) was read as the list built-in "append"; if a class defines "add", it is a method call.
   2. Java/C#/C++ methods may use fields and methods without "this.": make that explicit, so the
      program can be shown in Python (self.count) or JavaScript (this.count).                       */
function walk(node, fn) {                 // rebuild the tree bottom-up; fn may replace a node
  if (!node || typeof node !== 'object') return node;
  if (Array.isArray(node)) { for (let i = 0; i < node.length; i++) node[i] = walk(node[i], fn); return node; }
  for (const k of Object.keys(node)) if (node[k] && typeof node[k] === 'object') node[k] = walk(node[k], fn);
  return fn(node);
}
function resolveClasses(prog) {
  const classes = new Map();
  walk(prog, n => { if (n.type === 'ClassDecl') classes.set(n.name, n); return n; });
  const own = new Map();
  for (const [name, c] of classes) {
    const fields = new Set(), methods = new Set();
    c.members.forEach(m => {
      if (m.type === 'Field') fields.add(m.name);
      if (m.type === 'Method') methods.add(m.name);
      if (m.type === 'Method' || m.type === 'Ctor') walk(m.body, n => {
        if (n.type === 'Assign' && n.target.type === 'Member' && n.target.obj.type === 'This') fields.add(n.target.name);
        return n;
      });
    });
    own.set(name, { fields, methods });
  }
  const allFields = new Set(), allMethods = new Set();
  own.forEach(o => { o.fields.forEach(f => allFields.add(f)); o.methods.forEach(m => { if (!STR_METHODS.has(m)) allMethods.add(m); }); });
  (function pre(node) {                     // top-down, so a shared sub-tree is converted once
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) { for (let i = 0; i < node.length; i++) node[i] = pre(node[i]); return node; }
    if (node.type === 'Builtin' && node.msrc) {
      const r = node.msrc, recv = node.mrecv, raw = node.mraw, kind = node.mkind;
      delete node.msrc; delete node.mrecv; delete node.mraw; delete node.mkind;
      if (kind === 'method' && allMethods.has(r)) node = { type: 'MethodCall', obj: recv, name: r, args: raw, line: node.line };
      else if (kind === 'prop' && allFields.has(r)) node = { type: 'Member', obj: recv, name: r, line: node.line };
    }
    for (const k of Object.keys(node)) if (node[k] && typeof node[k] === 'object') node[k] = pre(node[k]);
    return node;
  })(prog);
  // fields and methods of a class including everything it inherits
  const chain = (name, key, seen) => {
    const out = new Set(); seen = seen || new Set();
    while (name && own.has(name) && !seen.has(name)) { seen.add(name); own.get(name)[key].forEach(x => out.add(x)); name = classes.get(name).parent; }
    return out;
  };
  const This = () => ({ type: 'This' });
  for (const [name, c] of classes) {
    const F = chain(name, 'fields'), Ms = chain(name, 'methods');
    c.members.forEach(m => {
      if ((m.type !== 'Method' && m.type !== 'Ctor') || m.py) return;
      const locals = new Set(m.params);
      walk(m.body, n => {
        if (n.type === 'VarDecl' && !(n.implicit && F.has(n.name))) locals.add(n.name);
        if (n.type === 'ForRange' || n.type === 'ForEach') locals.add(n.var);
        if (n.type === 'Try' && n.errVar) locals.add(n.errVar);
        if (n.type === 'FuncDecl') locals.add(n.name);
        return n;
      });
      m.body = walk(m.body, n => {
        if (n.type === 'Ident' && F.has(n.name) && !locals.has(n.name)) return { type: 'Member', obj: This(), name: n.name, line: n.line };
        if (n.type === 'Call' && Ms.has(n.name) && !locals.has(n.name)) return { type: 'MethodCall', obj: This(), name: n.name, args: n.args, line: n.line };
        if (n.type === 'Builtin' && n.src && Ms.has(n.src) && !locals.has(n.src)) return { type: 'MethodCall', obj: This(), name: n.src, args: n.raw, line: n.line };
        if (n.type === 'VarDecl' && n.implicit && F.has(n.name)) return { type: 'Assign', target: { type: 'Member', obj: This(), name: n.name }, op: '=', value: n.init, line: n.line };
        return n;
      });
    });
  }
  walk(prog, n => { delete n.implicit; if (n.type === 'Method' || n.type === 'Ctor') delete n.py; return n; });
}
// A user-defined function named like a built-in (e.g. "max") wins over the built-in.
function resolveUserFunctions(node, names) {
  if (!node || typeof node !== 'object') return node;
  if (Array.isArray(node)) { node.forEach((x, i) => { node[i] = resolveUserFunctions(x, names); }); return node; }
  for (const k of Object.keys(node)) if (node[k] && typeof node[k] === 'object') node[k] = resolveUserFunctions(node[k], names);
  if (node.type === 'Builtin' && node.src && names.has(node.src)) return { type: 'Call', name: node.src, args: node.raw, line: node.line };
  if (node.type === 'Builtin') { delete node.src; delete node.raw; }
  return node;
}

Object.assign(P, { parse, STR_METHODS, builtinTables: tables });
})(typeof window !== 'undefined' ? window : globalThis);
