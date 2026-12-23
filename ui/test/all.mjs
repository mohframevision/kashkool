// Every button and message the other tests do not touch. Run: OUT=stage PORT=9500 node test/all.mjs [screenshot folder]
import assert from 'node:assert/strict'
import { start, cleanup, pages, dir } from './app.mjs'
import { writeFileSync, rmSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
const out = process.argv[2]; if (out) mkdirSync(out, { recursive: true })
const a = await start(), p = a.page, k = p.keyboard; let n = 0, bad = 0
p.setDefaultTimeout(4000)
const wait = ms => p.waitForTimeout(ms), shot = f => out && p.screenshot({ path: `${out}/${f}.png` })
const ok = async (name, f) => {
  try { await f(); n++; console.log('ok  ', name) } catch (e) {
    process.exitCode = 1; console.log('FAIL', name, '\n    ', String(e.stack).split('\n').filter(l => !/node_modules|node:/.test(l)).slice(0, 7).join('\n     ')); await shot('fail-' + ++bad)
    for (let i = 0; i < 4; i++) await k.press('Escape')
  }
}
const saved = async (f, why = '') => { for (let i = 0; i < 60; i++) { let r; try { r = f(pages()) } catch {} if (r) return r; await wait(50) } throw new Error('not on disk: ' + (why || f)) }
const by = t => pages().find(x => x.title === t), body = t => by(t)?.body
const item = t => p.locator('.menu.pop button').filter({ has: p.locator(`span:text-is("${t}")`) }).click()
const lab = (t, root = '') => p.click(`${root} [aria-label="${t}"]:visible`)
const said = t => p.waitForFunction(t => document.querySelector('.toast')?.innerText.includes(t), t)
const answer = async t => { await p.waitForSelector('form.ask input'); await p.fill('form.ask input', t); await k.press('Enter') }
const make = async (key, title) => { await k.press(key); if (key.includes('Shift')) { await p.fill('.crumbs input', title); await k.press('Enter') } else { await p.waitForSelector('.sheet .title:focus'); await k.type(title); await k.press('Enter') } await saved(() => by(title)) }
const link = t => p.locator(`.side a[href="#${by(t).id}"]`).last(), side = t => link(t).click(), rmenu = t => link(t).click({ button: 'right' })
const file = f => join(import.meta.dirname, 'fixtures', f)
const choose = async (act, ...f) => {
  await p.evaluate(() => { window.realClick ??= HTMLInputElement.prototype.click; HTMLInputElement.prototype.click = function () { window.chooser = this } }); await act(); await p.waitForFunction(() => window.chooser)
  const c = await p.context().newCDPSession(p), { result } = await c.send('Runtime.evaluate', { expression: 'window.chooser' })
  await c.send('DOM.setFileInputFiles', { files: f, objectId: result.objectId }); await p.evaluate(() => { window.chooser = null; HTMLInputElement.prototype.click = window.realClick }); await c.detach()
}
await wait(400)

// ---------- board ----------
await make('Control+Shift+n', 'فحص')
const B = () => body('فحص'), cards = t => B().cards.filter(c => !t || c.t === t)
const note = async (x, y, t) => { await p.mouse.dblclick(x, y); await k.type(t); await k.press('Escape'); await k.press('Escape'); await saved(() => JSON.stringify(B()).includes(t)) }
const card = t => p.locator('.card', { hasText: t }).last()
await ok('board: first hint goes away with the first card', async () => { assert(await p.locator('.board').innerText()); await shot('empty-board'); await note(500, 250, 'أولى'); await note(500, 450, 'ثانية') })
await ok('arrow: label, reverse, no head, delete from its menu', async () => {
  await card('أولى').click(); await card('ثانية').click({ modifiers: ['Shift'] }); await lab('صِلها بأسهم', '.selbar'); const l = await saved(() => B().lines[0])
  const mid = await p.locator('[data-line] .hit').first().boundingBox(), at = [mid.x + mid.width / 2, mid.y + mid.height / 2]
  await p.mouse.click(60, 700); await p.mouse.click(...at); await lab('اكتب على السهم', '.selbar'); await answer('يؤدي إلى'); await saved(() => B().lines[0].text === 'يؤدي إلى')
  await lab('اعكس الاتجاه', '.selbar'); await saved(() => B().lines[0].a === l.b)
  await lab('بلا رأس سهم', '.selbar'); await saved(() => B().lines[0].plain); await lab('برأس سهم', '.selbar'); await saved(() => !B().lines[0].plain)
  await shot('arrow-bar'); await p.mouse.click(...at, { button: 'right' }); await item('احذف'); await saved(() => !B().lines.length); await k.press('Control+z'); await saved(() => B().lines.length === 1)
  await p.mouse.dblclick(...at); await answer(''); await saved(() => !B().lines[0].text)
})
await ok('card menu: edit, front, back, lock, unlock, duplicate', async () => {
  const id = cards().find(c => JSON.stringify(c).includes('أولى')).id, z = () => cards().map(c => c.z ?? 0), me = () => cards().find(c => c.id === id)
  const m = async t => { await card('أولى').click({ button: 'right' }); await item(t) }
  await card('أولى').click({ button: 'right' }); await shot('card-menu'); await item('إلى الأمام'); await saved(() => me().z === Math.max(...z()) && z().filter(x => x === me().z).length === 1)
  await m('إلى الخلف'); await saved(() => me().z === Math.min(...z()) && z().filter(x => x === me().z).length === 1)
  await m('اقفلها في مكانها'); await saved(() => me().lock); await k.press('Delete'); await said('المقفلة'); assert(me())
  await lab('افتح القفل', '.selbar'); await saved(() => !me().lock)
  await m('عدّل'); await k.type(' زيادة'); await k.press('Escape'); await saved(() => JSON.stringify(me()).includes('زيادة'))
  await m('كرّر'); await saved(() => cards().length === 3); await k.press('Control+z'); await saved(() => cards().length === 2)
})
await ok('link card: from the bar, offline, open button', async () => {
  await k.press('Escape'); await p.click('.tools [data-k=link]'); await answer('kashkool.invalid/x'); const c = await saved(() => cards('link')[0]); assert.equal(c.url, 'https://kashkool.invalid/x')
  await wait(500); assert(await p.locator('.card.link').innerText()); await lab('افتح الرابط', '.selbar'); await k.press('Delete'); await saved(() => !cards('link').length)
})
await ok('colour card: change button and copied code', async () => {
  await p.evaluate(() => { HTMLInputElement.prototype.showPicker = function () { window.picked = this }; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async t => { window.copied = t } } }) })
  await k.press('Escape'); await p.click('.tools [data-k=color]'); const c = await saved(() => cards('color')[0]); await p.evaluate(() => { window.picked = null }); await lab('غيّر اللون', '.selbar'); await p.waitForFunction(() => window.picked)
  await lab('انسخ رمز اللون', '.selbar'); await said('نُسخ'); assert.equal(await p.evaluate(() => window.copied), c.hex); await k.press('Delete'); await saved(() => !cards('color').length)
})
await ok('heading size, column fold', async () => {
  await k.press('Escape'); await p.click('.tools [data-k=head]'); await k.type('كبير'); await k.press('Enter'); const s0 = (await saved(() => cards('head')[0]?.title && cards('head')[0])).size ?? 2; await lab('الحجم', '.selbar'); await saved(() => cards('head')[0].size === s0 % 3 + 1); await k.press('Delete'); await saved(() => !cards('head').length)
  await p.click('.tools [data-k=col]'); await k.type('عمودي'); await k.press('Enter'); await saved(() => cards('col')[0]?.title === 'عمودي'); await p.locator('.card.col .fold').click(); await saved(() => cards('col')[0].shut); await p.locator('.card.col .fold').click(); await saved(() => !cards('col')[0].shut); await k.press('Delete'); await saved(() => !cards('col').length)
})
await ok('zoom buttons', async () => {
  const z = () => p.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.world')).transform).a), z0 = await z(), bs = p.locator('.zoomer button'), c = await bs.count(); console.log('     ', (await bs.evaluateAll(b => b.map(x => x.title || x.ariaLabel || x.innerText))).join(' | '), z0)
  const seen = new Set(); for (let i = 0; i < c; i++) { await bs.nth(i).click(); await wait(400); seen.add((await z()).toFixed(3)) } assert(seen.size > 1); await k.press('Control+0'); await wait(400); assert.equal(await z(), 1)
})
await ok('files: a broken film says so, a missing file says so, a picture opens large', async () => {
  const b = join(dir, 'bad.mp4'); writeFileSync(b, 'not a film'); await k.press('Escape'); await choose(async () => { await p.click('.tools [data-k=video]'); await item('من جهازي') }, b); await saved(() => cards('video')[0]); await p.waitForSelector('.card.video .bad'); await shot('bad-film'); await k.press('Delete'); await saved(() => !cards('video').length)
  await choose(() => p.click('.tools [data-k=file]'), file('f.txt')); const f = await saved(() => cards('file')[0]); rmSync(join(dir, 'assets', decodeURIComponent(f.src.split('/').pop()))); await lab('افتح', '.selbar'); await said('تعذّر فتح الملف'); await k.press('Delete'); await saved(() => !cards('file').length)
  await choose(() => p.click('.tools [data-k=image]'), file('p.png')); await saved(() => cards('image')[0]); await k.press('Enter'); await p.waitForSelector('dialog.light img'); await k.press('Escape'); await p.waitForSelector('dialog.light', { state: 'detached' }); await k.press('Delete'); await saved(() => !cards('image').length)
})
await ok('a drawing: colour, width, undo, reopened from its bar', async () => {
  await k.press('Escape'); await p.click('.tools [data-k=sketch]'); await lab('أحمر', '.penbar'); await lab('عريض', '.penbar'); const s = await p.locator('.card.sketch').boundingBox(), line = async d => { await p.mouse.move(s.x + 60, s.y + 60 + d); await p.mouse.down(); await p.mouse.move(s.x + 200, s.y + 90 + d, { steps: 5 }); await p.mouse.up() }
  await line(0); await saved(() => cards('sketch')[0].ink[0]?.p === 1 && cards('sketch')[0].ink[0].w > 5); await line(50); await saved(() => cards('sketch')[0].ink.length === 2); await lab('تراجع', '.penbar'); await saved(() => cards('sketch')[0].ink.length === 1); await shot('pen'); await k.press('Enter'); await wait(80); await p.locator('.card.sketch').click()
  await lab('أكمل الرسم', '.selbar'); await p.waitForSelector('.penbar'); await k.press('Escape'); await p.locator('.card.sketch').click(); await k.press('Delete'); await saved(() => !cards('sketch').length)
})
await ok('board menu on empty space adds where it was clicked', async () => { await p.mouse.click(700, 640, { button: 'right' }); await shot('board-menu'); await item('تعليق'); await k.type('هنا'); await k.press('Escape'); await saved(() => cards().find(c => c.talk)); const b = await p.locator('.card', { hasText: 'هنا' }).boundingBox(); assert(Math.abs(b.y - 640) < 40 && b.x < 705 && b.x > 660, JSON.stringify(b)) })
await ok('icon, colour, original; a deleted page card tells where it went', async () => {
  await k.press('Escape'); await k.press('Escape'); await p.click('.tools [data-k=doc]'); const c = await saved(() => cards('page')[0]), q = () => pages().find(x => x.id === c.page); await lab('الأيقونة واللون', '.selbar'); await shot('icons'); await p.click('.icons .glyphs button >> nth=3'); await saved(() => q().icon); await lab('الأيقونة واللون', '.selbar'); await lab('وردي', '.icons'); await saved(() => q().tint); await p.click('.icons [title="الأصلية"]'); await lab('اللون الأصلي', '.icons'); await saved(() => !q().icon && !q().tint); await k.press('Escape')
  const l = p.locator(`.side a[href="#${c.page}"]`); if (!await l.count()) await p.locator(`.side .row:has(a[href="#${by('فحص').id}"]) .tw`).click()
  await l.click({ button: 'right' }); await item('انقلها إلى المحذوفات'); await p.waitForSelector('.card .pg.gone'); await p.locator('.card .pg.gone').dblclick(); await said('في المحذوفات')
})

