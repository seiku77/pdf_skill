#!/usr/bin/env python3
"""src/ と vendor/ を1つの index.html にまとめる。"""
import base64
import json
from pathlib import Path

root = Path(__file__).parent
read = lambda p: (root / p).read_text(encoding="utf-8")
inline = lambda js: js.replace("</script", "<\\/script").replace("<!--", "<\\!--")

# pdf.worker を先に読むと pdf.js がそれを同じスレッドで使い、file:// でも動く
libs = "\n".join(
    f"<script>{inline(read('vendor/' + f))}</script>"
    for f in ("pdf-lib.min.js", "pdf.min.js", "pdf.worker.min.js")
)
# 埋め込まれていない日本語フォントなどの表示に必要なデータ
b64 = lambda pattern: {p.name: base64.b64encode(p.read_bytes()).decode() for p in sorted((root / "vendor").glob(pattern))}
data = {**{k.removesuffix(".bcmap"): v for k, v in b64("cmaps/*.bcmap").items()}, **b64("standard_fonts/*.pfb")}
libs += f"\n<script>const PDFJS_DATA = {json.dumps(data)};</script>"

html = read("src/index.html").replace("<!--LIBS-->", libs).replace("/*NUP*/", inline(read("src/nup.js")))
(root / "index.html").write_text(html, encoding="utf-8")
