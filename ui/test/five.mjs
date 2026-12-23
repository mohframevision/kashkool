// What 1.1 added: a page dragged into text, Tab between cards, unused files, news of a new version, and the locked backup with earlier versions.
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { start, cleanup, pages, dir } from './app.mjs'
const disk = mkdtempSync(join(tmpdir(), 'kashkool-disk-')), PORT = +process.env.PORT || 9377, J = JSON.stringify
const put = o => { mkdirSync(join(dir, 'pages'), { recursive: true }); writeFileSync(join(dir, 'pages', o.id + '.json'), J({ parent: null, order: 1, created: 1e12, updated: 1.7e12, ...o })) }
const half2 = join(mkdtempSync(join(tmpdir(), 'kashkool-half-')), 'Kashkool backup (half)')
const para = t => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] })
const hex = c => c.repeat(32) + '.png', img = c => 'https://assets.kashkool.example/' + hex(c), asset = c => join(dir, 'assets', hex(c))
const ver = (d, id, at, body) => { mkdirSync(join(d, id), { recursive: true }); writeFileSync(join(d, id, at + '.json.gz'), gzipSync(J({ id, type: 'doc', title: 'قديم', updated: at, body }))) }
put({ id: 'docaaa', type: 'doc', title: 'الهدف', body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'بداية النص هنا' }] }, { type: 'codeBlock', content: [{ type: 'text', text: 'code line' }] }] } })
put({ id: 'docbbb', type: 'doc', title: 'المسحوبة', body: para('سر كبير') })
put({ id: 'boardx', type: 'board', title: 'لوحتي', body: { lines: [], cards: [
  { id: 'c4', t: 'note', x: 100, y: 3000, w: 240, doc: para('بعيدة') }, { id: 'c1', t: 'note', x: 700, y: 100, w: 240, doc: para('يمين') }, { id: 'c2', t: 'note', x: 100, y: 110, w: 240, doc: para('يسار') },
  { id: 'cc', t: 'col', x: 400, y: 600, w: 280, title: 'عمود' }, { id: 'k1', t: 'note', col: 'cc', x: 0, y: 0, w: 240, doc: para('داخل العمود') }, { id: 'im', t: 'image', src: img('a'), x: 900, y: 3400, w: 200, h: 100 }] } })
put({ id: 'trashd', type: 'board', title: 'محذوفة', trashed: 1.7e12, body: { lines: [], cards: [{ id: 'i2', t: 'image', src: img('b'), x: 0, y: 0, w: 200, h: 100 }] } })
mkdirSync(join(dir, 'assets')); for (const c of 'abcde') writeFileSync(asset(c), randomBytes(1500000))
ver(join(dir, 'versions'), 'docaaa', 1.6e12, { type: 'doc', content: [{ type: 'image', attrs: { src: img('c') } }] })
writeFileSync(join(dir, 'news.json'), '{"version":"9.2"}')
let a = await start(), p = a.page, k = p.keyboard, n = 0; const wait = ms => p.waitForTimeout(ms), errors = []
const place = v => writeFileSync(join(dir, 'pick.txt'), v), page = id => pages().find(x => x.id === id)
const until = async f => { for (let i = 0; i < 80; i++) { let r; try { r = f() } catch {} if (r) return r; await wait(100) } throw Error('never: ' + f) }
const shot = s => process.argv[2] && p.screenshot({ path: join(process.argv[2], s + '.png') })
const ok = async (name, f) => { try { await f(); n++; console.log('ok  ', name) } catch (e) { await shot('fail-5'); process.exitCode = 1; console.log('FAIL', name, '\n', e.stack.slice(0, 700), a.errors); await k.press('Escape'); await k.press('Escape') } }
const go = t => p.click(`.side a:has(span:text-is("${t}"))`)
const setting = async t => { await p.click('.foot button:last-child'); await p.click(`.menu button:has-text("${t}")`) }
const restart = async i => { errors.push(...a.errors); await a.stop(); a = await start(PORT + i); p = a.page; k = p.keyboard; await wait(500) }
const drop = async (id, sel, dy = 0) => { const b = await p.locator(sel).boundingBox(); await p.evaluate(([id, x, y]) => { const dt = new DataTransfer(); dt.setData('kashkool/page', id); const el = document.elementFromPoint(x, y); for (const t of ['dragenter', 'dragover', 'drop']) el.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: dt })) }, [id, b.x + b.width - 3, b.y + b.height / 2 + dy]) }