// ---------- writing ----------
await make('Control+n', 'كتابة')
const D = () => JSON.stringify(body('كتابة')), types = () => body('كتابة').content.map(x => x.type), W = p.locator('.sheet .ProseMirror')
const slash = async t => { await k.type('/' + t); await p.waitForSelector('.slash button'); await wait(40); await k.press('Enter'); await wait(40) }
await ok('every line of the insert list', async () => {
  for (const [t, type, leave] of [['عنوان متوسط', 'heading', 1], ['مرقمة', 'orderedList', 2], ['اقتباس', 'blockquote', 2], ['شيفرة', 'codeBlock', 3], ['تنبيه', 'callout', 2], ['فاصل', 'horizontalRule', 0]]) {
    await slash(t); if (leave) await k.type('نص ' + t); await saved(() => types().includes(type), type); for (let i = 0; i < leave; i++) await k.press('Enter'); console.log('     ', t, '→', await saved(() => types().join(' ')))
  }
  await shot('all-blocks')
})
await ok('the insert list goes away when nothing matches', async () => { await W.press('Control+End'); await k.press('Enter'); await k.type('/ققققق'); await wait(120); assert.equal(await p.locator('.slash button').count(), 0); for (let i = 0; i < 6; i++) await k.press('Backspace') })
await ok('sub-page, sub-board and data table from the list open and keep a link', async () => {
  for (const [t, type] of [['صفحة فرعية', 'doc'], ['لوحة فرعية', 'board'], ['جدول بيانات', 'table']]) { const me = by('كتابة').id; await W.press('Control+End'); await slash(t); const q = await saved(() => pages().find(x => x.parent === me && x.type === type)); await p.waitForFunction(i => location.hash === '#' + i, q.id); await p.evaluate(() => document.activeElement?.blur()); await k.press('Control+['); await p.waitForFunction(i => location.hash === '#' + i, me); await saved(() => D().includes(q.id)) }
})
const mark = async (name, m) => { await p.waitForSelector('.bubble:visible'); await lab(name, '.bubble'); await saved(() => D().includes(`"type":"${m}"`), m) }
await ok('the bar over chosen words: all marks and a link', async () => {
  await W.press('Control+End'); await k.press('Enter'); await k.type('كلمة'); await k.press('Shift+Home'); for (const [t, m] of [['عريض', 'bold'], ['مائل', 'italic'], ['تحته خط', 'underline'], ['مشطوب', 'strike'], ['تظليل', 'highlight']]) await mark(t, m)
  await shot('bubble'); await lab('رابط', '.bubble'); await answer('example.com'); await saved(() => D().includes('"href":"https://example.com"')); await wait(150); await lab('رابط', '.bubble'); await answer(''); await saved(() => !D().includes('"href":"https://example.com"')); await wait(150); await lab('شيفرة', '.bubble'); await saved(() => D().includes('"type":"code"')); await k.press('End')
})
await ok('simple table: delete row, column, table', async () => {
  await W.press('Control+End'); await k.press('Enter'); await slash('جدول بسيط'); const t = () => body('كتابة').content.find(x => x.type === 'table'); await saved(() => t().content.length === 3)
  await wait(200); await k.press('ArrowDown'); await lab('احذف الصف', '.bubble'); await saved(() => t().content.length === 2); await wait(150); await lab('احذف العمود', '.bubble'); await saved(() => t().content[0].content.length === 2); await wait(150); await lab('احذف الجدول', '.bubble'); await saved(() => !t())
})
await ok('block menu: turn into, up, down, duplicate; the plus button', async () => {
  await make('Control+n', 'أسطر'); await k.type('واحد'); await k.press('Enter'); await k.type('اثنان'); const L = () => body('أسطر').content, tx = i => L()[i]?.content?.[0]?.text, m = async t => { await k.press('Control+/'); await item(t) }; await saved(() => tx(1) === 'اثنان')
  await k.press('Control+/'); await shot('block-menu'); await item('إلى أعلى'); await saved(() => tx(0) === 'اثنان'); await m('إلى أسفل'); await saved(() => tx(1) === 'اثنان'); await m('كرّر'); await saved(() => tx(2) === 'اثنان'); await m('حوّله إلى'); await item('عنوان كبير'); await saved(() => L().some(x => x.type === 'heading' && x.attrs.level === 1))
  const b = await p.locator('.ProseMirror > *').first().boundingBox(); await p.mouse.move(b.x + b.width - 20, b.y + 8, { steps: 3 }); await lab('أضف هنا'); await p.waitForSelector('.slash button'); await k.press('Escape')
})
const paste = f => p.evaluate(([n, type]) => { document.querySelector('.toast')?.remove(); const d = new DataTransfer(); d.items.add(new File(['x'], n, { type })); document.querySelector('.ProseMirror').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })) }, f)
await ok('a page refuses other files, and a damaged picture, with a message', async () => { await paste(['a.zip', '']); await said('الصور فقط'); await paste(['a.png', 'image/png']); await p.waitForSelector('.toast'); console.log('     ', await p.locator('.toast').innerText()) })
await ok('pages that link here', async () => { await W.press('Control+End'); await k.press('Enter'); await k.type('@كتابة'); await p.waitForSelector('.slash button'); await wait(60); await k.press('Enter'); const me = by('كتابة').id; await saved(() => JSON.stringify(body('أسطر')).includes(me)); await side('كتابة'); await p.click('footer.back button:has-text("أسطر")'); await p.waitForFunction(i => location.hash === '#' + i, by('أسطر').id) })

