/* Polyglot interpreter: runs the language-neutral program tree. Every
   "inner working" (division, equality, truthiness, rounding, ...) follows
   the semantics chosen in the profile. */
(function (G) {
'use strict';
const P = G.Polyglot = G.Polyglot || {};

class PolyRuntimeError extends Error { constructor(msg, line) { super(msg); this.line = line; this.name = 'RuntimeError'; } }
class Signal { constructor(kind, value) { this.kind = kind; this.value = value; } }   // return / break / continue / throw

class Env {
  constructor(parent, isFunc) { this.vars = new Map(); this.parent = parent; this.isFunc = !!isFunc; }
  find(name) { for (let e = this; e; e = e.parent) if (e.vars.has(name)) return e; return null; }
}
const isList = Array.isArray;
const isMap = v => v instanceof Map;
const isErr = v => v && typeof v === 'object' && v.__error;
const isFn = v => v && typeof v === 'object' && v.__fn;
const isClass = v => v && typeof v === 'object' && v.__class;
const isObj = v => v && typeof v === 'object' && v.__obj;
const typeName = v => v === null ? 'null' : typeof v === 'number' ? (Number.isInteger(v) ? 'int' : 'float') : typeof v === 'string' ? 'str'
  : typeof v === 'boolean' ? 'bool' : isList(v) ? 'list' : isMap(v) ? 'map' : isFn(v) ? 'function' : isErr(v) ? 'error'
  : isObj(v) ? v.cls.name : isClass(v) ? 'class' : 'value';

function run(ast, opts) {
  const it = new Interp(opts || {});
  return it.run(ast);
}

class Interp {
  constructor(o) {
    this.sem = P.normalize(o.settings || {}).semantics;
    if (o.semantics) Object.assign(this.sem, o.semantics);
    this.view = P.normalize(o.settings || {}).syntax;
    this.out = o.out || (s => G.console && G.console.log(s));
    this.input = o.input || (() => '');
    this.maxSteps = o.maxSteps || 3000000;
    this.steps = 0; this.depth = 0; this.line = 0; this.buffer = '';
  }
  write(s) {
    this.buffer += s;
    const k = this.buffer.lastIndexOf('\n');
    if (k >= 0) { this.out(this.buffer.slice(0, k)); this.buffer = this.buffer.slice(k + 1); }
  }
  fail(msg) { throw new PolyRuntimeError(msg, this.line); }
  tick() { if (++this.steps > this.maxSteps) this.fail('The program ran too long (is there an endless loop?)'); }

  run(ast) {
    const g = new Env(null, true);
    g.vars.set('__name__', '__main__');
    try {
      this.block(ast.body, g, false);
      const main = g.vars.get('main') || g.vars.get('Main');
      if (isFn(main) && !calls(ast.body, main.name)) this.callFn(main, []);
    } catch (e) {
      if (e instanceof Signal && e.kind === 'throw') { this.flush(); throw new PolyRuntimeError('Uncaught error: ' + this.show(e.value), this.line); }
      if (e instanceof Signal) { this.flush(); return; }
      this.flush(); throw e;
    }
    this.flush();
  }
  flush() { if (this.buffer) { this.out(this.buffer); this.buffer = ''; } }

  /* ---------- statements ---------- */
  block(list, env, newScope) {
    if (newScope && this.sem.scope === 'block') env = new Env(env);
    for (const s of list) {
      if (s.type === 'FuncDecl') env.vars.set(s.name, { __fn: true, name: s.name, params: s.params, body: s.body, env });
      if (s.type === 'ClassDecl') env.vars.set(s.name, { __class: true, name: s.name, parent: s.parent, members: s.members, env });
    }
    for (const s of list) this.exec(s, env);
  }
  declare(env, name, value) {
    if (this.sem.scope === 'function') { let e = env; while (!e.isFunc) e = e.parent; e.vars.set(name, value); }
    else env.vars.set(name, value);
  }
  exec(s, env) {
    if (s.line) this.line = s.line;
    this.tick();
    switch (s.type) {
      case 'Comment': case 'Blank': case 'FuncDecl': case 'ClassDecl': return;
      case 'VarDecl': this.declare(env, s.name, this.eval(s.init, env)); return;
      case 'Assign': {
        let v = this.eval(s.value, env);
        if (s.op !== '=') v = this.binary(s.op[0], this.eval(s.target, env), v);
        this.assign(s.target, v, env); return;
      }
      case 'IncDec': this.assign(s.target, this.binary(s.op[0], this.eval(s.target, env), 1), env); return;
      case 'ExprStmt': this.eval(s.expr, env); return;
      case 'Block': this.block(s.body, env, true); return;
      case 'If':
        if (this.truthy(this.eval(s.test, env))) this.block(s.cons, env, true);
        else if (s.alt) this.block(s.alt, env, true);
        return;
      case 'While':
        while (this.truthy(this.eval(s.test, env))) { this.tick(); if (this.loopBody(s.body, env)) break; }
        return;
      case 'ForRange': {
        const a = this.num(this.eval(s.start, env), 'range'), b = this.num(this.eval(s.end, env), 'range');
        const loopEnv = this.sem.scope === 'block' ? new Env(env) : env;
        for (let i = a; s.step > 0 ? i < b : i > b; i += s.step) {
          this.tick(); this.declare(loopEnv, s.var, i);
          if (this.loopBody(s.body, loopEnv)) break;
        }
        return;
      }
      case 'ForEach': {
        let items = this.eval(s.iter, env);
        if (typeof items === 'string') items = Array.from(items);
        else if (isMap(items)) items = Array.from(items.keys());
        else if (!isList(items)) this.fail('Cannot loop over a ' + typeName(items));
        const loopEnv = this.sem.scope === 'block' ? new Env(env) : env;
        for (const v of items.slice()) { this.tick(); this.declare(loopEnv, s.var, v); if (this.loopBody(s.body, loopEnv)) break; }
        return;
      }
      case 'CFor': {
        const loopEnv = this.sem.scope === 'block' ? new Env(env) : env;
        if (s.init) [].concat(s.init).forEach(x => this.exec(x, loopEnv));
        while (!s.test || this.truthy(this.eval(s.test, loopEnv))) {
          this.tick();
          if (this.loopBody(s.body, loopEnv)) break;
          if (s.update) this.exec(s.update, loopEnv);
        }
        return;
      }
      case 'Return': throw new Signal('return', s.value ? this.eval(s.value, env) : null);
      case 'Break': throw new Signal('break');
      case 'Continue': throw new Signal('continue');
      case 'Throw': { const v = this.eval(s.value, env); throw new Signal('throw', isErr(v) ? v : { __error: true, message: this.show(v) }); }
      case 'Try': return this.tryStmt(s, env);
    }
    this.fail('Unknown statement ' + s.type);
  }
  loopBody(body, env) {          // returns true on break
    try { this.block(body, env, true); }
    catch (e) {
      if (e instanceof Signal && e.kind === 'break') return true;
      if (e instanceof Signal && e.kind === 'continue') return false;
      throw e;
    }
    return false;
  }
  tryStmt(s, env) {
    try { this.block(s.body, env, true); }
    catch (e) {
      let errVal;
      if (e instanceof Signal && e.kind === 'throw') errVal = e.value;
      else if (e instanceof PolyRuntimeError) errVal = { __error: true, message: e.message };
      else throw e;
      if (!s.handler) throw e;
      const h = this.sem.scope === 'block' ? new Env(env) : env;
      if (s.errVar) this.declare(h, s.errVar, errVal);
      this.block(s.handler, h, false);
    } finally {
      if (s.final) this.block(s.final, env, true);
    }
  }
  assign(t, v, env) {
    if (t.type === 'Ident') {
      const e = env.find(t.name);
      if (!e) this.fail('"' + t.name + '" has not been declared');
      e.vars.set(t.name, v); return;
    }
    const obj = this.eval(t.obj, env);
    const key = t.type === 'Member' ? t.name : this.eval(t.index, env);
    if (isMap(obj)) { obj.set(key, v); return; }
    if (isObj(obj)) { obj.fields.set(String(key), v); return; }
    if (isList(obj)) {
      let i = this.num(key, 'index');
      if (!Number.isInteger(i)) this.fail('List positions must be whole numbers');
      if (i < 0 && this.sem.indexing === 'python') i += obj.length;
      if (i >= 0 && i < obj.length) { obj[i] = v; return; }
      if (this.sem.indexing === 'js' && i >= 0) { while (obj.length < i) obj.push(null); obj[i] = v; return; }
      this.fail('List position ' + key + ' is out of range (the list has ' + obj.length + ' items)');
    }
    if (typeof obj === 'string') this.fail('Text cannot be changed in place');
    this.fail('Cannot set a key on a ' + typeName(obj));
  }

  /* ---------- expressions ---------- */
  eval(n, env) {
    switch (n.type) {
      case 'Num': return n.value;
      case 'Str': return n.value;
      case 'Bool': return n.value;
      case 'Null': return null;
      case 'Template': return n.parts.map(p => typeof p === 'string' ? p : this.show(this.eval(p, env))).join('');
      case 'Ident': {
        const e = env.find(n.name);
        if (!e) this.fail('"' + n.name + '" is not defined');
        return e.vars.get(n.name);
      }
      case 'List': return n.items.map(i => this.eval(i, env));
      case 'Map': { const m = new Map(); n.entries.forEach(en => m.set(this.eval(en.key, env), this.eval(en.value, env))); return m; }
      case 'Binary': {
        if (n.op === '&&' || n.op === '||') {
          const l = this.eval(n.left, env), lt = this.truthy(l);
          const strictBool = this.sem.truthy === 'strict';
          if (n.op === '&&' ? !lt : lt) return strictBool ? lt : l;
          const r = this.eval(n.right, env);
          return strictBool ? this.truthy(r) : r;
        }
        return this.binary(n.op, this.eval(n.left, env), this.eval(n.right, env));
      }
      case 'Unary': {
        const v = this.eval(n.arg, env);
        if (n.op === '!') return !this.truthy(v);
        return -this.num(v, 'minus');
      }
      case 'Ternary': return this.truthy(this.eval(n.test, env)) ? this.eval(n.cons, env) : this.eval(n.alt, env);
      case 'Index': return this.index(this.eval(n.obj, env), this.eval(n.index, env));
      case 'Member': return this.index(this.eval(n.obj, env), n.name, true);
      case 'Call': {
        const e = env.find(n.name);
        if (!e) this.fail('There is no function called "' + n.name + '"');
        const f = e.vars.get(n.name), args = n.args.map(a => this.eval(a, env));
        return isClass(f) ? this.instantiate(f, args) : this.callFn(f, args);
      }
      case 'MethodCall': { const obj = this.eval(n.obj, env); return this.callMethod(obj, n.name, n.args.map(a => this.eval(a, env))); }
      case 'This': {
        const e = env.find('__this__');
        if (!e) this.fail('"this" / "self" can only be used inside a class');
        return e.vars.get('__this__');
      }
      case 'New': {
        const e = env.find(n.cls), c = e && e.vars.get(n.cls);
        if (!isClass(c)) this.fail('There is no class called "' + n.cls + '"');
        return this.instantiate(c, n.args.map(a => this.eval(a, env)));
      }
      case 'SuperMethod': case 'SuperCtor': {
        const ce = env.find('__class__'), te = env.find('__this__');
        if (!ce || !te) this.fail('"super" can only be used inside a class method');
        const cur = ce.vars.get('__class__'), obj = te.vars.get('__this__');
        if (!cur.parent) this.fail(cur.name + ' has no parent class');
        const parent = this.classOf(cur.parent, cur.env), args = n.args.map(a => this.eval(a, env));
        if (n.type === 'SuperCtor') { this.construct(parent, obj, args); return null; }
        const hit = this.findMethod(parent, n.name);
        if (!hit) this.fail(parent.name + ' has no method "' + n.name + '"');
        return this.invoke(hit, obj, args);
      }
      case 'Builtin': { const line = n.line; if (line) this.line = line; return this.builtin(n, n.args.map(a => this.eval(a, env))); }
    }
    this.fail('Unknown expression ' + n.type);
  }
  /* ---------- classes and objects ---------- */
  classOf(name, env) {
    const e = env.find(name), c = e && e.vars.get(name);
    if (!isClass(c)) this.fail('There is no class called "' + name + '"');
    return c;
  }
  // Look a method up in a class, then its parents. Every language's "to text" method counts as the same one.
  findMethod(cls, name) {
    const str = P.STR_METHODS.has(name);
    for (let c = cls, k = 0; c && k < 100; c = c.parent ? this.classOf(c.parent, c.env) : null, k++)
      for (const m of c.members) if (m.type === 'Method' && (m.name === name || (str && P.STR_METHODS.has(m.name)))) return { m, cls: c };
    return null;
  }
  scopeFor(cls, obj) {
    const env = new Env(cls.env, false);
    if (obj) env.vars.set('__this__', obj);
    env.vars.set('__class__', cls);
    return env;
  }
  invoke(hit, obj, args) {
    return this.callFn({ __fn: true, name: hit.m.name, params: hit.m.params, body: hit.m.body, env: this.scopeFor(hit.cls, obj) }, args);
  }
  callMethod(obj, name, args) {
    if (isObj(obj) || isClass(obj)) {
      const hit = this.findMethod(isObj(obj) ? obj.cls : obj, name);
      if (hit) return this.invoke(hit, isObj(obj) ? obj : null, args);
      if (isObj(obj) && obj.fields.has(name) && isFn(obj.fields.get(name))) return this.callFn(obj.fields.get(name), args);
      this.fail((isObj(obj) ? obj.cls.name : obj.name) + ' has no method "' + name + '"');
    }
    // Not an object: a built-in spelled with some language's method name, e.g. items.add(x)
    const hits = P.builtinTables && P.builtinTables().method.get(name);
    if (hits) {
      const hit = hits.find(h => name !== 'join' || (typeof obj === 'string') === ((h.form.recv || 0) === 1)) || hits[0];
      const a = args.slice(); a.splice(hit.form.recv || 0, 0, obj);
      if (hit.form.lenArg && a.length > 2) a[2] = a[1] + a[2];
      return this.builtin({ op: hit.op }, a);
    }
    this.fail('"' + name + '" is not a known built-in function. Check the Built-in functions tab for the spelling your profile uses.');
  }
  instantiate(cls, args) {
    const obj = { __obj: true, cls, fields: new Map() };
    this.initFields(cls, obj, 0);
    this.construct(cls, obj, args);
    return obj;
  }
  initFields(cls, obj, k) {
    if (k > 100) this.fail('A class cannot inherit from itself');
    if (cls.parent) this.initFields(this.classOf(cls.parent, cls.env), obj, k + 1);
    const env = this.scopeFor(cls, obj);
    for (const m of cls.members) if (m.type === 'Field') obj.fields.set(m.name, this.eval(m.init, env));
  }
  construct(cls, obj, args) {
    const ctor = cls.members.find(m => m.type === 'Ctor');
    const parent = cls.parent ? this.classOf(cls.parent, cls.env) : null;
    if (!ctor) {
      if (parent) return this.construct(parent, obj, args);
      if (args.length) this.fail(cls.name + ' has no constructor that takes ' + args.length + ' value' + (args.length > 1 ? 's' : ''));
      return;
    }
    if (++this.depth > 1500) this.fail('Too much recursion (a constructor keeps calling itself)');
    const env = new Env(this.scopeFor(cls, obj), true);
    ctor.params.forEach((p, i) => env.vars.set(p, i < args.length ? args[i] : null));
    const saved = this.line;
    try {
      if (parent) {
        const pc = parent.members.find(m => m.type === 'Ctor');
        // An explicit super(...) call, or the parent's no-argument constructor (Java/C#/C++ call it automatically).
        if (ctor.superArgs) this.construct(parent, obj, ctor.superArgs.map(a => this.eval(a, env)));
        else if (!pc || !pc.params.length) this.construct(parent, obj, []);
      }
      this.block(ctor.body, env, false);
    } catch (e) { if (!(e instanceof Signal && e.kind === 'return')) throw e; }
    finally { this.depth--; this.line = saved; }
  }
  callFn(f, args) {
    if (!isFn(f)) this.fail('That is not a function');
    if (++this.depth > 1500) this.fail('Too much recursion (a function keeps calling itself)');
    const env = new Env(f.env, true);
    f.params.forEach((p, i) => env.vars.set(p, i < args.length ? args[i] : null));
    const saved = this.line;
    try { this.block(f.body, env, false); }
    catch (e) { if (e instanceof Signal && e.kind === 'return') return e.value; throw e; }
    finally { this.depth--; this.line = saved; }
    return null;
  }

  /* ---------- the inner workings ---------- */
  truthy(v) {
    switch (this.sem.truthy) {
      case 'strict': if (typeof v !== 'boolean') this.fail('A condition must be true or false, not a ' + typeName(v)); return v;
      case 'js': return !(v === false || v === null || v === 0 || v === '' || Number.isNaN(v));
      case 'c': return !(v === false || v === null || v === 0);
      default:
        if (isList(v)) return v.length > 0;
        if (isMap(v)) return v.size > 0;
        return !(v === false || v === null || v === 0 || v === '');
    }
  }
  num(v, what) { if (typeof v !== 'number') this.fail('Expected a number for ' + what + ' but got ' + typeName(v) + ' ' + this.repr(v)); return v; }
  wrap(r, a, b) {
    if (this.sem.intSize === 'int32' && Number.isInteger(a) && Number.isInteger(b)) return r | 0;
    return r;
  }
  binary(op, a, b) {
    const S = this.sem;
    switch (op) {
      case '+':
        if (typeof a === 'number' && typeof b === 'number') return S.intSize === 'int32' && Number.isInteger(a) && Number.isInteger(b) ? (a + b) | 0 : a + b;
        if (typeof a === 'string' || typeof b === 'string') {
          if (typeof a === 'string' && typeof b === 'string') return a + b;
          if (S.concat === 'error') this.fail('Cannot add ' + typeName(a) + ' and ' + typeName(b) + ' — convert the number to text first');
          return this.show(a) + this.show(b);
        }
        if (isList(a) && isList(b)) return a.concat(b);
        this.fail('Cannot add ' + typeName(a) + ' and ' + typeName(b));
        break;
      case '-': return this.wrap(this.num(a, '-') - this.num(b, '-'), a, b);
      case '*':
        if (typeof a === 'string' && typeof b === 'number') return a.repeat(Math.max(0, b));
        this.num(a, '*'); this.num(b, '*');
        if (S.intSize === 'int32' && Number.isInteger(a) && Number.isInteger(b)) return Math.imul(a, b);
        return a * b;
      case '/': {
        this.num(a, '/'); this.num(b, '/');
        if (b === 0) { if (S.divZero === 'infinity') return a === 0 ? NaN : a > 0 ? Infinity : -Infinity; this.fail('Division by zero'); }
        if (S.division === 'int' && Number.isInteger(a) && Number.isInteger(b)) return Math.trunc(a / b);
        return a / b;
      }
      case '%': {
        this.num(a, '%'); this.num(b, '%');
        if (b === 0) { if (S.divZero === 'infinity') return NaN; this.fail('Division by zero'); }
        const r = a % b;
        return S.modulo === 'floored' && r !== 0 && (r < 0) !== (b < 0) ? r + b : r;
      }
      case '==': return this.equal(a, b);
      case '!=': return !this.equal(a, b);
      case '<': case '>': case '<=': case '>=': {
        if (S.equality === 'loose' && typeof a !== typeof b) { a = Number(a); b = Number(b); }
        else if (typeof a !== typeof b || (typeof a !== 'number' && typeof a !== 'string')) this.fail('Cannot compare ' + typeName(a) + ' with ' + typeName(b));
        return op === '<' ? a < b : op === '>' ? a > b : op === '<=' ? a <= b : a >= b;
      }
    }
    this.fail('Unknown operator ' + op);
  }
  equal(a, b) {
    if (this.sem.equality === 'loose') {
      if (isList(a) || isList(b) || isMap(a) || isMap(b)) return a === b;          // JavaScript compares lists by identity
      if (a === null || b === null) return a === b;
      return a == b; // eslint-disable-line eqeqeq
    }
    if (isList(a) && isList(b)) return a.length === b.length && a.every((x, i) => this.equal(x, b[i]));
    if (isMap(a) && isMap(b)) return a.size === b.size && Array.from(a).every(([k, v]) => b.has(k) && this.equal(v, b.get(k)));
    return a === b;
  }
  index(obj, key, isMember) {
    if (isErr(obj) && (key === 'message' || key === 'Message')) return obj.message;
    if (isObj(obj)) {
      if (obj.fields.has(String(key))) return obj.fields.get(String(key));
      this.fail(obj.cls.name + ' has no field "' + key + '"');
    }
    if (isMember && !isMap(obj) && P.builtinTables) {        // a built-in property spelled by name, e.g. items.length
      const hits = P.builtinTables().prop.get(key);
      if (hits) return this.builtin({ op: hits[0].op }, [obj]);
    }
    if (isMap(obj)) {
      if (obj.has(key)) return obj.get(key);
      if (this.sem.indexing === 'js') return null;
      this.fail('The key ' + this.repr(key) + ' is not in the map');
    }
    if (isMember) this.fail('A ' + typeName(obj) + ' has no "' + key + '"');
    if (isList(obj) || typeof obj === 'string') {
      let i = this.num(key, 'a position');
      if (!Number.isInteger(i)) this.fail('Positions must be whole numbers');
      if (i < 0 && this.sem.indexing === 'python') i += obj.length;
      if (i >= 0 && i < obj.length) return obj[i];
      if (this.sem.indexing === 'js') return null;
      this.fail('Position ' + key + ' is out of range (length is ' + obj.length + ')');
    }
    this.fail('Cannot look up a position in a ' + typeName(obj));
  }
  round(x) {
    const m = this.sem.rounding, f = Math.floor(x), diff = x - f;
    if (Math.abs(diff - 0.5) > 1e-12) return Math.round(x);
    if (m === 'even') return f % 2 === 0 ? f : f + 1;
    if (m === 'away') return x < 0 ? f : f + 1;
    return f + 1;
  }
  sortList(xs) {
    if (this.sem.sort === 'text') return xs.sort((a, b) => { const x = this.show(a), y = this.show(b); return x < y ? -1 : x > y ? 1 : 0; });
    return xs.sort((a, b) => {
      if (typeof a !== typeof b) this.fail('Cannot sort a list that mixes ' + typeName(a) + ' and ' + typeName(b));
      return a < b ? -1 : a > b ? 1 : 0;
    });
  }
  slice(x, a, b) {
    if (typeof x !== 'string' && !isList(x)) this.fail('Cannot take a slice of a ' + typeName(x));
    const n = x.length;
    if (b == null) b = n;
    this.num(a, 'slice'); this.num(b, 'slice');
    if (this.sem.indexing === 'strict') {
      if (a < 0 || b > n || a > b) this.fail('Substring ' + a + '..' + b + ' is out of range (length is ' + n + ')');
    } else {
      if (a < 0) a = Math.max(0, n + a); if (b < 0) b = Math.max(0, n + b);
    }
    return x.slice(a, b);
  }
  builtin(n, a) {
    const S = this.sem, op = n.op;
    const str = v => { if (typeof v !== 'string') this.fail(op + ' needs text, not a ' + typeName(v)); return v; };
    const list = v => { if (!isList(v)) this.fail(op + ' needs a list, not a ' + typeName(v)); return v; };
    switch (op) {
      case 'print': this.write(a.map(v => this.show(v)).join(n.sep == null ? ' ' : n.sep) + (n.nl === false ? '' : '\n')); return null;
      case 'input': { this.flush(); const ans = this.input(a.length ? this.show(a[0]) : ''); this.out((a.length ? this.show(a[0]) : '') + (ans == null ? '' : ans)); return ans == null ? '' : String(ans); }
      case 'len': if (typeof a[0] === 'string' || isList(a[0])) return a[0].length; if (isMap(a[0])) return a[0].size; this.fail('A ' + typeName(a[0]) + ' has no length'); break;
      case 'str': case 'message': return this.show(a[0]);
      case 'int': {
        if (typeof a[0] === 'number') return Math.trunc(a[0]);
        if (typeof a[0] === 'boolean') return a[0] ? 1 : 0;
        const t = String(a[0]).trim();
        if (!/^[-+]?\d+$/.test(t)) this.fail('"' + a[0] + '" is not a whole number');
        return parseInt(t, 10);
      }
      case 'float': {
        if (typeof a[0] === 'number') return a[0];
        const t = String(a[0]).trim();
        if (!/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(t)) this.fail('"' + a[0] + '" is not a number');
        return parseFloat(t);
      }
      case 'indexOf': if (typeof a[0] === 'string') return a[0].indexOf(str(a[1])); return list(a[0]).findIndex(x => this.equal(x, a[1]));
      case 'contains':
        if (typeof a[0] === 'string') return a[0].includes(str(a[1]));
        if (isMap(a[0])) return a[0].has(a[1]);
        return list(a[0]).some(x => this.equal(x, a[1]));
      case 'slice': return this.slice(a[0], a[1], a[2]);
      case 'upper': return str(a[0]).toUpperCase();
      case 'lower': return str(a[0]).toLowerCase();
      case 'trim': return str(a[0]).trim();
      case 'startsWith': return str(a[0]).startsWith(str(a[1]));
      case 'endsWith': return str(a[0]).endsWith(str(a[1]));
      case 'replace': return str(a[0]).split(str(a[1])).join(str(a[2]));
      case 'split': return a.length > 1 && a[1] !== null ? str(a[0]).split(str(a[1])) : str(a[0]).trim().split(/\s+/).filter(Boolean);
      case 'join': return list(a[0]).map(v => this.show(v)).join(a.length > 1 ? str(a[1]) : ',');
      case 'append': list(a[0]).push(a[1]); return null;
      case 'pop': if (!list(a[0]).length) { if (S.indexing === 'js') return null; this.fail('Cannot remove from an empty list'); } return a[0].pop();
      case 'sort': this.sortList(list(a[0])); return null;
      case 'reverse': list(a[0]).reverse(); return null;
      case 'keys': if (!isMap(a[0])) this.fail('keys needs a map'); return Array.from(a[0].keys());
      case 'range': {
        const [s, e, st] = a.length === 1 ? [0, a[0], 1] : [a[0], a[1], a.length > 2 ? a[2] : 1];
        if (!st) this.fail('range step cannot be zero');
        const r = []; for (let i = s; st > 0 ? i < e : i > e; i += st) { this.tick(); r.push(i); } return r;
      }
      case 'abs': return Math.abs(this.num(a[0], 'abs'));
      case 'max': case 'min': {
        const xs = a.length === 1 && isList(a[0]) ? a[0] : a;
        if (!xs.length) this.fail(op + ' of an empty list');
        xs.forEach(x => this.num(x, op)); return Math[op](...xs);
      }
      case 'round': return this.round(this.num(a[0], 'round'));
      case 'floor': return Math.floor(this.num(a[0], 'floor'));
      case 'ceil': return Math.ceil(this.num(a[0], 'ceil'));
      case 'sqrt': return Math.sqrt(this.num(a[0], 'sqrt'));
      case 'pow': return Math.pow(this.num(a[0], 'pow'), this.num(a[1], 'pow'));
      case 'floordiv': {
        this.num(a[0], '//'); this.num(a[1], '//');
        if (a[1] === 0) this.fail('Division by zero');
        return Math.floor(a[0] / a[1]);
      }
      case 'random': return Math.random();
      case 'error': return { __error: true, message: a.length ? this.show(a[0]) : 'Error' };
    }
    this.fail('Unknown built-in ' + op);
  }

  /* ---------- showing values ---------- */
  show(v) {
    if (v === null || v === undefined) return this.view.nullWord;
    if (typeof v === 'boolean') return this.view.bools === 'title' ? (v ? 'True' : 'False') : String(v);
    if (typeof v === 'number') {
      if (Number.isNaN(v)) return 'NaN';
      if (!Number.isFinite(v)) return v > 0 ? 'Infinity' : '-Infinity';
      return String(Number.isInteger(v) ? v : +v.toPrecision(15));
    }
    if (typeof v === 'string') return v;
    if (isErr(v)) return v.message;
    if (isFn(v)) return '<function ' + v.name + '>';
    if (isObj(v)) {
      const hit = this.findMethod(v.cls, '__str__');
      if (hit) return this.show(this.invoke(hit, v, []));
      return '<' + v.cls.name + ' object>';
    }
    if (isClass(v)) return '<class ' + v.name + '>';
    return this.repr(v);
  }
  repr(v) {
    if (typeof v === 'string') return JSON.stringify(v);
    if (isList(v)) return '[' + v.map(x => this.repr(x)).join(', ') + ']';
    if (isMap(v)) return '{' + Array.from(v).map(([k, x]) => this.repr(k) + ': ' + this.repr(x)).join(', ') + '}';
    return this.show(v);
  }
}
function calls(body, name) {
  return JSON.stringify(body).includes('"name":"' + name + '","args"');   // a Call node to it exists
}

Object.assign(P, { run, PolyRuntimeError });
})(typeof window !== 'undefined' ? window : globalThis);
