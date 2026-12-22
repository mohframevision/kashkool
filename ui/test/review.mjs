// Each step here once went wrong: the faults found by the review before 1.2.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { start, cleanup, pages, dir } from './app.mjs'
import { parseCsv } from '../src/csv.js'
const J = JSON.stringify, put = o => { mkdirSync(join(dir, 'pages'), { recursive: true }); writeFileSync(join(dir, 'pages', o.id + '.json'), J({ parent: null, order: 1, created: 1e12, updated: 1.7e12, ...o })) }
const tx = t => ({ type: 'paragraph', content: t ? [{ type: 'text', text: t }] : [] }), para = t => ({ type: 'doc', content: [tx(t)] }), note = (id, x, y, t, o) => ({ id, t: 'note', x, y, w: 240, doc: para(t), ...o })
put({ id: 'boardp', type: 'board', title: 'الأم', order: 1, body: { lines: [], cards: [{ id: 'cq', t: 'page', page: 'boardq', x: 700, y: 100, w: 240 }, { id: 'col', t: 'col', x: 100, y: 100, w: 300, title: 'عمود' }, note('k1', 0, 0, 'داخل العمود', { col: 'col' }), note('n1', 100, 500, 'سطر أول'), { ...note('far', 6000, 6000, ''), doc: { type: 'doc', content: [tx('بعيدة ١'), tx('بعيدة ٢')] } }] } })
put({ id: 'boardq', type: 'board', title: 'البنت', order: 2, parent: 'boardp', body: { lines: [], cards: [] } })
put({ id: 'texta1', type: 'doc', title: 'نص', order: 3, body: para('كلام') }); put({ id: 'textb1', type: 'doc', title: 'أخرى', order: 4, body: para('') })
put({ id: 'gonep1', type: 'doc', title: 'محذوفة', order: 5, body: para('مهم') }); put({ id: 'nested', type: 'doc', title: 'قوائم', order: 6, body: { type: 'doc', content: [
  { type: 'details', attrs: { open: true }, content: [{ type: 'detailsSummary', content: [{ type: 'text', text: 'عنوان القسم' }] }, { type: 'detailsContent', content: [tx('داخله')] }] },
  { type: 'bulletList', content: [{ type: 'listItem', content: [tx('أصل'), { type: 'bulletList', content: [{ type: 'listItem', content: [tx('فرع')] }] }] }, { type: 'listItem', content: [tx('جد'), { type: 'bulletList', content: [{ type: 'listItem', content: [tx('أب'), { type: 'bulletList', content: [{ type: 'listItem', content: [tx('حفيد')] }] }] }] }] }] }, tx(''), { type: 'codeBlock', content: [{ type: 'text', text: 'x' }] }, tx('آخر')] } })
put({ id: 'tablet', type: 'table', title: 'جدول', order: 7, body: { view: 'table', cols: [{ id: 'title', name: 'الاسم', type: 'text', w: 200 }, { id: 'c2', name: 'نص', type: 'text', w: 160 }, { id: 'c3', name: 'يوم', type: 'date', w: 160 }], rows: [1, 2, 3, 4].map(i => ({ id: 'row' + i + 'xx', c: { title: 'ص' + i, c2: 'قديم' + i } })).concat({ id: 'rowmul', c: { title: 'متعدد', c2: 'سطر\nثان' } }) } })
let a = await start(), p = a.page, k = p.keyboard, n = 0, bad = 0; const wait = ms => p.waitForTimeout(ms), page = id => pages().find(x => x.id === id)
const until = async f => { for (let i = 0; i < 50; i++) { let r; try { r = f() } catch {} if (r) return r; await wait(100) } throw Error('never: ' + f) }
const ok = async (name, f) => { try { await f(); n++; console.log('ok  ', name) } catch (e) { bad++; process.exitCode = 1; if (process.argv[2]) await p.screenshot({ path: join(process.argv[2], 'fail-r' + bad + '.png') }); console.log('FAIL', name, '\n', e.stack.slice(0, 600), a.errors); await p.evaluate(() => window.release?.()); await k.press('Escape'); await k.press('Escape') } }
const go = async t => { if (t === 'البنت') { await p.evaluate(() => { location.hash = '#boardq' }); return wait(300) } await p.click(`.side a:has(span:text-is("${t}"))`); await wait(250) }
// Holds back what the Windows side is asked, to answer late.
const hold = op => p.evaluate(op => { const wv = window.chrome.webview, real = wv.postMessage; const held = []; wv.postMessage = function (m) { m.op === op ? held.push(m) : real.call(wv, m) }; window.release = () => { wv.postMessage = real; held.splice(0).forEach(m => real.call(wv, m)) } }, op)
const release = () => p.evaluate(() => window.release())
const paste = (sel, text) => p.evaluate(async ([sel, text]) => { const dt = new DataTransfer(); if (text != null) dt.setData('text/plain', text); else { const c = new OffscreenCanvas(60, 40); c.getContext('2d').fillRect(0, 0, 60, 40); dt.items.add(new File([await c.convertToBlob()], 'a.png', { type: 'image/png' })) } (sel ? document.querySelector(sel) : document.activeElement).dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })) }, [sel, text])
const card = (id, t) => page(id).body.cards.find(c => c.id === t), mid = async s => { const b = await p.locator(s).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2] }
const undo = async () => { await k.press('Control+z'); await wait(500) }, blank = async () => { const b = await p.locator('.board').boundingBox(); await p.mouse.click(b.x + 30, b.y + 12) }
const dropOn = async (from, to) => { const [x, y] = await mid(from), [X, Y] = await mid(to); await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + 20, y + 10, { steps: 3 }); await p.mouse.move(X, Y, { steps: 8 }); await wait(120); await p.mouse.up(); await wait(500) }

