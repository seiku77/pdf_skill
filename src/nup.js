{
const $ = id => document.getElementById(id);
const MM = 72 / 25.4;
const PAPER = { A4: [210, 297], A3: [297, 420], B4: [257, 364], B5: [182, 257] };
const OPT_IDS = ['paper', 'per', 'dir', 'margin', 'trim', 'lead', 'rule'];
const PRINT_DPI = 400;
const KEY = 'pdf-nup-options';

// doc: { name, js: pdf.jsの文書, lib: pdf-libの文書 | null(暗号化などで直接扱えない), pages: [{page, vp, thumb, ink}] }
let doc = null;
let loadId = 0;

const say = (text, bad = false) => { $('msg').textContent = text; $('msg').classList.toggle('bad', bad); };

/* ---------- 読み込み ---------- */

// 同梱データ(build.pyが埋め込むPDFJS_DATA)をpdf.jsに渡す。
// これがないと、フォントが埋め込まれていないPDFの日本語が消える
const bundled = name => {
  if (!PDFJS_DATA[name]) throw new Error(`データがありません: ${name}`);
  return Uint8Array.from(atob(PDFJS_DATA[name]), c => c.charCodeAt(0));
};
class CMapReaderFactory { async fetch({ name }) { return { cMapData: bundled(name), compressionType: 1 /* BINARY */ }; } }
class StandardFontDataFactory { async fetch({ filename }) { return bundled(filename); } }

async function open(bytes, name, password) {
  const id = ++loadId;
  const stale = () => id !== loadId;
  if (doc) doc.js.destroy();
  doc = null;
  $('sheets').replaceChildren();
  $('empty').hidden = true;
  $('pwForm').hidden = true;
  $('name').hidden = false;
  $('name').textContent = name;
  $('pickText').textContent = '別のPDFを選ぶ';
  refreshButtons();
  say('読み込み中…');

  let js;
  try {
    // pdf.jsは渡した配列を手放すことがあるので複製を渡す
    js = await pdfjsLib.getDocument({ data: bytes.slice(), password, isEvalSupported: false, CMapReaderFactory, StandardFontDataFactory }).promise;
  } catch (e) {
    if (stale()) return;
    if (e.name === 'PasswordException') {
      say(password ? 'パスワードが違います。' : 'パスワード付きのPDFです。', !!password);
      $('pwForm').hidden = false;
      $('pwForm').onsubmit = ev => { ev.preventDefault(); const p = $('pw').value; $('pw').value = ''; open(bytes, name, p); };
      $('pw').focus();
    } else say('PDFとして開けませんでした。ファイルを確認してください。', true);
    return;
  }
  if (stale()) return js.destroy();

  const perms = await js.getPermissions();
  if (perms && !perms.includes(pdfjsLib.PermissionFlag.PRINT)) {
    js.destroy();
    if (!stale()) say('このPDFは作成者が印刷を禁止しています。', true);
    return;
  }

  let lib = null;
  try { lib = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false }); } catch { /* 画像化して出力する */ }
  if (lib && lib.getPageCount() !== js.numPages) lib = null;

  const pages = [];
  const width = js.numPages > 80 ? 320 : 640;
  for (let i = 0; i < js.numPages; i++) {
    say(`読み込み中… ${i + 1} / ${js.numPages} ページ`);
    const page = await js.getPage(i + 1);
    const vp = page.getViewport({ scale: 1 });
    const scale = width / vp.width;
    const thumb = await renderPage(page, { x: 0, y: 0, w: vp.width, h: vp.height }, scale);
    if (stale()) return js.destroy();
    pages.push({ page, vp, thumb, ink: inkBox(thumb, scale) });
  }
  doc = { name, js, lib, pages };
  update();
}

// box(表示座標, 左上原点)の範囲だけをscale倍で描く
async function renderPage(page, box, scale) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(box.w * scale));
  c.height = Math.max(1, Math.round(box.h * scale));
  const viewport = page.getViewport({ scale, offsetX: -box.x * scale, offsetY: -box.y * scale });
  await page.render({ canvasContext: c.getContext('2d', { willReadFrequently: true }), viewport, intent: 'print' }).promise;
  return c;
}

