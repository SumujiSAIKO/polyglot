/* Polyglot catalog: every switchable syntax feature, built-in function and
   "inner working" (semantics), with the forms each popular language uses. */
(function (G) {
'use strict';
const P = G.Polyglot = G.Polyglot || {};
const py = 'python', js = 'javascript', ja = 'java', cs = 'csharp', cp = 'cpp';

const LANGS = [
  { id: py, name: 'Python' }, { id: js, name: 'JavaScript' }, { id: ja, name: 'Java' },
  { id: cs, name: 'C#' }, { id: cp, name: 'C++' }];
const LANG_NAME = Object.fromEntries(LANGS.map(l => [l.id, l.name]));
// When a language has no form of its own, borrow from the closest relative.
const FALLBACK = {
  python: [py, js, ja, cs, cp], javascript: [js, ja, cs, py, cp], java: [ja, cs, js, cp, py],
  csharp: [cs, ja, js, cp, py], cpp: [cp, ja, cs, js, py] };

const o = (id, label, langs) => ({ id, label, langs });

/* ---------- Syntax features ---------- */
const SYNTAX = [
  { key: 'block', group: 'Layout', label: 'Code blocks', options: [
    o('indent', 'Indentation + colon   if x > 0:', [py]),
    o('braces', 'Curly braces   if (x > 0) { }', [js, ja, cs, cp])] },
  { key: 'braceStyle', group: 'Layout', label: 'Opening brace placement', options: [
    o('same', 'Same line   if (x) {', [js, ja, cp, py]),
    o('next', 'Its own line (Allman)', [cs])] },
  { key: 'indentUnit', group: 'Layout', label: 'Indent size', options: [
    o('4', '4 spaces', [py, ja, cs, cp]), o('2', '2 spaces', [js]), o('tab', 'Tab', [])] },
  { key: 'semicolons', group: 'Layout', label: 'Ending a statement', options: [
    o('none', 'Just a new line', [py]), o('semi', 'Semicolon  ;', [js, ja, cs, cp])] },
  { key: 'comment', group: 'Layout', label: 'Comments', options: [
    o('#', '# comment', [py]), o('//', '// comment', [js, ja, cs, cp])] },
  { key: 'quotes', group: 'Layout', label: 'Text quotes', options: [
    o('double', '"double quotes"', [py, js, ja, cs, cp]), o('single', "'single quotes'", [])] },

  { key: 'varDecl', group: 'Variables', label: 'Declaring a variable', options: [
    o('bare', 'x = 5   (just assign)', [py]), o('let', 'let x = 5', [js]), o('var', 'var x = 5', []),
    o('val', 'val x = 5   (Kotlin)', []), o('auto', 'auto x = 5', []),
    o('typed-java', 'int x = 5;  String s', [ja]), o('typed-csharp', 'int x = 5;  string s', [cs]),
    o('typed-cpp', 'int x = 5;  std::string s', [cp])] },
  { key: 'bools', group: 'Variables', label: 'True / false', options: [
    o('title', 'True / False', [py]), o('lower', 'true / false', [js, ja, cs, cp])] },
  { key: 'nullWord', group: 'Variables', label: '"Nothing" value', options: [
    o('None', 'None', [py]), o('null', 'null', [js, ja, cs]), o('nullptr', 'nullptr', [cp]), o('nil', 'nil   (Ruby/Swift/Go)', [])] },
  { key: 'listLit', group: 'Variables', label: 'List literal', options: [
    o('brackets', '[1, 2, 3]', [py, js, cs]), o('listof', 'List.of(1, 2, 3)', [ja]), o('vector', 'std::vector{1, 2, 3}', [cp])] },
  { key: 'mapAccess', group: 'Variables', label: 'Reading a map/object key', options: [
    o('brackets', 'person["name"]', [py, ja, cs, cp]), o('dot', 'person.name', [js])] },
  { key: 'interp', group: 'Variables', label: 'Text with values inside', options: [
    o('f', 'f"Hi {name}"', [py]), o('backtick', '`Hi ${name}`', [js]), o('dollar', '$"Hi {name}"', [cs]),
    o('concat', '"Hi " + name', [ja, cp])] },

  { key: 'funcDecl', group: 'Functions', label: 'Defining a function', options: [
    o('def', 'def add(a, b):', [py]), o('function', 'function add(a, b)', [js]),
    o('fun', 'fun add(a, b)   (Kotlin)', []), o('func', 'func add(a, b)   (Go/Swift)', []),
    o('fn', 'fn add(a, b)   (Rust)', []),
    o('typed-java', 'static Object add(Object a, Object b)', [ja]),
    o('typed-csharp', 'static dynamic Add(dynamic a, dynamic b)', [cs]),
    o('typed-cpp', 'auto add(auto a, auto b)', [cp])] },

  { key: 'classDecl', group: 'Classes', label: 'Class, constructor & methods', options: [
    o('python', 'class Dog(Animal):  def __init__(self, …)  super().__init__(…)', [py]),
    o('js', 'class Dog extends Animal  constructor(…)  super(…)', [js]),
    o('java', 'class Dog extends Animal  Dog(Object a)  super(…)', [ja]),
    o('csharp', 'class Dog : Animal  public Dog(dynamic a) : base(…)', [cs]),
    o('cpp', 'class Dog : public Animal  public:  Dog(auto a) : Animal(…)  };', [cp])] },
  { key: 'selfWord', group: 'Classes', label: 'The current object', options: [
    o('self', 'self.name', [py]), o('this', 'this.name', [js, ja, cs]), o('arrow', 'this->name', [cp])] },
  { key: 'newWord', group: 'Classes', label: 'Making an object', options: [
    o('new', 'new Dog("Rex")', [js, ja, cs]), o('call', 'Dog("Rex")', [py, cp])] },

  { key: 'elseIf', group: 'Control flow', label: 'Else-if', options: [
    o('elif', 'elif', [py]), o('else if', 'else if', [js, ja, cs, cp])] },
  { key: 'logic', group: 'Control flow', label: 'And / or / not', options: [
    o('words', 'and  or  not', [py]), o('symbols', '&&  ||  !', [js, ja, cs, cp])] },
  { key: 'equals', group: 'Control flow', label: 'Equality operator', options: [
    o('==', '==  and  !=', [py, ja, cs, cp]), o('===', '===  and  !==', [js])] },
  { key: 'ternary', group: 'Control flow', label: 'Inline if', options: [
    o('python', 'a if cond else b', [py]), o('c', 'cond ? a : b', [js, ja, cs, cp])] },
  { key: 'incr', group: 'Control flow', label: 'Add one', options: [
    o('+=', 'i += 1', [py]), o('++', 'i++', [js, ja, cs, cp])] },
  { key: 'forRange', group: 'Control flow', label: 'Counting loop', options: [
    o('range', 'for i in range(0, 10):', [py]), o('c-let', 'for (let i = 0; i < 10; i++)', [js]),
    o('c-int', 'for (int i = 0; i < 10; i++)', [ja, cs, cp])] },
  { key: 'forEach', group: 'Control flow', label: 'Loop over items', options: [
    o('in', 'for x in items:', [py]), o('of', 'for (const x of items)', [js]),
    o('colon-java', 'for (var x : items)', [ja]), o('colon-cpp', 'for (auto x : items)', [cp]),
    o('foreach', 'foreach (var x in items)', [cs])] },
  { key: 'tryCatch', group: 'Control flow', label: 'Catching errors', options: [
    o('except', 'try: / except Exception as e: / raise', [py]), o('catch', 'try { } catch (e) { } / throw', [js]),
    o('catch-typed', 'catch (Exception e) / throw', [ja, cs]),
    o('catch-cpp', 'catch (const std::exception& e) / throw', [cp])] },
];

/* ---------- Built-in functions ----------
   k: fn = name(args)   method = args[recv].name(rest)   prop = args[0].name
      op = operator/syntax form   new = new Name(args)   rewrite = written using other built-ins */
const FN = (langs, name, x) => Object.assign({ langs, k: 'fn', name }, x);
const M = (langs, name, x) => Object.assign({ langs, k: 'method', name }, x);
const PR = (langs, name, x) => Object.assign({ langs, k: 'prop', name }, x);
const OP = (langs, name, x) => Object.assign({ langs, k: 'op', name }, x);
const NEW = (langs, name, x) => Object.assign({ langs, k: 'new', name }, x);
const isStr = n => n && (n.type === 'Str' || n.type === 'Template');

const mathOp = (op, label, pyName, sample) => ({ op, group: 'Math', label, sample, forms: [
  FN([py], pyName), FN([js, ja], 'Math.' + op), FN([cs], 'Math.' + op[0].toUpperCase() + op.slice(1)),
  FN([cp], 'std::' + op)] });

const BUILTINS = [
  { op: 'print', group: 'Input / output', label: 'Print a line', sample: ['"Hello"'], forms: [
    FN([py], 'print', { multi: true }), FN([js], 'console.log', { multi: true, noNl: 'process.stdout.write' }),
    FN([ja], 'System.out.println', { noNl: 'System.out.print' }),
    FN([cs], 'Console.WriteLine', { noNl: 'Console.Write' }), OP([cp], 'cout'),
    FN([], 'println', { noNl: 'print' }), FN([], 'puts'), FN([], 'fmt.Println', { multi: true, noNl: 'fmt.Print' })] },
  { op: 'input', group: 'Input / output', label: 'Ask for input', sample: ['"Name? "'], forms: [
    FN([py], 'input', { defaults: [ja, cs, cp] }), FN([js], 'prompt'), FN([], 'readLine')] },

  { op: 'len', group: 'Text & lists', label: 'Length', sample: ['items'], forms: [
    FN([py], 'len'), PR([js], 'length'), M([ja], 'length'), M([cp], 'size'), PR([cs], 'Length'),
    PR([], 'Count'), PR([], 'count')] },
  { op: 'indexOf', group: 'Text & lists', label: 'Index of', sample: ['text', '"a"'], forms: [
    M([py, cp], 'find'), M([js, ja], 'indexOf'), M([cs], 'IndexOf'), M([], 'index')] },
  { op: 'contains', group: 'Text & lists', label: 'Contains', sample: ['text', '"a"'], forms: [
    OP([py], 'in'), M([js], 'includes'), M([ja, cp], 'contains'), M([cs], 'Contains')] },
  { op: 'slice', group: 'Text & lists', label: 'Substring / slice', sample: ['text', '1', '4'], forms: [
    OP([py], 'slice'), M([js], 'slice'), M([ja], 'substring'), M([cs], 'Substring', { lenArg: true }),
    M([cp], 'substr', { lenArg: true })] },
  { op: 'upper', group: 'Text & lists', label: 'Uppercase', sample: ['text'], forms: [
    M([py], 'upper'), M([js, ja], 'toUpperCase'), M([cs], 'ToUpper')] },
  { op: 'lower', group: 'Text & lists', label: 'Lowercase', sample: ['text'], forms: [
    M([py], 'lower'), M([js, ja], 'toLowerCase'), M([cs], 'ToLower')] },
  { op: 'trim', group: 'Text & lists', label: 'Trim spaces', sample: ['text'], forms: [
    M([py], 'strip'), M([js, ja], 'trim'), M([cs], 'Trim')] },
  { op: 'startsWith', group: 'Text & lists', label: 'Starts with', sample: ['text', '"a"'], forms: [
    M([py], 'startswith'), M([js, ja], 'startsWith'), M([cs], 'StartsWith'), M([cp], 'starts_with')] },
  { op: 'endsWith', group: 'Text & lists', label: 'Ends with', sample: ['text', '"a"'], forms: [
    M([py], 'endswith'), M([js, ja], 'endsWith'), M([cs], 'EndsWith'), M([cp], 'ends_with')] },
  { op: 'replace', group: 'Text & lists', label: 'Replace all', sample: ['text', '"a"', '"b"'], forms: [
    M([py, ja], 'replace'), M([js], 'replaceAll'), M([cs], 'Replace')] },
  { op: 'split', group: 'Text & lists', label: 'Split text', sample: ['text', '","'], forms: [
    M([py, js, ja], 'split'), M([cs], 'Split')] },
  { op: 'join', group: 'Text & lists', label: 'Join list into text', sample: ['items', '", "'], forms: [
    M([py], 'join', { recv: 1, match: (r, a) => isStr(r) || !isStr(a[0]) }),
    M([js], 'join', { match: (r, a) => !isStr(r) }),
    FN([ja], 'String.join', { order: [1, 0] }), FN([cs], 'String.Join', { order: [1, 0] })] },
  { op: 'append', group: 'Text & lists', label: 'Add to end of list', sample: ['items', 'x'], forms: [
    M([py], 'append'), M([js], 'push'), M([ja], 'add'), M([cs], 'Add'), M([cp], 'push_back')] },
  { op: 'pop', group: 'Text & lists', label: 'Remove last item', sample: ['items'], forms: [
    M([py, js, ja, cs], 'pop'), M([cp], 'pop_back')] },
  { op: 'sort', group: 'Text & lists', label: 'Sort list', sample: ['items'], forms: [
    M([py, js], 'sort'), FN([ja], 'Collections.sort'), M([cs], 'Sort'), FN([cp], 'std::sort', { iterPair: true })] },
  { op: 'reverse', group: 'Text & lists', label: 'Reverse list', sample: ['items'], forms: [
    M([py, js], 'reverse'), FN([ja], 'Collections.reverse'), M([cs], 'Reverse'), FN([cp], 'std::reverse', { iterPair: true })] },
  { op: 'keys', group: 'Text & lists', label: 'Keys of a map', sample: ['ages'], forms: [
    M([py], 'keys'), FN([js], 'Object.keys'), M([ja], 'keySet'), PR([cs], 'Keys')] },

  { op: 'str', group: 'Conversion', label: 'To text', sample: ['n'], forms: [
    FN([py], 'str'), FN([js], 'String'), FN([ja], 'String.valueOf'), M([cs], 'ToString'), FN([cp], 'std::to_string')] },
  { op: 'int', group: 'Conversion', label: 'Text to whole number', sample: ['"42"'], forms: [
    FN([py], 'int'), FN([js], 'parseInt'), FN([ja], 'Integer.parseInt'), FN([cs], 'int.Parse'), FN([cp], 'std::stoi')] },
  { op: 'float', group: 'Conversion', label: 'Text to decimal number', sample: ['"4.5"'], forms: [
    FN([py], 'float'), FN([js], 'parseFloat'), FN([ja], 'Double.parseDouble'), FN([cs], 'double.Parse'), FN([cp], 'std::stod')] },

  mathOp('abs', 'Absolute value', 'abs', ['n']),
  mathOp('max', 'Larger of', 'max', ['a', 'b']),
  mathOp('min', 'Smaller of', 'min', ['a', 'b']),
  mathOp('round', 'Round', 'round', ['n']),
  mathOp('floor', 'Round down', 'math.floor', ['n']),
  mathOp('ceil', 'Round up', 'math.ceil', ['n']),
  mathOp('sqrt', 'Square root', 'math.sqrt', ['n']),
  { op: 'pow', group: 'Math', label: 'Power', sample: ['a', 'b'], forms: [
    OP([py], '**'), FN([js, ja], 'Math.pow'), FN([cs], 'Math.Pow'), FN([cp], 'std::pow')] },
  { op: 'floordiv', group: 'Math', label: 'Whole-number division (rounded down)', sample: ['a', 'b'], forms: [
    OP([py], '//'), FN([ja], 'Math.floorDiv'), { langs: [js, cs, cp], k: 'rewrite', name: 'floor(a / b)' }] },
  { op: 'random', group: 'Math', label: 'Random number 0–1', sample: [], forms: [
    FN([py], 'random.random'), FN([js, ja], 'Math.random'), FN([cs], 'Random.Shared.NextDouble')] },

  { op: 'error', group: 'Errors', label: 'Make an error', sample: ['"Oops"'], forms: [
    FN([py], 'Exception'), NEW([js], 'Error'), NEW([ja, cs], 'Exception'), FN([cp], 'std::runtime_error')] },
  { op: 'message', group: 'Errors', label: 'Error message', sample: ['e'], forms: [
    FN([py], 'str', { noParse: true }), PR([js], 'message'), M([ja], 'getMessage'), PR([cs], 'Message'), M([cp], 'what')] },
  { op: 'range', hidden: true, group: 'Text & lists', label: 'Range of numbers', sample: ['0', '5'], forms: [
    FN([py, js, ja, cs, cp], 'range')] },
];

/* ---------- Inner workings (semantics) ---------- */
const SEMANTICS = [
  { key: 'division', label: 'Dividing two whole numbers:  7 / 2', options: [
    o('true', '3.5   (true division)', [py, js]), o('int', '3   (whole-number division)', [ja, cs, cp])] },
  { key: 'modulo', label: 'Remainder of a negative:  -7 % 3', options: [
    o('floored', '2   (sign follows the divisor)', [py]), o('truncated', '-1   (sign follows the number)', [js, ja, cs, cp])] },
  { key: 'divZero', label: 'Dividing by zero:  1 / 0', options: [
    o('error', 'Error', [py, ja, cs, cp]), o('infinity', 'Infinity', [js])] },
  { key: 'equality', label: 'Comparing different types:  1 == "1"', options: [
    o('strict', 'false', [py, ja, cs, cp]), o('loose', 'true   (type coercion)', [js])] },
  { key: 'concat', label: 'Text plus a number:  "a" + 1', options: [
    o('coerce', '"a1"', [js, ja, cs]), o('error', 'Error', [py, cp])] },
  { key: 'truthy', label: 'What counts as false in an if', options: [
    o('python', '0, "", [], {}, None are false', [py]), o('js', '0, "", null are false — [] and {} are true', [js]),
    o('strict', 'Only true/false allowed', [ja, cs]), o('c', 'Only 0, false and null are false', [cp])] },
  { key: 'indexing', label: 'Negative / out-of-range index', options: [
    o('python', 'items[-1] is the last item; too far is an error', [py]),
    o('js', 'Too far gives null (no error)', [js]), o('strict', 'Any bad index is an error', [ja, cs, cp])] },
  { key: 'intSize', label: 'Whole-number limit', options: [
    o('big', 'No 32-bit limit', [py, js]), o('int32', '32-bit: 2147483647 + 1 wraps to -2147483648', [ja, cs, cp])] },
  { key: 'rounding', label: 'Rounding a half:  round(2.5)', options: [
    o('even', '2   (banker\'s rounding, to even)', [py, cs]), o('up', '3   (halves go up)', [js, ja]),
    o('away', '3   (halves go away from zero)', [cp])] },
  { key: 'sort', label: 'Default sort of  [10, 9, 1]', options: [
    o('natural', '[1, 9, 10]', [py, ja, cs, cp]), o('text', '[1, 10, 9]   (sorts as text!)', [js])] },
  { key: 'scope', label: 'Where variables live', options: [
    o('function', 'Whole function (a variable made inside an if still exists after it)', [py]),
    o('block', 'Only inside the { } block that made it', [js, ja, cs, cp])] },
];

/* ---------- Helpers ---------- */
const BY_OP = Object.fromEntries(BUILTINS.map(b => [b.op, b]));
BUILTINS.forEach(b => b.forms.forEach(f => { f.id = f.k + ':' + f.name; }));

function pick(options, lang) {
  for (const l of FALLBACK[lang]) { const hit = options.find(x => x.langs.includes(l) || (x.defaults || []).includes(l)); if (hit) return hit.id; }
  return options[0].id;
}
function defaultSettings(lang) {
  const s = { base: lang, syntax: {}, builtins: {}, semantics: {} };
  SYNTAX.forEach(f => { s.syntax[f.key] = pick(f.options, lang); });
  BUILTINS.forEach(b => { s.builtins[b.op] = pick(b.forms, lang); });
  SEMANTICS.forEach(f => { s.semantics[f.key] = pick(f.options, lang); });
  return s;
}
// Fill in anything missing (e.g. a profile saved by an older version).
function normalize(s) {
  const d = defaultSettings((s && s.base) || py);
  if (!s) return d;
  for (const k of ['syntax', 'builtins', 'semantics']) s[k] = Object.assign({}, d[k], s[k] || {});
  return s;
}
function formOf(settings, op) {
  const b = BY_OP[op]; const id = settings.builtins[op];
  return b.forms.find(f => f.id === id) || b.forms[0];
}

Object.assign(P, { LANGS, LANG_NAME, SYNTAX, BUILTINS, BY_OP, SEMANTICS, defaultSettings, normalize, formOf });
})(typeof window !== 'undefined' ? window : globalThis);