await ok('far notes are copied as text, line by line', async () => {
  await go('الأم'); await k.press('Control+a'); const t = await p.evaluate(() => { const dt = new DataTransfer(); document.body.dispatchEvent(new ClipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true })); return dt.getData('text/plain') }); assert(t.includes('بعيدة ١\nبعيدة ٢'), t); await k.press('Escape'); await blank()
  // The far note makes the board open small; the corner with the other cards is brought to full size.
  const scale = () => p.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.world')).transform).a), c = await p.locator('#c-col').boundingBox(); await p.mouse.move(c.x, c.y); await k.down('Control'); for (let i = 0; i < 60 && await scale() < 0.75; i++) { await p.mouse.wheel(0, -60); await wait(40) } await k.up('Control'); await wait(300); assert(await scale() >= 0.7)
})
await ok('a move into a board is undone, and the count on its card follows', async () => {
  await dropOn('#c-n1', '#c-cq'); await until(() => card('boardq', 'n1')); await p.waitForSelector('#c-cq:has-text("بطاقة واحدة")'); await undo(); assert(card('boardp', 'n1')); assert(!card('boardq', 'n1')); await p.waitForSelector('#c-cq:has-text("لوحة فارغة")')
})
await ok('but not when the moved cards were changed there', async () => {
  await dropOn('#c-n1', '#c-cq'); await until(() => card('boardq', 'n1')); await go('البنت'); await p.dblclick('#c-n1'); await k.press('Control+End'); await k.type(' وعمل جديد'); await k.press('Escape'); await until(() => J(card('boardq', 'n1')).includes('وعمل جديد'))
  await go('الأم'); await k.press('Control+z'); await p.waitForSelector('.toast:has-text("فلا يمكن التراجع")'); await wait(500); assert(J(card('boardq', 'n1')).includes('وعمل جديد')); assert(!card('boardp', 'n1'))
})
await ok('redo lives through leaving and coming back after a height was measured', async () => {
  await go('البنت'); await paste('.board'); await until(() => page('boardq').body.cards.some(c => c.t === 'image')); await wait(300); await blank(); const b = await p.locator('.board').boundingBox(); await p.mouse.dblclick(b.x + 150, b.y + b.height - 90); await k.type('عابرة'); await k.press('Escape'); await until(() => J(page('boardq')).includes('عابرة')); await undo(); assert(!J(page('boardq')).includes('عابرة'))
  await go('الأم'); await go('البنت'); await k.press('Control+y'); await until(() => J(page('boardq')).includes('عابرة'))
})
await ok('a picture that is ready after leaving and coming back is on the board, and undo knows it', async () => {
  const before = page('boardq').body.cards.length; await hold('asset'); await paste('.board'); await wait(400); await go('الأم'); await go('البنت'); await release(); await until(() => page('boardq').body.cards.length === before + 1); const id = page('boardq').body.cards.at(-1).id; await p.waitForSelector('#c-' + id, { timeout: 3000 }); await undo(); assert.equal(page('boardq').body.cards.length, before)
})
await ok('Undo on the toast does not eat a drawing', async () => {
  await go('الأم'); await p.click('#c-k1'); await k.press('Delete'); await p.waitForSelector('.toast button'); await p.click('.tools [data-k=ink]'); const b = await p.locator('.board').boundingBox(); await p.mouse.move(b.x + 200, b.y + 420); await p.mouse.down(); await p.mouse.move(b.x + 330, b.y + 470, { steps: 6 }); await p.mouse.up(); await p.click('.toast button', { force: true }); await wait(600); assert(page('boardp').body.cards.some(c => c.t === 'ink' && c.ink.length)); assert.equal(await p.locator('.pad').count(), 0)
  await undo(); await undo(); assert(card('boardp', 'k1'))
})
await ok('the note in a column stays open while the board is far away', async () => {
  await p.dblclick('#c-k1'); await k.press('Control+End'); const b = await p.locator('.board').boundingBox(); await p.mouse.move(b.x + 300, b.y + 300); for (let i = 0; i < 6; i++) await p.mouse.wheel(0, 600); await wait(700); await k.type('هنا'); await k.press('Backspace'); await k.press('Escape'); await until(() => J(card('boardp', 'k1')).includes('العمودهن'))
})
await ok('a link’s title that comes late is no step, and undo keeps it', async () => {
  await go('البنت'); await blank(); await p.evaluate(() => { const wv = window.chrome.webview, real = wv.postMessage; wv.postMessage = function (m) { if (m.op === 'link') window.answer = () => { wv.postMessage = real; wv.dispatchEvent(new MessageEvent('message', { data: { id: m.id, ok: true, data: { title: 'اسم الموقع', desc: '', image: '' } } })) }; else real.call(wv, m) } })
  await paste('.board', 'https://example.com/a'); await wait(300); const c = page('boardq').body.cards.find(c => c.t === 'link') ?? await until(() => page('boardq').body.cards.find(c => c.t === 'link')); await k.press('Shift+ArrowRight'); await wait(600); await p.evaluate(() => window.answer()); await until(() => card('boardq', c.id).title === 'اسم الموقع'); await undo(); assert.equal(card('boardq', c.id).title, 'اسم الموقع'); assert.equal(card('boardq', c.id).x, c.x)
})
await ok('typing goes on under a picture', async () => {
  await go('نص'); await p.click('.prose .ProseMirror'); await k.press('Control+End'); await paste('.prose .ProseMirror'); await until(() => J(page('texta1')).includes('"image"')); await paste('.prose .ProseMirror'); await until(() => J(page('texta1')).split('"image"').length === 3); await k.type('بعدها'); await until(() => J(page('texta1')).includes('بعدها')); assert.equal(J(page('texta1')).split('"image"').length, 3)
})
await ok('a picture dropped while writing goes on lands where it was dropped, and one that comes after leaving is kept', async () => {
  await hold('asset'); await paste('.prose .ProseMirror'); await wait(300); await go('أخرى'); await release(); await until(() => J(page('texta1')).split('"image"').length === 4); assert(J(page('texta1')).includes('بعدها'))
})
await ok('no list in code, and none left over the next page', async () => {
  await go('قوائم'); await p.click('.prose pre'); await k.press('End'); await k.type(' @Override'); await wait(300); assert.equal(await p.locator('.slash').count(), 0); await k.press('Enter'); await wait(500); assert(!pages().some(q => q.title === 'Override'))
  await go('أخرى'); await p.click('.prose .ProseMirror'); await k.type('/'); await p.waitForSelector('.slash'); await go('نص'); assert.equal(await p.locator('.slash').count(), 0); await go('أخرى'); await p.click('.prose .ProseMirror'); await k.press('Control+a'); await k.press('Backspace'); await k.type('/عنوان كبير'); await p.waitForSelector('.slash'); await k.press('Enter'); await k.type('نعم'); await until(() => J(page('textb1')).includes('"heading"'))
})
await ok('a link in a section’s title keeps the section whole; sections and lists turn into text', async () => {
  await go('قوائم'); await p.click('.prose summary'); await k.press('End'); await k.type(' @نص'); await p.waitForSelector('.slash'); await k.press('Enter'); await until(() => J(page('nested')).includes('"pageLink"')); const d = page('nested').body.content.filter(x => x.type === 'details'); assert.equal(d.length, 1); assert(J(d[0].content[0]).includes('pageLink')); assert(J(d[0].content[1]).includes('داخله'))
  await k.press('Control+Shift+1'); await until(() => page('nested').body.content[0].type === 'heading'); assert(J(page('nested')).includes('داخله')); await p.click('.prose li >> nth=0', { position: { x: 5, y: 8 } }); await k.press('Control+Shift+1'); await until(() => J(page('nested').body.content.find(x => x.type === 'heading' && J(x).includes('أصل')) ?? '').includes('أصل')); assert(J(page('nested')).includes('فرع'))
  await p.click('.prose li p:text-is("أب")'); await k.press('Control+Shift+1'); await until(() => page('nested').body.content.some(x => x.type === 'heading' && J(x).includes('أب'))); assert(J(page('nested')).includes('حفيد'))
})
await ok('a page in the trash: its link says so, Back shows the trash, a restored one is not emptied', async () => {
  await go('أخرى'); await p.click('.prose .ProseMirror'); await k.press('Control+End'); await k.press('Enter'); await k.type('@محذوفة'); await p.waitForSelector('.slash'); await k.press('Enter'); await until(() => J(page('textb1')).includes('gonep1')); await go('محذوفة'); await p.click('.top [aria-label="خيارات الصفحة"]'); await p.click('.menu .danger'); await p.waitForSelector('.toast button')
  await p.click('.side a[href="#trash"]'); await p.waitForSelector('.binrow'); await p.click('.toast button'); await until(() => !page('gonep1').trashed); await wait(300); assert.equal(await p.locator('.binrow').count(), 0)
  await go('محذوفة'); await p.click('.top [aria-label="خيارات الصفحة"]'); await p.click('.menu .danger'); await wait(300); await p.evaluate(() => history.back()); await wait(300); await p.evaluate(() => { location.hash = '#gonep1' }); await p.waitForSelector('.binrow'); assert.equal(await p.locator('text=كشكولك فارغ').count(), 0); await go('أخرى'); await p.click('.prose [data-page="gonep1"]'); await p.waitForSelector('.toast:has-text("في المحذوفات")'); assert(await p.locator('.prose').count())
})
await ok('cells: a blank row stays blank, a picture erases nothing, line breaks survive a look', async () => {
  await go('جدول'); const cell = async (r, c) => { await p.click(`.trow:has-text("${r}") .td >> nth=${c}`); await wait(120) }, val = i => page('tablet').body.rows[i].c
  await cell('متعدد', 1); await k.press('Enter'); await wait(500); assert.equal(val(4).c2, 'سطر\nثان'); await cell('ص1', 1); await k.press('Escape'); await paste('.tgrid', 'أ\r\nب\r\n\r\nد\r\n'); await until(() => val(0).c2 === 'أ'); assert.deepEqual([0, 1, 2, 3].map(i => val(i).c2), ['أ', 'ب', undefined, 'د'])
  await cell('ص1', 1); await k.press('Escape'); await paste('.tgrid', 'أ٢\r\n\r\n'); await until(() => val(0).c2 === 'أ٢'); assert.equal(val(1).c2, 'ب'); await undo()
  await paste('.tgrid'); await wait(500); assert.equal(val(0).c2, 'أ'); await cell('ص1', 2); await k.press('Escape'); await paste('.tgrid', '05/06/2026 10:30'); await until(() => val(0).c3 === '2026-06-05'); assert.equal(parseCsv('a,b\n,\n1,2').length, 3)
})
await ok('import: two columns with one name stay two, and what cannot be read is counted', async () => {
  const f = join(dir, 'in.csv'); writeFileSync(f, 'الاسم,هاتف,هاتف,يوم\nس,11x,22x,كلام\n\nع,33x,44x,2026-01-02\n'); await p.click('[aria-label="خيارات الجدول"]'); const [c] = await Promise.all([p.waitForEvent('filechooser'), p.click('.menu button:has-text("CSV") >> nth=0')]); await c.setFiles(f); await p.waitForSelector('.toast:has-text("لم أستطع قراءتها: 1")')
  await until(() => page('tablet').body.rows.length === 7); const b = page('tablet').body, r = b.rows.find(x => x.c.title === 'س'); assert.equal(b.cols.filter(c => c.name === 'هاتف').length, 2); assert.deepEqual(b.cols.filter(c => c.name === 'هاتف').map(c => r.c[c.id]), ['11x', '22x'])
})
console.log(n, 'passed,', bad, 'failed   page errors:', a.errors)
await a.stop(); cleanup(); process.exit()
