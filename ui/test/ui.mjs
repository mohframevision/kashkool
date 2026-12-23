// Drives the real app end to end. Run: node test/ui.mjs [screenshot folder]
import assert from 'node:assert/strict'
import { start, cleanup, pages, dir } from './app.mjs'
import { parseCsv, toCsv } from '../src/csv.js'
import { writeFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
const out = process.argv[2]
let a = await start(), p = a.page, n = 0
p.setDefaultTimeout(5000)
p.on('requestfailed', r => console.log('request failed', r.url())); p.on('response', r => r.status() >= 400 && console.log(r.status(), r.url()))
const ok = async (name, f) => { try { await f(); n++; console.log('ok  ', name) } catch (e) { process.exitCode = 1; console.log('FAIL', name, '\n    ', String(e.stack).split('\n').slice(0, 6).join('\n     ')); if (out) await p.screenshot({ path: `${out}/fail-${name.replace(/\W+/g, '-')}.png` }).catch(() => {}) } }
const shot = f => out && p.screenshot({ path: `${out}/${f}.png` })
const wait = ms => p.waitForTimeout(ms)
const saved = async f => { for (let i = 0; i < 40; i++) { let r; try { r = f(pages()) } catch {} if (r) return r; await wait(50) } throw new Error('not on disk') }
// Own clipboard object: the real one belongs to whoever is using the computer.
const clip = (type, sel, text) => p.evaluate(([type, sel, text]) => { if (type === 'copy' || text != null) window.dt = new DataTransfer(); if (text != null) dt.setData('text/plain', text); document.querySelector(sel).dispatchEvent(new ClipboardEvent(type, { clipboardData: dt, bubbles: true, cancelable: true })) }, [type, sel, text])
const side = t => p.click(`.side .row:has-text("${t}") a`)
const board = () => pages().find(x => x.title === 'ابدأ هنا').body
const center = async s => { const b = await p.locator(s).first().boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2] }
const drag = async (s, dx, dy) => { const [x, y] = await center(s); await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 }); await p.mouse.move(x + dx, y + dy, { steps: 4 }); await wait(40); await p.mouse.up() }

