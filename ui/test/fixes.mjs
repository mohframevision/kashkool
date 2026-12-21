// One check per mistake the December 2026 review found, so none of them comes back.
import assert from 'node:assert/strict'
import { chmodSync } from 'node:fs'
import { join } from 'node:path'
import { start, pages, cleanup, dir } from './app.mjs'
const out = process.argv[2], a = await start(), p = a.page, k = p.keyboard, wait = ms => p.waitForTimeout(ms)
p.setDefaultTimeout(5000)
let n = 0
const ok = async (name, f) => { try { await f(); n++; console.log('ok  ', name) } catch (e) { process.exitCode = 1; console.log('FAIL', name, '\n    ', String(e.stack).split('\n').slice(0, 6).join('\n     ')); if (out) await shot('fail-' + name.replace(/\W+/g, '-')); await k.press('Escape'); await k.press('Escape') } }
const shot = f => out && p.screenshot({ path: `${out}/${f}.png` }).catch(() => {})
const saved = async f => { for (let i = 0; i < 50; i++) { let r; try { r = f(pages()) } catch {} if (r) return r; await wait(60) } throw new Error('not on disk') }
const titled = t => pages().find(x => x.title === t)
const side = t => p.click(`.side .list a:has-text("${t}")`)
const J = JSON.stringify
const board = async t => { await k.press('Control+Shift+n'); await p.waitForSelector('.crumbs input'); await p.fill('.crumbs input', t); await k.press('Enter'); await saved(() => titled(t)) }
const note = async (x, y, t) => { await p.mouse.dblclick(x, y); await p.waitForSelector('.card.editing'); await k.type(t); await k.press('Escape'); await wait(60) }
const table = async (t, vals) => {
  await p.click('.acts button:has-text("جديد")'); await p.click('.menu button:has-text("جدول جديد")'); await p.waitForSelector('.tpage'); await p.click('.title'); await k.type(t)
  for (const v of vals) { await p.click('.addrow'); await p.waitForSelector('.td.ed input'); await k.type(v); await k.press('Tab'); await wait(30); await k.press('Escape'); await wait(30) }
  await saved(() => titled(t).body.rows.length === vals.length)
}
const paste = (sel, text, html) => p.evaluate(([sel, text, html]) => { const dt = new DataTransfer(); dt.setData('text/plain', text); if (html) dt.setData('text/html', html); document.querySelector(sel).dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })) }, [sel, text, html])
const cell = (r, c) => p.locator('.tspace [data-row]').nth(r).locator('.td').nth(c)
await wait(500)

