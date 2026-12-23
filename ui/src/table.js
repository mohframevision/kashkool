import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Calendar, CheckSquare, ChevronLeft, ChevronRight, CircleDot, Columns3, Copy, Download, Ellipsis, Filter, Hash, Link2, PanelRightOpen, Pencil, Plus, Table as TableIcon, Tags, Trash2, Type, Upload, X } from 'lucide'
import { T, ask, closePopup, fmtDate, h, ibtn, icon, isTyping, lang, menu, norm, popup, popupOpen, toast, uid } from './util.js'
import { titleField, writer } from './doc.js'
import { focusAt, textDoc } from './editor.js'
import { host, recall, remember, save, says } from './store.js'
import { parseCsv, toCsv } from './csv.js'

const ROW = 38
const TYPES = { text: [Type, T('نص', 'Text')], number: [Hash, T('رقم', 'Number')], select: [CircleDot, T('خيار واحد', 'Select')], tags: [Tags, T('وسوم', 'Tags')], date: [Calendar, T('تاريخ', 'Date')], check: [CheckSquare, T('خانة اختيار', 'Checkbox')], url: [Link2, T('رابط', 'Link')] }
const collator = new Intl.Collator(lang, { numeric: true, sensitivity: 'base' })
const day = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const asDate = s => /^\d{4}-\d\d-\d\d$/.test(s ?? '') ? new Date(s + 'T00:00') : null
const num = n => new Intl.NumberFormat('en', { maximumFractionDigits: 6 }).format(n)

// A press on the mouse ends the writing in a cell; the table is redrawn only after the click has landed, or it would land on nothing.
let pressed = false
addEventListener('pointerdown', () => { pressed = true }, true)
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => { pressed = false }, true)
const MONTHS = ['يناير', 'فبراير', 'مارس', 'ابريل', 'مايو', 'يونيو', 'يوليو', 'اغسطس', 'سبتمبر', 'اكتوبر', 'نوفمبر', 'ديسمبر']
/** 2026-12-16, 16/12/2026 (day first, as written here), 5 يونيو 2026, ٥/٦/٢٠٢٦, and whatever the browser reads in English. */
export function readDate(s) {
  s = norm(s.trim()).replace(/[\s,،]+\d{1,2}:\d\d.*$/, '') // the hour is not kept, but the day must not be read the American way because of it
  if (asDate(s)) return isNaN(asDate(s)) ? undefined : s
  let m = s.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/), [, d, n, y] = m ?? []
  if (m && +n > 12) [d, n] = [n, d]
  if (!m && (m = s.match(/^(\d{1,2})\s+(\S+)\s+(\d{4})$/))) { [, d, n, y] = m; n = MONTHS.indexOf(n) + 1 }
  if (m && +n) { const t = new Date(y, n - 1, d); return t.getMonth() === n - 1 && t.getDate() === +d ? day(t) : undefined }
  const t = /\d{4}/.test(s) && /[a-z/-]/.test(s) ? new Date(s) : NaN
  return isNaN(t) ? undefined : day(t)
}

