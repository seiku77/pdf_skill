# PDF 2ページ並べ印刷

PDFの2ページ（または4ページ）をA4横などの1枚に並べて印刷するツール。
`index.html` をブラウザで開くだけで動く。PDFは端末の外に送信されない。

- 用紙 A4 / A3 / B4 / B5、左→右・右→左、ページ範囲
- 元の余白を切って拡大、先頭の1ページ空け（見開き合わせ）、仕切り線
- 暗号化されたPDF（大学入試センターの過去問など）は、文字を400dpiの画像にして出力する。印刷禁止のPDFは扱わない
- 注釈やフォームの入力内容は、暗号化されていないPDFでは出力されない

## 開発

`src/` を編集して `python3 build.py` を実行すると、`vendor/` のライブラリ（pdf-lib 1.17.1、pdf.js 3.11.174）ごと `index.html` にまとまる。

テスト（要 Playwright、poppler、pypdf、reportlab）:

    python3 tests/make_fixtures.py /tmp/t && node tests/test.js /tmp/t [追加で試すPDF]