// 白以外がある範囲。白紙ならnull
function inkBox(c, scale) {
  const { width: w, height: h } = c;
  const d = c.getContext('2d').getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, p += 4) {
    if (d[p] < 240 || d[p + 1] < 240 || d[p + 2] < 240) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : { x0: x0 / scale, y0: y0 / scale, x1: (x1 + 1) / scale, y1: (y1 + 1) / scale };
}

/* ---------- 割り付け ---------- */

function parseRange(text, count) {
  const s = text.normalize('NFKC').replace(/[、，]/g, ',').replace(/[〜~–—ー−]/g, '-').replace(/\s/g, '');
  if (!s) return Array.from({ length: count }, (_, i) => i);
  const out = [];
  for (const part of s.split(',').filter(Boolean)) {
    const m = /^(\d*)(-?)(\d*)$/.exec(part);
    if (!m || (!m[1] && !m[3])) throw new Error(`ページ範囲「${part}」を読めません。例 2-9,12`);
    const a = m[1] ? +m[1] : 1;
    const b = m[2] ? (m[3] ? +m[3] : count) : a;
    if (a < 1 || b > count || a > b) throw new Error(`ページ範囲「${part}」は 1〜${count} の中で指定してください。`);
    for (let i = a; i <= b; i++) out.push(i - 1);
  }
  if (!out.length) throw new Error('ページ範囲を指定してください。例 2-9,12');
  return out;
}

const options = () => ({
  paper: $('paper').value, per: +$('per').value, rtl: $('dir').value === 'rtl', range: $('range').value,
  margin: Math.min(30, Math.max(0, +$('margin').value || 0)) * MM,
  trim: $('trim').checked, lead: $('lead').checked, rule: $('rule').checked,
});

// 各ページのうち印刷に使う範囲。切り取りは同じ大きさのページで共通にして、文字の大きさと位置をそろえる
function sourceBoxes(indexes, trim) {
  const full = p => ({ x: 0, y: 0, w: p.vp.width, h: p.vp.height });
  const boxes = new Map(indexes.map(i => [i, full(doc.pages[i])]));
  if (!trim) return boxes;
  const size = p => `${Math.round(p.vp.width)}x${Math.round(p.vp.height)}`;
  const groups = new Map();
  for (const i of boxes.keys()) {
    const p = doc.pages[i], k = p.ink, g = groups.get(size(p));
    if (!k) continue;
    groups.set(size(p), g ? { x0: Math.min(g.x0, k.x0), y0: Math.min(g.y0, k.y0), x1: Math.max(g.x1, k.x1), y1: Math.max(g.y1, k.y1) } : { ...k });
  }
  const pad = 2 * MM;
  for (const i of boxes.keys()) {
    const p = doc.pages[i], g = groups.get(size(p));
    if (!g) continue;
    const x = Math.max(0, g.x0 - pad), y = Math.max(0, g.y0 - pad);
    boxes.set(i, { x, y, w: Math.min(p.vp.width, g.x1 + pad) - x, h: Math.min(p.vp.height, g.y1 + pad) - y });
  }
  return boxes;
}

// 用紙ごとの配置を返す。座標はpt、左上原点。プレビューとPDF出力の両方がこれを使う
function plan(o) {
  const indexes = parseRange(o.range, doc.pages.length);
  const boxes = sourceBoxes(indexes, o.trim);
  const [s, l] = PAPER[o.paper].map(v => v * MM);
  const layouts = o.per === 2
    ? [{ W: l, H: s, cols: 2, rows: 1 }, { W: s, H: l, cols: 1, rows: 2 }]
    : [{ W: s, H: l, cols: 2, rows: 2 }, { W: l, H: s, cols: 2, rows: 2 }];
  const gap = o.margin;
  for (const a of layouts) {
    a.cw = (a.W - 2 * o.margin - (a.cols - 1) * gap) / a.cols;
    a.ch = (a.H - 2 * o.margin - (a.rows - 1) * gap) / a.rows;
  }
  // 1ページ目が大きく入る向きを選ぶ（縦長2ページなら用紙は横向き）
  const first = boxes.get(indexes[0]);
  const fit = (a, b) => Math.min(a.cw / b.w, a.ch / b.h);
  const a = fit(layouts[1], first) > fit(layouts[0], first) ? layouts[1] : layouts[0];

  const slots = o.lead ? [null, ...indexes] : indexes;
  const sheets = [];
  for (let n = 0; n < slots.length; n += o.per) {
    const items = [];
    slots.slice(n, n + o.per).forEach((index, k) => {
      if (index === null) return;
      const col = o.rtl ? a.cols - 1 - k % a.cols : k % a.cols, row = Math.floor(k / a.cols);
      const box = boxes.get(index), scale = fit(a, box), w = box.w * scale, h = box.h * scale;
      items.push({
        index, box, scale, w, h,
        x: o.margin + col * (a.cw + gap) + (a.cw - w) / 2,
        y: o.margin + row * (a.ch + gap) + (a.ch - h) / 2,
      });
    });
    sheets.push(items);
  }
  const lines = [];
  if (o.rule && a.cols > 1) lines.push([a.W / 2, o.margin, a.W / 2, a.H - o.margin]);
  if (o.rule && a.rows > 1) lines.push([o.margin, a.H / 2, a.W - o.margin, a.H / 2]);
  return { W: a.W, H: a.H, sheets, lines };
}