// ---------- pages ----------
await ok('pin, unpin, from the top button and the menu', async () => { await p.click('[title="ثبّت في الأعلى"]'); await saved(() => by('أسطر').pinned); await p.waitForSelector('.side h2:has-text("المثبّتة")'); await shot('pinned'); await rmenu('أسطر'); await item('ألغِ التثبيت'); await saved(() => !by('أسطر').pinned) })
await ok('template: save, use from New, remove', async () => {
  await rmenu('أسطر'); await item('احفظها قالباً'); await saved(() => by('أسطر').template); const t = by('أسطر').id, c = pages().length; await p.click('.side .acts button:has-text("جديد")'); await shot('new-menu'); await item('من قالب «أسطر»'); await saved(() => pages().length === c + 1)
  const id = await p.evaluate(() => location.hash.slice(1)); assert.notEqual(id, t); assert(!pages().find(x => x.id === id).template, 'a page made from a template is not a template'); await p.click(`.side a[href="#${id}"]`, { button: 'right' }); await item('غيّر الاسم'); await answer('من القالب'); await saved(() => by('من القالب')); await rmenu('أسطر'); await item('أزلها من القوالب'); await saved(() => !pages().some(x => x.template))
})
await ok('add inside, collapse, expand, pages in between', async () => {
  let up = by('كتابة').id
  for (let i = 0; i < 5; i++) { await p.locator(`.side a[href="#${up}"]`).last().click({ button: 'right' }); await item('أضف داخلها'); await item('صفحة جديدة'); await p.waitForSelector('.sheet .title:focus'); await k.type('طبقة' + i); const q = await saved(() => by('طبقة' + i)); assert.equal(q.parent, up); up = q.id }
  await p.click('.crumbs [title="الصفحات بينهما"]'); await shot('crumbs'); await item('طبقة0'); await p.waitForFunction(i => location.hash === '#' + i, by('طبقة0').id)
  const tw = p.locator(`.side .row:has(a[href="#${by('كتابة').id}"]) .tw`).last(), seen = () => link('طبقة0').count(); await tw.click(); assert.equal(await seen(), 0); await tw.click(); assert.equal(await seen(), 1)
})
await ok('back and forward keys', async () => { const at = () => p.evaluate(() => location.hash), is = h => p.waitForFunction(h => location.hash === h, h), here = await at(); await side('أسطر'); const there = '#' + by('أسطر').id; await is(there); await p.evaluate(() => document.activeElement?.blur()); await k.press('Control+['); await is(here); await k.press('Control+]'); await is(there) })
await ok('themes: light, dark, match Windows', async () => { const th = () => p.evaluate(() => document.documentElement.dataset.theme), gear = () => p.click('.foot button'); for (const [t, v] of [['داكن', 'dark'], ['فاتح', 'light']]) { await gear(); await item(t); assert.equal(await th(), v) } await gear(); await shot('settings'); await item('مثل ويندوز'); assert.equal(await p.evaluate(() => localStorage.theme), 'auto') })
await ok('trash: delete for good, empty all, given up with Escape', async () => {
  for (const t of ['طبقة4', 'طبقة0']) { await rmenu(t); await item('انقلها إلى المحذوفات'); await saved(() => by(t).trashed) }
  await p.click('.foot a'); await p.waitForSelector('.binrow'); await shot('trash'); const c = pages().length, x = () => p.locator('.binrow [title="احذفها نهائياً"]').first().click(); await x(); await k.press('Escape'); await wait(150); assert.equal(pages().length, c)
  await x(); await item('احذفها نهائياً، بلا رجوع'); await saved(() => pages().length < c); await p.click('.bin button:has-text("أفرغ المحذوفات")'); await item('احذفها كلها نهائياً، بلا رجوع'); await saved(() => !pages().some(x => x.trashed)); await p.waitForSelector('.bin .muted'); assert(by('كتابة') && by('أسطر') && by('فحص'))
})

