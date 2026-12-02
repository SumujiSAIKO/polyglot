#!/bin/bash
# Runs the round-trip test harness using macOS's built-in JavaScript engine.
cd "$(dirname "$0")"
JSC=/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc
"$JSC" js/catalog.js js/lexer.js js/parser.js js/render.js js/interp.js js/examples.js tests/harness.js
