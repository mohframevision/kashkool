import { Copy, History, Undo2, X } from 'lucide'
import { T, fmtDate, h, ibtn, icon, toast, uid } from './util.js'
import { flush, host, newPage, pages, remap, restore, save, titleOf, trash, treeChanged } from './store.js'

const day = ms => {
  const d = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 864e5)
  return d < 1 ? T('اليوم', 'Today') : d < 2 ? T('أمس', 'Yesterday') : fmtDate(ms, { weekday: 'long', day: 'numeric', month: 'long', ...new Date(ms).getFullYear() !== new Date().getFullYear() && { year: 'numeric' } })
}
const time = ms => fmtDate(ms, { hour: 'numeric', minute: '2-digit' })
// What may still be pressed inside the preview: nothing that changes the page or opens another one.
const LOOK = '.zoomer button, [role=tab], [data-type=details] > button'
const APP = ['KeyK', 'KeyP', 'KeyN', 'KeyS', 'KeyL', 'Backslash', 'BracketLeft', 'BracketRight']

/** Earlier versions of a page: the list beside a look at each one. The look is a copy outside the library, so nothing in it can be saved. */
export function mountHistory(root, p, { mount, go }) {
  const box = h('div.oldview'), list = h('div.oldlist', { role: 'listbox', tabIndex: -1, 'aria-label': T('النسخ', 'Versions') })
  const back = h('button.pri', { disabled: true, onclick: bringBack }, icon(Undo2, 16), T('ارجع إلى هذه النسخة', 'Go back to this version'))
  const copy = h('button.tag', { disabled: true, onclick: asCopy }, icon(Copy, 14), T('افتحها صفحة منفصلة', 'Open it as a separate page'))
  root.append(h('div.old', box, h('aside.oldside', h('header', icon(History), h('b', T('النسخ السابقة', 'Earlier versions')), ibtn(X, T('أغلق', 'Close'), () => go(p.id))), list, h('footer', back, copy))))
  let view = null, at = 0, text = null, turn = 0, dead = false

  function show(v) {
    view?.destroy(); box.replaceChildren()
    view = mount(box, { ...v, id: uid(), view: undefined }) // a board is shown whole
    for (const e of box.querySelectorAll('[contenteditable]')) e.contentEditable = 'false'
    for (const e of box.querySelectorAll('input')) e.readOnly = true
  }
  async function pick(ms) {
    const mine = ++turn
    at = ms; text = null; back.disabled = copy.disabled = true
    for (const b of list.querySelectorAll('button')) { const on = +b.dataset.at === ms; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; if (on) b.focus() }
    if (!ms) return show(JSON.parse(JSON.stringify(p)))
    try {
      const t = await host('version', { page: p.id, at: ms })
      if (dead || mine !== turn) return // another one was picked meanwhile
      show(t); text = JSON.stringify(t); back.disabled = copy.disabled = false
    } catch { if (!dead && mine === turn) { view?.destroy(); view = null; box.replaceChildren(h('p.muted', T('تعذّرت قراءة هذه النسخة. جرّب نسخة أخرى.', 'This version could not be read. Try another one.'))) } }
    if (!dead && mine === turn) list.querySelector('[aria-selected=true]')?.focus()
  }
  async function bringBack() {
    const v = text && JSON.parse(text), name = `${day(at)} ${time(at)}`
    if (!v) return
    back.disabled = true
    // What is there now becomes a version itself before it is replaced.
    try { if (!(await flush()).every(Boolean)) throw 0; await host('keep', { page: p.id }) } catch { back.disabled = false; return toast(T('تعذّر الرجوع إلى هذه النسخة؛ لأن الصفحة الحالية لم تُحفظ بعد. جرّب مرة أخرى بعد قليل.', 'Nothing was changed, because the page as it is now could not be saved first. Try again in a moment.')) }
    if (dead || !pages.has(p.id)) return
    const was = { title: p.title, body: p.body, updated: p.updated }
    const woken = p.type === 'board' ? v.body.cards.map(c => c.t === 'page' && pages.get(c.page)).filter(q => q?.trashed && q.parent === p.id) : []
    woken.forEach(restore)
    const put = ({ title, body, updated }) => { Object.assign(p, { title, body, updated }); save(p, false); treeChanged(); go(p.id) }
    put({ ...v, updated: Date.now() })
    const stamp = p.updated
    toast(T(`رجعت الصفحة إلى نسخة ${name}`, `The page is back to ${name}`), { label: T('تراجع', 'Undo'), here: true, run: () => { if (p.updated === stamp) { woken.forEach(q => trash(q, true)); put(was) } else toast(T('تغيّرت الصفحة بعد الرجوع. ستجد ما قبله في النسخ السابقة.', 'The page has changed since. What was there before is in its earlier versions.')) } })
  }
  function asCopy() {
    const v = text && JSON.parse(text)
    if (!v) return
    const ids = new Map(p.type === 'board' ? [...v.body.cards, ...v.body.lines].map(x => [x.id, uid()]) : [])
    go(newPage(p.type, p.parent, { title: `${titleOf(v)} (${day(at)} ${time(at)})`, order: p.order + .5, body: remap(v.body, ids) }).id)
  }

  // ---- look, do not touch ----
  const mine = e => !e.target.closest?.('dialog, .pop, .side, .top, .toast, .oldside')
  const onPress = e => { if (mine(e) && !e.target.closest?.(LOOK)) { e.preventDefault(); e.stopImmediatePropagation() } }
  const onKey = e => {
    if (e.target.closest?.('dialog, .pop, .crumbs') || (e.ctrlKey && APP.includes(e.code))) return
    e.stopImmediatePropagation()
    const all = [...list.querySelectorAll('button')], i = all.findIndex(b => +b.dataset.at === at), step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (e.key === 'Escape') go(p.id)
    else if (step) { e.preventDefault(); const b = all[i + step]; if (b) pick(+b.dataset.at) }
    else if (box.contains(e.target) && e.key !== 'Tab') e.preventDefault()
  }
  const on = [...['pointerdown', 'mousedown', 'click', 'dblclick', 'contextmenu', 'dragstart', 'dragover', 'drop', 'paste', 'cut'].map(t => [t, onPress]), ['keydown', onKey]]
  on.forEach(([t, f]) => addEventListener(t, f, true))

  ;(async () => {
    await flush()
    const all = (await host('versions', { page: p.id }).catch(() => [])).filter(ms => ms !== p.updated)
    if (dead) return
    const b = (ms, label) => h('button', { role: 'option', 'data-at': ms, onclick: () => pick(ms) }, label)
    let last = ''
    list.append(b(0, T('الصفحة الآن', 'The page now')), ...all.flatMap(ms => { const d = day(ms), head = d !== last && h('h2', d); last = d; return [head, b(ms, time(ms))].filter(Boolean) }))
    if (!all.length) list.append(h('p.muted', T('لا توجد نسخ سابقة بعد. يحفظ كشكول نسخة تلقائياً كل عشر دقائق تقريباً في أثناء التعديل.', 'No earlier versions yet. Kashkool keeps one by itself about every ten minutes while you edit.')))
    pick(all[0] ?? 0)
  })()
  return { destroy() { dead = true; on.forEach(([t, f]) => removeEventListener(t, f, true)); view?.destroy() } }
}
