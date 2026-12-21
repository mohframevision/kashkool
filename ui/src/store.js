import { ASSETS, T, norm, toast, uid, unfold } from './util.js'

// ---- bridge to the Windows side ----
const wv = window.chrome.webview
const waiting = new Map(), hostOps = {}
let seq = 0
wv.addEventListener('message', e => {
  const m = e.data
  if (m.op) return hostOps[m.op]?.(m)
  const w = waiting.get(m.id)
  waiting.delete(m.id)
  m.ok ? w?.[0](m.data) : w?.[1](new Error(m.error))
})
export const host = (op, args) => new Promise((ok, no) => { waiting.set(++seq, [ok, no]); wv.postMessage({ id: seq, op, ...args }) })
/** Copies files into the library on the Windows side, whatever their size. A file the browser has no path for is left out of the answer. */
export async function addFiles(files) {
  const got = await new Promise((ok, no) => { waiting.set(++seq, [ok, no]); wv.postMessageWithAdditionalObjects({ id: seq, op: 'files' }, files) })
  return got.map((g, i) => g && { ...g, src: ASSETS + g.src, kind: files[i].type.split('/')[0] }).filter(Boolean)
}
export const onHost = (op, fn) => { hostOps[op] = fn }

// ---- pages ----
/** page: {id, type:'doc'|'board'|'table', title, parent, order, pinned, trashed, created, updated, body} */
export const pages = new Map()
const subs = new Set()
/** Called when titles or the page tree change (not on every keystroke inside a page). */
export const onTree = fn => { subs.add(fn); return () => subs.delete(fn) }
let treeQ
export const treeChanged = () => { treeQ ??= requestAnimationFrame(() => { treeQ = null; subs.forEach(f => f()) }) }

export async function load() {
  const { pages: list, bad } = await host('load')
  for (const p of list) if (p.id && p.body) pages.set(p.id, p)
  return bad
}

const dirty = new Map(), failed = new Set()
let retry
/** Resolves to true once the page is on the disk. A page that could not be written is tried again until it is. */
function write(p) {
  clearTimeout(dirty.get(p.id)?.t)
  dirty.delete(p.id)
  return host('save', { page: p.id, json: JSON.stringify(p) }).then(() => { if (failed.delete(p.id) && !failed.size) toast(T('حُفظ كل شيء.', 'Everything is saved now.')); return true }, () => {
    if (!failed.has(p.id)) toast(T(`لم تُحفظ «${titleOf(p)}» بعد، وسأعيد المحاولة وحدي. تأكد من وجود مساحة في القرص، وأن الملف غير مفتوح في برنامج آخر.`, `“${titleOf(p)}” is not saved yet; I will keep trying. Check that the disk has space and that no other program is using the file.`), null, true)
    failed.add(p.id)
    retry ??= setTimeout(() => { retry = null; for (const id of failed) pages.has(id) ? dirty.has(id) || write(pages.get(id)) : failed.delete(id) }, 3000)
    return false
  })
}
export function save(p, touch = true) {
  if (!pages.has(p.id)) return // deleted for good while still open
  if (touch) p.updated = Date.now()
  cache.delete(p.id)
  // Shortly after the last change, and at least every 3 seconds while the changes go on.
  const now = performance.now(), d = dirty.get(p.id), since = d?.since ?? now
  clearTimeout(d?.t)
  dirty.set(p.id, { since, t: setTimeout(write, Math.max(0, Math.min(350, since + 3000 - now)), p) })
}
export const beforeFlush = new Set()
export const flush = () => { beforeFlush.forEach(f => f()); return Promise.all([...new Set([...dirty.keys(), ...failed])].map(id => !pages.has(id) || write(pages.get(id)))) }
onHost('save', flush)
onHost('flush', async () => { document.activeElement?.blur?.(); 
  if ((await flush()).every(Boolean)) return host('flushed')
  host('stay')
  toast(T('بقي كشكول مفتوحاً لأن بعض الصفحات لم تُحفظ بعد.', 'Kashkool stayed open because some pages are not saved yet.'), { label: T('أغلقه على أي حال', 'Quit anyway'), run: () => host('flushed') }, true)
})
addEventListener('pagehide', flush)

