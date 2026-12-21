// The Windows side: tray, second start, quick note, link cards, PDF, clean exit.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, readdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { start, cleanup, dir, exe, pages } from './app.mjs'
const a = await start(), p = a.page, sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(500)
const win = (what, text = '') => { const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(import.meta.dirname, 'win.ps1'), '-Id', a.proc.pid, '-Do', what, '-Text', text || 'x'], { encoding: 'utf8' }); if (r.stderr) console.log(r.stderr.slice(0, 400)); return r.stdout.trim() }
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const asked = []
const srv = createServer((q, s) => q.url === '/old' ? s.setHeader('content-type', 'text/html').end(Buffer.concat([Buffer.from('<meta charset=windows-1256><title>'), Buffer.from([0xE3, 0xCD, 0xE3, 0xCF]), Buffer.from('</title>')])) : q.url.startsWith('/s?') ? (asked.push(decodeURIComponent(q.url)), s.end(q.url.includes('nowhere') ? '[]' : '[{"lat":"26.2235","lon":"50.5876","name":"المنامة"}]')) : q.url.startsWith('/t/') ? (asked.push(q.url), s.end(png)) : q.url === '/i.png' ? s.setHeader('content-type', 'image/png').end(png) : s.setHeader('content-type', 'text/html; charset=utf-8').end('<meta content="وصف &amp; تجربة" property="og:description"><meta property="og:title" content="عنوان الموقع"><meta property="og:image" content="/i.png"><title>x</title>')).listen(0, '127.0.0.1')
await new Promise(r => srv.on('listening', r))
await p.evaluate(u => { const d = new DataTransfer(); d.setData('text/plain', u); document.querySelector('.board').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true })) }, `http://127.0.0.1:${srv.address().port}/`)
await p.waitForFunction(() => document.querySelector('.card.link')?.innerText.includes('وصف & تجربة') && document.querySelector('.card.link img')?.naturalWidth === 1, null, { timeout: 5000 }); console.log('ok   link card with title, text and picture')
await p.evaluate(u => { const d = new DataTransfer(); d.setData('text/plain', u); document.querySelector('.board').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true })) }, `http://127.0.0.1:${srv.address().port}/old`)
await p.waitForFunction(() => [...document.querySelectorAll('.card.link b')].some(b => b.textContent === '\u0645\u062d\u0645\u062f'), null, { timeout: 5000 }); console.log('ok   old Arabic encoding is read')
writeFileSync(join(dir, 'map.json'), JSON.stringify({ tiles: `http://127.0.0.1:${srv.address().port}/t`, search: `http://127.0.0.1:${srv.address().port}/s` }))
const map = async q => { await p.click('.tools [data-k=map]'); await p.keyboard.type(q); await p.keyboard.press('Enter') }, maps = () => pages().flatMap(x => x.body.cards ?? []).filter(c => c.t === 'map')
await map('المنامة'); await p.waitForFunction(() => document.querySelector('.card.map img')?.naturalWidth === 640, null, { timeout: 5000 }); await sleep(500); assert.equal(maps()[0].name, 'المنامة'); assert(asked.some(x => x.startsWith('/t/15/'))); assert.equal(maps()[0].lat, '26.2235')
await p.click('.selbar [aria-label="صغّر الخريطة"]'); await sleep(700); assert.equal(maps()[0].zoom, 14); const tiles = asked.length
await map('https://www.google.com/maps/place/Bahrain+Fort/@26.2333,50.5200,17z/data=!3m1!4b1!4m6!3m5!8m2!3d26.2334!4d50.5206'); await sleep(900); assert.deepEqual([maps()[1].lat, maps()[1].lon, maps()[1].name], ['26.2334', '50.5206', 'Bahrain Fort']); assert(asked.slice(tiles).every(x => x.startsWith('/t/')))
await map('nowhere'); await p.waitForSelector('.toast:has-text("لم أجد هذا المكان")'); console.log('ok   map by name and by link, farther, unknown place')
console.log('note window:', win('note', 'فكرة من الملاحظة السريعة')); await sleep(800)
assert(pages().find(x => x.title === 'الوارد').body.content[0].content[0].text === 'فكرة من الملاحظة السريعة'); console.log('ok   quick note lands in the inbox')
await p.evaluate(() => { location.hash = [...document.querySelectorAll('.side .row a')].find(x => x.innerText.includes('أفكار')).hash }); await p.waitForSelector('.sheet')
await p.click('.top .ib >> nth=4'); await p.click('.menu button:has-text("بي دي إف")'); await sleep(1500)
assert(readFileSync(join(dir, 'test.pdf')).subarray(0, 4).toString() === '%PDF'); console.log('ok   pdf')
{ // a whole board, far cards too, on one sheet
  await p.evaluate(() => document.querySelector('.toast')?.remove())
  await p.evaluate(() => document.documentElement.dataset.theme = 'dark'); const more = p.locator('.top [aria-label="خيارات الصفحة"]'); await p.click('.side a:has-text("ابدأ هنا")'); await sleep(400); await more.click(); await p.click('.menu button:has-text("بي دي إف")'); await p.waitForSelector('.toast:has-text("حُفظ")')
  const t = readFileSync(join(dir, 'test.pdf')); assert.equal((t.toString('latin1').match(/\/Type ?\/Page\b/g) ?? []).length, 1); if (process.argv[2]) copyFileSync(join(dir, 'test.pdf'), join(process.argv[2], 'board.pdf')); assert.equal(await p.evaluate(() => document.querySelector('.board').style.cssText), ''); await p.keyboard.press('Alt+ArrowLeft'); await p.evaluate(() => history.back()); await sleep(400); if (!await p.locator('.prose .ProseMirror').count()) { await p.keyboard.press('Control+n'); await sleep(300) }; console.log('ok   board as one sheet')
}
win('lang'); await sleep(500); assert.equal(a.proc.exitCode, null); await p.evaluate(() => 1); console.log('ok   switching the keyboard between Arabic and English')
win('close'); await sleep(400); assert.equal(win('visible'), 'False'); assert.equal(a.proc.exitCode, null); console.log('ok   X hides it, still running')
const t = performance.now(), two = spawn(exe, { env: { ...process.env, KASHKOOL_TEST: '1', KASHKOOL_DATA: dir } }); await new Promise(r => two.on('exit', r)); console.log('second start took', Math.round(performance.now() - t), 'ms'); await sleep(200)
assert.equal(win('visible'), 'True'); console.log('ok   second start brings back the same window')
const ps = spawnSync('powershell', ['-NoProfile', '-Command', `$all=Get-CimInstance Win32_Process; $ids=@(${a.proc.pid}); do {$n=$ids.Count; $ids=@($ids + ($all | ? {$ids -contains $_.ParentProcessId} | % ProcessId) | select -Unique)} while ($ids.Count -gt $n); [math]::Round((Get-Process -Id $ids -EA 0 | measure PrivateMemorySize64 -Sum).Sum/1MB)`], { encoding: 'utf8' }); console.log('private memory, all its processes (MB):', ps.stdout.trim())
await p.click('.prose .ProseMirror'); await p.keyboard.type('كلمة أخيرة'); const gone = new Promise(r => a.proc.on('exit', r)); win('quit'); await Promise.race([gone, sleep(6000)])
assert.equal(a.proc.exitCode, 0); assert(JSON.stringify(pages()).includes('كلمة أخيرة')); console.log('ok   quitting saves the last words')
console.log('files', readdirSync(dir), 'leftover tmp', readdirSync(join(dir, 'pages')).filter(f => f.endsWith('.tmp')).length, a.errors)
const z = await start((+process.env.PORT || 9377) + 2); await sleep(500); await z.page.keyboard.press('Control+n'); await z.page.keyboard.type('x'); await sleep(900)
assert.equal(readdirSync(join(dir, 'backups')).filter(f => f.endsWith('.zip')).length, 1); console.log('ok   backup taken before the first change of the day'); 
{ // the display engine dies: a new one takes its place, with everything that was written
  const ps = spawnSync('powershell', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "ParentProcessId=${z.proc.pid} and Name='msedgewebview2.exe'").ProcessId`], { encoding: 'utf8' }).stdout.trim(); assert(/^\d+$/.test(ps), ps)
  process.kill(+ps); let b; const t = Date.now(); while (!b && Date.now() - t < 150000) { await sleep(1000); try { b = await chromium.connectOverCDP(`http://127.0.0.1:${(+process.env.PORT || 9377) + 2}`) } catch {} }
  const q = b.contexts()[0].pages()[0]; await q.waitForSelector('.side .list .row'); assert.equal(z.proc.exitCode, null); console.log('ok   a dead display engine is replaced')
  // Windows shuts down while a word is still on its way to the disk
  await q.click('.side a:has-text("أفكار")'); await q.click('.prose .ProseMirror'); await q.keyboard.type('قبل الإطفاء'); spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(import.meta.dirname, 'win.ps1'), '-Id', z.proc.pid, '-Do', 'shutdown', '-Text', 'x']); assert(JSON.stringify(pages()).includes('قبل الإطفاء')); console.log('ok   shutting Windows down saves the last words')
}
await z.stop()
srv.close(); cleanup(); process.exit()
