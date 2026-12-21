// Earlier versions: kept by themselves, shown without a chance to change anything, brought back and undone.
import assert from 'node:assert/strict'
import { utimesSync, readdirSync, existsSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { start, cleanup, pages, dir } from './app.mjs'
const a = await start(), p = a.page, k = p.keyboard, J = JSON.stringify, wait = ms => p.waitForTimeout(ms); let n = 0
const titled = t => pages().find(x => x.title === t), list = id => { const d = join(dir, 'versions', id); return existsSync(d) ? readdirSync(d) : [] }
const saved = async f => { for (let i = 0; i < 40; i++) { const r = f(); if (r) return r; await wait(100) } throw Error('not saved: ' + f) }
const rest = id => { const t = new Date(Date.now() - 36e5); utimesSync(join(dir, 'pages', id + '.json'), t, t) } // as if an hour had passed
const shot = s => process.argv[2] && p.screenshot({ path: join(process.argv[2], s + '.png') })
const older = async () => { await p.click('.top [aria-label="خيارات الصفحة"]'); await p.click('.menu button:has-text("النسخ السابقة")'); await p.waitForSelector('.oldlist [aria-selected=true]'); await wait(300) }
const ok = async (name, f) => { try { await f(); n++; console.log('ok  ', name) } catch (e) { await shot('fail-h'); console.log('FAIL', name, '\n', e.message.slice(0, 600)); console.log(a.errors); await a.stop(); cleanup(); process.exit(1) } }
await wait(600); let id
await ok('a new page has none, and steady typing makes none', async () => {
  await k.press('Control+n'); await k.type('تقرير'); await k.press('Enter'); await k.type('النص الأول'); id = (await saved(() => titled('تقرير')?.body.content[0].content && titled('تقرير'))).id; await k.type(' كامل'); await wait(700); assert.equal(list(id).length, 0)
  await older(); assert((await p.textContent('.oldlist')).includes('لا توجد نسخ')); assert(await p.isDisabled('.oldside .pri')); await k.press('Escape'); await p.waitForSelector('.prose .ProseMirror[contenteditable=true]')
})
await ok('work after a rest keeps what was there', async () => {
  rest(id); await p.click('.prose .ProseMirror'); await k.press('Control+a'); await k.type('خربت كل شيء'); await saved(() => J(titled('تقرير')).includes('خربت') && list(id).length === 1); await wait(800); assert.equal(list(id).length, 1)
})
await ok('looking changes nothing, whatever is pressed', async () => {
  await older(); assert((await p.textContent('.oldview .prose')).includes('النص الأول كامل')); await shot('h-doc'); const was = J(pages())
  await p.click('.oldview .prose p', { force: true }); await k.type('عبث'); await k.press('Delete'); await p.click('.oldview .title', { force: true }); await k.type('عبث'); await k.press('Control+z'); await wait(700); assert.equal(J(pages()), was); assert(!(await p.textContent('.oldview')).includes('عبث'))
  await p.click('.oldlist [data-at="0"]'); await p.waitForSelector('.oldview .prose:has-text("خربت")'); assert(await p.isDisabled('.oldside .pri')); await k.press('ArrowDown'); await p.waitForSelector('.oldview .prose:has-text("النص الأول")')
})
await ok('going back, then undo, and nothing is lost', async () => {
  await p.click('.oldside .pri'); await p.waitForSelector('.sheet .ProseMirror[contenteditable=true]:has-text("النص الأول كامل")'); await saved(() => J(titled('تقرير')).includes('النص الأول')); assert.equal(list(id).length, 2); await shot('h-back')
  await p.click('.toast button'); await p.waitForSelector('.ProseMirror:has-text("خربت")'); await saved(() => J(titled('تقرير')).includes('خربت'))
  await older(); await k.press('ArrowDown'); await p.waitForSelector('.oldview .prose:has-text("النص الأول")'); await p.waitForSelector('.oldside .tag:enabled'); await p.click('.oldside .tag'); await saved(() => pages().some(x => x.title.startsWith('تقرير (') && J(x.body).includes('النص الأول'))); assert(J(titled('تقرير')).includes('خربت'))
  await p.evaluate(() => history.back()); await wait(300); assert.equal(await p.locator('.old').count(), 0)
})
await ok('a board: its cards, and a deleted page of it, come back', async () => {
  await p.click('.side a:has-text("ابدأ هنا")'); await wait(300); const b = titled('ابدأ هنا'), many = b.body.cards.length, child = titled('أفكار').id
  rest(b.id); await p.click('.board', { position: { x: 300, y: 700 } }); await k.press('Control+a'); await k.press('Delete'); await p.click('.side a:has-text("أفكار")', { button: 'right' }); await p.click('.menu .danger'); await saved(() => !titled('ابدأ هنا').body.cards.length && pages().find(x => x.id === child).trashed)
  await older(); await wait(400); assert.equal(await p.locator('.oldview .card').count(), many); await shot('h-board'); const was = J(pages())
  const c = p.locator('.oldview .card.note').first(); await c.click({ force: true }); await k.press('Delete'); await c.dblclick({ force: true }); await k.type('x'); await p.mouse.move(500, 500); await p.mouse.wheel(0, 100); await wait(700); assert.equal(J(pages()), was); assert.equal(await p.locator('.oldview .card.sel, .oldview .editing').count(), 0)
  await p.click('.oldside .pri'); await p.waitForSelector('.old', { state: 'detached' }); await saved(() => titled('ابدأ هنا').body.cards.length === many && !pages().find(x => x.id === child).trashed); assert.equal(await p.locator('.card').count(), many)
  await p.click('.toast button'); await saved(() => !titled('ابدأ هنا').body.cards.length && pages().find(x => x.id === child).trashed); assert.equal(await p.locator('.card').count(), 0); await older(); await p.click('.oldside .pri'); await saved(() => titled('ابدأ هنا').body.cards.length === many)
})
await ok('a table, with its views', async () => {
  await p.click('.side a:has-text("مهامي")'); await wait(200); const t = titled('مهامي'); rest(t.id); await p.click('.addrow'); await p.waitForSelector('.td.ed input'); await k.type('صف جديد'); await k.press('Enter'); await saved(() => J(titled('مهامي').body).includes('صف جديد')); await older(); assert(!await p.isVisible('.oldview .tbar .pri')); await shot('h-table'); const was = J(pages()); await p.click('.oldview [role=tab] >> nth=1'); await wait(600); assert.equal(J(pages()), was); await k.press('Escape'); await wait(200); assert(J(titled('مهامي').body).includes('صف جديد'))
})
await ok('a damaged version is said, not shown; old ones are thinned out', async () => {
  const day = 864e5, now = Date.now(), d = join(dir, 'versions', id), was = list(id).length; writeFileSync(join(d, (now - 1000) + '.json.gz'), 'x')
  for (const t of [400 * day, 400 * day + 1, 30 * day, 30 * day + 1, 2 * day]) writeFileSync(join(d, (Math.floor((now - t) / day) * day + (t % 10) * 1000) + '.json.gz'), 'x')
  await p.click('.side a:has(span:text-is("تقرير"))'); await older(); await p.waitForSelector('.oldview:has-text("تعذّرت قراءة")'); assert(await p.isDisabled('.oldside .pri')); await shot('h-bad'); await k.press('Escape')
  rest(id); await p.click('.prose .ProseMirror'); await k.type('!'); await saved(() => J(titled('تقرير')).includes('!')); await wait(300); assert(list(id).length <= was + 5, list(id).join()); assert(list(id).length >= was + 4)
})
await ok('deleting for good removes the versions too', async () => {
  await p.click('.top [aria-label="خيارات الصفحة"]'); await p.click('.menu .danger'); await p.click('.side a[href="#trash"]'); await p.locator('.binrow', { has: p.locator('span:text-is("تقرير")') }).locator('[aria-label="احذفها نهائياً"]').click(); await p.click('.menu .danger'); await saved(() => !existsSync(join(dir, 'versions', id)))
})
console.log(n, 'passed   page errors:', a.errors)
await a.stop(); cleanup(); process.exit()
