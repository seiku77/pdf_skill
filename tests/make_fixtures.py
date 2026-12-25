"""テスト用PDFを作る: python3 make_fixtures.py 出力先"""
import sys
from pathlib import Path
from pypdf import PdfReader, PdfWriter
from pypdf.generic import RectangleObject
from reportlab.pdfgen import canvas

out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
W, H = 516, 729  # B5
c = canvas.Canvas(str(out / "basic.pdf"), pagesize=(W, H))
for i in range(1, 6):
    c.setFont("Helvetica", 200); c.drawCentredString(W / 2, H / 2, str(i))
    c.setFont("Helvetica", 14); c.drawString(70, H - 80, "TOP-LEFT"); c.drawRightString(W - 70, 70, "BOTTOM-RIGHT")
    c.setLineWidth(5); c.rect(60, 60, W - 120, H - 120); c.showPage()
c.save()

# 回転・CropBox・原点ずれ・内容なしのページを混ぜる
w = PdfWriter()
for i, rot in enumerate((0, 90, 180, 270)):
    p = w.add_page(PdfReader(out / "basic.pdf").pages[i]); p.rotate(rot)
    p.cropbox = RectangleObject((40, 50, W - 20, H - 10))
w.add_blank_page(W, H)
w.write(out / "rotated.pdf")

for name, user, perm in (("owner", "", -1), ("noprint", "", -1 & ~4 & ~2048), ("user", "abc", -1)):
    w = PdfWriter(clone_from=out / "basic.pdf")
    w.encrypt(user, "owner", permissions_flag=perm, algorithm="RC4-128"); w.write(out / f"{name}.pdf")

# 日本語フォントを埋め込まないPDF(大学入試センターの過去問などと同じ作り)
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
pdfmetrics.registerFont(UnicodeCIDFont("HeiseiMin-W3"))
c = canvas.Canvas(str(out / "japanese.pdf"), pagesize=(W, H))
c.setFont("HeiseiMin-W3", 60); c.drawString(100, 400, "物理問題"); c.save()
