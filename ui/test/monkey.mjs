// Presses anything, anywhere, for a while, then checks that nothing broke. Run: OUT=stage PORT=9600 node test/monkey.mjs [seconds] [seed]
import assert from 'node:assert/strict'
import { start, cleanup, pages } from './app.mjs'
const secs = +(process.argv[2] ?? 120); let s = +(process.argv[3] ?? Date.now() % 1e6); const seed = s
const rnd = n => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor(s / 2147483648 * n) }, pick = a => a[rnd(a.length)]
let a = await start(), p = a.page, k = p.keyboard
// Nothing here may open a window, a file or the clipboard of the person at the computer.
const tame = () => { HTMLInputElement.prototype.showPicker = () => {}; const c = HTMLInputElement.prototype.click, d = HTMLAnchorElement.prototype.click; HTMLInputElement.prototype.click = function () { if (this.type !== 'file') c.call(this) }; HTMLAnchorElement.prototype.click = function () { if (!this.download) d.call(this) }; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => {} } }) }
await p.context().addInitScript(tame); await p.evaluate(tame)
if (process.env.EN) { await p.evaluate(() => { localStorage.lang = 'en'; location.reload() }).catch(() => {}); await p.waitForTimeout(800) }
const OFF = /مجلد ملفاتي|files folder|خريطة|^Map|النسخة الاحتياطية|Backup|بي دي إف|PDF|English|العربية/
const words = ['كلام ', 'قائمة', 'word ', '/', '@', '[[', '# ', '- ', '[] ', '> ', '"', '١٢٣', '12', ' ', 'https://a.invalid ', '😀', '**ب**']
const keys = ['Enter', 'Enter', 'Escape', 'Escape', 'Tab', 'Shift+Tab', 'Backspace', 'Delete', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Control+z', 'Control+z', 'Control+y', 'Control+d', 'Control+a', 'Control+n', 'Control+Shift+n', 'Control+k', 'Control+[', 'Control+]', 'Control+/', 'Control+Shift+ArrowUp', 'Control+Shift+ArrowDown', 'Shift+ArrowUp', 'Shift+Home', 'Control+Shift+1', 'Control+Shift+7', 'Control+Enter', 'z', 'Control+0', 'Control+\\', 'Control+b', 'Space', 'Home', 'End']
const count = {}, log = [], at = () => [rnd(1350) + 5, rnd(840) + 5]
const act = {
  key: async () => { const x = pick(keys); log.push('key ' + x); await k.press(x) },
  type: async () => { const x = pick(words); log.push('type ' + x); await k.type(x) },
  button: async () => {
    const r = await p.evaluate(([i, off]) => { const re = new RegExp(off), top = document.querySelector('.pop,dialog[open]'), all = [...(top ?? document).querySelectorAll('button,.tab,summary,input[type=checkbox]')].filter(e => { const b = e.getBoundingClientRect(), t = e.innerText + ' ' + (e.title ?? '') + ' ' + (e.ariaLabel ?? ''); return b.width && b.x >= 0 && b.y >= 0 && b.right < innerWidth + 1 && b.bottom < innerHeight + 1 && !re.test(t.trim()) && e.dataset.k !== 'map' }); const e = all[i % all.length]; if (!e) return null; const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2, (e.title || e.innerText || e.ariaLabel || e.className).slice(0, 40)] }, [rnd(1e6), OFF.source])
    if (r) { log.push('button ' + r[2]); await p.mouse.click(r[0], r[1]) }
  },
  click: async () => { const q = at(); log.push('click ' + q); if (await safe(q)) await p.mouse.click(...q, { modifiers: rnd(5) ? [] : ['Shift'] }) },
  dbl: async () => { const q = at(); log.push('dbl ' + q); if (await safe(q)) await p.mouse.dblclick(...q) },
  right: async () => { const q = at(); log.push('right ' + q); await p.mouse.click(...q, { button: 'right' }) },
  drag: async () => { const q = at(), z = at(); log.push(`drag ${q} ${z}`); if (!await safe(q)) return; await p.mouse.move(...q); await p.mouse.down(); await p.mouse.move((q[0] + z[0]) / 2, (q[1] + z[1]) / 2, { steps: 3 }); await p.mouse.move(...z, { steps: 3 }); await p.mouse.up() },
  wheel: async () => { log.push('wheel'); await p.mouse.move(...at()); if (rnd(2)) await k.down('Control'); await p.mouse.wheel(rnd(400) - 200, rnd(600) - 300); await k.up('Control') },
  side: async () => { const c = await p.locator('.side .list a').count(); if (!c || await p.locator('dialog[open]').count()) return; log.push('side'); await p.locator('.side .list a').nth(rnd(c)).click({ timeout: 800 }).catch(() => {}) },
}
const safe = q => p.evaluate(([x, y, off]) => { const e = document.elementFromPoint(x, y)?.closest('button,a,[data-k]'); return !e || !(new RegExp(off).test((e.innerText + ' ' + (e.title ?? '')).trim()) || e.dataset.k === 'map') }, [...q, OFF.source])
const plan = [...'kkkk'].map(() => 'key').concat(Array(3).fill('type'), Array(5).fill('button'), 'click', 'click', 'dbl', 'right', 'drag', 'drag', 'wheel', 'side')
const t0 = Date.now(); let n = 0, seen = 0
while (Date.now() - t0 < secs * 1000) {
  const x = pick(plan); count[x] = (count[x] ?? 0) + 1; n++
  await act[x]().catch(e => { log.push('! ' + e.message.split('\n')[0]) })
  const errs = a.errors.filter(e => !/ERR_|404|Failed to load/.test(e))
  if (errs.length > seen) { console.log('page error after', n, '\n ', errs.slice(seen).join('\n  '), '\n  last steps:', log.slice(-12).join(' → ')); seen = errs.length; process.exitCode = 1 }
}
await k.up('Shift'); await k.up('Control'); await p.evaluate(() => document.activeElement?.blur()); await k.press('Control+s'); await p.waitForTimeout(1500)
const all = pages(), broken = []
for (const q of all) {
  if (q.type !== 'board') continue
  const ids = q.body.cards.map(c => c.id), set = new Set(ids)
  if (set.size !== ids.length) broken.push('twice the same card in ' + q.id)
  for (const c of q.body.cards) { if (c.col && !set.has(c.col)) broken.push('card in a column that is gone ' + q.id); if (!c.col && !(Number.isFinite(c.x) && Number.isFinite(c.y) && c.w > 0)) broken.push('card without a place ' + JSON.stringify(c).slice(0, 200)) }
  for (const l of q.body.lines) if (!set.has(l.a) || !set.has(l.b)) broken.push('arrow to nothing ' + q.id)
}
const inApp = await p.evaluate(() => document.querySelectorAll('.side .list a').length)
await a.stop(); a = await start(+(process.env.PORT || 9377) + 1); p = a.page
const toast = await p.locator('.toast').count() ? await p.locator('.toast').innerText() : ''
for (const q of all.filter(q => !q.trashed)) { await p.evaluate(i => { location.hash = i }, q.id); await p.waitForTimeout(60); if (!await p.locator('.board,.sheet,.tpage').count()) broken.push('does not open ' + q.id) }
const late = a.errors.filter(e => !/ERR_|404|Failed to load/.test(e))
console.log(JSON.stringify({ seed, steps: n, count, pages: all.length, inApp, errors: seen, broken, afterRestart: late, toast }))
if (broken.length || late.length || /تعذّر/.test(toast)) process.exitCode = 1
await a.stop(); cleanup()
