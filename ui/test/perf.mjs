// Speed on a heavy library: 2,000 pages, a board of 1,000 cards (200 of them photos), a table of 5,000 rows.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { start, cleanup, dir } from './app.mjs'
const id = (p, i) => p + String(i).padStart(10 - p.length, '0')
const para = t => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })
const words = 'مشروع فكرة سوق منامة محرق تصميم فيديو مقهى بحر رحلة كتاب دراسة خطة موعد صورة لوحة قائمة عمل بيت طريق'.split(' ')
const text = (n, s) => Array.from({ length: n }, (_, i) => words[(i * 7 + s * 13) % words.length]).join(' ')
const page = p => writeFileSync(join(dir, 'pages', p.id + '.json'), JSON.stringify({ title: '', parent: null, order: 1, created: 1, updated: 1, ...p }))
mkdirSync(join(dir, 'pages'), { recursive: true })
for (let i = 0; i < 2000; i++) page({ id: id('doc', i), type: 'doc', title: text(3, i), parent: i % 20 ? id('doc', i - i % 20) : null, order: i, body: { type: 'doc', content: Array.from({ length: 12 }, (_, k) => para(text(30, i + k))) } })
const cards = Array.from({ length: 1000 }, (_, i) => {
  const c = { id: id('c', i), x: i % 40 * 320, y: Math.floor(i / 40) * 260, w: 270, z: 1, color: i % 9 }
  if (i % 5 === 0) return { ...c, t: 'image', r: 1.5, src: 'SRC' + i % 40, w: 280 }
  return { ...c, t: 'note', doc: { type: 'doc', content: i % 3 ? [para(text(22, i))] : [{ type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: text(2, i) }] }, { type: 'taskList', content: [1, 2, 3].map(k => ({ type: 'taskItem', attrs: { checked: k === 1 }, content: [para(text(4, i + k))] })) }] } }
})
const boardPage = { id: 'bigboard00', type: 'board', title: 'لوحة كبيرة', order: 0, body: { cards, lines: Array.from({ length: 300 }, (_, i) => ({ id: id('l', i), a: id('c', i * 3), b: id('c', i * 3 + 41) })) } }
page(boardPage)
page({ id: 'bigtable00', type: 'table', title: 'جدول كبير', order: 0.5, body: { view: 'table', cols: [{ id: 'title', name: 'الاسم', type: 'text', w: 280 }, { id: 'n', name: 'رقم', type: 'number', w: 120 }, { id: 's', name: 'حالة', type: 'select', w: 140, opts: [{ id: 'a', name: 'تم', color: 4 }, { id: 'b', name: 'جار', color: 2 }] }, { id: 'd', name: 'تاريخ', type: 'date', w: 140 }], rows: Array.from({ length: 5000 }, (_, i) => ({ id: id('r', i), c: { title: text(3, i), n: i * 37 % 991, s: i % 2 ? 'a' : 'b', d: '2026-12-' + String(i % 28 + 1).padStart(2, '0') } })) } })

page({ id: 'longdoc000', type: 'doc', title: 'صفحة طويلة', order: 0.6, body: { type: 'doc', content: Array.from({ length: 2000 }, (_, i) => para(text(25, i))) } })
let a = await start(), p = a.page
console.log('open with', 2002, 'pages: window to ready', a.ms, 'ms')
// Real photos: 40 different 4000x3000 pictures imported by the app's own code path would be slow to make here, so make them directly at the size boards use.
const srcs = await p.evaluate(async () => {
  const out = []
  for (let i = 0; i < 40; i++) {
    const c = new OffscreenCanvas(1000, 667), g = c.getContext('2d'), d = g.createImageData(1000, 667)
    for (let k = 0; k < d.data.length; k += 4) { d.data[k] = (k / 4000 + i * 20) % 256; d.data[k + 1] = (k / 900) % 256; d.data[k + 2] = Math.random() * 60 + 90; d.data[k + 3] = 255 }
    g.putImageData(d, 0, 0)
    const b = await c.convertToBlob({ type: 'image/webp', quality: .86 }), u = new Uint8Array(await b.arrayBuffer())
    let s = ''; for (let j = 0; j < u.length; j += 8192) s += String.fromCharCode(...u.subarray(j, j + 8192))
    out.push(await new Promise(r => { const n = 1e6 + i, wv = chrome.webview, f = e => { if (e.data.id === n) { wv.removeEventListener('message', f); r(e.data.data) } }; wv.addEventListener('message', f); wv.postMessage({ id: n, op: 'asset', ext: 'webp', data: btoa(s) }) }))
  }
  return out
})
for (const c of cards) if (c.t === 'image') c.src = 'https://assets.kashkool.example/' + srcs[+c.src.slice(3)]
await a.stop(); page(boardPage)
a = await start((+process.env.PORT || 9377) + 1); p = a.page; await p.waitForTimeout(500)