const empty = {
  doc: () => ({ type: 'doc', content: [{ type: 'paragraph' }] }),
  board: () => ({ cards: [], lines: [] }),
  table: () => {
    const opts = [[T('لم يبدأ', 'Not started'), 8], [T('جارٍ', 'In progress'), 2], [T('تم', 'Done'), 4]].map(([name, color]) => ({ id: uid(), name, color }))
    return { view: 'table', cols: [{ id: 'title', name: T('الاسم', 'Name'), type: 'text', w: 280 }, { id: uid(), name: T('الحالة', 'Status'), type: 'select', opts, w: 140 }, { id: uid(), name: T('التاريخ', 'Date'), type: 'date', w: 140 }], rows: [] }
  },
}
export const typeName = t => ({ doc: T('صفحة', 'Page'), board: T('لوحة', 'Board'), table: T('جدول', 'Table') })[t]
export const titleOf = p => p?.title || T('بلا عنوان', 'Untitled')

export function newPage(type, parent = null, init = {}) {
  const now = Date.now()
  const p = { id: uid(), type, title: '', parent, order: now, created: now, updated: now, body: empty[type](), ...init }
  pages.set(p.id, p)
  save(p)
  treeChanged()
  return p
}
export function tree() {
  const m = new Map()
  for (const p of pages.values()) {
    if (p.trashed) continue
    const k = pages.has(p.parent) && !pages.get(p.parent).trashed ? p.parent : null
    m.has(k) ? m.get(k).push(p) : m.set(k, [p])
  }
  for (const l of m.values()) l.sort((a, b) => a.order - b.order)
  return m
}
export function path(p) {
  const out = []
  for (let q = p; q && !out.includes(q); q = pages.get(q.parent)) out.unshift(q)
  return out
}
export function movePage(p, parent, order) {
  if (parent && path(pages.get(parent)).includes(p)) return
  p.parent = parent; p.order = order
  save(p, false); treeChanged()
}
/** A page goes to the trash with everything inside it, and comes back the same way. */
const inside = p => { const t = tree(), out = [p]; for (const q of out) out.push(...(t.get(q.id) ?? [])); return out }
export function trash(p, quiet) {
  if (p.trashed) return
  const at = Date.now(), all = inside(p)
  for (const q of all) { q.trashed = at; q.pinned = false; save(q, false) }
  treeChanged()
  if (!quiet) toast(T(`نُقلت «${titleOf(p)}» إلى المحذوفات`, `Moved “${titleOf(p)}” to trash`), { label: T('تراجع', 'Undo'), run: () => restore(p) })
}
export function restore(p) {
  if (!p.trashed) return
  const at = p.trashed
  for (const q of pages.values()) if (q === p || (q.trashed === at && path(q).includes(p))) { delete q.trashed; save(q, false) }
  treeChanged()
}
export function destroy(p) {
  clearTimeout(dirty.get(p.id)?.t); dirty.delete(p.id)
  pages.delete(p.id)
  host('delete', { page: p.id }).catch(() => toast(T('تعذّر حذف الصفحة من القرص، وقد تظهر مرة أخرى عند فتح كشكول. احذفها حينها من جديد.', 'The page could not be deleted from the disk and may come back next time. Delete it again then.')))
  treeChanged()
}
/** A copy of the data with ids replaced wherever they appear. */
export const remap = (x, ids) => JSON.parse(JSON.stringify(x).replace(/"([a-z0-9]{6,40})"/g, (m, id) => ids.has(id) ? `"${ids.get(id)}"` : m))
/** Copies a page with everything inside it; links between the copied pages point to the copies. */
export function duplicate(p, init = { title: titleOf(p) + T(' (نسخة)', ' (copy)'), parent: p.parent, order: p.order + .5 }) {
  const all = inside(p), ids = new Map(all.map(q => [q.id, uid()]))
  // Cards and lines get their own ids too: one day a card may move between the copy and the original.
  for (const q of all) if (q.type === 'board') for (const x of [...q.body.cards, ...q.body.lines]) ids.set(x.id, uid())
  return all.map(q => {
    return newPage(q.type, ids.get(q.parent), { id: ids.get(q.id), title: q.title, order: q.order, body: remap(q.body, ids), ...q.icon && { icon: q.icon }, ...q.tint && { tint: q.tint }, ...q === p && init })
  })[0]
}

