// python3 tests/make_fixtures.py DIR && node tests/test.js DIR
// 保存されるPDFを画像化し、画面のプレビューと一致するかを確かめる
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path'), assert = require('assert');
const dir = path.resolve(process.argv[2]);
const extra = process.argv.slice(3);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('file://' + path.resolve(__dirname, '../index.html'));

  const msg = () => page.textContent('#msg');
  const load = async f => {
    await page.evaluate(() => { document.querySelector('#msg').textContent = ''; });
    await page.setInputFiles('#file', f);
    await page.waitForFunction(() => document.querySelector('#msg').textContent && !document.querySelector('#msg').textContent.startsWith('読み込み中'), null, { timeout: 120000 });
  };
  const set = async o => {
    await page.evaluate(o => {
      for (const [k, v] of Object.entries({ paper: 'A4', per: '2', dir: 'ltr', range: '', margin: '5', trim: false, lead: false, rule: false, ...o })) {
        const e = document.getElementById(k); e.type === 'checkbox' ? e.checked = v : e.value = v;
      }
      document.getElementById('opts').dispatchEvent(new Event('input'));
    }, o);
  };
  // 保存 → pdftoppmで画像化 → プレビューとの平均差(0-255)
  const check = async (label, { sheets, size }) => {
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.click('#save')]);
    const pdf = path.join(dir, `out-${label}.pdf`);
    await dl.saveAs(pdf);
    const info = execFileSync('pdfinfo', [pdf]).toString();
    assert.equal(+/Pages:\s+(\d+)/.exec(info)[1], sheets, label + ' 枚数');
    const [, w, h] = /Page size:\s+([\d.]+) x ([\d.]+)/.exec(info);
    assert.deepEqual([w, h].map(v => Math.round(v / 72 * 25.4)), size, label + ' 用紙');
    execFileSync('pdftoppm', ['-r', '300', '-png', pdf, pdf.slice(0, -4)]);
    const pngs = fs.readdirSync(dir).filter(f => new RegExp(`^out-${label}-\\d+\\.png$`).test(f)).sort()
      .map(f => 'data:image/png;base64,' + fs.readFileSync(path.join(dir, f)).toString('base64'));
    const diffs = await page.evaluate(async ({ pngs, mm }) => Promise.all(pngs.map(async (src, n) => {
      const img = new Image(); img.src = src; await img.decode();
      // 約7mm角ごとのインク量。左右入れ替え・回転・欠けなら大きく変わる
      const cells = s => {
        const c = document.createElement('canvas'); c.width = s.width; c.height = s.height;
        const g = c.getContext('2d'); g.drawImage(s, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data;
        const X = Math.round(mm[0] / 7), Y = Math.round(mm[1] / 7), out = new Float64Array(X * Y);
        for (let y = 0, p = 0; y < c.height; y++) for (let x = 0; x < c.width; x++, p += 4) out[(y * Y / c.height | 0) * X + (x * X / c.width | 0)] += (255 - d[p]) / (c.width * c.height);
        return out;
      };
      // インクの外接範囲をmmで比べる
      const box = s => {
        const c = document.createElement('canvas'); c.width = s.width; c.height = s.height;
        const g = c.getContext('2d'); g.drawImage(s, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data;
        let x0 = 1e9, y0 = 1e9, x1 = 0, y1 = 0;
        for (let y = 0, p = 0; y < c.height; y++) for (let x = 0; x < c.width; x++, p += 4) if (d[p] < 135) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); }
        if (!x1) return [0, 0, 0, 0]; // 白紙
        return [x0 / c.width * mm[0], y0 / c.height * mm[1], x1 / c.width * mm[0], y1 / c.height * mm[1]];
      };
      const cs = document.querySelectorAll('#sheets canvas');
      const A = box(img), B = box(cs[n]);
      const a = cells(img), b = cells(cs[n]);
      const ink = b.reduce((t, v) => t + v, 0);
      const rel = ink ? a.reduce((t, v, i) => t + Math.abs(v - b[i]), 0) / ink : 0;
      return { rel, off: Math.max(...A.map((v, i) => Math.abs(v - B[i]))) };
    })), { pngs, mm: size });
    console.log(label, await msg(), diffs.map(d => `${d.rel.toFixed(2)}/${d.off.toFixed(1)}mm`).join(' '), (fs.statSync(pdf).size / 1024 | 0) + 'KB');
    assert(diffs.every(d => d.off < 1 && d.rel < .25), label + ' プレビューと出力が違う');
  };

  const f = n => path.join(dir, n + '.pdf');
  await load(f('basic'));
  await set({}); await check('basic', { sheets: 3, size: [297, 210] });
  await set({ dir: 'rtl', lead: true, rule: true }); await check('rtl', { sheets: 3, size: [297, 210] });
  await set({ trim: true }); await check('trim', { sheets: 3, size: [297, 210] });
  await set({ per: '4', paper: 'A3' }); await check('four', { sheets: 2, size: [297, 420] });
  await set({ range: '２〜3、5' }); await check('range', { sheets: 2, size: [297, 210] });
  await set({ range: '9' }); assert.match(await msg(), /1〜5/); assert(await page.isDisabled('#save'));
  await load(f('rotated'));
  await set({}); await check('rotated', { sheets: 3, size: [297, 210] });
  await set({ trim: true }); await check('rotated-trim', { sheets: 3, size: [297, 210] });
  await load(f('owner')); await set({}); await check('owner', { sheets: 3, size: [297, 210] });
  await load(f('japanese')); await set({});
  assert(await page.evaluate(() => {
    const c = document.querySelector('#sheets canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 128) n++;
    return n > 500;
  }), '埋め込みなしの日本語が消えている');
  await load(f('noprint')); assert.match(await msg(), /禁止/); assert(await page.isDisabled('#save'));
  await load(f('user')); assert.match(await msg(), /パスワード付き/);
  await page.fill('#pw', 'x'); await page.press('#pw', 'Enter'); await page.waitForFunction(() => /違います/.test(document.querySelector('#msg').textContent));
  await page.fill('#pw', 'abc'); await page.press('#pw', 'Enter'); await page.waitForSelector('#save:enabled'); await check('user', { sheets: 3, size: [297, 210] });
  fs.writeFileSync(f('broken'), 'x'); await load(f('broken')); assert.match(await msg(), /開けません/);
  for (const [n, file] of extra.entries()) {
    await load(path.resolve(file));
    const count = await page.locator('#sheets canvas').count();
    await check('extra' + n, { sheets: count, size: [297, 210] });
    await set({ trim: true }); await check(`extra${n}-trim`, { sheets: count, size: [297, 210] });
    await page.screenshot({ path: path.join(dir, `extra${n}.png`) });
  }
  if (!extra.length) { await load(f('basic')); await set({}); }
  await page.screenshot({ path: path.join(dir, 'desktop.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '横スクロール');
  await page.screenshot({ path: path.join(dir, 'phone.png'), fullPage: true });
  assert.deepEqual(errors, []);
  await browser.close();
  console.log('OK');
})().catch(e => { console.error(e); process.exit(1); });
