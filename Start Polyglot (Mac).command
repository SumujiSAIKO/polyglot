#!/bin/bash
# Starts Polyglot on this Mac and opens it in your browser. Close this window to stop it.
cd "$(dirname "$0")"
PORT=8765
( sleep 1; open "http://localhost:$PORT/" ) &
python3 -m http.server $PORT --bind 127.0.0.1