await wait(400) // the window takes a moment to accept its first click
await ok('csv', () => {
  const r = [['a', 'b,c', 'd"e'], ['1', 'x\ny', '']]
  assert.deepEqual(parseCsv(toCsv(r)), r); assert.deepEqual(parseCsv('\ufeffa;b\r\n1;2\r\n'), [['a', 'b'], ['1', '2']])
})
await ok('arabic list boxes on the right', async () => {
  const c = await p.locator('.card li input').first().boundingBox(), t = await p.locator('.card li p').first().boundingBox(); assert(c.x > t.x)
})
await ok('double-click writes a note and saves', async () => {
  await p.mouse.dblclick(300, 700); await p.keyboard.type('ملاحظة من الاختبار'); await p.keyboard.press('Escape')
  await saved(() => JSON.stringify(board()).includes('ملاحظة من الاختبار'))
})
await ok('drag, undo, redo', async () => {
  const s = '.card:has-text("ملاحظة من الاختبار")', id = (await p.locator(s).getAttribute('id')).slice(2), at = () => board().cards.find(c => c.id === id)
  const x0 = at().x; await drag(s, 120, -20)
  await saved(() => Math.abs(at().x - x0) > 60); const x1 = at().x
  await p.keyboard.press('Control+z'); await saved(() => at().x === x0)
  await p.keyboard.press('Control+y'); await saved(() => at().x === x1)
})
await ok('checkbox in a resting card', async () => { await p.locator('.card li input').first().click(); await saved(() => JSON.stringify(board()).includes('"checked":true')) })
await ok('colour, duplicate, delete', async () => {
  await p.click('.card:has-text("ملاحظة من الاختبار")'); await p.click('.selbar .sw.k4'); await saved(() => board().cards.some(c => c.color === 4))
  const k = board().cards.length; await p.keyboard.press('Control+d'); await saved(() => board().cards.length === k + 1)
  await p.keyboard.press('Delete'); await saved(() => board().cards.length === k)
})
await ok('arrow between cards', async () => {
  const k = board().lines.length; await p.click('.card:has-text("عمل أسرع بلوحة المفاتيح")')
  const [x, y] = await center('.card.sel > .cn'), [tx, ty] = await center('.card:has-text("مهامي")')
  await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(tx, ty, { steps: 8 }); await wait(40); await p.mouse.up(); await saved(() => board().lines.length === k + 1)
})
await ok('column takes and releases cards', async () => {
  await p.keyboard.press('Escape'); await p.click('.tools button:has-text("عمود")'); await p.keyboard.type('عمودي'); await p.keyboard.press('Enter')
  const col = await saved(() => board().cards.find(c => c.t === 'col' && c.title === 'عمودي'))
  const [cx, cy] = await center('.card.col'), [x, y] = await center('.card:has-text("ملاحظة من الاختبار")')
  await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(cx, cy, { steps: 8 }); await wait(50); await p.mouse.up()
  await saved(() => board().cards.some(c => c.col === col.id)); await shot('t-column')
  await drag('.card.col .card', -300, 100); await saved(() => !board().cards.some(c => c.col))
})
await ok('paste image makes a light copy', async () => {
  await p.evaluate(async () => { const c = new OffscreenCanvas(3000, 2000), g = c.getContext('2d'); g.fillStyle = '#3a7'; g.fillRect(0, 0, 3000, 2000); const f = new File([await c.convertToBlob()], 'x.png', { type: 'image/png' }), d = new DataTransfer(); d.items.add(f); document.querySelector('.board').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true })) })
  const c = await saved(() => board().cards.find(c => c.t === 'image')); assert(c.thumb.endsWith('.webp')); assert.equal(readdirSync(join(dir, 'assets')).length, 2)
  await p.waitForFunction(() => { const i = document.querySelector('.card.image img'); return i?.complete && i.naturalWidth === 1000 })
})
await ok('copy and paste cards', async () => { const k = board().cards.length; await p.click('.card:has-text("هذه لوحة")'); await p.mouse.move(500, 650); await clip('copy', '.board'); await clip('paste', '.board'); await saved(() => board().cards.length === k + 1); await p.keyboard.press('Control+z') })
await ok('zoom with ctrl and wheel keeps the point', async () => {
  await p.mouse.move(400, 400); await p.keyboard.down('Control'); await p.mouse.wheel(0, 300); await p.keyboard.up('Control'); await wait(500)
  assert(parseInt(await p.textContent('.zoom')) < 70); await p.keyboard.press('Shift+Digit1'); await wait(250); await shot('t-board')
})
await ok('note becomes a page', async () => { await p.click('.card:has-text("ملاحظة من الاختبار")', { button: 'right' }); await p.click('.menu button:has-text("حوّلها")'); await saved(l => l.some(x => x.type === 'doc' && x.title === 'ملاحظة من الاختبار')) })
await ok('writing: markdown, lists, callout, toggle, table', async () => {
  await side('أفكار'); await p.click('.prose .ProseMirror'); const k = p.keyboard
  await k.type('# عنوان'); await k.press('Enter'); await k.type('نص **عريض** عادي'); await k.press('Enter')
  await k.type('[ ] مهمة'); await k.press('Enter'); await k.type('ثانية'); await k.press('Enter'); await k.press('Enter')
  await k.type('- نقطة'); await k.press('Enter'); await k.press('Enter'); await k.type('- english'); await k.press('Enter'); await k.press('Enter')
  await k.type('/تنبيه'); await wait(80); await k.press('Enter'); await k.type('انتبه'); await k.press('Enter'); await k.press('Enter')
  await k.type('/طي'); await wait(80); await k.press('Enter'); await k.type('قسم مطوي')
  await p.locator('.sheet').click({ position: { x: 400, y: 800 } }); await k.press('Enter')
  const t = await saved(l => { const s = JSON.stringify(l.find(x => x.title === 'أفكار').body); return s.includes('قسم مطوي') && s }); for (const w of ['"bold"', 'taskItem', 'bulletList', 'callout', 'details']) assert(t.includes(w), w)
})
await ok('plus button opens the list, table inserted', async () => {
  await p.hover('.prose p:has-text("عريض")'); await p.click('.handles button >> nth=0'); await p.waitForSelector('.slash'); await p.keyboard.type('بسيط'); await wait(80); await p.keyboard.press('Enter'); await p.waitForSelector('.prose table')
})
await ok('drag a block by its grip', async () => {
  await p.hover('.prose h1'); await p.dragAndDrop('.grip', '.prose .callout', { targetPosition: { x: 300, y: 50 } })
  await saved(l => l.find(x => x.title === 'أفكار').body.content[0].type !== 'heading')
})
await ok('move and delete by block menu', async () => { await p.hover('.prose p:has-text("عريض")'); await p.click('.grip'); await wait(150); await shot('t-doc'); await p.click('.menu button:has-text("احذف")'); await saved(l => !JSON.stringify(l.find(x => x.title === 'أفكار').body).includes('"bold"')) })
await ok('@ links a page, backlink appears', async () => {
  await p.locator('.sheet').click({ position: { x: 400, y: 805 } }); await p.keyboard.type('انظر @مهام'); await wait(100); await p.keyboard.press('Enter'); await p.waitForSelector('.prose .plink'); await p.click('.prose .plink'); await p.waitForSelector('.tpage')
})
await ok('table: rows, option, number sum, sort', async () => {
  for (const v of ['باء', 'ألف', 'جيم']) { await p.click('.addrow'); await p.waitForSelector('.td.ed input'); await p.keyboard.type(v); await p.keyboard.press('Escape'); await p.locator('.tspace [data-row]').last().locator('.td').first().click(); await p.keyboard.type(v); await p.keyboard.press('Tab'); await wait(50); await p.keyboard.press('Escape') }
  await p.locator('.td.select').first().click(); await p.waitForSelector('.optpop'); await p.click('.opt button:has-text("تم")')
  await p.locator('.td.select').nth(1).click(); await p.keyboard.type('مؤجل'); await p.keyboard.press('Enter')
  await p.click('.thead .ib'); await p.click('.menu button:has-text("رقم")'); await p.keyboard.type('السعر'); await p.keyboard.press('Enter')
  await p.locator('.td.number').first().click(); await p.keyboard.type('٢٫٥'); await p.keyboard.press('Enter'); await p.waitForSelector('.td.number.ed input'); await p.keyboard.type('4'); await p.keyboard.press('Enter'); await wait(60); await p.keyboard.press('Escape')
  assert((await p.textContent('.tfoot')).includes('6.5'))
  await p.click('.th >> nth=0'); await p.click('.menu button:has-text("تصاعدياً")'); assert.equal((await p.textContent('.tspace [data-row] >> nth=0')).slice(0, 3), 'ألف'); await shot('t-table')
})
await ok('kanban drag changes the status', async () => {
  await p.click('.tabs button:has-text("بطاقات")'); await p.keyboard.press('Control+\\'); await p.dragAndDrop('.kc:has-text("جيم")', '.lane:has-text("جارٍ") .laneb'); await p.waitForSelector('.lane:has-text("جارٍ") .kc:has-text("جيم")'); await shot('t-kanban'); await p.keyboard.press('Control+\\')
})
await ok('calendar adds on a day, row opens with a page', async () => {
  await p.click('.tabs button:has-text("تقويم")'); await p.hover('.day.today'); await p.click('.day.today header .ib'); await p.waitForSelector('.peek'); await p.keyboard.type('موعد'); await p.keyboard.press('Enter'); await p.keyboard.type('تفاصيل الموعد'); await wait(250); await shot('t-peek')
  await saved(l => JSON.stringify(l).includes('تفاصيل الموعد')); await p.click('.peek header .ib >> nth=0'); await p.waitForSelector('.day.today .ev:has-text("موعد")'); await shot('t-cal')
})
await ok('search ignores hamza and harakat', async () => { await p.keyboard.press('Control+k'); await p.keyboard.type('تفاصيل الموعد'); await wait(60); assert((await p.textContent('.found button >> nth=0')).includes('مهامي')); await p.keyboard.press('Control+a'); await p.keyboard.type('افكار'); await wait(60); await shot('t-search'); await p.keyboard.press('Enter'); await p.waitForSelector('.sheet') })
await ok('trash and restore', async () => {
  await p.hover('.side .row:has-text("أفكار")'); await p.click('.side .row:has-text("أفكار") .act >> nth=0'); await p.click('.menu .danger'); await p.waitForFunction(() => !document.querySelector('.side .list').innerText.includes('أفكار'))
  await p.click('.side a[href="#trash"]'); await p.click('.binrow button:has-text("أرجعها")'); await p.waitForSelector('.side .row.cur:has-text("أفكار")')
})
await ok('move a page in the tree', async () => { await p.keyboard.press('Control+n'); await p.keyboard.type('متنقلة'); await saved(l => l.find(x => x.title === 'متنقلة')); await p.dragAndDrop('.side .row:has-text("متنقلة")', '.side .row:has-text("أفكار")'); await saved(l => l.find(x => x.title === 'متنقلة').parent === l.find(x => x.title === 'أفكار').id) })
await ok('back button and back key', async () => { await side('مهامي'); await side('أفكار'); await p.click('.top .ib >> nth=1'); await p.waitForSelector('.tpage') })
await ok('typing right after Ctrl+N loses nothing', async () => { await p.keyboard.press('Control+n'); await p.keyboard.type('فورية'); await saved(l => l.some(x => x.title === 'فورية')) })
// ---- behaviours taken from the Milanote, Notion and tldraw references ----
const lab = () => pages().find(x => x.title === 'مختبر')?.body
const note = async (x, y, t) => { await p.mouse.dblclick(x, y); await p.keyboard.type(t); await p.keyboard.press('Escape'); return saved(() => lab().cards.find(c => JSON.stringify(c).includes(t))) }
const byText = t => lab().cards.find(c => JSON.stringify(c).includes(t))
await ok('snaps to a neighbour, Ctrl moves freely', async () => {
  await p.keyboard.press('Control+Shift+n'); await p.fill('.crumbs input', 'مختبر'); await p.keyboard.press('Enter'); await saved(lab)
  const a = await note(200, 120, 'واحدة'), b = await note(520, 300, 'ثانية')
  const s = '.card:has-text("ثانية")', want = a.x - b.x
  const [x, y] = await center(s); await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + want + 5, y, { steps: 6 }); await wait(40)
  assert((await p.getAttribute('.guide', 'd')).includes('V')); if (out) await shot('t-guide'); await p.mouse.up(); await saved(() => byText('ثانية').x === a.x); assert.equal(await p.getAttribute('.guide', 'd'), '')
  await p.keyboard.press('Control+z'); await saved(() => byText('ثانية').x === b.x)
  await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + 10, y); await p.keyboard.down('Control'); await p.mouse.move(x + want + 5, y, { steps: 6 }); await wait(40); assert.equal(await p.getAttribute('.guide', 'd') || '', ''); await p.mouse.up(); await p.keyboard.up('Control')
  await saved(() => byText('ثانية').x !== b.x); assert.notEqual(byText('ثانية').x, a.x); await p.keyboard.press('Control+z')
})
await ok('Escape puts a dragged card back', async () => {
  await wait(500)
  const x0 = byText('ثانية').x, [x, y] = await center('.card:has-text("ثانية")'); await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + 150, y + 90, { steps: 5 }); await p.keyboard.press('Escape'); await p.mouse.up(); await wait(500)
  assert.equal(byText('ثانية').x, x0); assert.equal(await p.locator('.card.lift').count(), 0); const [nx] = await center('.card:has-text("ثانية")'); assert(Math.abs(nx - x) < 2)
})
await ok('Alt and drag leaves a copy, one undo removes it', async () => {
  const k = lab().cards.length; await p.keyboard.down('Alt'); await drag('.card:has-text("ثانية")', 0, 200); await p.keyboard.up('Alt'); await saved(() => lab().cards.length === k + 1); await p.keyboard.press('Control+z'); await saved(() => lab().cards.length === k)
})
await ok('Ctrl+Enter goes on to the next note', async () => {
  await p.click('.card:has-text("واحدة")'); await p.keyboard.press('Enter'); await p.keyboard.press('Control+Enter'); await p.keyboard.type('تالية'); await p.keyboard.press('Escape')
  const c = await saved(() => byText('تالية')); assert(c.y > byText('واحدة').y); assert.equal(c.x, byText('واحدة').x)
})
await ok('nudge then undo at once', async () => { await p.click('.card:has-text("ثانية")'); const x0 = byText('ثانية').x, k = lab().cards.length; await p.keyboard.press('ArrowRight'); await p.keyboard.press('Control+z'); await wait(500); assert.equal(byText('ثانية').x, x0); assert.equal(lab().cards.length, k) })
await ok('connect two, label the arrow, colour it', async () => {
  await p.click('.card:has-text("واحدة")'); await p.click('.card:has-text("ثانية")', { modifiers: ['Shift'] }); await p.click('.selbar [aria-label="صِلها بأسهم"]'); await saved(() => lab().lines.length === 1)
  await p.keyboard.press('Escape'); const [x, y] = await p.evaluate(() => { const h = document.querySelector('.lines .hit'), q = h.getPointAtLength(h.getTotalLength() / 2), m = h.getScreenCTM(); return [q.x * m.a + m.e, q.y * m.d + m.f] })
  await p.mouse.dblclick(x, y); await p.keyboard.type('يؤدي إلى'); await p.keyboard.press('Enter'); await saved(() => lab().lines[0].text === 'يؤدي إلى')
  await p.mouse.click(x, y); await p.click('.selbar .sw.k2'); await saved(() => lab().lines[0].color === 2); await shot('t-arrow')
})
await ok('group into a column, fold it, lock it', async () => {
  await p.keyboard.press('Escape'); await p.keyboard.press('Control+a'); await p.click('.selbar [aria-label="اجمعها في عمود"]'); await p.keyboard.type('مجموعة'); await p.keyboard.press('Enter')
  await saved(() => lab().cards.filter(c => c.col).length === 3); await p.click('.fold'); await saved(() => lab().cards.some(c => c.shut)); assert.equal(await p.locator('.colb').isVisible(), false); await shot('t-fold')
  await p.click('.fold'); await saved(() => !lab().cards.some(c => c.shut)); await p.click('.colh', { button: 'right' }); await p.click('.menu button:has-text("اقفل")'); await saved(() => lab().cards.some(c => c.lock))
  const x0 = lab().cards.find(c => c.t === 'col').x; await drag('.colt', 100, 60); await p.keyboard.press('Delete'); await wait(500); const c = lab().cards.find(c => c.t === 'col'); assert.equal(c?.x, x0)
  await p.click('.colh', { button: 'right' }); await p.click('.menu button:has-text("افتح القفل")')
})
await ok('select all with far cards drops into a column', async () => {
  await p.keyboard.press('Control+Shift+n'); await p.fill('.crumbs input', 'بعيد'); await p.keyboard.press('Enter'); const far = () => pages().find(x => x.title === 'بعيد').body
  await p.mouse.dblclick(200, 700); await p.keyboard.type('بعيدة'); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.mouse.move(500, 400); for (let i = 0; i < 8; i++) await p.mouse.wheel(0, 900); await wait(700); assert.equal(await p.locator('.card').count(), 0)
  await p.mouse.dblclick(200, 700); await p.keyboard.type('قريبة'); await p.keyboard.press('Escape'); await p.click('.tools button:has-text("عمود")'); await p.keyboard.type('هدف'); await p.keyboard.press('Enter'); await wait(50)
  await p.keyboard.press('Control+a'); await p.click('.colt', { modifiers: ['Shift'] }); const [x, y] = await center('.card.note'), [tx, ty] = await center('.card.col'); await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(tx, ty, { steps: 8 }); await wait(50); await p.mouse.up()
  await saved(() => far().cards.filter(c => c.col).length === 2); assert.equal(a.errors.length, 0, a.errors.join()); await side('مختبر')
})
// ---- the Milanote toolbar ----
const kit = () => pages().find(x => x.title === 'أدوات')?.body, kt = t => kit().cards.filter(c => c.t === t)
const tool = k => p.click(`.tools [data-k=${k}]`), file = f => join(import.meta.dirname, 'fixtures', f)
// The click is caught so no file window can ever open on the desktop; the file goes in by its path, as the app needs real files.
const choose = async (act, ...f) => {
  await p.evaluate(() => { HTMLInputElement.prototype.click = function () { window.chooser = this } }); await act(); await p.waitForFunction(() => window.chooser)
  const c = await p.context().newCDPSession(p), { result } = await c.send('Runtime.evaluate', { expression: 'window.chooser' })
  await c.send('DOM.setFileInputFiles', { files: f.map(file), objectId: result.objectId }); await p.evaluate(() => { window.chooser = null }); await c.detach()
}
const stroke = async (...pts) => { await p.mouse.move(...pts[0]); await p.mouse.down(); for (const q of pts.slice(1)) await p.mouse.move(...q, { steps: 6 }); await p.mouse.up() }
await ok('every tool is in sight, also in a low window', async () => {
  await p.keyboard.press('Control+Shift+n'); await p.fill('.crumbs input', 'أدوات'); await p.keyboard.press('Enter'); await saved(kit)
  const inside = () => p.evaluate(() => { const b = document.querySelector('.board').getBoundingClientRect(), all = [...document.querySelectorAll('.tools button')].map(e => e.getBoundingClientRect()); return all.length === 18 && all.every(r => r.top >= b.top && r.bottom <= b.bottom) })
  assert(await inside()); await p.setViewportSize({ width: 1000, height: 520 }); await wait(80); const low = await inside(); await p.setViewportSize({ width: 1360, height: 860 }); await wait(120); assert(low)
})
await ok('heading: write, size', async () => {
  await tool('head'); await p.keyboard.type('مشروعي'); await p.keyboard.press('Enter'); await saved(() => kt('head')[0].title === 'مشروعي'); await p.click('.selbar [aria-label="الحجم"]'); await saved(() => kt('head')[0].size === 3)
  await drag('.card.head', -250, -270); await wait(100); await p.keyboard.press('Escape'); await tool('head'); await p.keyboard.press('Enter'); await saved(() => kt('head').length === 2); await p.keyboard.press('Delete'); await saved(() => kt('head').length === 1)
})
await ok('line: free ends, moves by its body, holds on to a card, undo', async () => {
  await tool('line'); await stroke([150, 250], [350, 300]); await saved(() => kit().lines.length === 1 && kt('dot').length === 2); const x0 = kt('dot')[0].x
  await stroke([250, 275], [270, 315]); await saved(() => kt('dot')[0].x - x0 > 10); assert.equal(await p.locator('.selbar').isVisible(), true)
  await p.click('.selbar [aria-label="بلا رأس سهم"]'); await saved(() => kit().lines[0].plain); await shot('t-line')
  const n = await (async () => { await p.mouse.dblclick(500, 400); await p.keyboard.type('هدف السهم'); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); return saved(() => kt('note').find(c => JSON.stringify(c).includes('هدف السهم'))) })()
  const e = await p.locator('.card.dot').last().boundingBox(); await stroke([e.x + 6, e.y + 6], [520, 420], [530, 415]); await saved(() => kt('dot').length === 1 && (kit().lines[0].b === n.id || kit().lines[0].a === n.id))
  await p.keyboard.press('Control+z'); await saved(() => kt('dot').length === 2); await p.keyboard.press('Control+y'); await saved(() => kt('dot').length === 1)
  const [mx, my] = await p.evaluate(() => { const r = document.querySelector('.lines .ln').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] }); await p.mouse.click(mx, my); await p.keyboard.press('Delete'); await wait(450); assert.equal(kit().lines.length + kt('dot').length, 0, 'line and its loose end go together')
})
await ok('comment and table', async () => {
  await tool('talk'); await p.keyboard.type('رأيي هنا'); await p.keyboard.press('Escape'); await saved(() => kt('note').find(c => c.talk)); assert(await p.locator('.talk .when').isVisible()); await drag('.talk', 200, -250); await p.keyboard.press('Escape'); await p.keyboard.press('Escape')
  await tool('table'); await p.keyboard.type('البند'); await p.keyboard.press('Tab'); await p.keyboard.type('السعر'); await p.waitForSelector('.bubble [aria-label="عمود بعده"]:visible'); await wait(150); await shot('t-mini-table'); await p.click('.bubble [aria-label="عمود بعده"]:visible'); await p.click('.bubble [aria-label="صف تحته"]:visible'); await p.keyboard.press('Escape')
  const c = await saved(() => kt('note').find(c => JSON.stringify(c).includes('السعر'))), t = c.doc.content.find(x => x.type === 'table'); assert.equal(t.content.length, 4); assert.equal(t.content[0].content.length, 4)
  await p.keyboard.press('Delete'); await wait(400)
})
await ok('colour card', async () => {
  await p.evaluate(() => { HTMLInputElement.prototype.showPicker = function () { window.picked = this } }); await tool('color'); await saved(() => kt('color').length === 1)
  await p.evaluate(() => { picked.value = '#ff8800'; picked.dispatchEvent(new Event('input')); picked.dispatchEvent(new Event('change')) }); await saved(() => kt('color')[0].hex === '#ff8800'); await p.keyboard.press('Control+z'); await saved(() => kt('color')[0].hex !== '#ff8800'); await p.keyboard.press('Control+y'); await saved(() => kt('color')[0].hex === '#ff8800'); await drag('.card.color', -380, 120)
})
await ok('empty cards stay; the Delete key works on every card, also while writing', async () => {
  const k = p.keyboard, n0 = kit().cards.length, count = n => saved(() => kit().cards.length === n)
  for (const t of ['note', 'todo', 'talk', 'table', 'head', 'col']) { await k.press('Escape'); await k.press('Escape'); await tool(t); await wait(60); await p.mouse.click(60, 700); await count(n0 + 1); await wait(350); assert.equal(await p.locator('.card.editing').count(), 0); const was = t; const el = p.locator('.card').last(), b = await el.boundingBox(); assert(b.height > 20, t); await k.press('Control+z'); await count(n0); await k.press('Control+y'); await count(n0 + 1); await p.mouse.click(b.x + b.width / 2, b.y + 14); await wait(40); await k.press('Delete'); await count(n0).catch(async () => { throw new Error(was + ' ' + await p.evaluate(() => document.activeElement.className + ' / ' + [...document.querySelectorAll('.card.sel')].map(x => x.className))) }) }
  for (const t of ['note', 'todo', 'talk', 'table', 'head', 'col', 'sketch']) { await tool(t); await wait(60); await k.press('Delete'); await count(n0) }
  await tool('note'); await k.type('ابج'); await k.press('ArrowUp'); await k.press('Home'); for (let i = 0; i < 5; i++) await k.press('Delete'); await k.type('باق'); await k.press('Escape'); await saved(() => kt('note').some(c => JSON.stringify(c.doc).includes('باق'))) // letter by letter never takes the card
  const cdp = await p.context().newCDPSession(p); await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Delete', code: 'NumpadDecimal', windowsVirtualKeyCode: 46 }); await cdp.detach(); await count(n0)
  await tool('note'); await k.type('نص كامل'); await k.press('Delete'); await count(n0); await p.click('.toast button'); await saved(() => JSON.stringify(kit()).includes('نص كامل')); await p.click('.card:has-text("نص كامل")'); await k.press('Backspace'); await count(n0)
})
await ok('sound, film and any file', async () => {
  await p.keyboard.press('Escape'); await choose(() => tool('audio'), 'a.wav'); await saved(() => kt('audio')[0]?.name === 'a.wav'); await p.waitForFunction(() => document.querySelector('.card audio').duration > 0); await drag('.card.audio .fn', 250, 180); await p.keyboard.press('Escape')
  await choose(async () => { await tool('video'); await p.click('.menu button:has-text("من جهازي")') }, 'v.mp4'); await saved(() => Math.abs((kt('video')[0]?.r ?? 0) - 1.5) < .01); await wait(250); await shot('t-media')
  await p.click('.card .play'); await p.waitForFunction(() => { const v = document.querySelector('.card video'); return v.controls && v.currentTime > .2 }); await p.evaluate(() => { document.querySelector('.card video').currentTime = 1.5 }); await p.waitForFunction(() => { const v = document.querySelector('.card video'); return !v.seeking && v.currentTime >= 1.4 }); await p.evaluate(() => document.querySelector('.card video').pause())
  await drag('.card.video .fn', -330, 200); await p.keyboard.press('Escape'); await choose(() => tool('file'), 'f.txt', 'p.png'); await saved(() => kt('file')[0]?.name === 'f.txt' && kt('image').length === 1); assert(await p.locator('.card.file .ext').innerText() === 'TXT')
  for (const c of [kt('audio')[0], kt('video')[0], kt('file')[0]]) assert(readdirSync(join(dir, 'assets')).includes(c.src.split('/').pop()))
  await p.keyboard.press('Control+a'); await p.keyboard.press('Delete'); await wait(400); assert.equal(kit().cards.length, 0)
})
await ok('sketch: draw, undo, erase, reopen', async () => {
  await tool('sketch'); const b = await p.locator('.sketch .inked').boundingBox(), at = (x, y) => [b.x + x, b.y + y]
  await stroke(at(40, 40), at(120, 160), at(220, 60)); await p.click('.penbar .p1'); await stroke(at(60, 220), at(300, 220)); await stroke(at(300, 60), at(340, 200)); await saved(() => kt('sketch')[0].ink.length === 3); await shot('t-sketch')
  await p.keyboard.press('Control+z'); await saved(() => kt('sketch')[0].ink.length === 2); await p.click('.penbar [aria-label="ممحاة"]'); await stroke(at(180, 210), at(180, 232)); await saved(() => kt('sketch')[0].ink.length === 1); await p.keyboard.press('Escape'); await wait(450); assert.equal(kt('sketch')[0].ink[0].p, 0)
  await p.mouse.dblclick(...at(350, 250)); await p.waitForSelector('.penbar'); await p.click('.penbar .p2'); await stroke(at(40, 250), at(90, 270)); await p.click('.penbar .pri'); await saved(() => kt('sketch')[0].ink.length === 2); await p.keyboard.press('Control+z'); await saved(() => kt('sketch')[0].ink.length === 1); await p.keyboard.press('Control+a'); await p.keyboard.press('Delete')
})
await ok('draw on the board: strokes stay put, move together, do not block what is under', async () => {
  await p.mouse.dblclick(300, 400); await p.keyboard.type('تحت الرسم'); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await tool('ink'); await p.click('.penbar .p1'); const len = () => p.evaluate(() => { const r = document.querySelector('.inked path:not(.hit)').getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round) })
  await stroke([250, 300], [600, 320], [620, 600]); const a0 = await len(); await stroke([250, 300], [240, 600], [610, 600]); await p.keyboard.press('Enter'); await saved(() => kt('ink').length === 1 && kt('ink')[0].ink.length === 2 && kt('ink')[0].w > 300); const a1 = await len(); a0.forEach((v, i) => assert(Math.abs(v - a1[i]) < 2, `${a0} ${a1}`)); await shot('t-ink')
  await p.keyboard.press('Escape'); await p.click('.card:has-text("تحت الرسم")'); assert(await p.locator('.card.note.sel').count() === 1); const x0 = kt('ink')[0].x; await stroke([450, 311], [500, 340]); await saved(() => kt('ink')[0].x - x0 > 30); await p.keyboard.press('Control+a'); await p.keyboard.press('Delete')
})
await ok('groups: a tool or a board dropped in a column, its count, icon and colour', async () => {
  await tool('col'); await p.keyboard.type('أعمالي'); await p.keyboard.press('Enter'); const into = async k => { const [x, y] = await center(`.tools [data-k=${k}]`), [cx, cy] = await center('.card.col'); await stroke([x, y], [cx, cy]); await wait(60) }
  await into('board'); await saved(() => kt('page')[0]?.col); await into('note'); await p.keyboard.type('داخل المجموعة'); await p.keyboard.press('Escape'); await saved(() => kt('note')[0]?.col); await into('board'); await saved(() => kt('page').length === 2)
  assert.equal(await p.locator('.colh small').innerText(), 'لوحتان، بطاقة واحدة')
  await p.keyboard.press('Escape'); await p.locator('.card.page').first().click(); await p.click('.selbar [aria-label="الأيقونة واللون"]'); await p.click('.tint.k3'); await p.click('.glyphs [aria-label="صاروخ"]'); await saved(l => l.some(x => x.icon === 'rocket' && x.tint === 3)); await p.click('.side .row.cur .tw'); await wait(60); const art = await p.locator('.card.page .pgi.tinted.k3 svg').innerHTML(), list = await p.locator('.side .row a svg').evaluateAll(e => e.map(x => x.innerHTML)); assert.equal(list.filter(x => x === art).length, 1); await wait(200); await shot('t-groups')
})
await ok('a card dropped on a board goes into it, undo takes it back out', async () => {
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); const target = kt('page')[0], inner = () => pages().find(x => x.id === target.page).body, note = kt('note')[0]
  await p.mouse.dblclick(150, 500); await p.keyboard.type('مسافرة'); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); const gone = await saved(() => kt('note').find(c => JSON.stringify(c).includes('مسافرة')))
  const to = await center('.card.page'), from = await center('.card:has-text("مسافرة")'); await p.mouse.move(...from); await p.mouse.down(); await p.mouse.move(...to, { steps: 8 }); await wait(60); assert(await p.locator('.card.page.hot').count() === 1); await shot('t-into'); await p.mouse.up()
  await saved(() => inner().cards.some(c => c.id === gone.id) && !kit().cards.some(c => c.id === gone.id)); await p.keyboard.press('Control+z'); await saved(() => !inner().cards.length && kit().cards.some(c => c.id === gone.id)); await p.keyboard.press('Control+y'); await saved(() => inner().cards.length === 1 && !kit().cards.some(c => c.id === gone.id))
  // a board with its page
  const b = kt('page')[1]; const at = await center('.card.page >> nth=1'); await stroke(at, await center('.card.page >> nth=0')); await saved(l => l.find(x => x.id === b.page).parent === target.page && inner().cards.length === 2); await p.keyboard.press('Control+z'); await saved(l => l.find(x => x.id === b.page).parent !== target.page && inner().cards.length === 1); assert(note)
})
await ok('template: the whole board with the boards inside it', async () => {
  const n = pages().length; await p.click('.top [aria-label="خيارات الصفحة"]'); await p.click('.menu button:has-text("احفظها قالباً")'); await saved(l => l.find(x => x.title === 'أدوات').template)
  await p.click('.acts button:has-text("جديد")'); await shot('t-templates'); await p.click('.menu button:has-text("من قالب")'); await saved(l => l.length === n + 3); const [orig, copy] = pages().filter(x => x.title === 'أدوات').sort((a, b) => a.created - b.created)
  assert(!copy.template); const own = id => pages().filter(x => x.parent === id).map(x => x.id).sort(); assert.equal(own(copy.id).length, 2); assert.deepEqual(copy.body.cards.filter(c => c.t === 'page').map(c => c.page).sort(), own(copy.id)); assert(pages().some(x => x.parent === copy.id && x.icon === 'rocket')); assert.equal(own(orig.id).some(i => own(copy.id).includes(i)), false)
})
await side('مختبر')
await ok('Z glides to the whole board', async () => { await p.keyboard.press('Escape'); await p.keyboard.press('z'); await wait(600); const b = await p.locator('.card').evaluateAll(e => e.map(x => x.getBoundingClientRect()).every(r => r.top >= 40 && r.bottom <= innerHeight)); assert(b); await shot('t-fit') })
await ok('notion keys: turn into, move, duplicate, tick, select', async () => {
  await p.keyboard.press('Control+n'); const k = p.keyboard; await k.type('مفاتيح'); await k.press('Enter'); const doc = () => pages().find(x => x.title === 'مفاتيح')?.body.content ?? [], t = i => doc()[i]?.type
  await k.type('أول'); await k.press('Enter'); await k.type('ثان'); await k.press('Control+Shift+1'); await saved(() => t(1) === 'heading')
  await k.press('Control+Shift+ArrowUp'); await saved(() => t(0) === 'heading'); await k.type('+'); await saved(() => JSON.stringify(doc()[0]).includes('ثان+'))
  await k.press('Control+d'); await saved(() => t(0) === 'heading' && t(1) === 'heading'); await k.press('Control+Shift+4'); await saved(() => t(0) === 'taskList'); await k.press('Control+Enter'); await saved(() => JSON.stringify(doc()[0]).includes('"checked":true'))
  const n = doc().length; await k.press('Control+Shift+0'); await saved(() => t(0) === 'paragraph'); await k.press('Escape'); await k.press('Delete'); await saved(() => doc().length === n - 1)
})
await ok('notion typing: toggle, quote, [[ link, Esc closes the list', async () => {
  const k = p.keyboard, txt = () => JSON.stringify(pages().find(x => x.title === 'مفاتيح').body); await p.locator('.sheet').click({ position: { x: 400, y: 805 } }); await k.press('Enter'); await k.type('" حكمة'); await saved(() => txt().includes('blockquote')); await k.press('Enter'); await k.press('Enter')
  await k.type('[[افكار'); await wait(100); await k.press('Enter'); await saved(() => txt().includes('pageLink')); await k.press('Enter'); await k.type('/'); await p.waitForSelector('.slash'); await k.press('Escape'); await wait(60); assert.equal(await p.locator('.slash:visible').count(), 0); await k.press('Backspace')
  await k.type('> قسم'); await saved(() => txt().includes('details')); await k.press('Control+/'); await p.click('.menu button:has-text("حوّله")'); await p.waitForSelector('.menu button:has-text("عنوان كبير")'); await wait(150); await shot('t-turn'); await k.press('Escape')
})
await ok('link from the keyboard', async () => { const k = p.keyboard; await p.click('.prose blockquote p'); await k.press('End'); await k.press('Shift+Home'); await k.press('Control+k'); await p.waitForSelector('.ask input'); await k.type('example.com'); await k.press('Enter'); await saved(l => JSON.stringify(l.find(x => x.title === 'مفاتيح').body).includes('https://example.com')) })
await ok('table by keyboard', async () => {
  await side('مهامي'); await p.click('.tabs button:has-text("جدول")'); await p.locator('.tspace [data-row]').first().locator('.td').first().click(); await p.keyboard.press('Escape')
  const at = () => p.evaluate(() => { const e = document.querySelector('.td.at'); return [[...document.querySelectorAll('.tspace [data-row]')].indexOf(e.parentElement), [...e.parentElement.children].indexOf(e)] })
  assert.deepEqual(await at(), [0, 0]); await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowLeft'); assert.deepEqual(await at(), [1, 1]); await p.keyboard.press('ArrowRight'); await p.keyboard.type('typed'); await p.keyboard.press('Enter'); await p.keyboard.press('Escape')
  await saved(l => JSON.stringify(l.find(x => x.title === 'مهامي').body.rows).includes('"typed"')); await shot('t-cells')
})
await ok('theme key, back key, print is always light', async () => {
  const th = () => p.evaluate(() => document.documentElement.dataset.theme), t0 = await th(); await p.keyboard.press('Control+Shift+l'); assert.notEqual(await th(), t0); const dark = t0 === 'dark'; if (dark) await p.keyboard.press('Control+Shift+l')
  await p.emulateMedia({ media: 'print' }); assert.equal((await p.evaluate(() => getComputedStyle(document.body).getPropertyValue('--ink'))).trim(), '#1c2733'); await p.emulateMedia({ media: null }); if (!dark) await p.keyboard.press('Control+Shift+l')
  await side('مفاتيح'); await p.keyboard.press('Control+BracketLeft'); await p.waitForSelector('.tpage')
})
await ok('shortcuts list', async () => { await p.click('.side .foot button'); await p.click('.menu button:has-text("الاختصارات")'); await p.waitForSelector('.keys'); await wait(200); await shot('t-keys'); await p.keyboard.press('Escape') })
await ok('dark look', async () => { await p.click('.side .foot button'); await p.click('.menu button:has-text("داكن")'); await side('ابدأ هنا'); await wait(300); await shot('t-dark') })
await ok('quick typing then a hard kill keeps the text', async () => { await side('متنقلة'); await p.click('.prose .ProseMirror'); await p.keyboard.type('آخر جملة'); await wait(600); console.log('     page errors:', a.errors); assert.equal(a.errors.length, 0); await a.stop(); assert(JSON.stringify(pages()).includes('آخر جملة')) })
await ok('damaged file is reported, the rest opens', async () => {
  writeFileSync(join(dir, 'pages', 'broken00.json'), '{"id":"broken'); a = await start((+process.env.PORT || 9377) + 1); p = a.page; p.setDefaultTimeout(5000)
  assert((await p.textContent('.toast')).includes('broken00.json')); assert((await p.textContent('.side')).includes('أفكار'))
})
await ok('english interface', async () => { await p.click('.side .foot button'); await p.click('.menu button:has-text("English")'); await p.waitForFunction(() => document.documentElement.dir === 'ltr' && document.querySelector('.side .list .row')); await wait(400); await shot('t-en') })
console.log(n, 'passed'); await a.stop(); cleanup(); process.exit()