if (process.env.CSS) await p.evaluate(c => { const s = new CSSStyleSheet(); s.replaceSync(c); document.adoptedStyleSheets = [s] }, process.env.CSS)
await p.evaluate(() => { window.rec = async f => {
  const d = []; let on = true, last = performance.now(), long = 0
  const po = new PerformanceObserver(l => { for (const e of l.getEntries()) long = Math.max(long, e.duration) }); po.observe({ type: 'longtask' })
  requestAnimationFrame(function t(n) { d.push(n - last); last = n; on && requestAnimationFrame(t) })
  window.stopRec = () => { on = false; po.disconnect(); d.shift(); d.sort((x, y) => x - y); const q = k => +d[Math.min(d.length - 1, Math.floor(d.length * k))].toFixed(1); return { frames: d.length, median: q(.5), p95: q(.95), p99: q(.99), worst: q(1), over17ms: d.filter(x => x > 17.5).length, longTask: long } }
} })
const measure = async (name, f) => { await p.evaluate(() => { rec() }); await f(); console.log(name.padEnd(34), JSON.stringify(await p.evaluate(() => stopRec()))) }
const time = async (name, hash, sel) => console.log(name.padEnd(34), await p.evaluate(([h, s]) => new Promise(r => { const t = performance.now(); location.hash = h; (function f() { document.querySelector(s) ? requestAnimationFrame(() => r(Math.round(performance.now() - t) + ' ms')) : setTimeout(f) })() }), [hash, sel]))
await time('open a page', id('doc', 25), '.sheet .ProseMirror')
await p.evaluate(() => { localStorage.expanded = JSON.stringify([]) }); await p.click('.title'); await measure('typing in a title, 2000 pages', async () => { for (let i = 0; i < 25; i++) { await p.keyboard.press('a'); await p.waitForTimeout(40) } })
await time('open board, 1000 cards', 'bigboard00', '.card')
await p.waitForTimeout(800)
const fitZoom = () => p.textContent('.zoom')
console.log('zoom', await fitZoom(), 'cards on page', await p.locator('.card').count())
await measure('idle (screen refresh)', () => p.waitForTimeout(1000))
await p.mouse.move(500, 450)
const ctrl = async (dy, n) => { await p.keyboard.down('Control'); for (let i = 0; i < n; i++) { await p.mouse.wheel(0, dy); await p.waitForTimeout(40) } await p.keyboard.up('Control'); await p.waitForTimeout(350) }
await measure('zoom in from whole board', () => ctrl(-120, 9))
console.log('zoom', await fitZoom(), 'cards on page', await p.locator('.card').count())
await measure('wheel pan', async () => { for (let i = 0; i < 30; i++) { await p.mouse.wheel(i % 2 ? 120 : 0, 120); await p.waitForTimeout(45) } await p.waitForTimeout(200) })
const sweep = async (dx, dy, n) => { let [x, y] = [520, 450]; await p.mouse.move(x, y); await p.mouse.down({ button: 'middle' }); for (let i = 0; i < n; i++) { x += dx * (i < n / 2 ? 1 : -1); y += dy * (i < n / 2 ? 1 : -1); await p.mouse.move(x, y); await p.waitForTimeout(6) } await p.mouse.up({ button: 'middle' }) }
await measure('fast hand pan, back and forth', async () => { for (let i = 0; i < 4; i++) await sweep(i % 2 ? 14 : -14, i % 2 ? 9 : -9, 60) })
await p.keyboard.press('Control+0'); await p.waitForTimeout(500); console.log('zoom', await fitZoom(), 'cards on page', await p.locator('.card').count())
await measure('drag one card', async () => { const b = await p.evaluate(() => { const r = [...document.querySelectorAll('.card.note')].map(e => e.getBoundingClientRect()).find(r => r.left + 20 > 60 && r.left + 20 < 940 && r.top + 15 > 80 && r.top + 15 < 780); return [r.left + 20, r.top + 15] }); await p.mouse.move(...b); await p.mouse.down(); for (let i = 0; i < 120; i++) { await p.mouse.move(b[0] + Math.sin(i / 12) * 160, b[1] + Math.cos(i / 9) * 90); await p.waitForTimeout(6) } await p.mouse.up() })
if (process.env.CALM) await p.emulateMedia({ reducedMotion: 'reduce' }); await p.keyboard.press('Shift+Digit1'); await p.waitForTimeout(+(process.env.WAIT ?? 400))
await measure('pan with all 1000 visible', () => sweep(5, 3, 100))
await measure('drag all 1000 at once', async () => { await p.keyboard.press('Control+a'); const b = await p.evaluate(() => { const r = document.querySelector('.card.note').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] }); await p.mouse.move(...b); await p.mouse.down(); for (let i = 0; i < 80; i++) { await p.mouse.move(b[0] + i, b[1] + i / 2); await p.waitForTimeout(6) } await p.mouse.up() })
await p.keyboard.press('Control+z')
await time('open table, 5000 rows', 'bigtable00', '.tspace [data-row]')
await measure('scroll 5000 rows', async () => { await p.mouse.move(500, 500); for (let i = 0; i < 40; i++) { await p.mouse.wheel(0, 600); await p.waitForTimeout(25) } })
const tm = await p.evaluate(() => new Promise(r => { document.querySelector('.side .acts button').click(); const i = document.querySelector('.palette input'); i.value = 'موعد'; const t = performance.now(); i.dispatchEvent(new Event('input')); const t1 = performance.now() - t; i.value = 'موعد صوره'; i.dispatchEvent(new Event('input')); r([t1, performance.now() - t - t1].map(x => +x.toFixed(1))) }))
console.log('search 2002 pages: first, next (ms)', tm)
await p.keyboard.press('Escape')
const key = async (name, n = 25) => { const t = await p.evaluate(() => { window.ev = []; new PerformanceObserver(l => ev.push(...l.getEntries().filter(e => e.name === 'keydown').map(e => e.duration))).observe({ type: 'event', durationThreshold: 16 }) }); await measure(name, async () => { for (let i = 0; i < n; i++) { await p.keyboard.type('ك'); await p.waitForTimeout(40) } }); const e = await p.evaluate(() => ev.sort((a, b) => b - a).slice(0, 5)); console.log('   slowest key to screen (ms)', JSON.stringify(e)) }
await time('open document, 2000 paragraphs', 'longdoc000', '.sheet .ProseMirror p'); await p.waitForTimeout(400)
await p.locator('.sheet .ProseMirror > p').nth(3).click(); await key('typing in it')
await measure('scroll it', async () => { await p.mouse.move(500, 500); for (let i = 0; i < 40; i++) { await p.mouse.wheel(0, 600); await p.waitForTimeout(25) } })
await p.keyboard.press('Control+End'); await p.keyboard.press('Enter'); await p.keyboard.type('@'); await p.waitForSelector('.slash button'); await key('the @ list, 2000 pages', 6)
await p.keyboard.press('Escape'); await p.evaluate(() => { location.hash = 'bigboard00' }); await p.waitForTimeout(700); await p.keyboard.press('Escape'); await p.keyboard.press('Control+0'); await p.waitForTimeout(400); await p.click('.tools [data-k=note]'); await p.waitForSelector('.card.editing'); await key('typing in a card, 1000 cards'); await p.keyboard.press('Escape'); await p.keyboard.press('Escape')
await p.evaluate(() => { location.hash = 'bigtable00' }); await p.waitForSelector('.tpage'); for (const t of ['بطاقات', 'تقويم', 'جدول']) console.log('view'.padEnd(6), t, await p.evaluate(t => new Promise(r => { const b = [...document.querySelectorAll('.tabs button')].find(e => e.innerText.includes(t)), s = performance.now(); b.click(); requestAnimationFrame(() => setTimeout(() => r(Math.round(performance.now() - s)))) }), t), 'ms')
await p.click('.find'); await key('search inside 5000 rows', 6); await p.fill('.find', '')
const mem = async () => { const c = await p.context().newCDPSession(p); await c.send('HeapProfiler.collectGarbage'); const m = await c.send('Runtime.getHeapUsage'); await c.detach(); return Math.round(m.usedSize / 1e6) }
const m0 = await mem(); for (let r = 0; r < 4; r++) { for (const h of ['bigboard00', 'longdoc000', 'bigtable00']) { await p.evaluate(h => { location.hash = h }, h); await p.waitForTimeout(150) } for (let i = 0; i < 40; i++) { await p.evaluate(h => { location.hash = h }, id('doc', i + r * 40)); await p.waitForTimeout(20) } if (r % 1 === 0) console.log('memory after', (r + 1) * 43, 'page switches', await mem(), 'MB (was', m0 + ')') }
{ const c = await p.context().newCDPSession(p); await c.send('Performance.enable'); const t = async () => (await c.send('Performance.getMetrics')).metrics.find(x => x.name === 'TaskDuration').value; await p.waitForTimeout(1500); const x = await t(); await p.waitForTimeout(5000); console.log('busy while idle', ((await t() - x) / 5 * 100).toFixed(2) + '%') }
console.log('errors', a.errors)
if (process.argv[2]) { await p.keyboard.press('Escape'); await p.evaluate(() => { location.hash = 'bigboard00' }); await p.waitForTimeout(700); await p.screenshot({ path: process.argv[2] + '/perf.png' }) }
await a.stop(); cleanup(); process.exit()