await ok('a long note turned into a page keeps every word', async () => {
  await board('طويلة'); const long = 'كلمة '.repeat(60) + 'الخاتمة'
  await note(400, 200, long); await p.click('.selbar [aria-label="حوّلها إلى صفحة"]'); const q = await saved(l => l.find(x => x.type === 'doc' && J(x.body).includes('الخاتمة'))); assert(q.title.length < 90)
  await k.press('Control+z'); await saved(l => l.find(x => x.id === q.id).trashed && J(titled('طويلة').body).includes('الخاتمة'))
})
await ok('the name box names its own page only', async () => {
  await side('أفكار'); const id = await p.evaluate(() => location.hash.slice(1)); await p.click('.prose .ProseMirror'); await k.type('/لوحة'); await k.press('Enter'); await p.waitForSelector('.board')
  await p.click('.crumbs input'); await k.type('ابن'); await p.click('.crumbs button:has-text("أفكار")'); await p.waitForSelector('.sheet'); assert.equal(await p.locator('.crumbs input').count(), 0); assert.equal((await p.textContent('.crumbs b')), 'أفكار'); await saved(() => titled('ابن') && pages().find(x => x.id === id).title === 'أفكار')
  assert((await p.textContent('.prose .plink')).includes('ابن'), 'the link shows the new name')
})
await ok('undo works after leaving a document and coming back', async () => {
  await k.press('Control+n'); await k.type('وثيقة'); await k.press('Enter'); await k.type('سطر مهم'); await wait(600); await k.press('Control+a'); await k.press('Delete'); await saved(() => !J(titled('وثيقة').body).includes('مهم'))
  await side('طويلة'); await side('وثيقة'); await p.click('.prose .ProseMirror'); await k.press('Control+z'); await saved(() => J(titled('وثيقة').body).includes('سطر مهم'))
})
await ok('undo works after leaving a board and coming back', async () => {
  await board('رجوع'); await note(300, 200, 'باقية'); await saved(() => J(titled('رجوع')).includes('باقية')); await k.press('Control+a'); await k.press('Delete'); await saved(() => !titled('رجوع').body.cards.length); assert((await p.textContent('.toast')).includes('حُذفت'))
  await side('وثيقة'); await side('رجوع'); await k.press('Control+z'); await saved(() => J(titled('رجوع')).includes('باقية'))
})
await ok('a copied board is a real copy, and undo puts it in the trash', async () => {
  await board('أصل النسخ'); await p.click('.tools [data-k=board]'); await saved(() => titled('أصل النسخ').body.cards.length === 1); const inner = titled('أصل النسخ').body.cards[0].page; await k.press('Control+d')
  const c = await saved(() => titled('أصل النسخ').body.cards.length === 2 && titled('أصل النسخ').body.cards[1]); assert.notEqual(c.page, inner); await saved(l => l.find(x => x.id === c.page)); await k.press('Control+z'); await saved(l => l.find(x => x.id === c.page).trashed && !l.find(x => x.id === inner).trashed)
  await k.press('Control+y'); await saved(l => !l.find(x => x.id === c.page).trashed)
})
await ok('Ctrl+Z in a card just added takes it away; a double click on a tool adds one', async () => {
  await board('خطأ'); await p.click('.tools [data-k=note]'); await wait(60); await k.press('Control+z'); await wait(500); assert.equal(titled('خطأ').body.cards.length, 0)
  await p.dblclick('.tools [data-k=head]'); await k.press('Escape'); await saved(() => titled('خطأ').body.cards.length === 1); await wait(400); assert.equal(titled('خطأ').body.cards.length, 1)
})
await ok('the wheel while dragging keeps the card under the pointer', async () => {
  await board('عجلة'); await note(300, 300, 'تتبع'); await wait(300); const s = p.locator('.card.note'), b = await s.boundingBox()
  await p.mouse.move(b.x + 40, b.y + 10); await p.mouse.down(); await k.down('Control'); await p.mouse.move(b.x + 140, b.y + 60, { steps: 5 }); await k.up('Control'); await p.mouse.wheel(0, 200); await wait(600)
  const c = await s.boundingBox(); assert(Math.abs(c.x - b.x - 100) < 12 && Math.abs(c.y - b.y - 50) < 12, J([b, c])); await p.mouse.up()
})
await ok('a card let go over the sidebar goes back', async () => { await wait(600); const s = p.locator('.card.note'), b = await s.boundingBox(), w = await p.evaluate(() => innerWidth); await p.mouse.move(b.x + 40, b.y + 10); await p.mouse.down(); await p.mouse.move(w - 120, b.y, { steps: 6 }); await p.mouse.up(); await wait(200); const x = titled('عجلة').body.cards[0].x; await wait(500); assert.equal(titled('عجلة').body.cards[0].x, x); assert.equal(await p.evaluate(() => { const r = document.querySelector('.card.note').getBoundingClientRect(); return !!document.elementFromPoint(r.x + r.width / 2, r.y + 10)?.closest('.side') }), false) })
await ok('a column with a locked card is not deleted', async () => {
  await board('قفل'); await note(300, 200, 'مقفلة'); await k.press('Control+a'); await p.click('.card.note', { button: 'right' }); await p.click('.menu button:has-text("اقفل")')
  await p.evaluate(() => 0); await k.press('Delete'); await wait(500); assert.equal(titled('قفل').body.cards.length, 1); await p.click('.selbar [aria-label="افتح القفل"]'); await k.press('Delete'); await saved(() => !titled('قفل').body.cards.length)
})
await ok('redo while drawing stays inside the drawing', async () => {
  await board('رسم'); await note(300, 120, 'قبل'); await k.press('Control+z'); await p.click('.tools [data-k=sketch]'); await wait(500); const b = await p.locator('.card.sketch').boundingBox()
  for (const y of [60, 120]) { await p.mouse.move(b.x + 40, b.y + y); await p.mouse.down(); await p.mouse.move(b.x + 200, b.y + y + 20, { steps: 6 }); await p.mouse.up() }
  await k.press('Control+z'); await k.press('Control+y'); await k.press('Enter'); await saved(() => titled('رسم').body.cards.find(c => c.t === 'sketch').ink.length === 2)
})
await ok('a letter after Escape does not replace the line', async () => { await side('وثيقة'); await p.click('.prose p'); await k.press('Escape'); await k.type('زي'); await saved(() => J(titled('وثيقة').body).includes('سطر مهمزي')) })
await ok('names with spaces in the @ and / lists, and a plain @ stays text', async () => {
  await k.press('Enter'); await k.type('@أصل الن'); await p.waitForSelector('.slash button:has-text("أصل النسخ")'); await k.press('Enter'); await saved(() => J(titled('وثيقة').body).includes('pageLink'))
  await k.type('@احمد قال هذا'); assert.equal(await p.locator('.slash').count(), 0); await k.press('Enter'); await saved(() => J(titled('وثيقة').body).includes('@احمد قال هذا'))
  await k.type('/قائمة مه'); await p.waitForSelector('.slash button:has-text("قائمة مهام")'); await k.press('Enter'); await saved(() => J(titled('وثيقة').body).includes('taskList')); await k.press('Enter'); await k.press('Backspace')
})
await ok('a toggle takes what is typed after its title', async () => { await k.press('Control+n'); await k.type('مطوية'); await k.press('Enter'); await k.type('> رأس'); await k.press('Enter'); await k.type('داخله'); await wait(600); await shot('f-toggle'); await saved(() => J(titled('مطوية').body.content.find(x => x.type === 'details')).includes('داخله')) })
await ok('empty lines and fields start on the right in Arabic', async () => { await k.press('Control+n'); await wait(200); const d = s => p.evaluate(s => getComputedStyle(document.querySelector(s)).direction, s); assert.equal(await d('.title'), 'rtl'); assert.equal(await d('.prose p'), 'rtl'); await shot('f-empty') })
await ok('pictures of other sites are left out, the words stay', async () => { await p.click('.prose .ProseMirror'); await paste('.prose .ProseMirror', 'نص الموقع', '<p>نص الموقع</p><img src="https://example.com/a.png">'); await saved(l => l.some(x => J(x.body).includes('نص الموقع'))); assert(!J(pages()).includes('example.com/a.png')) })
await ok('a click on the next cell counts, and does not overwrite the first', async () => {
  await table('خلايا', ['r1', 'r2', 'r3']); await cell(0, 0).click(); await k.type('R1'); await cell(1, 0).click(); await p.waitForSelector('.td.ed input'); assert.equal(await p.inputValue('.td.ed input'), 'r2'); await k.type('Q'); await k.press('Enter'); await k.press('Escape')
  const c = () => titled('خلايا').body.rows.map(r => r.c.title).join(); await saved(() => c() === 'R1,Q,r3')
  await cell(0, 0).click(); await k.type('A'); await cell(0, 1).click(); await p.waitForSelector('.optpop'); await k.press('Escape'); await saved(() => c() === 'A,Q,r3'); await wait(60); assert.equal((await cell(0, 0).textContent()).slice(0, 1), 'A')
})
await ok('what cannot be read leaves the old value; dates are day first', async () => {
  const d = () => { const b = titled('خلايا').body; return b.rows[0].c[b.cols.find(c => c.type === 'date').id] }
  await cell(0, 0).click(); await k.press('Escape'); await k.press('ArrowLeft'); await k.press('ArrowLeft'); await paste('.tgrid', '5/6/2026'); await saved(() => d() === '2026-06-05'); await paste('.tgrid', '٧ يونيو ٢٠٢٦'); await saved(() => d() === '2026-06-07')
  await paste('.tgrid', 'كلام'); await wait(500); assert.equal(d(), '2026-06-07'); assert((await p.textContent('.toast')).includes('كلام'))
})
await ok('a block of cells pastes into cells', async () => { await cell(2, 0).click(); await k.press('Escape'); await paste('.tgrid', 'س1\tتم\r\nس2\tلم يبدأ\r\n'); const b = await saved(() => titled('خلايا').body.rows.length === 4 && titled('خلايا').body); assert.deepEqual(b.rows.map(r => r.c.title), ['A', 'Q', 'س1', 'س2']); const s = b.cols.find(c => c.type === 'select'); assert.equal(s.opts.length, 3); assert.equal(s.opts.find(o => o.id === b.rows[2].c[s.id]).name, 'تم') })
await ok('undo keeps the details written in a row', async () => {
  await cell(0, 0).hover(); await p.locator('.tspace [data-row]').first().locator('.opener').click(); await p.click('.peek .ProseMirror'); await k.type('تفاصيل'); await wait(900); await p.click('.peek .td.select'); await p.click('.opt button:has-text("تم")'); await p.click('.peek > header .grow'); await k.press('Control+z')
  const r = () => titled('خلايا').body.rows[0]; await saved(() => !Object.values(r().c).some(v => titled('خلايا').body.cols.some(c => c.opts?.some(o => o.id === v)))); assert(J(r().doc).includes('تفاصيل'))
})
await ok('an old Undo button does not undo newer work', async () => { await k.press('Escape'); await cell(3, 0).click({ button: 'right' }); await p.click('.menu button:has-text("احذف")'); await cell(1, 0).click(); await k.type('جديد'); await k.press('Enter'); await k.press('Escape'); await p.click('.toast button'); await wait(500); assert(titled('خلايا').body.rows.some(r => r.c.title === 'جديد')) })
await ok('a filter goes away with its column type', async () => {
  const th = p.locator('.th').nth(1).locator('button'); await th.click(); await p.click('.menu button:has-text("اعرض قيمة")'); await p.click('.menu button:has-text("تم")'); await wait(100); assert.equal(await p.locator('.tspace [data-row]').count(), 1)
  await th.click(); await p.click('.menu button:has-text("غيّر النوع")'); await p.click('.menu button:has-text("نص")'); await wait(150); assert.equal(await p.locator('.tspace [data-row]').count(), 3); await shot('f-table')
})
await ok('search: names instead of codes, any digits, and it goes to the card', async () => {
  await board('بعيدة'); await note(200, 200, 'قريبة'); await p.mouse.move(400, 400); for (let i = 0; i < 12; i++) await p.mouse.wheel(0, 400); await wait(800); await note(400, 400, 'جداً الوجبة ٢٠٢٦'); await k.press('z'); await wait(900)
  await side('أفكار'); await k.press('Control+k'); await k.type('الوجبة 2026'); await p.waitForSelector('.found button.on:has-text("بعيدة")'); assert((await p.textContent('.found')).includes('جداً الوجبة')); await shot('f-search'); await k.press('Enter'); await p.waitForSelector('.card.sel:has-text("الوجبة")')
  const b = await p.locator('.card.sel').boundingBox(); assert(b.y > 60 && b.y < 800 && b.x > 0)
  await side('خلايا'); await wait(100); const id = titled('مهامي')?.body.cols.find(c => c.opts).opts[0].id; await k.press('Control+k'); await k.type(id.slice(0, 6)); await wait(100); assert(!(await p.textContent('.found')).includes(id)); await k.press('Escape')
})
await ok('a page that cannot be written is kept and tried again', async () => {
  await side('بعيدة'); const q = titled('بعيدة'), f = join(dir, 'pages', q.id + '.json'); chmodSync(f, 0o444)
  await p.mouse.dblclick(300, 500); await k.type('لن تضيع'); await k.press('Escape'); await p.waitForSelector('.toast:has-text("لم تُحفظ")', { timeout: 8000 }); chmodSync(f, 0o666); await wait(4500); await saved(() => J(titled('بعيدة')).includes('لن تضيع'))
})
await ok('first board reads from the right', async () => { const b = titled('ابدأ هنا').body.cards; assert(b[0].x > b[1].x && b[1].x > b[3].x); await side('ابدأ هنا'); await wait(300); await shot('f-first') })
console.log(n, 'passed   page errors:', a.errors)
await a.stop(); cleanup(); process.exit()
