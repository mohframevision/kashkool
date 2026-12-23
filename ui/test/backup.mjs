// The full copy in a second place, and the way back from it, into this library and into an empty one.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { hostname, tmpdir } from 'node:os'
import { join } from 'node:path'
import { start, cleanup, pages, dir } from './app.mjs'
const disk = mkdtempSync(join(tmpdir(), 'kashkool-disk-')), PORT = +process.env.PORT || 9377
let a = await start(), p = a.page, k = p.keyboard; const J = JSON.stringify, wait = ms => p.waitForTimeout(ms); let n = 0
const titled = t => pages().find(x => x.title === t), place = v => writeFileSync(join(dir, 'pick.txt'), v)
const until = async f => { for (let i = 0; i < 80; i++) { let r; try { r = f() } catch {} if (r) return r; await wait(100) } throw Error('never: ' + f) }
const shot = s => process.argv[2] && p.screenshot({ path: join(process.argv[2], s + '.png') })
const ok = async (name, f) => { try { await f(); n++; console.log('ok  ', name) } catch (e) { await shot('fail-b'); console.log('FAIL', name, '\n', e.stack.slice(0, 900)); console.log(a.errors); await a.stop(); cleanup(); rmSync(disk, { recursive: true, force: true }); process.exit(1) } }
const open = async () => { await p.click('.foot button'); await p.click('.menu button:has-text("النسخة الاحتياطية")'); await p.waitForSelector('.backup .acts2 button'); await p.waitForSelector('.backup h2') }
const idle = () => p.waitForFunction(() => !document.querySelector('.backup .acts2 button:disabled'))
const day = new Date().toLocaleDateString('en-CA'); let box
const doc = async (t, text) => { await k.press('Control+n'); await k.type(t); await k.press('Enter'); await k.type(text); return until(() => J(titled(t).body).includes(text) && titled(t)) }
await wait(600)
await ok('not inside its own folder; a place once chosen gets everything at once', async () => {
  await doc('تقرير', 'نص أول'); for (let i = 0; i < 5; i++) writeFileSync(join(dir, 'assets', String(i).repeat(32) + '.png'), Buffer.alloc(200000, i)); writeFileSync(join(dir, 'assets', 'نصف.tmp'), 'x')
  await open(); await shot('b-none'); place(dir); await p.click('.backup .pri'); await p.waitForSelector('.backup .warn:has-text("داخل مجلد كشكول")'); assert(!existsSync(join(dir, 'backup.json')))
  place(disk); await p.click('.backup .pri'); await p.waitForSelector('.backup p:has-text("آخر نسخة")'); box = join(disk, readdirSync(disk)[0]); assert(box.toUpperCase().includes(hostname().toUpperCase()))
  assert.deepEqual(readdirSync(box), [day + '.zip', 'assets']); assert.equal(readdirSync(join(box, 'assets')).length, 5); await p.waitForSelector('.days button:has-text("استرجع")'); await idle(); await shot('b-set'); await k.press('Escape'); await p.waitForSelector('.backup', { state: 'detached', timeout: 2000 })
})
await ok('goes on by itself, and copies a file only once', async () => {
  const f = join(box, 'assets', '1'.repeat(32) + '.png'), t = statSync(f).mtimeMs, z = statSync(join(box, day + '.zip')).mtimeMs, old = new Date(2020, 1, 1); utimesSync(f, old, old)
  writeFileSync(join(dir, 'assets', 'a'.repeat(32) + '.mp4'), 'فيديو'); await doc('جديدة', 'بعد النسخة'); await until(() => statSync(join(box, day + '.zip')).mtimeMs > z && existsSync(join(box, 'assets', 'a'.repeat(32) + '.mp4'))); assert(statSync(f).mtimeMs < t - 1e9)
  await wait(4000); const last = statSync(join(box, day + '.zip')).mtimeMs; await wait(4000); assert.equal(statSync(join(box, day + '.zip')).mtimeMs, last, 'works although nothing changed')
})
await ok('a disk that is away is said, nothing is made in its place, and it catches up later', async () => {
  renameSync(disk, disk + 'x'); await doc('والقرص غائب', 'كلام'); await wait(3500); assert(!existsSync(disk)); await open(); await p.waitForSelector('.backup .warn:has-text("غير متصل")'); assert(await p.isDisabled('.backup .pri')); await shot('b-away'); await k.press('Escape')
  const z = statSync(join(disk + 'x', box.slice(disk.length), day + '.zip')).mtimeMs; renameSync(disk + 'x', disk); await until(() => statSync(join(box, day + '.zip')).mtimeMs > z)
})
let lost, kept
await ok('restore: the lost comes back, newer work stays, the older joins the earlier versions', async () => {
  lost = titled('جديدة').id; kept = titled('تقرير').id; await wait(3000)
  await open(); await p.click('.backup button:has-text("أوقفها")'); await p.waitForSelector('.backup .pri:has-text("اختر المكان")'); assert(existsSync(join(box, day + '.zip'))); await k.press('Escape')
  await p.click('.side a:has(span:text-is("جديدة"))'); await p.click('.top [aria-label="خيارات الصفحة"]'); await p.click('.menu .danger'); await p.click('.side a[href="#trash"]'); await p.click('.binrow [aria-label="احذفها نهائياً"]'); await p.click('.menu .danger'); await until(() => !titled('جديدة'))
  await p.click('.side a:has(span:text-is("تقرير"))'); await p.click('.prose .ProseMirror'); await k.press('Control+End'); await k.type(' وعمل أحدث'); await until(() => J(titled('تقرير')).includes('وعمل أحدث')); rmSync(join(dir, 'assets', 'a'.repeat(32) + '.mp4'))
  await open(); place(disk); await p.click('.backup button:has-text("ابحث في مكان آخر")'); await p.waitForSelector('.days button:has-text("Kashkool backup")'); await idle(); await shot('b-days'); await p.click('.days button:has-text("Kashkool backup")')
  await p.waitForSelector('.toast:has-text("صفحات عادت: 1")'); await shot('b-done'); assert(J(titled('جديدة').body).includes('بعد النسخة')); assert.equal(titled('جديدة').id, lost); assert(J(titled('تقرير')).includes('وعمل أحدث')); assert.equal(readdirSync(join(dir, 'versions', kept)).length, 1); assert(existsSync(join(dir, 'assets', 'a'.repeat(32) + '.mp4')))
  await p.click('.side a:has(span:text-is("جديدة"))'); assert((await p.textContent('.prose')).includes('بعد النسخة'))
})
await ok('restore takes what is newer there, and mends a damaged page', async () => {
  const id = titled('والقرص غائب').id, f = join(dir, 'pages', kept + '.json'), old = JSON.parse(readFileSync(f, 'utf8')); await wait(600)
  writeFileSync(f, J({ ...old, updated: 1000, title: 'نسخة قديمة جداً' })); writeFileSync(join(dir, 'pages', id + '.json'), '{"id": مقطوع')
  await a.stop(); a = await start(PORT + 1); p = a.page; k = p.keyboard; await p.waitForSelector('.toast:has-text("تعذّرت قراءة")'); await p.click('.toast button'); await p.waitForSelector('.backup h2'); await p.click('.backup button:has-text("ابحث في مكان آخر")'); await p.click('.days button:has-text("Kashkool backup")')
  await p.waitForSelector('.toast:has-text("حلّت محلها نسخ أحدث: 1")'); assert(J(titled('والقرص غائب').body).includes('كلام')); assert(titled('تقرير')); assert(existsSync(join(dir, 'pages', id + '.json.bad'))); assert(!titled('نسخة قديمة جداً'))
})
await ok('a new computer: an empty library gets everything', async () => {
  await a.stop(); for (const d of ['pages', 'assets', 'versions', 'backups']) rmSync(join(dir, d), { recursive: true, force: true }); writeFileSync(join(box, 'assets', 'bad.exe'), 'x'); mkdirSync(join(disk, 'غيره'))
  a = await start(PORT + 2); p = a.page; k = p.keyboard; await wait(500); await open(); await p.click('.backup button:has-text("ابحث في مكان آخر")'); await p.click('.days button:has-text("Kashkool backup")'); await p.waitForSelector('.toast:has-text("صفحات عادت")')
  for (const t of ['تقرير', 'جديدة', 'والقرص غائب']) assert(titled(t), t); assert.equal(readdirSync(join(dir, 'assets')).length, 6); await p.waitForSelector('.side a:has(span:text-is("جديدة"))')
})
console.log(n, 'passed   page errors:', a.errors)
await a.stop(); cleanup(); rmSync(disk, { recursive: true, force: true }); process.exit()