// ---------- table ----------
await p.click('.side .acts button:has-text("جديد")'); await item('جدول جديد'); await p.waitForSelector('.tpage .title:focus'); await k.type('جدولي'); await k.press('Enter'); await saved(() => by('جدولي'))
const T = () => body('جدولي'), colOf = n => T().cols.find(c => c.name === n), th = n => p.locator('.thead button', { hasText: n }).first(), cell = (r, c) => p.locator('.trow[data-row]').nth(r).locator('.td').nth(c), i = n => T().cols.findIndex(c => c.name === n), val = (r, n) => T().rows[r].c[colOf(n).id]
const col = async (type, name) => { await lab('أضف عموداً'); await item(type); await answer(name); await saved(() => colOf(name)) }, colMenu = async (n, t) => { await th(n).click(); await item(t) }
const newRow = async t => { await p.click('.tbar button:has-text("صف جديد")'); await p.waitForSelector('.peek .title:focus'); await k.type(t); await lab('أغلق', '.peek'); await saved(() => T().rows.some(r => r.c.title === t)) }
await ok('table: all column types take and refuse values', async () => {
  await lab('أضف عموداً'); const t = await p.locator('.menu.pop span').allInnerTexts(), f = r => t.find(x => r.test(x)); console.log('     ', t.join(' | ')); await k.press('Escape')
  const first = T().rows.length; assert.equal(first, 0); await newRow('حليب'); await newRow('خبز')
  for (const [r, n] of [[/^رقم/, 'سعر'], [/خيار واحد/, 'قسم'], [/خيارات|وسوم/, 'وسوم'], [/خانة/, 'تم'], [/رابط/, 'موقع'], [/تاريخ/, 'يوم']]) await col(f(r), n)
  const type = async (r, n, v) => { await cell(r, i(n)).click(); await k.type(v); await k.press('Enter'); await k.press('Escape') }
  await type(0, 'سعر', '١٢٫٥'); await saved(() => val(0, 'سعر') === 12.5); await type(1, 'سعر', '3'); await saved(() => val(1, 'سعر') === 3); await type(1, 'سعر', 'كلام'); await said('لم أستطع قراءة'); assert.equal(val(1, 'سعر'), 3)
  await cell(0, i('قسم')).click(); await k.type('ألبان'); await k.press('Enter'); await saved(() => colOf('قسم').opts[0]?.name === 'ألبان'); await k.press('Escape')
  await cell(0, i('وسوم')).click(); await k.type('مهم'); await k.press('Enter'); await k.type('يومي'); await k.press('Enter'); await saved(() => val(0, 'وسوم')?.length === 2); await shot('tags'); await k.press('Escape')
  await cell(1, i('تم')).click(); await saved(() => val(1, 'تم') === true); await type(0, 'موقع', 'example.com'); await saved(() => val(0, 'موقع') === 'example.com'); await cell(0, i('موقع')).locator('a').click(); await shot('table')
})
await ok('option: rename, delete', async () => {
  const c = i('قسم'), open = async () => { await k.press('Escape'); await cell(0, c).click(); await p.waitForSelector('.optpop') }; await open(); await lab('عدّل الاسم', '.optpop'); await answer('أجبان'); await saved(() => colOf('قسم').opts[0].name === 'أجبان'); await open(); await k.type('مؤقت'); await k.press('Enter'); await saved(() => colOf('قسم').opts.length === 2); await open(); await p.locator('.optpop [aria-label="احذف الخيار"]').last().click(); await saved(() => colOf('قسم').opts.length === 1 && val(0, 'قسم') === undefined); await open(); await k.press('Enter'); await saved(() => val(0, 'قسم')); await k.press('Escape')
})
await ok('sort both ways, remove; filter, remove; search with no result', async () => {
  const names = async (...w) => { await wait(60); assert.deepEqual(await p.locator('.trow[data-row]').evaluateAll(r => r.map(x => x.querySelector('.td span')?.innerText)), w) }
  await colMenu('سعر', 'رتّب تصاعدياً'); await names('خبز', 'حليب'); await colMenu('سعر', 'رتّب تنازلياً'); await names('حليب', 'خبز'); await p.click('[title="أزل الترتيب"]'); await saved(() => !T().sort)
  await colMenu('قسم', 'اعرض قيمة محددة فقط'); await item('أجبان'); await names('حليب'); await shot('filter'); await p.click('[title="أزل التصفية"]'); await colMenu('تم', 'اعرض قيمة محددة فقط'); await item('غير محدد'); await names('حليب'); await p.click('[title="أزل التصفية"]')
  await p.fill('.find', 'لا يوجد هذا'); await names(); await p.click('[title="امسح البحث"]'); await names('حليب', 'خبز')
})
await ok('columns: move, change type with a loss that can be undone, delete and undo', async () => {
  const at = () => T().cols.map(c => c.name).join(), o = at(); await colMenu('سعر', 'انقله إلى اليسار'); await saved(() => at() !== o); await colMenu('سعر', 'انقله إلى اليمين'); await saved(() => at() === o)
  await colMenu('موقع', 'غيّر النوع'); await item('رقم'); await said('لا تناسب النوع'); await saved(() => colOf('موقع').type === 'number'); await p.click('.toast button'); await saved(() => colOf('موقع').type === 'url' && val(0, 'موقع') === 'example.com')
  await colMenu('موقع', 'احذف العمود'); await saved(() => !colOf('موقع')); await p.click('.toast button'); await saved(() => val(0, 'موقع') === 'example.com'); await colMenu('موقع', 'غيّر الاسم'); await answer('عنوان الموقع'); await saved(() => colOf('عنوان الموقع'))
})
await ok('rows: duplicate, move, open, delete and undo', async () => {
  const names = w => saved(() => T().rows.map(r => r.c.title).join() === w, w), row = async (i, t) => { await cell(i, 0).click({ button: 'right' }); await item(t) }
  await row(0, 'كرّر'); await names('حليب,حليب,خبز'); await row(2, 'إلى أعلى'); await names('حليب,خبز,حليب'); await row(1, 'إلى أسفل'); await names('حليب,حليب,خبز'); await row(0, 'احذف'); await names('حليب,خبز'); await p.click('.toast button'); await names('حليب,حليب,خبز'); await row(1, 'احذف'); await names('حليب,خبز')
  await row(1, 'افتح'); await p.click('.peek .ProseMirror'); await k.type('تفاصيل'); await saved(() => JSON.stringify(T().rows[1].doc).includes('تفاصيل')); await p.locator('.peek .props .td.number').click(); await k.press('Control+a'); await k.type('7'); await k.press('Enter'); await saved(() => val(1, 'سعر') === 7); await shot('row'); await lab('أغلق', '.peek')
})
await ok('CSV: export, import, empty, damaged', async () => {
  await p.evaluate(() => { const c = HTMLAnchorElement.prototype.click; window.realA = c; HTMLAnchorElement.prototype.click = function () { if (!this.download) return c.call(this); window.fname = this.download }; const u = URL.createObjectURL; URL.createObjectURL = b => { b.text().then(t => { window.csv = t }); return u.call(URL, b) } })
  await lab('خيارات الجدول'); await item('صدّر إلى ملف'); await p.waitForFunction(() => window.csv); const t = await p.evaluate(() => window.csv); assert(t.includes('حليب') && t.includes('12.5') && t.includes('أجبان') && t.split('\r\n').length === 3, t); assert.equal(await p.evaluate(() => fname), 'جدولي.csv'); await p.evaluate(() => { HTMLAnchorElement.prototype.click = window.realA })
  const f = join(dir, 'x.csv'), imp = async s => { writeFileSync(f, s); await choose(async () => { await lab('خيارات الجدول'); await item('استورد من ملف') }, f) }
  await imp(t); await said('الصفوف المضافة: 2'); await saved(() => T().rows.length === 4); assert.deepEqual(T().rows[2].c, T().rows[0].c); await p.click('.toast button'); await saved(() => T().rows.length === 2)
  await imp(''); await said('الملف فارغ'); await imp('"غير مغلق,1\n2,3'); await wait(300); assert(T().rows.length >= 2)
})
const view = t => p.click(`.tabs button:has-text("${t}")`)
await ok('cards view: group by, new group, no value', async () => {
  await view('بطاقات'); await p.waitForSelector('.lane'); await shot('kanban'); assert(await p.locator('.lane', { hasText: 'بلا قيمة' }).count()); await p.click('.active .tag'); await item('قسم'); await wait(80); await p.click('.newlane'); await answer('جديد القسم'); await saved(() => colOf('قسم').opts.length === 2); await p.locator('.lane', { hasText: 'جديد القسم' }).locator('[aria-label="أضف هنا"]').click(); await p.waitForSelector('.peek .title:focus'); await k.type('تفاح'); await lab('أغلق', '.peek'); await saved(() => T().rows.find(r => r.c.title === 'تفاح').c[colOf('قسم').id] === colOf('قسم').opts[1].id)
  await view('جدول'); await col('خيار واحد', 'مرحلة'); await view('بطاقات'); await p.locator('.active .tag').last().click(); await item('مرحلة'); await saved(() => T().group === colOf('مرحلة').id)
})
await ok('calendar: months, today, add on a day', async () => {
  await view('تقويم'); await p.locator('.active .tag').last().click(); await item('يوم'); await wait(60); const h2 = () => p.locator('.calh h2').innerText(), now = await h2(); await lab('الشهر السابق'); assert.notEqual(await h2(), now); await lab('الشهر التالي'); await lab('الشهر التالي'); assert.notEqual(await h2(), now); await p.locator('.calh button').last().click(); assert.equal(await h2(), now)
  await p.locator('.day.today').hover(); await lab('أضف في هذا اليوم', '.day.today'); await p.waitForSelector('.peek .title:focus'); await k.type('اليوم'); await lab('أغلق', '.peek'); const d = new Date(), iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; await saved(() => T().rows.find(r => r.c.title === 'اليوم').c[colOf('يوم').id] === iso); await shot('calendar')
})
await ok('views ask for the column they need', async () => {
  await p.click('.side .acts button:has-text("جديد")'); await item('جدول جديد'); await p.waitForSelector('.tpage .title:focus'); await k.type('فارغ'); await k.press('Enter'); await saved(() => by('فارغ'))
  for (const t of ['بطاقات', 'تقويم']) { await view(t); await wait(80); if (await p.locator('.need').count()) { await shot('need'); await p.click('.need .pri'); await wait(80) } assert.equal(await p.locator('.need').count(), 0) }
})
await ok('a pdf that cannot be saved says so', async () => { mkdirSync(join(dir, 'test.pdf')); await side('كتابة'); await p.waitForSelector('.ProseMirror'); await rmenu('كتابة'); await item('احفظها بصيغة بي دي إف'); await said('تعذّر حفظ الملف'); rmSync(join(dir, 'test.pdf'), { recursive: true }) })
await ok('nothing left: the empty Kashkool offers a start', async () => {
  for (let i = 0; i < 40 && pages().some(x => !x.trashed); i++) { const l = p.locator('.side .list .row a').first(); if (!await l.count()) break; await l.click({ button: 'right' }); await item('انقلها إلى المحذوفات'); await wait(80) }
  await p.waitForSelector('.blank'); await shot('blank'); await p.click('.blank .start >> nth=1'); await p.waitForSelector('.board')
})
const errors = a.errors.filter(e => !/ERR_|404|Failed to load/.test(e))
console.log(`${n} passed, ${bad} failed; page errors:`, errors)
if (errors.length) process.exitCode = 1
await a.stop(); cleanup()