// ---- search ----
/** Undo steps of the pages opened lately, so leaving a page and coming back does not lose the way back. */
const past = new Map()
export const recall = (p, now) => { const h = past.get(p.id); return h?.last === now ? h : { undo: [], redo: [] } }
export function remember(p, h) {
  if (!pages.has(p.id)) return // a look at an earlier version
  past.delete(p.id); past.set(p.id, { ...h, undo: h.undo.slice(-40) })
  if (past.size > 12) past.delete(past.keys().next().value)
}
/** True when every word is somewhere in what a person reads in this piece of data. */
export const says = (x, words) => { const t = norm([...JSON.stringify(x).matchAll(/"(?:text|title|desc|url|name)":("(?:[^"\\]|\\.)*")/g)].map(m => JSON.parse(m[1])).join(' ')); return words.every(w => t.includes(w)) }
export const wordsOf = q => norm(q).split(/\s+/).filter(Boolean)
const cache = new Map()
/** Text, folded text and outgoing page links of a page. Computed once, dropped when the page is saved. */
export function info(p) {
  let c = cache.get(p.id)
  if (c) return c
  const links = new Set(), out = []
  const walk = n => {
    if (Array.isArray(n)) return n.forEach(walk)
    if (!n || typeof n !== 'object') return
    if (n.type === 'pageLink') links.add(n.attrs.page)
    if (n.t === 'page') links.add(n.page)
    for (const k in n) {
      const v = n[k]
      if (typeof v === 'object') walk(v)
      else if (typeof v === 'string' && (k === 'text' || k === 'title' || k === 'desc' || k === 'url' || k === 'name')) out.push(v)
    }
  }
  if (p.type === 'table') {
    const names = new Map(p.body.cols.flatMap(c => c.opts ?? []).map(o => [o.id, o.name]))
    for (const r of p.body.rows) { out.push(Object.values(r.c).flat().filter(v => typeof v === 'string' || typeof v === 'number').map(v => names.get(v) ?? v).join(' ')); walk(r.doc) }
  }
  else walk(p.body)
  const text = out.join(' ')
  cache.set(p.id, c = { text, folded: norm(text), title: norm(p.title), links })
  return c
}
// ponytail: linear scan of every page in memory; fine for thousands of pages, switch to an index if it ever passes ~30 ms
export function search(q, limit = 40) {
  const words = wordsOf(q), res = []
  for (const p of pages.values()) {
    if (p.trashed) continue
    const i = info(p)
    if (!words.every(w => i.title.includes(w) || i.folded.includes(w))) continue
    const t = words.every(w => i.title.includes(w))
    let snip = ''
    if (words.length) {
      const at = i.folded.indexOf(words[0])
      if (at >= 0) { const n = unfold(i.text, at); snip = (n > 30 ? '…' : '') + i.text.slice(Math.max(0, n - 30), n + 90) }
    }
    res.push({ p, snip, score: (t ? 2 : 0) + (words.length && i.title.startsWith(words[0]) ? 1 : 0) })
  }
  return res.sort((a, b) => b.score - a.score || b.p.updated - a.p.updated).slice(0, limit)
}
export const backlinks = p => [...pages.values()].filter(q => q !== p && !q.trashed && info(q).links.has(p.id))

// ---- images ----
const b64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => no(r.error); r.readAsDataURL(blob) })
const THUMB = 1000
/** Keeps the original, plus a light copy for boards so a wall of camera photos still moves smoothly. */
export async function importImage(file) {
  const ext = (file.type.split('/')[1] || '').replace('jpeg', 'jpg')
  const bmp = await createImageBitmap(file)
  const { width: w, height: hh } = bmp
  const src = ASSETS + await host('asset', { ext, data: await b64(file) })
  let thumb = src
  const k = THUMB / Math.max(w, hh)
  if (k < .8 && ext !== 'gif') {
    const c = new OffscreenCanvas(Math.round(w * k), Math.round(hh * k))
    const g = c.getContext('2d')
    g.imageSmoothingQuality = 'high'
    g.drawImage(bmp, 0, 0, c.width, c.height)
    thumb = ASSETS + await host('asset', { ext: 'webp', data: await b64(await c.convertToBlob({ type: 'image/webp', quality: .86 })) })
  }
  bmp.close()
  return { src, thumb, r: w / hh, w }
}
export async function importImages(files) {
  const out = []
  if ([...files].some(f => !f.type.startsWith('image/'))) toast(T('يقبل كشكول الصور فقط، ولم تُضف الملفات الأخرى.', 'Only images can be added; other files were left out.'))
  for (const f of files) if (f.type.startsWith('image/')) {
    try { out.push(await importImage(f)) } catch { toast(T(`تعذّرت قراءة الصورة «${f.name}». جرّب صيغة أخرى.`, `Could not read the image “${f.name}”. Try another format.`)) }
  }
  return out
}
export const pickImages = () => new Promise(res => {
  const i = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', multiple: true })
  i.onchange = () => res(importImages(i.files)); i.oncancel = () => res([])
  i.click()
})