/* ---------- プレビュー ---------- */

function refreshButtons(ok = false) { $('print').disabled = $('save').disabled = !ok; }

function update() {
  if (!doc) return;
  const o = options();
  let p;
  try { p = plan(o); } catch (e) { say(e.message, true); refreshButtons(); $('sheets').replaceChildren(); return; }
  const px = (p.sheets.length > 40 ? 600 : 1200) / Math.max(p.W, p.H);
  $('sheets').replaceChildren(...p.sheets.map((items, n) => {
    const c = document.createElement('canvas');
    c.width = Math.round(p.W * px);
    c.height = Math.round(p.H * px);
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    for (const it of items) {
      const { thumb, vp } = doc.pages[it.index], t = thumb.width / vp.width;
      g.drawImage(thumb, it.box.x * t, it.box.y * t, it.box.w * t, it.box.h * t, it.x * px, it.y * px, it.w * px, it.h * px);
    }
    g.strokeStyle = '#888';
    g.lineWidth = Math.max(1, .5 * px);
    for (const [x0, y0, x1, y1] of p.lines) { g.beginPath(); g.moveTo(x0 * px, y0 * px); g.lineTo(x1 * px, y1 * px); g.stroke(); }
    const f = document.createElement('figure'), cap = document.createElement('figcaption');
    cap.textContent = `${n + 1}枚目`;
    c.setAttribute('role', 'img');
    c.setAttribute('aria-label', `${n + 1}枚目: ${items.map(i => i.index + 1).join('・')}ページ`);
    f.append(c, cap);
    return f;
  }));
  const used = p.sheets.flat().length;
  say(`${used}ページ → ${o.paper}${p.W > p.H ? '横' : '縦'} ${p.sheets.length}枚${doc.lib ? '' : '（保護されたPDFのため、文字は画像として出力します）'}`);
  refreshButtons(true);
}

/* ---------- PDF出力 ---------- */

async function build() {
  const { PDFDocument, degrees, rgb } = PDFLib;
  const d = doc, p = plan(options());
  const out = await PDFDocument.create();
  const draw = await (d.lib ? vectorDrawer(out, d, p) : rasterDrawer(out, d, p));
  for (const items of p.sheets) {
    const sheet = out.addPage([p.W, p.H]);
    for (const it of items) await draw(sheet, it, degrees);
    for (const [x0, y0, x1, y1] of p.lines) {
      sheet.drawLine({ start: { x: x0, y: p.H - y0 }, end: { x: x1, y: p.H - y1 }, thickness: .5, color: rgb(.53, .53, .53) });
    }
  }
  return new Blob([await out.save()], { type: 'application/pdf' });
}