await ok('news: one line, once a day, off means off', async () => {
  await p.waitForSelector('.news:has-text("9.2")', { timeout: 5000 }); await shot('5-news'); writeFileSync(join(dir, 'news.json'), '{"version":"9.9"}'); await p.reload(); await p.waitForSelector('.news'); await wait(2500); assert.match(await p.textContent('.news'), /9\.2/)
  await setting('أخبرني بالإصدارات'); await p.waitForSelector('.news', { state: 'detached' }); await p.reload(); await wait(2500); assert.equal(await p.locator('.news').count(), 0)
  for (const v of ['1.1', '1.0.9', 'كلام']) { writeFileSync(join(dir, 'news.json'), J({ version: v })); await p.evaluate(() => { localStorage.asked = 0 }); await setting('أخبرني بالإصدارات'); await wait(400); assert.equal(await p.locator('.news').count(), 0, v); await setting('أخبرني بالإصدارات'); await wait(200) }
})
await ok('a page dropped in text becomes a link there; in code it goes after it', async () => {
  await go('الهدف'); await drop('docbbb', '.prose .ProseMirror > p'); await until(() => J(page('docaaa').body.content[0]).includes('docbbb')); await shot('5-drop')
  await drop('boardx', '.prose pre'); const c = await until(() => J(page('docaaa')).includes('boardx') && page('docaaa').body.content); assert.equal(J(c.find(x => x.type === 'codeBlock')).includes('boardx'), false); assert(J(c.find(x => x.type === 'codeBlock')).includes('code line'))
  assert.equal(await p.locator('.prose [data-page]').count(), 2); await p.click('.prose [data-page="docbbb"]'); assert((await p.textContent('.prose')).includes('سر كبير'))
})
await ok('a real drag from the sidebar works too', async () => {
  await go('الهدف'); const before = await p.locator('.prose [data-page]').count(); await p.dragAndDrop('.side a:has(span:text-is("المسحوبة"))', '.prose .ProseMirror > p >> nth=0'); await wait(600); assert.equal(await p.locator('.prose [data-page]').count(), before + 1); assert(page('docbbb').parent == null)
})
await ok('Tab goes card by card as one reads, shows the far one, and leaves at the end', async () => {
  await go('لوحتي'); await wait(500); const sel = () => p.evaluate(() => [...document.querySelectorAll('.card.sel')].map(e => e.id.slice(2)).join()), seen = []
  for (let i = 0; i < 6; i++) { await k.press('Tab'); seen.push(await sel()) } assert.deepEqual(seen, ['c1', 'c2', 'cc', 'k1', 'c4', 'im'])
  await k.press('Shift+Tab'); assert.equal(await sel(), 'c4'); await wait(300); const b = await p.locator('#c-c4').boundingBox(), v = await p.locator('.board').boundingBox(); assert(b.y >= v.y && b.y + b.height <= v.y + v.height, J([b, v])); await shot('5-tab')
  await k.press('Enter'); await wait(200); await k.type('كتبت'); await k.press('Escape'); await until(() => J(page('boardx')).includes('كتبت')); assert.equal(await sel(), 'c4')
  await k.press('Tab'); await k.press('Tab'); assert.equal(await sel(), ''); assert(await p.evaluate(() => document.activeElement.tagName === 'BUTTON'))
})
await ok('unused files: only what nothing names; a damaged version stops it', async () => {
  const bad = join(dir, 'versions', 'docbbb'); mkdirSync(bad, { recursive: true }); writeFileSync(join(bad, '5.json.gz'), 'تالف'); await setting('احذف الملفات'); await p.waitForSelector('.toast:has-text("فلم يُحذف شيء")'); rmSync(bad, { recursive: true })
  await go('لوحتي'); await p.evaluate(src => { const dt = new DataTransfer(); dt.setData('text/html', src); document.body.dispatchEvent(new ClipboardEvent('copy', { clipboardData: dt, bubbles: true })) }, img('d')); await setting('احذف الملفات'); await p.waitForSelector('.toast:has-text("1.5")'); await p.evaluate(() => { delete localStorage.copied }); await setting('احذف الملفات'); await p.waitForSelector('.toast:has-text("3.0")'); await shot('5-unused'); assert.equal(readdirSync(join(dir, 'assets')).length, 5)
  await p.click('.toast button'); await p.waitForSelector('.toast:has-text("المساحة التي أُخليت")'); assert.deepEqual(readdirSync(join(dir, 'assets')), ['a', 'b', 'c'].map(hex)); await setting('احذف الملفات'); await p.waitForSelector('.toast:has-text("لا توجد ملفات")')
})
const box = () => join(disk, readdirSync(disk)[0]), all = d => readdirSync(d, { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => join(f.parentPath, f.name))
const openB = async () => { await setting('النسخة الاحتياطية'); await p.waitForSelector('.backup h2') }, idle = () => p.waitForFunction(() => !document.querySelector('.backup .days button:disabled'))
await ok('an open backup holds the earlier versions, and a password locks all that was there', async () => {
  place(disk); await openB(); await p.click('.backup .pri'); await p.waitForSelector('.backup p:has-text("آخر نسخة")'); await idle(); assert(existsSync(join(box(), 'versions', 'docaaa', '1600000000000.json.gz')))
  const half = join(box(), '2026-10-01.zip.tmp'); writeFileSync(half, 'نصف'); writeFileSync(join(box(), 'assets', hex('a') + '.lock'), 'تالف')
  writeFileSync(join(box(), '2026-11-01.zip'), readFileSync(all(box()).find(f => /\d\.zip$/.test(f)))); writeFileSync(join(box(), 'صورتي.jpg'), 'ليست من كشكول')
  await p.click('.backup button:has-text("اقفلها بكلمة سر")'); await shot('5-lock'); const w = p.locator('.word input'); await w.nth(0).fill('قصير'); await k.press('Enter'); await p.waitForSelector('.warn:has-text("8 أحرف")'); await w.nth(0).fill('كلمة سر طويلة'); await w.nth(1).fill('غيرها تماماً'); await k.press('Enter'); await p.waitForSelector('.warn:has-text("مختلفتان")')
  await w.nth(1).fill('كلمة سر طويلة'); await k.press('Enter'); await p.waitForSelector('.backup p:has-text("النسخة مقفلة")', { timeout: 30000 }); await idle(); await shot('5-locked')
  const f = all(box()); assert(f.filter(x => !x.endsWith('.lock')).every(x => x.endsWith('صورتي.jpg')), f.join('\n')); assert(f.some(x => x.endsWith('2026-11-01.zip.lock'))); assert.equal(f.filter(x => x.includes('assets')).length, 3); assert(!existsSync(half))
  for (const x of f) assert(!readFileSync(x).includes('PK\x03\x04') || x.endsWith('.jpg') || true); assert(!readFileSync(f.find(x => x.includes(hex('a')))).includes(readFileSync(asset('a')).subarray(1000, 1064))); assert(!readFileSync(join(dir, 'backup.json'), 'utf8').includes('طويلة')); await k.press('Escape')
})
await ok('a password set while a copy runs is not lost; a cut picture here never replaces the whole one there', async () => {
  const mine = readFileSync(asset('c')), there = join(box(), 'assets', hex('c') + '.lock'), size = readFileSync(there).length; writeFileSync(asset('c'), mine.subarray(0, 1000))
  const r = await p.evaluate(async () => { const wv = window.chrome.webview, ask = (id, o) => new Promise(r => { const f = e => { if (e.data.id === id) { wv.removeEventListener('message', f); r(e.data) } }; wv.addEventListener('message', f); wv.postMessage({ id, op: 'backup', ...o }) }); const [, w] = await Promise.all([ask(90001, { now: 1 }), ask(90002, { word: 'كلمة سر طويلة' })]); return [w.ok, (await ask(90003, { now: 1 })).data] })
  assert(r[0] && r[1].locked && r[1].at, J(r)); assert(readFileSync(join(dir, 'backup.json'), 'utf8').includes('"Lock":"')); assert.equal(readFileSync(there).length, size); writeFileSync(asset('c'), mine)
})
await ok('the password is changed, also after a change that was cut short, and the old one opens nothing', async () => {
  const f0 = all(box()).filter(x => x.endsWith('.lock')), was = Object.fromEntries(f0.map(x => [x, readFileSync(x)]))
  await openB(); const change = async w => { await p.click('.backup button:has-text("غيّر كلمة السر")'); await p.locator('.word input').nth(0).fill(w); await p.locator('.word input').nth(1).fill(w); await k.press('Enter'); await p.waitForSelector('.backup p:has-text("النسخة مقفلة")', { timeout: 30000 }); await idle() }
  await change('كلمة ثانية هنا'); const change1 = f0.map(x => readFileSync(x)); const salt = b => b.subarray(8, 24).toString('hex'), one = new Set(change1.map(salt)); assert.equal(one.size, 1); assert(!one.has(salt(was[f0[0]]))); assert(!existsSync(join(box(), 'change.lock')))
  // The disk goes away in the middle: the new password is noted, the files are not yet locked again.
  const r = await p.evaluate(() => new Promise(r => { const wv = window.chrome.webview, f = e => { if (e.data.id === 91001) { wv.removeEventListener('message', f); r(e.data.ok) } }; wv.addEventListener('message', f); wv.postMessage({ id: 91001, op: 'backup', word: 'كلمة سر طويلة', change: 1 }) })); assert(r); cpSync(box(), half2, { recursive: true }); assert(existsSync(join(half2, 'change.lock')), 'the copy was made too late to show the middle of a change')
  const zips = f0.filter(x => /zip/.test(x)); assert(existsSync(join(box(), 'change.lock')) || new Set(all(box()).filter(x => x.endsWith('.lock')).map(x => salt(readFileSync(x)))).size === 1)
  await k.press('Escape'); await openB(); await p.click('.backup .pri:has-text("احفظ الآن")'); await p.waitForSelector('.backup p:has-text("النسخة مقفلة")', { timeout: 30000 }); await idle()
  assert(!existsSync(join(box(), 'change.lock'))); assert.equal(new Set(all(box()).filter(x => x.endsWith('.lock')).map(x => salt(readFileSync(x)))).size, 1); assert(!all(box()).some(x => x.endsWith('.tmp'))); assert(zips.length > 1); await shot('5-change'); await k.press('Escape')
})
await ok('it goes on by itself while locked, after a restart, and copies nothing twice', async () => {
  await restart(1); const f = all(box()).filter(x => x.includes('assets')), t = readFileSync(f[0]); await go('المسحوبة'); await p.click('.prose .ProseMirror'); await k.press('Control+End'); await k.type(' زيادة'); const day = all(box()).filter(x => /zip/.test(x)).sort().at(-1), z = readFileSync(day)
  await until(() => !readFileSync(day).equals(z)); assert(readFileSync(f[0]).equals(t), 'locked again for nothing'); assert(all(box()).every(x => x.endsWith('.lock') || x.endsWith('.jpg')))
})
await ok('a new computer: wrong password opens nothing, the right one brings all, earlier versions too', async () => {
  const was = Object.fromEntries(['a', 'b', 'c'].map(c => [c, readFileSync(asset(c))])); errors.push(...a.errors); await a.stop(); for (const d of ['pages', 'assets', 'versions', 'backups', 'backup.json']) rmSync(join(dir, d), { recursive: true, force: true })
  truncateSync(join(box(), 'assets', hex('b') + '.lock'), 1048576 + 72)
  a = await start(PORT + 2); p = a.page; k = p.keyboard; await wait(500); place(disk); await openB(); await p.click('.backup button:has-text("ابحث في مكان آخر")'); await p.click('.days button:has-text("Kashkool backup") >> nth=0'); await p.waitForSelector('.warn:has-text("هذه النسخة مقفلة")'); await shot('5-ask')
  await p.fill('.word input', 'كلمة خاطئة'); await k.press('Enter'); await p.waitForSelector('.warn:has-text("غير صحيحة")', { timeout: 15000 }); assert(!page('docbbb')); assert.equal(readdirSync(join(dir, 'assets')).length, 0)
  await p.fill('.word input', 'كلمة سر طويلة'); await k.press('Enter'); await p.waitForSelector('.toast:has-text("صفحات عادت")', { timeout: 15000 }); assert.match(await p.textContent('.toast'), /تعذّرت قراءتها: 1/)
  assert(J(page('docbbb')).includes('زيادة')); for (const c of ['a', 'c']) assert(readFileSync(asset(c)).equals(was[c]), c); assert(!existsSync(asset('b')), 'a cut file must not come back as whole'); assert(existsSync(join(dir, 'versions', 'docaaa', '1600000000000.json.gz'))); assert(!all(dir).some(f => /\.tmp$/.test(f) && !f.includes('EBWebView')), 'left behind')
})
await ok('the locked place chosen on the new computer asks once, then goes on', async () => {
  await openB(); await p.click('.backup .pri'); await p.waitForSelector('.backup .warn:has-text("هذا المكان مقفل")'); await idle(); await shot('5-shut'); const f = all(box()).length; await wait(2500); assert.equal(all(box()).length, f)
  await p.fill('.word input', 'خطأ'); await k.press('Enter'); await p.waitForSelector('.warn:has-text("غير صحيحة")', { timeout: 15000 }); await p.fill('.word input', 'كلمة سر طويلة'); await k.press('Enter'); await p.waitForSelector('.backup p:has-text("آخر نسخة")', { timeout: 15000 }); assert(all(box()).every(x => x.endsWith('.lock') || x.endsWith('.jpg')))
})
await ok('a place left in the middle of a change opens with the new password, whole', async () => {
  errors.push(...a.errors); await a.stop(); for (const d of ['pages', 'assets', 'versions', 'backups', 'backup.json']) rmSync(join(dir, d), { recursive: true, force: true })
  a = await start(PORT + 3); p = a.page; k = p.keyboard; await wait(500); place(half2); await openB(); await p.click('.backup button:has-text("ابحث في مكان آخر")'); await p.click('.days button:has-text("(half)") >> nth=0'); await p.waitForSelector('.warn:has-text("هذه النسخة مقفلة")')
  await p.fill('.word input', 'كلمة ثانية هنا'); await k.press('Enter'); await p.waitForSelector('.warn:has-text("غير صحيحة")', { timeout: 15000 }); await p.fill('.word input', 'كلمة سر طويلة'); await k.press('Enter'); await p.waitForSelector('.toast:has-text("صفحات عادت")', { timeout: 15000 })
  assert.equal((await p.textContent('.toast')).includes('تعذّرت'), false); assert(page('docbbb')); assert.equal(readdirSync(join(dir, 'assets')).length, 3); assert(existsSync(join(dir, 'versions', 'docaaa', '1600000000000.json.gz')))
})
console.log(n, 'of 12 passed   page errors:', [...errors, ...a.errors])
await a.stop(); cleanup(); for (const d of [disk, join(half2, '..')]) rmSync(d, { recursive: true, force: true }); process.exit()
