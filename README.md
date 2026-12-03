# Polyglot — one language, written your way

Polyglot is a programming language whose **look** and **behaviour** are set per person.
Every feature can follow a different language's style: Java syntax with Python's `len()`,
JavaScript's `indexOf`, and C#'s rounding rules is a valid combination.

Programs are stored in a neutral form. When you open a program someone else wrote, it is shown
in **your** style.

## Starting it

**Live app:** https://sumujisaiko.github.io/polyglot/. Open it on any device. On iPhone/iPad use Safari → Share → **Add to Home Screen**; on Android use Chrome → ⋮ → **Install app**. It works offline after the first visit.

To publish changes, commit and push to `main`; GitHub Pages updates in about a minute.

| Device | How |
|---|---|
| **Mac** | Double-click `Start Polyglot (Mac).command` |
| **Windows** | Double-click `Start Polyglot (Windows).bat` (needs Python from python.org) |
| **Linux** | Run `./Start Polyglot (Linux).sh` |
| **iPhone / iPad / Android** | Put this folder on any web host (GitHub Pages, Netlify, your own server), open it in Safari/Chrome, then **Share → Add to Home Screen** / **Install app**. It works offline after the first visit. |

It runs in any modern browser, so the same engine runs on all four platforms. You can also open
`index.html` directly. That works too, but offline install needs one of the launchers above.

## The tabs

- **Editor**: write and run code. **Tidy to my style** rewrites the program in your presets.
  **Peek as** shows the same program in another language's style beside it.
- **Syntax style**: 24 features (blocks, semicolons, comments, variable and function declarations,
  classes, `self`/`this`/`this->`, `new Dog()` vs `Dog()`, loops, else-if, and/or/not, true/false,
  null, string templates, try/catch, …).
- **Built-in functions**: 34 functions (139 spellings in all), each with every language's spelling (`print` / `console.log` /
  `System.out.println` / `Console.WriteLine` / `std::cout`, `len` / `.length` / `.size()` / `.Length` …).
- **Inner workings**: 11 behaviours, including each language's known quirks (integer division,
  `-7 % 3`, `1 == "1"`, `"a" + 1`, truthiness, negative indexes, 32-bit overflow, banker's rounding,
  JavaScript's text sort, block vs function scope).
- **My programs & profile**: saved programs, moving a profile to another device, password change.
- **Share**: download a `.poly` file or copy a share code. The person receiving it opens it in their profile.

## Profiles

- Username and password. The password is never stored, only a PBKDF2-SHA256 hash (150,000 rounds, random salt).
- **Quick switch:** after you unlock a profile once, the Profile menu switches to it without asking
  again until you sign out or close the browser. The program on screen is re-read in the old style
  and rewritten in the new one.
- Editing a preset rewrites the open program immediately.
- Profiles live on the device. Use **Download profile** and **Import a profile file** to move one.

## Sharing and inner workings

A shared program carries its author's inner workings. By default the receiver runs it with the
**author's** behaviour so it produces the same result, shown in the receiver's syntax. A **Run using**
menu switches to the receiver's own behaviour.

## Classes

Classes work in every style and can be mixed like everything else:

| Style | Class | Constructor | Parent call | Current object |
|---|---|---|---|---|
| Python | `class Dog(Animal):` | `def __init__(self, name):` | `super().__init__(name)` / `super().speak()` | `self.name` |
| JavaScript | `class Dog extends Animal {` | `constructor(name) {` | `super(name)` / `super.speak()` | `this.name` |
| Java | `class Dog extends Animal {` | `Dog(Object name) {` | `super(name)` / `super.speak()` | `this.name` |
| C# | `class Dog : Animal` | `public Dog(dynamic name) : base(name)` | `base.speak()` | `this.name` |
| C++ | `class Dog : public Animal {` … `};` | `Dog(auto name) : Animal(name)` | `Animal::speak()` | `this->name` |

- Fields, methods, static methods (`@staticmethod` / `static`), single inheritance and overriding.
- Java/C#/C++ methods may use fields without `this.`; Polyglot works out which names are fields.
- Python and JavaScript don't declare fields, so Java/C#/C++ views list them at the top of the class.
- `__str__`, `toString`, `ToString` and `to_string` are the same method: printing an object uses it.
- Java/C# `class Main { static void main … }` wrappers are still unwrapped, since they only hold the program.

## What it reads

The reader accepts any mix of the supported styles in one file, including Java/C# `class Main { … }`
wrappers, `public static void main`, C++ `#include` / `using namespace std` / `int main()`, Python type hints,
`f"…"` / `` `…${}` `` / `$"…"` templates, `std::vector<int> v{…}` and `new Dictionary<…>()`.
A `main` function runs automatically if nothing else calls it.

**Not supported yet:** interfaces, generics you define yourself, static fields, getters/setters,
lambdas, switch, do-while, multiple assignment, bit operators. A class method named like a built-in
(say `size`) keeps that spelling everywhere in its program, because Polyglot can't always tell a list
from an object. HTML is a markup language, not a programming language, so there
is nothing in it to translate. A UI module that builds pages from Polyglot code is a natural next step.

## Files

```
index.html, styles.css      the app
js/catalog.js               every feature, built-in and behaviour with each language's form  ← add languages here
js/lexer.js, js/parser.js   reads any style into one neutral program tree
js/render.js                writes the tree in a profile's style
js/interp.js                runs the tree with a profile's inner workings
js/profiles.js              profiles, passwords, saved programs, share codes
js/app.js                   the UI
tests/harness.js            round-trip tests (run-tests.command)
sw.js, manifest.webmanifest offline/installable app support
```

`run-tests.command` takes every example through all 5 languages plus 40 random mixed profiles each.
Each run checks that showing the program and reading it back is stable and that the program
still prints exactly the same output.
