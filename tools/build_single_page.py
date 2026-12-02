"""Bundle Polyglot into one self-contained HTML page (CSS, JS and icon inlined).

Used for hosts that only accept a single page, such as a Claude artifact.
Run:  python3 tools/build_single_page.py   ->  dist/polyglot.html
"""
import base64
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
src = (ROOT / "index.html").read_text(encoding="utf-8")
icon = "data:image/svg+xml;base64," + base64.b64encode((ROOT / "icon.svg").read_bytes()).decode()

head = re.search(r"<head>(.*?)</head>", src, re.S).group(1)
body = re.search(r"<body>(.*?)</body>", src, re.S).group(1)

# Keep only the title and the viewport-fit-sides promise from <head>.
title = re.search(r"<title>.*?</title>", head).group(0)
sides = re.search(r'<meta name="claude:viewport-fit-sides"[^>]*>', head).group(0)
css = (ROOT / "styles.css").read_text(encoding="utf-8")


def inline_script(m):
    js = (ROOT / m.group(1)).read_text(encoding="utf-8")
    return "<script>\n" + js.replace("</script", "<\\/script") + "\n</script>"


body = re.sub(r'<script src="([^"]+)"></script>', inline_script, body)
body = body.replace('src="icon.svg"', 'src="' + icon + '"')

out = f"{title}\n{sides}\n<style>\n{css}\n</style>\n{body.strip()}\n"
dist = ROOT / "dist"
dist.mkdir(exist_ok=True)
(dist / "polyglot.html").write_text(out, encoding="utf-8")
print(f"wrote {dist / 'polyglot.html'} ({len(out) // 1024} KB)")
