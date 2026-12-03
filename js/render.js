/* Polyglot renderer: writes the language-neutral program tree back out as
   text, using every per-feature choice in the user's profile. */
(function (G) {
'use strict';
const P = G.Polyglot = G.Polyglot || {};
const PR = { ternary: 1, or: 2, and: 3, not: 4, cmp: 5, add: 6, mul: 7, unary: 8, pow: 9, post: 10, prim: 11 };
const BIN = { '||': PR.or, '&&': PR.and, '==': PR.cmp, '!=': PR.cmp, '<': PR.cmp, '>': PR.cmp, '<=': PR.cmp, '>=': PR.cmp,
  '+': PR.add, '-': PR.add, '*': PR.mul, '/': PR.mul, '%': PR.mul };
const VAR_TYPES = {
  'typed-java': { int: 'int', double: 'double', string: 'String', bool: 'boolean', any: 'var' },
  'typed-csharp': { int: 'int', double: 'double', string: 'string', bool: 'bool', any: 'var' },
  'typed-cpp': { int: 'int', double: 'double', string: 'std::string', bool: 'bool', any: 'auto' } };
const FUNC_TYPES = {
  'typed-java': { int: 'int', double: 'double', string: 'String', bool: 'boolean', any: 'Object', prefix: 'static ' },
  'typed-csharp': { int: 'int', double: 'double', string: 'string', bool: 'bool', any: 'dynamic', prefix: 'static ' },
  'typed-cpp': { int: 'int', double: 'double', string: 'std::string', bool: 'bool', any: 'auto', prefix: '' } };
const num = v => ({ type: 'Num', value: v, isFloat: false });
const isIdent = s => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(s);

function render(ast, settings) {
  return new Renderer(P.normalize(settings)).program(ast);
}

class Renderer {
  constructor(s) {
    this.s = s; this.x = s.syntax; this.sem = s.semantics;
    this.unit = this.x.indentUnit === 'tab' ? '\t' : ' '.repeat(+this.x.indentUnit || 4);
    this.types = [new Map()];
  }
  get braces() { return this.x.block === 'braces'; }
  get semi() { return this.x.semicolons === 'semi' ? ';' : ''; }
  mark() { return this.x.comment === '//' && P.formOf(this.s, 'floordiv').k !== 'op' ? '//' : '#'; }
  pad(d) { return this.unit.repeat(d); }
  program(ast) {
    // Every class in the program, with the fields each one sets (used for inheritance and field lists).
    this.classes = new Map(); this.fieldNames = new Set(); this.curClass = null;
    const find = n => {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) return n.forEach(find);
      if (n.type === 'ClassDecl') { this.classes.set(n.name, n); fieldsOf(n).forEach(f => this.fieldNames.add(f)); }
      for (const k of Object.keys(n)) if (n[k] && typeof n[k] === 'object') find(n[k]);
    };
    find(ast.body);
    const out = []; this.stmts(ast.body, 0, out); return out.join('\n').replace(/\s+$/, '') + '\n';
  }
  stmts(list, d, out) { list.forEach(s => this.stmt(s, d, out)); }
  push(out, d, text, s) { out.push(this.pad(d) + text + (s && s.trail ? '  ' + this.mark() + ' ' + s.trail : '')); }

  /* A block: header + body. joinPrev lets "} else {" share a line. */
  block(header, body, d, out, s, joinPrev) {
    if (!this.braces) {
      this.push(out, d, header + ':', s);
      if (body.length && body.some(b => b.type !== 'Comment' && b.type !== 'Blank')) this.stmts(body, d + 1, out);
      else { this.stmts(body, d + 1, out); this.push(out, d + 1, 'pass'); }
      return;
    }
    if (this.x.braceStyle === 'next') {
      this.push(out, d, header, s); this.push(out, d, '{');
    } else if (joinPrev && out.length && out[out.length - 1].trim() === '}') {
      out[out.length - 1] = this.pad(d) + '} ' + header + ' {' + (s && s.trail ? '  ' + this.mark() + ' ' + s.trail : '');
    } else this.push(out, d, header + ' {', s);
    this.stmts(body, d + 1, out);
    this.push(out, d, '}');
  }
  cond(e) { return this.braces ? '(' + this.e(e) + ')' : this.e(e); }
  scoped(fn) { this.types.push(new Map()); try { return fn(); } finally { this.types.pop(); } }

  stmt(s, d, out) {
    const semi = this.semi;
    switch (s.type) {
      case 'Blank': out.push(''); return;
      case 'Comment': this.push(out, d, this.mark() + (s.text ? ' ' + s.text : '')); return;
      case 'VarDecl': case 'Assign': case 'IncDec': this.push(out, d, this.simple(s) + semi, s); return;
      case 'ExprStmt': this.push(out, d, this.e(s.expr) + semi, s); return;
      case 'Return': this.push(out, d, 'return' + (s.value ? ' ' + this.e(s.value) : '') + semi, s); return;
      case 'Break': this.push(out, d, 'break' + semi, s); return;
      case 'Continue': this.push(out, d, 'continue' + semi, s); return;
      case 'Throw': this.push(out, d, (this.x.tryCatch === 'except' ? 'raise ' : 'throw ') + this.e(s.value) + semi, s); return;
      case 'Block':
        if (this.braces) { this.push(out, d, '{'); this.scoped(() => this.stmts(s.body, d + 1, out)); this.push(out, d, '}'); }
        else this.stmts(s.body, d, out);
        return;
      case 'If': {
        let node = s, first = true;
        for (;;) {
          const kw = first ? 'if' : (this.x.elseIf === 'elif' ? 'elif' : 'else if');
          this.scoped(() => this.block(kw + ' ' + this.cond(node.test), node.cons, d, out, first ? s : node, !first));
          first = false;
          const alt = node.alt;
          if (alt && alt.length === 1 && alt[0].type === 'If' && !alt[0].trail) { node = alt[0]; continue; }
          if (alt && alt.length) this.scoped(() => this.block('else', alt, d, out, null, true));
          return;
        }
      }
      case 'While': this.scoped(() => this.block('while ' + this.cond(s.test), s.body, d, out, s)); return;
      case 'ForRange': this.scoped(() => { this.types[this.types.length - 1].set(s.var, 'int'); this.block(this.rangeHeader(s), s.body, d, out, s); }); return;
      case 'ForEach': this.scoped(() => this.block(this.eachHeader(s), s.body, d, out, s)); return;
      case 'CFor': return this.cfor(s, d, out);
      case 'FuncDecl': return this.func(s, d, out);
      case 'Try': return this.tryStmt(s, d, out);
      case 'ClassDecl': return this.classDecl(s, d, out);
      case 'Field': return this.field(s, d, out);
      case 'Ctor': case 'Method': return this.method(s, d, out);
      case 'Label': this.push(out, this.braces ? d - 1 : d, s.text); return;
    }
    throw new Error('Cannot show statement ' + s.type);
  }
  simple(s) {
    if (!s) return '';
    if (Array.isArray(s)) return s.map(x => this.simple(x)).join(', ');
    switch (s.type) {
      case 'VarDecl': {
        const t = this.infer(s.init);
        this.types[this.types.length - 1].set(s.name, t);
        const v = this.x.varDecl;
        const kw = v === 'bare' ? '' : VAR_TYPES[v] ? VAR_TYPES[v][t] || (this.classes.has(t) ? t : VAR_TYPES[v].any) : v;
        return (kw ? kw + ' ' : '') + s.name + ' = ' + this.e(s.init);
      }
      case 'Assign': return this.e(s.target, PR.post) + ' ' + s.op + ' ' + this.e(s.value);
      case 'IncDec': return this.x.incr === '++' ? this.e(s.target, PR.post) + s.op : this.e(s.target, PR.post) + ' ' + s.op[0] + '= 1';
      case 'ExprStmt': return this.e(s.expr);
    }
    return '';
  }
  rangeHeader(s) {
    const v = s.var, st = s.step, x = this.x;
    if (x.forRange === 'range') {
      const parts = [];
      if (st === 1 && isZero(s.start)) parts.push(this.e(s.end));
      else { parts.push(this.e(s.start), this.e(s.end)); if (st !== 1) parts.push(String(st)); }
      return 'for ' + v + ' in range(' + parts.join(', ') + ')';
    }
    const kw = x.forRange === 'c-let' ? 'let' : 'int';
    const upd = Math.abs(st) === 1 && x.incr === '++' ? v + (st > 0 ? '++' : '--') : v + (st > 0 ? ' += ' : ' -= ') + Math.abs(st);
    return 'for (' + kw + ' ' + v + ' = ' + this.e(s.start) + '; ' + v + (st > 0 ? ' < ' : ' > ') + this.e(s.end) + '; ' + upd + ')';
  }
  eachHeader(s) {
    const v = s.var, it = this.e(s.iter);
    switch (this.x.forEach) {
      case 'of': return 'for (const ' + v + ' of ' + it + ')';
      case 'colon-java': return 'for (var ' + v + ' : ' + it + ')';
      case 'colon-cpp': return 'for (auto ' + v + ' : ' + it + ')';
      case 'foreach': return 'foreach (var ' + v + ' in ' + it + ')';
      default: return this.braces ? 'for (' + v + ' in ' + it + ')' : 'for ' + v + ' in ' + it;
    }
  }
  cfor(s, d, out) {
    this.scoped(() => {
      if (this.x.forRange === 'range') {           // no C-style for in this style: use a while loop
        if (s.init) this.stmt(Array.isArray(s.init) ? s.init[0] : s.init, d, out);
        const body = s.update ? s.body.concat([s.update]) : s.body;
        this.block('while ' + this.cond(s.test || { type: 'Bool', value: true }), body, d, out, s);
        return;
      }
      const h = 'for (' + this.simple(s.init) + '; ' + (s.test ? this.e(s.test) : '') + '; ' + this.simple(s.update) + ')';
      this.block(h, s.body, d, out, s);
    });
  }
  func(s, d, out) {
    const f = this.x.funcDecl, T = FUNC_TYPES[f];
    let header;
    if (T) {
      const rv = returnsValue(s.body);
      const rt = rv ? (T[this.infer(rv)] || T.any) : 'void';
      header = T.prefix + rt + ' ' + s.name + '(' + s.params.map(p => T.any + ' ' + p).join(', ') + ')';
      if (s.name === 'main' && f !== 'typed-cpp') header = T.prefix + 'void main(' + (f === 'typed-java' ? 'String[] args' : 'string[] args') + ')';
      if (s.name === 'main' && f === 'typed-cpp') header = 'int main()';
    } else header = f + ' ' + s.name + '(' + s.params.join(', ') + ')';
    if (out.length && out[out.length - 1] !== '' && d === 0) out.push('');
    this.scoped(() => this.block(header, s.body, d, out, s));
  }
  /* ---------- classes ---------- */
  get cstyle() { return this.x.classDecl; }
  selfDot() { return this.x.selfWord === 'arrow' ? 'this->' : this.x.selfWord === 'self' ? 'self.' : 'this.'; }
  // every field a class has, including inherited ones
  inherited(name) {
    const out = new Set(), seen = new Set();
    while (name && this.classes.has(name) && !seen.has(name)) { seen.add(name); const c = this.classes.get(name); fieldsOf(c).forEach(f => out.add(f)); name = c.parent; }
    return out;
  }
  classDecl(s, d, out) {
    const st = this.cstyle, par = s.parent;
    const header = 'class ' + s.name + (!par ? '' : st === 'python' ? '(' + par + ')' : st === 'csharp' ? ' : ' + par
      : st === 'cpp' ? ' : public ' + par : ' extends ' + par);
    const assigned = assignedFields(s);
    let members = s.members;
    if (st === 'python' || st === 'js') {
      // Python and JavaScript create fields by assigning them: an empty declaration is not needed.
      members = members.filter(m => !(m.type === 'Field' && m.init.type === 'Null' && assigned.has(m.name)));
    } else {
      // Java, C# and C++ declare every field at the top of the class.
      const known = this.inherited(par);
      members.forEach(m => { if (m.type === 'Field') known.add(m.name); });
      const added = Array.from(assigned).filter(n => !known.has(n)).map(n => ({ type: 'Field', name: n, init: { type: 'Null' } }));
      if (added.length && members.length && members[0].type !== 'Field' && members[0].type !== 'Blank') added.push({ type: 'Blank' });
      members = added.concat(members);
    }
    while (members.length && members[0].type === 'Blank') members = members.slice(1);
    if (st === 'cpp') members = [{ type: 'Label', text: 'public:' }].concat(members);
    if (out.length && out[out.length - 1] !== '' && d === 0) out.push('');
    const saved = this.curClass; this.curClass = s;
    try { this.scoped(() => this.block(header, members, d, out, s)); } finally { this.curClass = saved; }
    if (st === 'cpp' && this.braces) out[out.length - 1] += ';';
  }
  field(s, d, out) {
    const st = this.cstyle;
    if (st === 'python' || st === 'js') { this.push(out, d, s.name + ' = ' + this.e(s.init) + this.semi, s); return; }
    const T = FUNC_TYPES['typed-' + st], none = s.init.type === 'Null';
    const t = none ? null : this.infer(s.init);
    const ty = T[t] || (this.classes.has(t) ? t : T.any);
    this.push(out, d, (st === 'csharp' ? 'public ' : '') + ty + ' ' + s.name + (none ? '' : ' = ' + this.e(s.init)) + this.semi, s);
  }
  method(s, d, out) {
    const st = this.cstyle, T = FUNC_TYPES['typed-' + st], cls = this.curClass;
    const isCtor = s.type === 'Ctor';
    const strM = !isCtor && P.STR_METHODS.has(s.name);
    let name = s.name;
    if (strM) name = { python: '__str__', js: 'toString', java: 'toString', csharp: 'toString', cpp: 'to_string' }[st];
    if (strM && st === 'csharp') name = 'ToString';
    const sup = isCtor && s.superArgs && cls && cls.parent ? '(' + s.superArgs.map(a => this.e(a)).join(', ') + ')' : null;
    let body = s.body, header;
    if (st === 'python') {
      if (s.static) this.push(out, d, '@staticmethod');
      const self = this.x.selfWord === 'self' ? 'self' : 'this';
      header = 'def ' + (isCtor ? '__init__' : name) + '(' + (s.static ? [] : [self]).concat(s.params).join(', ') + ')';
    } else if (st === 'js') {
      header = (s.static ? 'static ' : '') + (isCtor ? 'constructor' : name) + '(' + s.params.join(', ') + ')';
    } else {
      const rv = isCtor ? null : returnsValue(body);
      const rt = strM ? T.string : rv ? (T[this.infer(rv)] || T.any) : 'void';
      const pre = (st === 'csharp' || (st === 'java' && strM) ? 'public ' : '') + (s.static ? 'static ' : '') + (st === 'csharp' && strM ? 'override ' : '');
      header = pre + (isCtor ? cls.name : rt + ' ' + name) + '(' + s.params.map(p => T.any + ' ' + p).join(', ') + ')';
      if (sup && st === 'csharp') header += ' : base' + sup;
      if (sup && st === 'cpp') header += ' : ' + cls.parent + sup;
    }
    if (sup && (st === 'python' || st === 'js' || st === 'java')) body = [{ type: 'ExprStmt', expr: { type: 'SuperCtor', args: s.superArgs } }].concat(body);
    this.scoped(() => this.block(header, body, d, out, s));
  }

  tryStmt(s, d, out) {
    const tc = this.x.tryCatch, v = s.errVar;
    this.scoped(() => this.block('try', s.body, d, out, s));
    if (s.handler) {
      let h;
      if (tc === 'except') h = v ? 'except Exception as ' + v : 'except Exception';
      else if (tc === 'catch') h = v ? 'catch (' + v + ')' : 'catch';
      else if (tc === 'catch-typed') h = 'catch (Exception' + (v ? ' ' + v : '') + ')';
      else h = v ? 'catch (const std::exception& ' + v + ')' : 'catch (...)';
      this.scoped(() => { if (v) this.types[this.types.length - 1].set(v, 'error'); this.block(h, s.handler, d, out, null, true); });
    }
    if (s.final) this.scoped(() => this.block('finally', s.final, d, out, null, true));
  }

  /* ---------- expressions ---------- */
  e(n, min) { const [str, p] = this.ex(n); return p < (min || 0) ? '(' + str + ')' : str; }
  ex(n) {
    const x = this.x;
    switch (n.type) {
      case 'Num': {
        let s = String(n.value);
        if (n.isFloat && Number.isInteger(n.value)) s += '.0';
        return [s, n.value < 0 ? PR.unary : PR.prim];
      }
      case 'Str': return [this.quote(n.value), PR.prim];
      case 'Bool': return [x.bools === 'title' ? (n.value ? 'True' : 'False') : String(n.value), PR.prim];
      case 'Null': return [x.nullWord, PR.prim];
      case 'Ident': return [n.name, PR.prim];
      case 'Template': return this.template(n);
      case 'List': {
        const items = n.items.map(i => this.e(i)).join(', ');
        if (x.listLit === 'listof') return ['List.of(' + items + ')', PR.post];
        if (x.listLit === 'vector') return ['std::vector{' + items + '}', PR.post];
        return ['[' + items + ']', PR.prim];
      }
      case 'Map': return ['{' + n.entries.map(en => this.e(en.key) + ': ' + this.e(en.value)).join(', ') + '}', PR.prim];
      case 'Binary': {
        const p = BIN[n.op];
        let op = n.op;
        if (op === '==' || op === '!=') op = x.equals === '===' ? op + '=' : op;
        if (op === '&&' || op === '||') op = x.logic === 'words' ? (op === '&&' ? 'and' : 'or') : op;
        const rp = p === PR.cmp ? p + 1 : p + 1;
        return [this.e(n.left, p === PR.cmp ? p + 1 : p) + ' ' + op + ' ' + this.e(n.right, rp), p];
      }
      case 'Unary':
        if (n.op === '!' && x.logic === 'words') return ['not ' + this.e(n.arg, PR.not), PR.not];
        return [n.op + this.e(n.arg, PR.unary), PR.unary];
      case 'Ternary':
        if (x.ternary === 'python') return [this.e(n.cons, PR.or) + ' if ' + this.e(n.test, PR.or) + ' else ' + this.e(n.alt, PR.ternary), PR.ternary];
        return [this.e(n.test, PR.or) + ' ? ' + this.e(n.cons, PR.ternary) + ' : ' + this.e(n.alt, PR.ternary), PR.ternary];
      case 'Call': return [n.name + '(' + n.args.map(a => this.e(a)).join(', ') + ')', PR.post];
      case 'MethodCall': {
        const args = '(' + n.args.map(a => this.e(a)).join(', ') + ')';
        if (n.obj.type === 'This') return [this.selfDot() + n.name + args, PR.post];
        if (n.obj.type === 'Ident' && this.classes.has(n.obj.name) && this.cstyle === 'cpp') return [n.obj.name + '::' + n.name + args, PR.post];
        return [this.e(n.obj, PR.post) + '.' + n.name + args, PR.post];
      }
      case 'Member':
        if (n.obj.type === 'This') return [this.selfDot() + n.name, PR.post];
        if (this.fieldNames.has(n.name)) return [this.e(n.obj, PR.post) + '.' + n.name, PR.post];
        return [this.key(n.obj, n.name), PR.post];
      case 'This': return [this.x.selfWord === 'self' ? 'self' : 'this', PR.prim];
      case 'New': return [(x.newWord === 'new' ? 'new ' : '') + n.cls + '(' + n.args.map(a => this.e(a)).join(', ') + ')', PR.post];
      case 'SuperMethod': {
        const st = this.cstyle, par = this.curClass && this.curClass.parent;
        const pre = st === 'python' ? 'super().' : st === 'csharp' ? 'base.' : st === 'cpp' && par ? par + '::' : 'super.';
        return [pre + n.name + '(' + n.args.map(a => this.e(a)).join(', ') + ')', PR.post];
      }
      case 'SuperCtor':
        return [(this.cstyle === 'python' ? 'super().__init__' : 'super') + '(' + n.args.map(a => this.e(a)).join(', ') + ')', PR.post];
      case 'Index':
        if (n.index.type === 'Str' && isIdent(n.index.value) && x.mapAccess === 'dot') return [this.key(n.obj, n.index.value), PR.post];
        return [this.e(n.obj, PR.post) + '[' + this.e(n.index) + ']', PR.post];
      case 'Builtin': return this.builtin(n);
    }
    throw new Error('Cannot show expression ' + n.type);
  }
  key(obj, name) {
    return this.x.mapAccess === 'dot' ? this.e(obj, PR.post) + '.' + name : this.e(obj, PR.post) + '[' + this.quote(name) + ']';
  }
  quote(v) {
    const q = this.x.quotes === 'single' ? "'" : '"';
    return q + v.replace(/\\/g, '\\\\').replace(new RegExp(q, 'g'), '\\' + q).replace(/\n/g, '\\n').replace(/\t/g, '\\t') + q;
  }
  template(n) {
    const mode = this.x.interp;
    const esc = s => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\t/g, '\\t');
    if (mode === 'backtick') return ['`' + n.parts.map(p => typeof p === 'string' ? esc(p).replace(/`/g, '\\`').replace(/\$\{/g, '\\${') : '${' + this.e(p) + '}').join('') + '`', PR.prim];
    if (mode === 'f' || mode === 'dollar') {
      const q = '"';
      const body = n.parts.map(p => typeof p === 'string' ? esc(p).replace(/"/g, '\\"').replace(/\{/g, '{{').replace(/\}/g, '}}') : '{' + this.e(p) + '}').join('');
      return [(mode === 'f' ? 'f' : '$') + q + body + q, PR.prim];
    }
    return this.ex(this.concat(n.parts.map(p => typeof p === 'string' ? { type: 'Str', value: p } : p), ''));
  }
  // Join values into one text expression with +, converting non-text values when needed.
  concat(items, sep) {
    const seq = [];
    items.forEach((it, i) => { if (i && sep) seq.push({ type: 'Str', value: sep }); seq.push(it); });
    // merge neighbouring text literals:  "a" + " "  ->  "a "
    const merged = [];
    seq.forEach(it => {
      const last = merged[merged.length - 1];
      if (it.type === 'Str' && last && last.type === 'Str') merged[merged.length - 1] = { type: 'Str', value: last.value + it.value };
      else merged.push(it);
    });
    if (!merged.length) return { type: 'Str', value: '' };
    // Always convert non-text explicitly, so the line works under every language's + rules.
    const wrapped = merged.map(it => this.infer(it) === 'string' ? it : { type: 'Builtin', op: 'str', args: [it] });
    return wrapped.reduce((a, b) => ({ type: 'Binary', op: '+', left: a, right: b }));
  }

  builtin(n) {
    const f = P.formOf(this.s, n.op), a = n.args, E = (z, m) => this.e(z, m);
    if (n.op === 'print') return [this.print(n, f), PR.post];
    switch (f.k) {
      case 'fn': {
        if (f.iterPair) return [f.name + '(' + E(a[0], PR.post) + '.begin(), ' + E(a[0], PR.post) + '.end())', PR.post];
        const w = f.order ? f.order.map(ci => a[ci]) : a;
        return [f.name + '(' + w.filter(Boolean).map(z => E(z)).join(', ') + ')', PR.post];
      }
      case 'method': {
        const r = f.recv || 0;
        let rest = a.filter((_, i) => i !== r);
        if (f.lenArg && rest.length > 1) rest = [rest[0], subNodes(rest[1], rest[0])];
        return [E(a[r], PR.post) + '.' + f.name + '(' + rest.map(z => E(z)).join(', ') + ')', PR.post];
      }
      case 'prop': return [E(a[0], PR.post) + '.' + f.name, PR.post];
      case 'new': return ['new ' + f.name + '(' + a.map(z => E(z)).join(', ') + ')', PR.post];
      case 'rewrite': return this.ex({ type: 'Builtin', op: 'floor', args: [{ type: 'Binary', op: '/', left: a[0], right: a[1] }] });
      case 'op':
        if (f.name === 'in') return [E(a[1], PR.cmp + 1) + ' in ' + E(a[0], PR.cmp + 1), PR.cmp];
        if (f.name === '**') return [E(a[0], PR.pow + 1) + ' ** ' + E(a[1], PR.unary), PR.pow];
        if (f.name === '//') return [E(a[0], PR.mul) + ' // ' + E(a[1], PR.mul + 1), PR.mul];
        if (f.name === 'slice') return [E(a[0], PR.post) + '[' + (isZero(a[1]) ? '' : E(a[1])) + ':' + (a[2] ? E(a[2]) : '') + ']', PR.post];
    }
    throw new Error('Cannot show built-in ' + n.op);
  }
  print(n, f) {
    const args = n.args, nl = n.nl !== false, sep = n.sep == null ? ' ' : n.sep;
    if (f.k === 'op') {                                   // C++ std::cout
      let s = 'std::cout';
      args.forEach((z, i) => { if (i && sep) s += ' << ' + this.quote(sep); s += ' << ' + this.e(z, PR.add); });
      if (nl) s += ' << std::endl';
      return s;
    }
    if (f.name === 'print' && f.multi) {                  // Python print(a, b, sep="", end="")
      const parts = args.map(z => this.e(z));
      if (sep !== ' ' && args.length > 1) parts.push('sep=' + this.quote(sep));
      if (!nl) parts.push('end=' + this.quote(''));
      return 'print(' + parts.join(', ') + ')';
    }
    const name = nl ? f.name : (f.noNl || f.name);
    if (f.multi && sep === ' ') return name + '(' + args.map(z => this.e(z)).join(', ') + ')';
    if (args.length <= 1) return name + '(' + (args[0] ? this.e(args[0]) : '') + ')';
    return name + '(' + this.e(this.concat(args, sep)) + ')';
  }

  /* ---------- light type inference (for typed declarations) ---------- */
  lookup(name) { for (let i = this.types.length - 1; i >= 0; i--) if (this.types[i].has(name)) return this.types[i].get(name); return null; }
  infer(n) {
    if (!n) return null;
    switch (n.type) {
      case 'Num': return n.isFloat || !Number.isInteger(n.value) ? 'double' : 'int';
      case 'Str': case 'Template': return 'string';
      case 'Bool': return 'bool';
      case 'List': return 'list';
      case 'Map': return 'map';
      case 'Ident': return this.lookup(n.name);
      case 'New': return n.cls;
      case 'Unary': return n.op === '!' ? 'bool' : this.infer(n.arg);
      case 'Ternary': { const a = this.infer(n.cons); return a === this.infer(n.alt) ? a : null; }
      case 'Binary': {
        if (BIN[n.op] <= PR.cmp) return 'bool';
        const l = this.infer(n.left), r = this.infer(n.right);
        if (n.op === '+' && (l === 'string' || r === 'string')) return 'string';
        if (l === 'int' && r === 'int') return n.op === '/' && this.sem.division === 'true' ? 'double' : 'int';
        if ((l === 'int' || l === 'double') && (r === 'int' || r === 'double')) return 'double';
        return null;
      }
      case 'Builtin': {
        const op = n.op;
        if (['len', 'int', 'indexOf', 'floordiv', 'round'].includes(op)) return 'int';
        if (['float', 'sqrt', 'random', 'pow'].includes(op)) return 'double';
        if (['str', 'upper', 'lower', 'trim', 'replace', 'join', 'input', 'message'].includes(op)) return 'string';
        if (['contains', 'startsWith', 'endsWith'].includes(op)) return 'bool';
        if (['split', 'keys', 'range'].includes(op)) return 'list';
        if (op === 'slice') return this.infer(n.args[0]);
        if (['abs', 'max', 'min', 'floor', 'ceil'].includes(op)) return this.infer(n.args[0]);
        return null;
      }
    }
    return null;
  }
}

function isZero(n) { return n && n.type === 'Num' && n.value === 0; }
function subNodes(b, a) {
  if (isZero(a)) return b;
  if (b.type === 'Num' && a.type === 'Num') return num(b.value - a.value);
  return { type: 'Binary', op: '-', left: b, right: a };
}
// Fields a class sets: declared ones plus every  this.x = ...  in its methods.
function assignedFields(c) {
  const out = new Set();
  const find = n => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(find);
    if (n.type === 'ClassDecl') return;
    if (n.type === 'Assign' && n.target.type === 'Member' && n.target.obj.type === 'This') out.add(n.target.name);
    for (const k of Object.keys(n)) if (n[k] && typeof n[k] === 'object') find(n[k]);
  };
  c.members.forEach(m => { if (m.type === 'Ctor' || m.type === 'Method') find(m.body); });
  return out;
}
function fieldsOf(c) {
  const out = assignedFields(c);
  c.members.forEach(m => { if (m.type === 'Field') out.add(m.name); });
  return out;
}
function returnsValue(body) {
  for (const s of body || []) {
    if (s.type === 'Return' && s.value) return s.value;
    if (s.type === 'FuncDecl') continue;
    for (const k of ['cons', 'alt', 'body', 'handler', 'final']) {
      const r = Array.isArray(s[k]) && returnsValue(s[k]); if (r) return r;
    }
  }
  return null;
}

Object.assign(P, { render });
})(typeof window !== 'undefined' ? window : globalThis);