export function mountTable(root, p) {
  const b = p.body
  let drawnOn, quick = '', month = new Date(), peek = null, rows = []
  const col = id => b.cols.find(c => c.id === id)
  /** The first colour no option uses yet, so two statuses never look alike while there is a choice. */
  const tint = c => [1, 2, 3, 4, 5, 6, 7, 8].find(k => !c.opts.some(o => o.color === k)) ?? c.opts.length % 8 + 1
  const opt = (c, id) => c.opts?.find(o => o.id === id)

  // ---------- history ----------
  const state = () => JSON.stringify([b.cols, b.rows])
  let last = state(), dead = false
  const { undo: undoS, redo: redoS } = recall(p, last)
  function commit(redraw = true) {
    const now = state()
    if (now !== last) { undoS.push(last); if (undoS.length > 50) undoS.shift(); redoS.length = 0; last = now }
    save(p)
    if (redraw) refresh()
  }
  function refresh() {
    if (!pressed) return draw()
    addEventListener('pointerup', () => setTimeout(() => { if (!dead && !frame.querySelector('.td.ed')) draw() }, 1), { once: true, capture: true })
  }
  /** What was typed in the details of a row becomes a step of its own, so undoing something else cannot take it away. */
  let pause
  function settle() {
    clearTimeout(pause)
    const now = state()
    if (now !== last) { undoS.push(last); if (undoS.length > 50) undoS.shift(); redoS.length = 0; last = now; save(p) }
  }
  const undoLast = () => { const now = last; return { label: T('تراجع', 'Undo'), here: true, run: () => !dead && last === now && travel(undoS, redoS) } }
  function travel(from, to) {
    closePeek(); settle()
    if (!from.length) return
    to.push(last); last = from.pop()
    ;[b.cols, b.rows] = JSON.parse(last)
    save(p); draw()
  }

  // ---------- values ----------
  function shown(c, r) {
    const v = r.c[c.id]
    if (v == null || v === '') return ''
    if (c.type === 'select') return opt(c, v)?.name ?? ''
    if (c.type === 'tags') return v.map(i => opt(c, i)?.name).filter(Boolean).join(', ')
    if (c.type === 'date') return v
    if (c.type === 'check') return v ? '1' : ''
    return String(v)
  }
  function fromText(c, s) {
    s = s.trim()
    if (!s) return undefined
    const pick = n => { let o = c.opts.find(o => norm(o.name) === norm(n)); if (!o) c.opts.push(o = { id: uid(), name: n, color: tint(c) }); return o.id }
    if (c.type === 'number') { const n = Number(s.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[,٬]/g, '').replace('٫', '.')); return Number.isFinite(n) ? n : undefined }
    if (c.type === 'select') return pick(s)
    if (c.type === 'tags') return s.split(/[,،]/).map(x => x.trim()).filter(Boolean).map(pick)
    if (c.type === 'check') return /^(1|true|yes|نعم|تم|x|✓)$/i.test(s) || undefined
    if (c.type === 'date') return readDate(s)
    return s
  }
  function visible() {
    let out = b.rows
    const f = b.filter, fc = f && col(f.col)
    if (fc) out = out.filter(r => { const v = r.c[fc.id]; return fc.type === 'check' ? !!v === f.val : fc.type === 'tags' ? v?.includes(f.val) : (v ?? null) === f.val })
    if (quick) { const q = norm(quick); out = out.filter(r => b.cols.some(c => norm(shown(c, r)).includes(q))) }
    const s = b.sort, sc = s && col(s.col)
    if (sc) {
      const key = new Map(out.map(r => [r, sc.type === 'number' ? r.c[sc.id] ?? null : sc.type === 'select' ? sc.opts.findIndex(o => o.id === r.c[sc.id]) : shown(sc, r)]))
      out = [...out].sort((x, y) => {
        const a = key.get(x), z = key.get(y), ea = a == null || a === '' || a === -1, ez = z == null || z === '' || z === -1
        if (ea || ez) return ea - ez // empty values stay at the bottom either way
        return (typeof a === 'number' ? a - z : collator.compare(a, z)) * s.dir
      })
    }
    return out
  }
  const chip = o => h('span.chip.k' + (o.color ?? 0), { dir: 'auto' }, o.name)
  function face(c, r) {
    const v = r.c[c.id]
    if (c.type === 'check') return h('i.box' + (v ? '.on' : ''), { role: 'checkbox', 'aria-checked': String(!!v), 'aria-label': c.name })
    if (v == null || v === '') return null
    if (c.type === 'select') { const o = opt(c, v); return o && chip(o) }
    if (c.type === 'tags') return v.map(i => opt(c, i)).filter(Boolean).map(chip)
    if (c.type === 'date') return h('span', asDate(v) ? fmtDate(asDate(v)) : v)
    if (c.type === 'number') return h('span.num', { dir: 'ltr' }, num(v))
    if (c.type === 'url') return h('a', { dir: 'ltr', href: v, onclick: e => { e.preventDefault(); e.stopPropagation(); host('open', { url: /^[a-z]+:/i.test(v) ? v : 'https://' + v }) } }, v.replace(/^https?:\/\//, ''))
    return h('span', { dir: 'auto' }, String(v))
  }

  // ---------- editing one value ----------
  const set = (r, c, v) => { if (v == null || v === '' || (Array.isArray(v) && !v.length)) delete r.c[c.id]; else r.c[c.id] = v; r.u = Date.now(); commit() }
  const lostOnes = list => list.length && toast(T(`لم أستطع قراءة «${list[0]}» هنا، فبقيت القيمة كما كانت.`, `Could not read “${list[0]}” here, so the value was left as it was.`))
  function edit(el, c, r, next) {
    if (c.type === 'check') return set(r, c, r.c[c.id] ? undefined : true)
    if (c.type === 'select' || c.type === 'tags') return options(el, c, r, next)
    let done = false
    const opener = el.querySelector('.opener')
    const i = h('input', { type: c.type === 'date' ? 'date' : 'text', value: String(r.c[c.id] ?? '').replace(/\r\n?|\n/g, ' '), dir: c.type === 'url' || c.type === 'number' ? 'ltr' : 'auto', 'aria-label': c.name, inputMode: c.type === 'number' ? 'decimal' : 'text' })
    const was = i.value
    const end = (keep, dir) => { if (done) return; done = true; if (i.value === was) keep = false; const v = fromText(c, i.value); if (keep && v === undefined && i.value.trim()) { keep = false; lostOnes([i.value.trim()]) } keep && v !== r.c[c.id] ? set(r, c, v) : refresh(); if (pressed) { el.classList.remove('ed'); el.replaceChildren(...[face(c, r), opener].flat().filter(Boolean)) } if (dir) next?.(dir) }
    i.addEventListener('blur', () => end(true))
    i.addEventListener('keydown', e => {
      if (e.isComposing) return
      if (e.key === 'Enter') { e.preventDefault(); end(true, 'down') }
      else if (e.key === 'Tab') { e.preventDefault(); end(true, e.shiftKey ? 'prev' : 'next') }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); const g = el.closest('.tgrid'); end(false); g && grid.focus({ preventScroll: true }) }
    })
    el.replaceChildren(i)
    el.classList.add('ed')
    i.focus(); if (c.type !== 'date') i.select()
  }
  function options(el, c, r, next) {
    const box = el.getBoundingClientRect(), spot = { getBoundingClientRect: () => box } // the cell itself is redrawn while the list is open
    const multi = c.type === 'tags', list = h('div.opts')
    const input = h('input', { placeholder: T('ابحث أو أنشئ خياراً', 'Find or create an option'), 'aria-label': c.name, dir: 'auto' })
    const has = o => multi ? r.c[c.id]?.includes(o.id) : r.c[c.id] === o.id
    const toggle = o => {
      const v = multi ? has(o) ? r.c[c.id].filter(i => i !== o.id) : [...r.c[c.id] ?? [], o.id] : has(o) ? undefined : o.id
      if (!multi) closePopup()
      set(r, c, v)
      input.value = ''; fill()
    }
    const fill = () => {
      const q = norm(input.value.trim()), m = c.opts.filter(o => norm(o.name).includes(q))
      const add = q && !c.opts.some(o => norm(o.name) === q)
      list.replaceChildren(...m.map(o => h('div.opt', h('button', { type: 'button', className: has(o) ? 'on' : '', onclick: () => toggle(o) }, chip(o)),
        ibtn(Pencil, T('عدّل الاسم', 'Rename'), async () => { const n = await ask(spot, { value: o.name, label: T('اسم الخيار', 'Option name') }); if (n) { o.name = n; commit() } }),
        ibtn(Trash2, T('احذف الخيار', 'Delete option'), () => { c.opts = c.opts.filter(x => x !== o); for (const x of b.rows) { const v = x.c[c.id]; if (v === o.id) delete x.c[c.id]; else if (Array.isArray(v)) x.c[c.id] = v.filter(i => i !== o.id) } commit(); fill() }))),
      ...add ? [h('button.mk', { type: 'button', onclick: create }, T('أنشئ ', 'Create '), chip({ name: input.value.trim(), color: tint(c) }))] : [])
    }
    const create = () => { const o = { id: uid(), name: input.value.trim(), color: tint(c) }; c.opts.push(o); toggle(o) }
    input.addEventListener('input', fill)
    input.addEventListener('keydown', e => { if (e.key === 'Tab' && next) { e.preventDefault(); closePopup(); return next(e.shiftKey ? 'prev' : 'next') } if (e.key !== 'Enter') return; e.preventDefault(); list.querySelector('.mk') ? create() : list.querySelector('.opt button')?.click() })
    fill()
    popup(el, h('div.optpop', input, list))
    input.focus()
  }

  // ---------- rows and columns ----------
  function addRow(init = {}, show) {
    const r = { id: uid(), c: { ...init } }
    const f = b.filter, fc = f && col(f.col)
    if (fc && f.val != null && f.val !== false) r.c[fc.id] ??= fc.type === 'tags' ? [f.val] : f.val // a new row must not vanish behind the filter
    if (quick) { quick = ''; find.value = '' }
    b.rows.push(r)
    commit()
    if (show) openPeek(r)
    return r
  }
  function delRow(r) {
    if (peek?.r === r) closePeek()
    settle()
    b.rows = b.rows.filter(x => x !== r)
    commit()
    toast(T('حُذف الصف', 'Row deleted'), undoLast())
  }
  const dupRow = r => { b.rows.splice(b.rows.indexOf(r) + 1, 0, { ...structuredClone(r), id: uid() }); commit() }
  async function addCol(at) {
    menu(at, Object.entries(TYPES).map(([type, [i, label]]) => ({ icon: i, label, run: () => {
      const c = { id: uid(), name: label, type, w: 160 }
      if (type === 'select' || type === 'tags') c.opts = []
      b.cols.push(c); commit()
      rename(c, head.querySelector(`[data-col="${c.id}"]`) ?? at)
    } })))
  }
  async function rename(c, at) { const n = await ask(at, { value: c.name, label: T('اسم العمود', 'Column name') }); if (n) { c.name = n; commit() } }
  function setType(c, type) {
    const old = b.rows.map(r => [r, shown(c, r)])
    c.type = type
    if (type === 'select' || type === 'tags') c.opts ??= []
    let lost = 0
    for (const [r, s] of old) { const v = fromText(c, s); if (v === undefined) { if (s && type !== 'check') lost++; delete r.c[c.id] } else r.c[c.id] = v }
    commit()
    if (lost) toast(T(`حُذفت قيم لا تناسب النوع الجديد، وعددها: ${lost}`, `Values that do not fit the new type were removed: ${lost}`), undoLast())
  }
  function colMenu(c, at) {
    const i = b.cols.indexOf(c), fixed = c.id === 'title', rtl = lang === 'ar'
    const swap = d => () => { b.cols.splice(i, 1); b.cols.splice(i + d, 0, c); commit() }
    menu(at, [
      { icon: Pencil, label: T('غيّر الاسم', 'Rename'), run: () => rename(c, at) },
      { icon: ArrowUp, label: T('رتّب تصاعدياً', 'Sort ascending'), on: b.sort?.col === c.id && b.sort.dir === 1, run: () => { b.sort = { col: c.id, dir: 1 }; commit() } },
      { icon: ArrowDown, label: T('رتّب تنازلياً', 'Sort descending'), on: b.sort?.col === c.id && b.sort.dir === -1, run: () => { b.sort = { col: c.id, dir: -1 }; commit() } },
      ['select', 'tags', 'check'].includes(c.type) && { icon: Filter, label: T('اعرض قيمة محددة فقط', 'Show one value only'), run: () => menu(at, (c.type === 'check' ? [[true, T('محدد', 'Checked')], [false, T('غير محدد', 'Unchecked')]] : c.opts.map(o => [o.id, o.name])).map(([val, label]) => ({ label, run: () => { b.filter = { col: c.id, val }; commit() } }))) },
      !fixed && { icon: TYPES[c.type][0], label: T('غيّر النوع', 'Change type'), run: () => menu(at, Object.entries(TYPES).map(([t, [ic, label]]) => ({ icon: ic, label, on: t === c.type, run: () => setType(c, t) }))) },
      i > 1 && { icon: rtl ? ArrowRight : ArrowLeft, label: T('انقله إلى اليمين', 'Move left'), run: swap(-1) },
      !fixed && i < b.cols.length - 1 && { icon: rtl ? ArrowLeft : ArrowRight, label: T('انقله إلى اليسار', 'Move right'), run: swap(1) },
      !fixed && '-',
      !fixed && { icon: Trash2, label: T('احذف العمود', 'Delete column'), danger: true, run: () => {
        b.cols = b.cols.filter(x => x !== c)
        for (const r of b.rows) delete r.c[c.id]
        commit()
        toast(T(`حُذف العمود «${c.name}»`, `Deleted column “${c.name}”`), undoLast())
      } },
    ])
  }
  const shift = (r, d) => { const n = rows[rows.indexOf(r) + d]; if (!n) return; b.rows.splice(b.rows.indexOf(r), 1); b.rows.splice(b.rows.indexOf(n) + (d > 0), 0, r); commit() }
  const rowMenu = (r, at) => menu(at, [
    { icon: PanelRightOpen, label: T('افتح', 'Open'), run: () => openPeek(r) },
    { icon: Copy, label: T('كرّر', 'Duplicate'), run: () => dupRow(r) },
    !b.sort && b.view === 'table' && { icon: ArrowUp, label: T('إلى أعلى', 'Move up'), run: () => shift(r, -1) },
    !b.sort && b.view === 'table' && { icon: ArrowDown, label: T('إلى أسفل', 'Move down'), run: () => shift(r, 1) }, '-',
    { icon: Trash2, label: T('احذف', 'Delete'), danger: true, run: () => delRow(r) },
  ])

  // ---------- frame ----------
  const find = h('input.find', { type: 'search', placeholder: T('ابحث في الجدول', 'Search this table'), 'aria-label': T('ابحث في الجدول', 'Search this table'), dir: 'auto', oninput: () => { quick = find.value.trim(); draw() } })
  const tabs = h('div.tabs', { role: 'tablist' }), tags = h('div.active'), main = h('div.tmain')
  const more = ibtn(Ellipsis, T('خيارات الجدول', 'Table options'), () => menu(more, [
    { icon: Upload, label: T('استورد من ملف', 'Import from a file'), hint: 'CSV', run: importCsv },
    { icon: Download, label: T('صدّر إلى ملف', 'Export to a file'), hint: 'CSV', run: exportCsv },
  ]))
  const frame = h('div.tpage', titleField(p), h('div.tbar', tabs, tags, h('i.grow'), find, more, h('button.pri', { onclick: () => addRow({}, true) }, icon(Plus, 16), T('صف جديد', 'New row'))), main)
  root.append(frame)
  const VIEWS = { table: [TableIcon, T('جدول', 'Table')], kanban: [Columns3, T('بطاقات', 'Cards')], calendar: [Calendar, T('تقويم', 'Calendar')] }

  function draw() {
    // A filter on a column, a type or an option that is gone would hide every row.
    if (b.filter) { const c = col(b.filter.col); if (!c || !(c.type === 'check' ? typeof b.filter.val === 'boolean' : c.opts && ['select', 'tags'].includes(c.type) && opt(c, b.filter.val))) b.filter = null }
    tabs.replaceChildren(...Object.entries(VIEWS).map(([v, [i, label]]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(b.view === v), onclick: () => { b.view = v; save(p); main.replaceChildren(); draw() } }, icon(i, 16), label)))
    const f = b.filter && col(b.filter.col), s = b.sort && col(b.sort.col)
    tags.replaceChildren(...[
      f && h('button.tag', { title: T('أزل التصفية', 'Remove filter'), onclick: () => { b.filter = null; commit() } }, `${f.name}: ${f.type === 'check' ? b.filter.val ? T('محدد', 'Checked') : T('غير محدد', 'Unchecked') : opt(f, b.filter.val)?.name ?? ''}`, icon(X, 13)),
      s && h('button.tag', { title: T('أزل الترتيب', 'Remove sort'), onclick: () => { b.sort = null; commit() } }, icon(b.sort.dir > 0 ? ArrowUp : ArrowDown, 13), s.name, icon(X, 13)),
    ].filter(Boolean))
    rows = visible()
    if (!rows.length && quick) tags.append(h('button.tag', { title: T('امسح البحث', 'Clear the search'), onclick: () => { quick = find.value = ''; draw() } }, T('لا نتائج للبحث عن', 'Nothing found for'), ` «${quick}»`, icon(X, 13)))
    ;({ table: drawTable, kanban: drawKanban, calendar: drawCalendar })[b.view]()
    if (peek) drawProps()
  }

  // ---------- table view: only the rows on screen exist ----------
  const head = h('div.trow.thead'), space = h('div.tspace'), foot = h('div.trow.tfoot'), grid = h('div.tgrid', { tabIndex: 0, 'aria-label': T('خلايا الجدول', 'Table cells') }, head, space, foot)
  const live = new Map()
  let drawn = ''
  grid.addEventListener('scroll', () => requestAnimationFrame(() => paint(false)), { passive: true })
  new ResizeObserver(() => b.view === 'table' && paint(false)).observe(grid)
  const widths = () => grid.style.setProperty('--cols', b.cols.map(c => c.w + 'px').join(' ') + ' 44px')
  function drawTable() {
    if (!grid.isConnected) main.replaceChildren(grid)
    widths()
    head.replaceChildren(...b.cols.map(c => h('div.th', { 'data-col': c.id }, h('button', { type: 'button', onclick: e => colMenu(c, e.currentTarget) }, icon(TYPES[c.type][0], 14), h('span', { dir: 'auto' }, c.name)), h('i.wz', { onpointerdown: e => sizeCol(e, c) }))), ibtn(Plus, T('أضف عموداً', 'Add column'), e => addCol(e.currentTarget)))
    foot.replaceChildren(...b.cols.map((c, i) => {
      if (i === 0) return h('div', T(`الصفوف: ${rows.length}`, `Rows: ${rows.length}`))
      if (c.type === 'number') { const t = rows.reduce((a, r) => a + (r.c[c.id] ?? 0), 0); return h('div', T('المجموع ', 'Sum '), h('b', { dir: 'ltr' }, num(t))) }
      if (c.type === 'check') return h('div', `${rows.filter(r => r.c[c.id]).length} / ${rows.length}`)
      return h('div')
    }))
    space.style.height = rows.length * ROW + ROW + 'px'
    paint(true)
  }
  function sizeCol(e, c) {
    e.preventDefault()
    const x = e.clientX, w = c.w, t = e.currentTarget
    t.setPointerCapture(e.pointerId)
    t.onpointermove = m => { c.w = Math.max(70, Math.round(w + (m.clientX - x) * (lang === 'ar' ? -1 : 1))); widths() }
    t.onpointerup = () => { t.onpointermove = t.onpointerup = null; commit(false) }
  }
  function paint(fresh) {
    if (!grid.isConnected) return
    const from = Math.max(0, Math.floor(grid.scrollTop / ROW) - 12), to = Math.min(rows.length, from + Math.ceil(grid.clientHeight / ROW) + 24), key = from + ':' + to
    if (!fresh && key === drawn) return
    drawn = key
    const keep = new Set()
    if (fresh) { for (const el of live.values()) el.remove(); live.clear() }
    for (let i = from; i < to; i++) {
      const r = rows[i]
      keep.add(r.id)
      let el = live.get(r.id)
      if (!el) { live.set(r.id, el = rowEl(r)); space.append(el) }
      el.style.transform = `translateY(${i * ROW}px)`
    }
    for (const [id, el] of live) if (!keep.has(id)) { el.remove(); live.delete(id) }
    if (to === rows.length) { add.style.transform = `translateY(${rows.length * ROW}px)`; if (!add.isConnected) space.append(add) } else add.remove()
  }
  const add = h('button.trow.addrow', { type: 'button', onclick: () => { const r = addRow(); grid.scrollTop = 1e9; requestAnimationFrame(() => { paint(false); cellAt(r, 0)?.click() }) } }, icon(Plus, 15), T('صف جديد', 'New row'))
  // ---------- moving between cells by keyboard ----------
  let spot = { r: null, i: 0 }
  function stand(r, i) {
    spot = { r: r.id, i }
    const y = rows.indexOf(r) * ROW
    if (y < grid.scrollTop) grid.scrollTop = y; else if (y + ROW * 4 > grid.scrollTop + grid.clientHeight) grid.scrollTop = y + ROW * 4 - grid.clientHeight
    paint(false)
    grid.querySelector('.td.at')?.classList.remove('at')
    const el = cellAt(r, i)
    el?.classList.add('at')
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  grid.addEventListener('keydown', e => {
    if (e.target !== grid || popupOpen() || e.altKey) return
    const at = rows.findIndex(r => r.id === spot.r), r = rows[at], c = b.cols[spot.i], k = e.key, side = lang === 'ar' ? 1 : -1
    const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, side], ArrowRight: [0, -side], PageUp: [-12, 0], PageDown: [12, 0] }[k]
    if (step && rows.length) { e.preventDefault(); stand(rows[Math.max(0, Math.min(rows.length - 1, r ? at + step[0] : 0))], Math.max(0, Math.min(b.cols.length - 1, spot.i + (r ? step[1] : 0)))) }
    else if (!r || !c || e.ctrlKey) return
    else if (k === 'Enter' || k === 'F2') { e.preventDefault(); begin(r, spot.i) }
    else if (k === 'Delete' || k === 'Backspace') set(r, c)
    else if (k === ' ' && c.type === 'check') { e.preventDefault(); begin(r, spot.i) }
    else if ((k.length === 1 || /^ل[اأإآ]$/.test(k)) && k !== ' ' && c.type !== 'check') begin(r, spot.i) // the letter lands in the opened cell
  })
  const here = () => { const r = document.activeElement === grid && rows.find(r => r.id === spot.r); return r && b.cols[spot.i] ? [r, b.cols[spot.i]] : null }
  grid.addEventListener('copy', e => { const x = here(); if (x) { e.preventDefault(); e.clipboardData.setData('text/plain', shown(x[1], x[0])) } })
  grid.addEventListener('paste', e => { const x = here(); if (x) { e.preventDefault(); const t = e.clipboardData.getData('text/plain'); if (t) fillFrom(x, t) } })
  /** Cells copied from a sheet fill the cells from this one on, adding rows when they run out. */
  function fillFrom([r, c], text) {
    if (/[^\r\n]/.test(text)) text = text.replace(/[\r\n]+$/, '') // blank lines at the end are not cells to empty
    settle()
    const block = /[\t\n]/.test(text.replace(/\r?\n$/, '')) ? parseCsv(text.includes('\t') ? text : text.replace(/^.*$/gm, l => l && `"${l.replace(/\r$/, '').replaceAll('"', '""')}"`)) : [[text]], at = rows.indexOf(r), i = b.cols.indexOf(c), bad = []
    block.forEach((line, n) => {
      let q = rows[at + n]
      if (!q) b.rows.push(q = { id: uid(), c: {} })
      line.slice(0, b.cols.length - i).forEach((s, m) => {
        const k = b.cols[i + m], v = fromText(k, s)
        if (v === undefined && s.trim() && k.type !== 'check') bad.push(s.trim()); else if (v === undefined) delete q.c[k.id]; else q.c[k.id] = v
      })
      q.u = Date.now()
    })
    commit(); lostOnes(bad)
  }
  const cellAt = (r, i) => live.get(r.id)?.children[i]
  function rowEl(r) {
    return h('div.trow', { 'data-row': r.id, oncontextmenu: e => { if (isTyping(e.target)) return; e.preventDefault(); rowMenu(r, { x: e.clientX, y: e.clientY }) } },
      b.cols.map((c, i) => h('div.td.' + c.type + (spot.r === r.id && spot.i === i ? '.at' : ''), { onclick: e => { if (!e.currentTarget.classList.contains('ed')) begin(r, i, e.currentTarget) } }, face(c, r), i === 0 && h('button.opener', { type: 'button', onclick: e => { e.stopPropagation(); openPeek(r) } }, icon(PanelRightOpen, 14), T('افتح', 'Open')))))
  }
  function begin(r, i, el = cellAt(r, i)) {
    if (!el) return
    stand(r, i)
    edit(el, b.cols[i], r, dir => {
      const at = rows.indexOf(r), n = dir === 'down' ? [rows[at + 1], i] : dir === 'next' ? i + 1 < b.cols.length ? [r, i + 1] : [rows[at + 1], 0] : i ? [r, i - 1] : [rows[at - 1], b.cols.length - 1]
      if (!n[0] || b.cols[n[1]].type === 'check') { stand(n[0] ?? r, n[0] ? n[1] : i); return grid.focus({ preventScroll: true }) }
      begin(n[0], n[1])
    })
  }

  // ---------- kanban ----------
  const drag = (el, r) => { el.draggable = true; el.addEventListener('dragstart', e => { e.dataTransfer.setData('kashkool/row', r.id); e.dataTransfer.effectAllowed = 'move' }) }
  function target(el, drop) {
    let n = 0
    el.addEventListener('dragenter', () => { n++; el.classList.add('over') })
    el.addEventListener('dragleave', () => { if (!--n) el.classList.remove('over') })
    el.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('kashkool/row')) e.preventDefault() })
    el.addEventListener('drop', e => { n = 0; el.classList.remove('over'); const r = b.rows.find(x => x.id === e.dataTransfer.getData('kashkool/row')); if (r) { e.preventDefault(); drop(r, e) } })
  }
  function mini(r, skip) {
    const el = h('div.kc', { tabIndex: 0, role: 'button', onclick: e => { if (!e.target.closest('a')) openPeek(r) }, onkeydown: e => e.key === 'Enter' && openPeek(r), oncontextmenu: e => { e.preventDefault(); rowMenu(r, { x: e.clientX, y: e.clientY }) } },
      h('b', { dir: 'auto' }, r.c.title || T('بلا عنوان', 'Untitled')), b.cols.map(c => c.id !== 'title' && c !== skip && c.type !== 'check' && face(c, r)).filter(Boolean).flat())
    el.dataset.id = r.id
    drag(el, r)
    return el
  }
  const choose = (types, cur, key, label) => {
    const cs = b.cols.filter(c => types.includes(c.type))
    return cs.length > 1 && h('button.tag', { onclick: e => menu(e.currentTarget, cs.map(c => ({ label: c.name, on: c === cur, run: () => { b[key] = c.id; save(p); draw() } }))) }, label + cur.name)
  }
  const missing = (type, text) => main.replaceChildren(h('div.need', h('p', text), h('button.pri', { onclick: () => { const c = { id: uid(), name: TYPES[type][1], type, w: 160 }; if (type === 'select') c.opts = []; b.cols.push(c); commit() } }, T('أضف العمود', 'Add the column'))))
  function drawKanban() {
    const g = b.cols.find(c => c.id === b.group && c.type === 'select') ?? b.cols.find(c => c.type === 'select')
    if (!g) return missing('select', T('هذا العرض يحتاج عموداً من نوع «خيار واحد»، مثل الحالة.', 'This view needs a Select column, such as a status.'))
    const x = main.querySelector('.kanban')?.scrollLeft ?? 0
    const pick = choose(['select'], g, 'group', T('التقسيم حسب: ', 'Grouped by: '))
    if (pick) tags.append(pick)
    const by = Map.groupBy(rows, r => opt(g, r.c[g.id]) ?? null)
    const lanes = [...g.opts, ...by.has(null) || !g.opts.length ? [null] : []].map(o => {
      const list = by.get(o) ?? []
      const lane = h('section.lane', h('header', o ? chip(o) : h('span.chip', T('بلا قيمة', 'No value')), h('small', String(list.length)), ibtn(Plus, T('أضف هنا', 'Add here'), () => addRow(o ? { [g.id]: o.id } : {}, true))),
        h('div.laneb', list.slice(0, 200).map(r => mini(r, g)), list.length > 200 && h('p.muted', T(`و${list.length - 200} غيرها في عرض الجدول`, `${list.length - 200} more in table view`))))
      target(lane, (r, e) => {
        o ? r.c[g.id] = o.id : delete r.c[g.id]
        const before = [...lane.querySelectorAll('.kc')].find(k => { const q = k.getBoundingClientRect(); return k.dataset.id !== r.id && e.clientY < q.top + q.height / 2 })
        b.rows.splice(b.rows.indexOf(r), 1)
        before ? b.rows.splice(b.rows.findIndex(z => z.id === before.dataset.id), 0, r) : b.rows.push(r)
        commit()
      })
      return lane
    })
    const newLane = h('button.newlane', { type: 'button', onclick: async e => { const n = await ask(e.currentTarget, { label: T('اسم القسم', 'Group name') }); if (n) { g.opts.push({ id: uid(), name: n, color: tint(g) }); commit() } } }, icon(Plus, 16), T('قسم جديد', 'New group'))
    main.replaceChildren(h('div.kanban', lanes, newLane))
    main.firstChild.scrollLeft = x
  }

  // ---------- calendar ----------
  function drawCalendar() {
    const dc = b.cols.find(c => c.id === b.dateCol && c.type === 'date') ?? b.cols.find(c => c.type === 'date')
    if (!dc) return missing('date', T('هذا العرض يحتاج عموداً من نوع «تاريخ».', 'This view needs a Date column.'))
    const pick = choose(['date'], dc, 'dateCol', T('التاريخ من: ', 'Dates from: '))
    if (pick) tags.append(pick)
    const by = Map.groupBy(rows, r => r.c[dc.id]), first = new Date(month.getFullYear(), month.getMonth(), 1), start = new Date(first)
    start.setDate(1 - first.getDay()) // weeks start on Sunday
    const weeks = Math.ceil((first.getDay() + new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()) / 7), today = drawnOn = day(new Date())
    const go = n => () => { month = n ? new Date(month.getFullYear(), month.getMonth() + n, 1) : new Date(); draw() }
    const days = Array.from({ length: weeks * 7 }, (_, i) => {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i), k = day(d), list = by.get(k) ?? []
      const el = h('div.day' + (d.getMonth() !== month.getMonth() ? '.off' : '') + (k === today ? '.today' : ''), h('header', h('span', String(d.getDate())), ibtn(Plus, T('أضف في هذا اليوم', 'Add on this day'), () => addRow({ [dc.id]: k }, true))),
        list.slice(0, 4).map(r => { const c = b.cols.find(c => c.type === 'select'), o = c && opt(c, r.c[c.id]), e = h('button.ev.k' + (o?.color ?? 0), { type: 'button', dir: 'auto', onclick: () => openPeek(r) }, r.c.title || T('بلا عنوان', 'Untitled')); drag(e, r); return e }),
        list.length > 4 && h('button.muted', { type: 'button', onclick: e => menu(e.currentTarget, list.map(r => ({ label: r.c.title || T('بلا عنوان', 'Untitled'), run: () => openPeek(r) }))) }, T(`و${list.length - 4} غيرها`, `${list.length - 4} more`)))
      target(el, r => { r.c[dc.id] = k; commit() })
      return el
    })
    const names = Array.from({ length: 7 }, (_, i) => h('div.dn', fmtDate(new Date(2023, 0, 1 + i), { weekday: 'long' })))
    main.replaceChildren(h('div.cal', h('div.calh', ibtn(lang === 'ar' ? ChevronRight : ChevronLeft, T('الشهر السابق', 'Previous month'), go(-1)), h('h2', fmtDate(month, { month: 'long', year: 'numeric' })), ibtn(lang === 'ar' ? ChevronLeft : ChevronRight, T('الشهر التالي', 'Next month'), go(1)), h('button.tag', { onclick: go(0) }, T('اليوم', 'Today'))), h('div.calg', { style: `--weeks:${weeks}` }, names, days)))
  }

  // ---------- one row opened as a page ----------
  function openPeek(r) {
    closePeek()
    const t = h('h2.title', { contentEditable: 'plaintext-only', dir: 'auto', 'data-ph': T('بلا عنوان', 'Untitled'), role: 'textbox', 'aria-label': T('العنوان', 'Title') }, r.c.title ?? '')
    let was = r.c.title ?? '' // what is shown here; the same title may be changed in the table beside it
    t.addEventListener('blur', () => { const v = t.textContent.trim(); if (v !== was) { was = v; set(r, col('title'), v) } else peek?.sync() })
    t.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); focusAt(peek.ed, 'end') } })
    const props = h('div.props'), bodyEl = h('div.peekb')
    const el = h('aside.peek', h('header', ibtn(X, T('أغلق', 'Close'), () => closePeek()), h('i.grow'), ibtn(Trash2, T('احذف الصف', 'Delete row'), () => delRow(r))), h('div.scroll', t, props, bodyEl))
    frame.append(el)
    peek = { r, el, props, t, sync: () => { if (document.activeElement !== t && t.textContent !== (r.c.title ?? '')) t.textContent = was = r.c.title ?? '' } }
    peek.ed = writer(bodyEl, { content: r.doc ?? textDoc(''), page: p.id, onChange: j => { r.doc = j; save(p); clearTimeout(pause); pause = setTimeout(settle, 600) }, placeholder: T('تفاصيل هذا الصف', 'Details for this row'),
      onLate: nodes => { const k = b.rows.find(x => x.id === r.id); if (k) { k.doc = { ...k.doc, content: [...k.doc?.content ?? [], ...nodes] }; settle() } } })
    drawProps()
    if (!r.c.title) t.focus()
  }
  function drawProps() {
    const { r, props } = peek
    peek.sync()
    props.replaceChildren(...b.cols.filter(c => c.id !== 'title').flatMap(c => [h('div.pn', icon(TYPES[c.type][0], 14), c.name), h('div.td.' + c.type, { tabIndex: 0, onclick: e => { if (!e.currentTarget.classList.contains('ed')) edit(e.currentTarget, c, r) } }, face(c, r) ?? h('span.muted', T('فارغ', 'Empty')))]))
  }
  function closePeek() {
    if (!peek) return
    const k = peek
    k.t.blur()
    peek = null
    k.ed.destroy(); k.el.remove()
    settle()
  }

  // ---------- CSV ----------
  function exportCsv() {
    const text = toCsv([b.cols.map(c => c.name), ...rows.map(r => b.cols.map(c => shown(c, r)))])
    const a = h('a', { href: URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv' })), download: (p.title || T('جدول', 'table')) + '.csv' })
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  }
  function importCsv() {
    const i = h('input', { type: 'file', accept: '.csv,text/csv,.tsv,.txt' })
    i.onchange = async () => {
      const bytes = await i.files[0].arrayBuffer()
      let text
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { text = new TextDecoder('windows-1256').decode(bytes) } // Excel on an Arabic Windows
      const [names, ...data] = parseCsv(text).filter(r => r.some(Boolean)), used = new Set()
      let lost = 0
      if (!names?.length) return toast(T('الملف فارغ.', 'That file is empty.'))
      const cols = names.map((n, k) => {
        if (k === 0) return b.cols[0]
        let c = b.cols.find(c => c.id !== 'title' && !used.has(c) && norm(c.name) === norm(n.trim()))
        if (!c) b.cols.push(c = { id: uid(), name: n.trim() || T('عمود', 'Column'), type: data.length && data.every(d => !d[k] || /^-?\d+(\.\d+)?$/.test(d[k]) && !/^0\d|\d{12}/.test(d[k])) ? 'number' : 'text', w: 160 }) // codes such as 00123 and long ids stay text
        used.add(c)
        return c
      })
      for (const d of data) { const r = { id: uid(), c: {} }; cols.forEach((c, k) => { const v = fromText(c, d[k] ?? ''); if (v !== undefined) r.c[c.id] = v; else if (d[k]?.trim() && c.type !== 'check') lost++ }); b.rows.push(r) }
      commit()
      toast(T(`الصفوف المضافة: ${data.length}`, `Rows added: ${data.length}`) + (lost ? T(`، والقيم التي تعذّرت قراءتها: ${lost}`, `, values that could not be read: ${lost}`) : ''), undoLast())
    }
    i.click()
  }

  function onKey(e) {
    if (popupOpen()) return
    if (e.key === 'Escape' && peek && !e.defaultPrevented) return closePeek()
    if (e.ctrlKey && e.code === 'KeyF') { e.preventDefault(); return find.focus() }
    if (isTyping(e.target) || !e.ctrlKey) return
    if (e.code === 'KeyZ') { e.preventDefault(); e.shiftKey ? travel(redoS, undoS) : travel(undoS, redoS) }
    else if (e.code === 'KeyY') { e.preventDefault(); travel(redoS, undoS) }
  }
  document.addEventListener('keydown', onKey)
  draw()
  if (!p.title && !b.rows.length) frame.querySelector('.title').focus()
  const onFocus = () => { if (b.view === 'calendar' && drawnOn !== day(new Date())) draw() } // the app stays open for days
  addEventListener('focus', onFocus)
  return {
    find(words) {
      const r = b.rows.find(r => { const t = norm(b.cols.map(c => shown(c, r)).join(' ')); return words.every(w => t.includes(w)) }) ?? b.rows.find(r => r.doc && says(r.doc, words))
      if (!r) return
      if (b.filter && !rows.includes(r)) { b.filter = null; draw() }
      if (b.view === 'table') { stand(r, 0); grid.focus({ preventScroll: true }) }
      if (b.view !== 'table' || (r.doc && says(r.doc, words))) openPeek(r)
    },
    destroy() { closePeek(); settle(); remember(p, { undo: undoS, redo: redoS, last }); dead = true; removeEventListener('focus', onFocus); document.removeEventListener('keydown', onKey) } }
}