// 元のページをそのまま埋め込む（文字は鮮明なまま）
async function vectorDrawer(out, d, p) {
  const src = d.lib.getPages();
  const used = new Map(p.sheets.flat().map(it => [it.index, it.box]));
  // 内容のない白紙ページは埋め込めないので飛ばす
  const list = [...used].filter(([i]) => src[i].node.Contents());
  const rects = list.map(([i, b]) => {
    const vp = d.pages[i].vp, [ax, ay] = vp.convertToPdfPoint(b.x, b.y), [bx, by] = vp.convertToPdfPoint(b.x + b.w, b.y + b.h);
    return { left: Math.min(ax, bx), right: Math.max(ax, bx), bottom: Math.min(ay, by), top: Math.max(ay, by) };
  });
  // まとめて渡すとフォントなどが共有され、ファイルが膨らまない
  const embedded = list.length ? await out.embedPages(list.map(([i]) => src[i]), rects) : [];
  const byIndex = new Map(list.map(([i], n) => [i, embedded[n]]));
  return (sheet, it, degrees) => {
    const e = byIndex.get(it.index);
    if (!e) return;
    const rot = d.pages[it.index].vp.rotation, y = p.H - it.y - it.h;
    // /Rotateは埋め込みで失われるため、時計回りの回転をここで付け直す
    const [dx, dy] = { 0: [0, 0], 90: [0, it.h], 180: [it.w, it.h], 270: [it.w, 0] }[rot];
    sheet.drawPage(e, { x: it.x + dx, y: y + dy, xScale: it.scale, yScale: it.scale, rotate: degrees(-rot) });
  };
}

async function rasterDrawer(out, d, p) {
  const total = p.sheets.flat().length;
  let n = 0;
  return async (sheet, it) => {
    say(`PDFを作成中… ${++n} / ${total} ページ`);
    const c = await renderPage(d.pages[it.index].page, it.box, it.scale * PRINT_DPI / 72);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .92));
    c.width = c.height = 0;
    const img = await out.embedJpg(await blob.arrayBuffer());
    sheet.drawImage(img, { x: it.x, y: p.H - it.y - it.h, width: it.w, height: it.h });
  };
}

async function output(use) {
  refreshButtons();
  $('opts').disabled = true;
  try {
    say('PDFを作成中…');
    const blob = await build();
    update();
    await use(URL.createObjectURL(blob));
  } catch (e) {
    console.error(e);
    refreshButtons(!!doc);
    say('PDFを作成できませんでした。', true);
    return false;
  } finally { $('opts').disabled = false; }
  return true;
}

function save(url) {
  const a = document.createElement('a');
  a.href = url;
  a.download = `${doc.name.replace(/\.pdf$/i, '')}_${$('per').value}in1.pdf`;
  a.click();
}

async function print() {
  // スマホはiframe内のPDFを印刷できないので、別タブで開いて端末の印刷を使う。
  // タブは押した直後でないと開けないため、先に開いておく
  const touch = matchMedia('(pointer:coarse)').matches;
  const tab = touch ? window.open('', '_blank') : null;
  const ok = await output(async url => {
    if (tab) { tab.location.href = url; return; }
    if (touch) { save(url); return; }
    $('frame')?.remove();
    const f = document.createElement('iframe');
    f.id = 'frame';
    f.style.cssText = 'position:fixed;width:1px;height:1px;right:0;bottom:0;border:0;opacity:0';
    f.src = url;
    f.onload = () => {
      try { f.contentWindow.focus(); f.contentWindow.print(); }
      catch { if (!window.open(url, '_blank')) say('印刷画面を開けませんでした。「PDFを保存」から印刷してください。', true); }
    };
    document.body.append(f);
  });
  if (!ok) tab?.close();
}

/* ---------- 画面 ---------- */

const take = async file => { if (file) open(new Uint8Array(await file.arrayBuffer()), file.name); };
$('file').addEventListener('change', e => { take(e.target.files[0]); e.target.value = ''; });
addEventListener('dragover', e => { e.preventDefault(); $('desk').classList.add('over'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) $('desk').classList.remove('over'); });
addEventListener('drop', e => { e.preventDefault(); $('desk').classList.remove('over'); take(e.dataTransfer.files[0]); });
$('save').addEventListener('click', () => output(save));
$('print').addEventListener('click', print);

const val = (el, v) => el.type === 'checkbox' ? (v === undefined ? el.checked : (el.checked = v)) : (v === undefined ? el.value : (el.value = v));
try { for (const [id, v] of Object.entries(JSON.parse(localStorage.getItem(KEY)) || {})) if (OPT_IDS.includes(id)) val($(id), v); } catch { /* 保存なしで続ける */ }
$('opts').addEventListener('input', () => {
  try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(OPT_IDS.map(id => [id, val($(id))])))); } catch { /* 同上 */ }
  update();
});
}
