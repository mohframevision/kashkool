import { ALargeSmall, ArrowLeftRight, ArrowUpRight, AudioLines, BringToFront, Brush, ChevronDown, ClipboardCopy, Columns3, Copy, FilePlus2, FileText, Heading, Image as ImageIcon, Link2, ListChecks, Lock, LockOpen, MapPin, Maximize, MessageSquare, Minus, MoveUpRight, Palette, PanelsTopLeft, PenLine, Pencil, Pipette, Play, Plus, SendToBack, Spline, SquarePlay, StickyNote, SwatchBook, Table as TableIcon, Trash2, Type, Upload, ZoomIn, ZoomOut } from 'lucide'
import { ASSETS, COLORS, T, ask, fmtDate, fmtSize, h, ibtn, icon, isTyping, menu, popupOpen, toast, uid, lang } from './util.js'
import { createEditor, focusAt, isEmptyDoc, renderStatic, textDoc } from './editor.js'
import { pageIcon, pickIcon } from './icons.js'
import { inkSvg, penMode, trim } from './pen.js'
import { addFiles, beforeFlush, host, importImages, info, duplicate, movePage, newPage, onTree, pages, recall, remap, remember, restore as untrash, save, says, titleOf, trash, treeChanged, typeName } from './store.js'

const W = { note: 260, image: 320, link: 280, page: 240, col: 300, head: 320, color: 150, audio: 300, video: 360, file: 260, map: 320, sketch: 420, ink: 100, dot: 12 }
const PLAIN = new Set(['image', 'color', 'video', 'map', 'ink', 'dot']) // these have no background to colour
const LOOSE = new Set(['col', 'dot', 'ink']) // never inside a column
const PICS = /^image\/(png|jpe?g|gif|webp|avif|bmp)$/
const TIPS = { note: T('نص قصير على بطاقة', 'A short text on a card'), link: T('ألصق رابطاً ليظهر باسمه وصورته', 'Paste a link; it shows its name and picture'), todo: T('قائمة تضع عليها علامات صح', 'A list to tick off'), line: T('اضغط، ثم اسحب على اللوحة لترسم السهم', 'Click, then drag on the board to draw the arrow'), board: T('لوحة جديدة داخل هذه اللوحة', 'A new board inside this one'), col: T('يجمع البطاقات بعضها تحت بعض', 'Stacks cards under each other'), talk: T('ملاحظة جانبية عليها التاريخ', 'A side remark with its date'), table: T('جدول بسيط داخل بطاقة', 'A simple table inside a card'), sketch: T('ورقة بيضاء ترسم داخلها', 'A sheet of paper to draw in'), color: T('لون تختاره ومعه رمزه', 'A colour with its code'), doc: T('صفحة للكتابة الطويلة داخل هذه اللوحة', 'A page for longer writing, inside this board'), audio: T('ملف صوت يعمل على اللوحة', 'A sound file that plays on the board'), map: T('مكان على الخريطة باسمه أو رابطه', 'A place on the map, by name or link'), video: T('فيديو من جهازك أو رابط', 'A video from your computer, or a link'), head: T('عنوان كبير فوق مجموعة بطاقات', 'A large heading above a group of cards'), image: T('صورة من جهازك', 'A picture from your computer'), file: T('أي ملف من جهازك', 'Any file from your computer'), ink: T('ارسم فوق اللوحة مباشرة', 'Draw straight on the board') }
const CLIP = 'application/x-kashkool'
const NS = 'http://www.w3.org/2000/svg'
const isUrl = s => /^https?:\/\/\S+$/i.test(s.trim())

/** 3 boards, 1 card: what a board or a column holds, in correct Arabic plurals: 3 صفوف, 11 صفاً, 100 صف. */
const many = (n, [one, two, few, more, hundred = more], [en, ens]) => T(n === 1 ? one : n === 2 ? two : n % 100 > 2 && n % 100 < 11 ? `${n} ${few}` : `${n} ${n % 100 > 10 ? more : hundred}`, `${n} ${n === 1 ? en : ens}`)
function counts(cs) {
  const n = { board: 0, doc: 0, table: 0, card: 0 }
  for (const c of cs) if (c.t !== 'dot' && c.t !== 'col') n[c.t === 'page' ? pages.get(c.page)?.type ?? 'card' : 'card']++
  return [n.board && many(n.board, ['لوحة واحدة', 'لوحتان', 'لوحات', 'لوحة'], ['board', 'boards']), n.card && many(n.card, ['بطاقة واحدة', 'بطاقتان', 'بطاقات', 'بطاقة'], ['card', 'cards']),
    n.doc && many(n.doc, ['صفحة واحدة', 'صفحتان', 'صفحات', 'صفحة'], ['page', 'pages']), n.table && many(n.table, ['جدول واحد', 'جدولان', 'جداول', 'جدولاً', 'جدول'], ['table', 'tables'])].filter(Boolean).join(T('، ', ', '))
}

/** The board on the screen now: files that finish copying after their board was left and opened again are given to it. */
let current = null
/** Titles and sizes that came after a card was recorded: every earlier step gets them too, so undo does not lose them. */
const lateBits = new Map()
/** A note as plain text, from its data: far cards are not drawn. */
const plainText = n => n.type === 'text' ? n.text : n.type === 'pageLink' ? titleOf(pages.get(n.attrs.page)) : n.type === 'hardBreak' ? '\n' : (n.content ?? []).map(plainText).join(n.content?.some(k => /^(text|pageLink|hardBreak)$/.test(k.type)) ? '' : '\n')

export function mountBoard(root, p, open) {
  const body = p.body
  const grid = h('div.grid'), world = h('div.world'), marquee = h('div.marquee', { hidden: true }), bar = h('div.selbar', { hidden: true })
  const svg = document.createElementNS(NS, 'svg')
  svg.classList.add('lines')
  svg.innerHTML = '<defs><marker id="tip" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M1 1.2 9 5 1 8.8z"/></marker></defs>'
  const guide = svg.appendChild(document.createElementNS(NS, 'path'))
  guide.setAttribute('class', 'guide')
  world.append(svg)
  const zoomLabel = h('button.zoom', { title: T('اعرض كل اللوحة', 'Fit the board'), onclick: () => fit() })
  const tools = h('div.tools', { role: 'toolbar', 'aria-label': T('أضف إلى اللوحة', 'Add to board') })
  const board = h('div.board', { tabIndex: -1 }, grid, world, marquee, bar, tools,
    h('div.zoomer', ibtn(Minus, T('تصغير', 'Zoom out'), () => zoomBy(1 / 1.25)), zoomLabel, ibtn(Plus, T('تكبير', 'Zoom in'), () => zoomBy(1.25))))
  root.append(board)

  let box = board.getBoundingClientRect(), side = 0 // the width taken by the tools, on the side of the interface
  const onRight = T(true, false), room = () => { side = tools.offsetWidth + 20 }
  let byId = new Map()
  const els = new Map(), mounted = new Set(), sel = new Set(), paths = new Map()
  let editing = null, selLine = null, dead = false, drag = null, hot = null, space = false, pen = null, armed = false
  const index = () => { byId = new Map(body.cards.map(c => [c.id, c])) }
  index()
  const kids = id => body.cards.filter(c => c.col === id)

  // ---------- history ----------
  const state = () => JSON.stringify([body.cards, body.lines])
  let last = state()
  // Each entry: the state on the other side of a change, and what that change did in another board.
  const { undo: undoS, redo: redoS } = recall(p, last)
  /** Card heights are measured, not chosen: they are kept in the file but are never a step of their own. */
  const plain = s => s.replace(/,"h":[\d.]+/g, '')
  function commit(moved) {
    // The loose ends of a free line are tiny cards; one that no line uses any more goes away.
    if (body.cards.some(c => c.t === 'dot')) { const used = new Set(body.lines.flatMap(l => [l.a, l.b])), lost = body.cards.filter(c => c.t === 'dot' && !used.has(c.id)); if (lost.length) remove(lost.map(c => c.id)) }
    const now = state()
    if (now === last && !moved) return
    if (!moved && plain(now) === plain(last)) { last = now; return save(p, false) }
    undoS.push({ s: last, moved })
    if (undoS.length > 100) undoS.shift()
    redoS.length = 0
    last = now
    save(p)
  }
  function travel(from, to) {
    stopEdit(); settleNudge()
    if (!from.length) return
    if (from === undoS && from.at(-1).moved?.stale?.()) return toast(T('تغيّرت البطاقات في اللوحة الأخرى بعد نقلها إليها، فلا يمكن التراجع عن النقل. أعدها من تلك اللوحة بنفسك.', 'The moved cards were changed there, so the move cannot be undone. Move them back from that board yourself.'))
    const { s, moved } = from.pop()
    to.push({ s: last, moved })
    last = s
    from === undoS ? moved?.back() : moved?.go()
    sel.clear(); selLine = null
    restore(); save(p)
  }
  /** Puts the board back to the last recorded state, redrawing only the cards that differ. */
  function restore() {
    const old = new Map(body.cards.map(c => [c.id, JSON.stringify(c)])), tall = byId
    ;[body.cards, body.lines] = JSON.parse(last)
    for (const c of body.cards) { if (tall.has(c.id) && 'h' in c) c.h = tall.get(c.id).h; const b = lateBits.get(c.id); if (b && b.src === (c.url ?? c.src)) Object.assign(c, b.bits) }
    last = state()
    index()
    for (const [id, el] of els) {
      const c = byId.get(id)
      if (!c || c.t === 'col' || c.col || JSON.stringify(c) !== old.get(id)) forget(id, el)
    }
    for (const i of sel) if (!byId.has(i)) sel.delete(i)
    sync(true); lines(); selection()
  }
  /** Something learned about a card after it was added. It is not a step, and whatever is half done around it stays out of the record. */
  function late(c, bits) {
    lateBits.set(c.id, { src: c.url ?? c.src, bits })
    Object.assign(c, bits)
    const was = JSON.parse(last), k = was[0].find(k => k.id === c.id)
    if (k) { Object.assign(k, bits); last = JSON.stringify(was) }
    save(p)
  }
  function forget(id, el = els.get(id)) {
    if (el) { ro.unobserve(el); el.remove(); els.delete(id) }
    mounted.delete(id)
  }

  // ---------- camera ----------
  // Only one transform on one layer changes while moving; no card is laid out or repainted.
  const fresh = !p.view
  const v = { x: 0, y: 0, z: 1, ...p.view }
  let target = null, raf = 0, prev = 0, settle = 0, aq = 0, gridSize = 0
  const toWorld = (cx, cy) => ({ x: (cx - box.left - v.x) / v.z, y: (cy - box.top - v.y) / v.z })
  function apply() {
    world.style.transform = `translate3d(${v.x}px,${v.y}px,0) scale(${v.z})`
    const g = 28 * v.z * (v.z < .45 ? 4 : 1)
    if (gridSize !== g) { gridSize = g; grid.style.backgroundSize = `${g}px ${g}px` }
    grid.style.transform = `translate3d(${((v.x % g) + g) % g - g}px,${((v.y % g) + g) % g - g}px,0)`
    const pc = Math.round(v.z * 100) + '%'
    if (zoomLabel.textContent !== pc) zoomLabel.textContent = pc
    if (drag?.on && mv && drag.kind !== 'pan') mq ||= requestAnimationFrame(step) // the board moved under what is being dragged
    if (!bar.hidden) placeBar()
    if (!settle) world.classList.add('moving')
    clearTimeout(settle)
    settle = setTimeout(rest, 180)
    sync()
  }
  function rest() {
    settle = 0
    world.classList.remove('moving')
    sync(true) // also lets go of cards left far behind after zooming in
    if (p.view?.x !== v.x || p.view?.y !== v.y || p.view?.z !== v.z) { p.view = { ...v }; save(p, false) }
  }
  function frame(t) {
    raf = 0
    if (dead || !target) return
    const k = 1 - Math.exp(-Math.max(1, Math.min(40, t - prev)) / 42)
    prev = t
    let done
    if (target.z) {
      const z = v.z * Math.pow(target.z / v.z, k)
      done = Math.abs(z / target.z - 1) < .002
      v.z = done ? target.z : z
      v.x = target.ax - target.wx * v.z
      v.y = target.ay - target.wy * v.z
    } else {
      v.x += (target.x - v.x) * k
      v.y += (target.y - v.y) * k
      done = Math.abs(target.x - v.x) + Math.abs(target.y - v.y) < .6
      if (done) { v.x = target.x; v.y = target.y }
    }
    const zoomed = done && target.z
    if (done) target = null
    apply()
    if (zoomed) { clearTimeout(settle); settle = setTimeout(rest, 30) } // redraw at the new size before the next move
    if (target) raf = requestAnimationFrame(frame)
  }
  const go = t => { target = t; if (!raf) { prev = performance.now() - 8; raf = requestAnimationFrame(frame) } }
  const queueApply = () => { aq ||= requestAnimationFrame(() => { aq = 0; if (!dead) apply() }) }
  function zoomAt(cx, cy, f) {
    const z = Math.max(.1, Math.min(3, (target?.z || v.z) * f)), ax = cx - box.left, ay = cy - box.top
    go({ z, ax, ay, wx: (ax - v.x) / v.z, wy: (ay - v.y) / v.z })
  }
  const zoomBy = f => zoomAt(box.left + box.width / 2, box.top + box.height / 2, f)
  const actual = () => zoomBy(1 / (target?.z || v.z))
  /** Glides to a view, so the eye keeps track of where it went. Zooming turns around the one point that stays still. */
  function fly(n) {
    if (Math.abs(n.z - v.z) < .01) { v.z = n.z; return go({ x: n.x, y: n.y }) }
    const wx = (n.x - v.x) / (v.z - n.z), wy = (n.y - v.y) / (v.z - n.z)
    go({ z: n.z, ax: v.x + wx * v.z, ay: v.y + wy * v.z, wx, wy })
  }
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  function fit(now) {
    const tops = body.cards.filter(c => !c.col), n = { x: 0, y: 0, z: 1 }
    if (tops.length) {
      const r = bounds(tops), w = box.width - side
      const z = Math.max(.1, Math.min(1, (w - 100) / r.w, (box.height - 150) / r.h))
      Object.assign(n, { z, x: (onRight ? 0 : side) + (w - r.w * z) / 2 - r.x * z, y: (box.height - r.h * z) / 2 - r.y * z })
    }
    if (now !== true && !calm.matches && tops.length < 300) return fly(n) // after gliding over 1,000 cards, moving was measurably slower
    target = null
    Object.assign(v, n); apply()
  }
  board.addEventListener('wheel', e => {
    if (e.target.closest('.tools,.selbar')) return
    e.preventDefault()
    const unit = e.deltaMode === 1 ? 33 : 1
    if (e.ctrlKey || e.metaKey) {
      const d = e.deltaY * unit
      return zoomAt(e.clientX, e.clientY, Math.exp(-d * (Math.abs(d) < 50 ? .01 : .0022)))
    }
    let dx = e.deltaX * unit, dy = e.deltaY * unit
    if (e.shiftKey && !dx) [dx, dy] = [dy, 0]
    // Touchpads already send smooth small steps; a mouse wheel sends jumps, so those are eased.
    if (Math.abs(dx) + Math.abs(dy) < 40 && !target) { v.x -= dx; v.y -= dy; return queueApply() }
    const b = target && !target.z ? target : v
    go({ x: b.x - dx, y: b.y - dy })
  }, { passive: false })

  // ---------- which cards are on the page ----------
  let covered = null, pending = [], chunk = 0
  const H = c => c.h || (c.r ? c.w / c.r : c.t === 'col' ? 200 : 90)
  const hits = (c, r) => c.x < r.x + r.w && c.x + c.w > r.x && c.y < r.y + r.h && c.y + H(c) > r.y
  const ro = new ResizeObserver(list => {
    const moved = new Set()
    for (const { target: el } of list) {
      const c = byId.get(el.id.slice(2)), hh = el.offsetHeight
      if (c && hh && (c.h !== hh || c.t === 'col')) { c.h = hh; moved.add(c.id); if (c.t === 'col') for (const k of kids(c.id)) moved.add(k.id) }
    }
    if (editing && moved.has(editing.c.id)) reveal(editing.c)
    if (moved.size) { lines(moved); if (!bar.hidden) placeBar() }
  })
  const ro0 = new ResizeObserver(() => { box = board.getBoundingClientRect(); room(); sync(true) })
  ro0.observe(board)
  function mount(c) {
    let el = els.get(c.id)
    if (!el) { el = h('div'); el.id = 'c-' + c.id; els.set(c.id, el); fill(c, el) }
    put(c, el)
    mounted.add(c.id)
    world.append(el)
    ro.observe(el)
  }
  function unmount(id) { const el = els.get(id); ro.unobserve(el); el.remove(); mounted.delete(id) }
  let printing = false
  function sync(force) {
    if (printing) return
    const vis = { x: -v.x / v.z, y: -v.y / v.z, w: box.width / v.z, h: box.height / v.z }
    if (!force && covered && vis.x >= covered.x && vis.y >= covered.y && vis.x + vis.w <= covered.x + covered.w && vis.y + vis.h <= covered.y + covered.h) return
    const m = 500 / v.z
    const near = { x: vis.x - m, y: vis.y - m, w: vis.w + 2 * m, h: vis.h + 2 * m }
    const far = { x: vis.x - 3 * m, y: vis.y - 3 * m, w: vis.w + 6 * m, h: vis.h + 6 * m }
    covered = { x: vis.x - m * .5, y: vis.y - m * .5, w: vis.w + m, h: vis.h + m }
    const first = [], later = []
    for (const c of body.cards) {
      if (c.col) continue
      if (mounted.has(c.id)) { if (!settle && !hits(c, far) && editing?.c !== c && editing?.c.col !== c.id && pen?.c !== c && pen?.c.col !== c.id && !sel.has(c.id)) unmount(c.id) }
      else if (hits(c, vis)) first.push(c)
      else if (hits(c, near)) later.push(c)
    }
    pending = first.concat(later).reverse()
    if (pending.length && !chunk) build()
  }
  // New cards are built in slices of a few milliseconds so a frame is never missed.
  function build() {
    chunk = 0
    if (dead) return
    const end = performance.now() + 5
    while (pending.length && performance.now() < end) { const c = pending.pop(); if (byId.get(c.id) === c && !c.col && !mounted.has(c.id)) mount(c) }
    if (pending.length) chunk = requestAnimationFrame(build)
  }

  // ---------- drawing a card ----------
  function put(c, el = els.get(c.id)) {
    if (!el) return
    el.style.width = c.col ? '' : c.w + 'px'
    el.style.transform = c.col ? '' : `translate(${c.x}px,${c.y}px)`
    el.style.zIndex = c.col ? '' : c.z ?? 0
  }
  function fill(c, el = els.get(c?.id)) {
    if (!el) return
    el.className = `card ${c.t}${c.color ? ' k' + c.color : ''}${sel.has(c.id) ? ' sel' : ''}${c.lock ? ' locked' : ''}${c.talk ? ' talk' : ''}`
    let inner
    if (c.t === 'note') inner = [h('div.prose.mini', renderStatic(c.doc)), c.talk && h('small.when', fmtDate(c.talk))].filter(Boolean)
    else if (c.t === 'image') inner = h('img', { src: c.thumb || c.src, draggable: 'false', decoding: 'async', alt: '', style: `aspect-ratio:${c.r}` })
    else if (c.t === 'link') inner = h('div.lk', c.image && h('img', { src: c.image, draggable: 'false', decoding: 'async', alt: '' }), h('b', { dir: 'auto' }, c.title || c.url), c.desc && h('p', { dir: 'auto' }, c.desc), h('small', { dir: 'ltr' }, URL.parse(c.url)?.host ?? c.url))
    else if (c.t === 'page') inner = pageFace(c)
    else if (FACES[c.t]) inner = FACES[c.t](c)
    else {
      const list = kids(c.id)
      inner = [h('div.colh', h('div.colt', { dir: 'auto', 'data-ph': T('عمود جديد', 'New column') }, c.title ?? ''), h('small', counts(list) || T('فارغ', 'Empty')), h('span.fold' + (c.shut ? '.shut' : ''), { title: c.shut ? T('افتح العمود', 'Expand') : T('اطوِ العمود', 'Collapse') }, icon(ChevronDown, 16))),
        h('div.colb', { hidden: !!c.shut }, list.map(k => { let e = els.get(k.id); if (!e) { e = h('div'); e.id = 'c-' + k.id; els.set(k.id, e); fill(k, e) } put(k, e); return e }))]
    }
    el.replaceChildren(...[inner].flat(), h('i.rz', { 'data-h': 'size' }), h('i.cn', { 'data-h': 'connect', title: T('اسحب لرسم سهم', 'Drag to draw an arrow') }))
  }
  function pageFace(c) {
    const q = pages.get(c.page), gone = !q || q.trashed
    const sub = gone ? T('في المحذوفات', 'In trash') : q.type === 'board' ? counts(q.body.cards) || T('لوحة فارغة', 'Empty board') : q.type === 'table' ? q.body.rows.length ? many(q.body.rows.length, ['صف واحد', 'صفان', 'صفوف', 'صفاً', 'صف'], ['row', 'rows']) : T('جدول فارغ', 'Empty table') : info(q).text.slice(0, 70) || typeName('doc')
    return h('div.pg' + (gone ? '.gone' : ''), h('span.pgi' + (q?.tint ? '.tinted.k' + q.tint : ''), icon(pageIcon(q), 22)), h('div', h('b', { dir: 'auto' }, q ? titleOf(q) : T('صفحة محذوفة', 'Deleted page')), h('small', { dir: 'auto' }, sub)))
  }
  const strip = (name, side) => h('div.fn', h('b', { dir: 'auto' }, name), side)
  const cantPlay = e => e.target.replaceWith(h('p.bad', T('تعذّر تشغيل الملف هنا؛ لأن صيغته غير مدعومة. اضغط عليه مرتين لتفتحه في برنامجه.', 'This format does not play here. Double-click to open it in its own app.')))
  const FACES = {
    head: c => h('div.hd.s' + (c.size ?? 2), { dir: 'auto', 'data-ph': T('عنوان', 'Heading') }, c.title ?? ''),
    color: c => {
      const show = h('div.cl', { style: `background:${c.hex}` }), code = h('small', { dir: 'ltr' }, c.hex)
      return [show, h('div.fn', code), h('input.pick', { type: 'color', value: c.hex, tabIndex: -1, 'aria-label': T('اللون', 'Colour'), oninput: e => { code.textContent = show.style.background = (byId.get(c.id) ?? c).hex = e.target.value }, onchange: () => { commit(); board.focus({ preventScroll: true }) } })]
    },
    audio: c => [strip(c.name), h('audio', { controls: true, preload: 'metadata', src: c.src, onerror: cantPlay })],
    video: c => {
      const e = h('video', { src: c.src + '#t=0.1', preload: 'metadata', playsInline: true, style: `aspect-ratio:${c.r ?? 16 / 9}`, onerror: cantPlay })
      if (!c.r) e.onloadedmetadata = () => { const k = byId.get(c.id); if (e.videoWidth && k) { late(k, { r: e.videoWidth / e.videoHeight }); e.style.aspectRatio = k.r } }
      return [e, h('button.play', { type: 'button', 'aria-label': T('شغّل', 'Play') }, icon(Play, 26)), strip(c.name)]
    },
    file: c => h('div.pg', h('span.pgi.ext', { dir: 'ltr' }, c.src.split('.').pop().slice(0, 4)), h('div', h('b', { dir: 'auto', title: c.name }, c.name), h('small', fmtSize(c.size)))),
    map: c => [h('div.mp', h('img', { src: c.image, draggable: 'false', decoding: 'async', alt: '' }), icon(MapPin, 34)), strip(c.name || `${(+c.lat).toFixed(4)}, ${(+c.lon).toFixed(4)}`, h('small', { dir: 'ltr' }, '© OpenStreetMap'))],
    sketch: inkSvg, ink: inkSvg, dot: () => [],
  }
  const offTree = onTree(() => { for (const c of body.cards) if (c.t === 'page') fill(c) })

  // ---------- arrows ----------
  function rect(c) {
    if (!c) return null
    if (c.t === 'dot') return { x: c.x + 6, y: c.y + 6, w: 0, h: 0, dot: true }
    if (!c.col) return { x: c.x, y: c.y, w: c.w, h: H(c) }
    const col = byId.get(c.col), el = els.get(c.id)
    if (!col) return null
    if (!el?.offsetHeight) return { x: col.x, y: col.y, w: col.w, h: H(col) }
    return { x: col.x + el.offsetLeft, y: col.y + el.offsetTop, w: el.offsetWidth, h: el.offsetHeight }
  }
  function bounds(cs) {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity
    for (const r of cs.map(rect)) if (r) { a = Math.min(a, r.x); b = Math.min(b, r.y); c = Math.max(c, r.x + r.w); d = Math.max(d, r.y + r.h) }
    return { x: a, y: b, w: c - a, h: d - b }
  }
  function edge(r, tx, ty) {
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2, dx = tx - cx, dy = ty - cy
    if (r.dot) return [cx, cy]
    const k = Math.min((r.w / 2 + 5) / (Math.abs(dx) || 1e-6), (r.h / 2 + 5) / (Math.abs(dy) || 1e-6), 1)
    return [cx + dx * k, cy + dy * k, Math.abs(dx) * r.h > Math.abs(dy) * r.w]
  }
  function curve(a, b) {
    const [x1, y1, side] = edge(a, b.x + b.w / 2, b.y + b.h / 2), [x2, y2] = edge(b, a.x + a.w / 2, a.y + a.h / 2)
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2
    if (a.dot || b.dot) return { d: `M${x1} ${y1}L${x2} ${y2}`, mx, my } // a free line is straight
    return { d: side ? `M${x1} ${y1}C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}` : `M${x1} ${y1}C${x1} ${my} ${x2} ${my} ${x2} ${y2}`, mx, my }
  }
  function lines(only) {
    const todo = only ? body.lines.filter(l => only.has(l.a) || only.has(l.b)) : body.lines
    // All sizes are read first and written after, so the browser lays out once.
    const geo = todo.map(l => { const a = rect(byId.get(l.a)), b = rect(byId.get(l.b)); return a && b ? curve(a, b) : { d: '', mx: 0, my: 0 } })
    todo.forEach((l, i) => {
      let g = paths.get(l.id)
      if (!g) {
        g = document.createElementNS(NS, 'g')
        g.innerHTML = '<path class="hit"/><path class="ln" marker-end="url(#tip)"/>'
        g.dataset.line = l.id
        paths.set(l.id, g)
        svg.append(g)
      }
      const { d, mx, my } = geo[i], [hit, ln, text] = g.children
      if (g.geo !== d) { g.geo = d; g.mid = [mx, my]; hit.setAttribute('d', d); ln.setAttribute('d', d) }
      if (l.text) {
        const t = text ?? g.appendChild(document.createElementNS(NS, 'text'))
        if (t.textContent !== l.text) t.textContent = l.text
        t.setAttribute('x', mx); t.setAttribute('y', my + 5)
      } else text?.remove()
      const cls = `${l.color ? 'k' + l.color : ''}${selLine === l.id ? ' sel' : ''}${l.plain ? ' plain' : ''}`
      if (g.getAttribute('class') !== cls) g.setAttribute('class', cls)
    })
    if (!only) { const keep = new Set(body.lines.map(l => l.id)); for (const [id, g] of paths) if (!keep.has(id)) { g.remove(); paths.delete(id) } }
  }

  // ---------- selection ----------
  function selection(ids) {
    if (ids) {
      sel.clear()
      for (const i of ids) sel.add(i)
      if (selLine) { selLine = null; lines() }
    }
    for (const el of world.querySelectorAll('.card.sel')) if (!sel.has(el.id.slice(2))) el.classList.remove('sel')
    for (const id of sel) els.get(id)?.classList.add('sel')
    world.classList.toggle('one', sel.size === 1)
    drawBar()
  }
  const picked = () => [...sel].map(i => byId.get(i)).filter(Boolean)
  function drawBar() {
    const cs = picked(), l = selLine && body.lines.find(l => l.id === selLine)
    bar.hidden = !(cs.length || l) || !!editing || !!drag || !!pen
    for (const el of world.querySelectorAll('.dot.on')) el.classList.remove('on')
    if (l) for (const i of [l.a, l.b]) if (byId.get(i)?.t === 'dot') els.get(i)?.classList.add('on')
    if (bar.hidden) return
    if (l) {
      bar.replaceChildren(...swatches(l.color ?? 0, k => { l.color = k; lines(); commit(); drawBar() }), h('i.sep'), ...lineItems(l).map(i => ibtn(i.icon, i.label, i.run)))
      bar.w = bar.offsetWidth
      return placeBar()
    }
    const one = cs.length === 1 ? cs[0] : null
    const tint = cs.some(c => !PLAIN.has(c.t))
    bar.replaceChildren(...[
      tint && swatches(cs.every(c => (c.color ?? 0) === (cs[0].color ?? 0)) ? cs[0].color ?? 0 : -1, k => { for (const c of picked()) { c.color = k; fill(c) } commit(); drawBar() }),
      tint && h('i.sep'),
      one?.t === 'link' && ibtn(ArrowUpRight, T('افتح الرابط', 'Open link'), () => activate(one)),
      one?.t === 'page' && ibtn(ArrowUpRight, T('افتح', 'Open'), () => activate(one)),
      one && pages.has(one.page) && ibtn(Palette, T('الأيقونة واللون', 'Icon and colour'), e => pickIcon(e.currentTarget, pages.get(one.page))),
      one?.t === 'note' && !one.talk && ibtn(FilePlus2, T('حوّلها إلى صفحة', 'Turn into a page'), () => toPage(one)),
      one?.t === 'head' && ibtn(ALargeSmall, T('الحجم', 'Size'), () => { one.size = (one.size ?? 2) % 3 + 1; fill(one); commit() }),
      one?.t === 'color' && ibtn(Pipette, T('غيّر اللون', 'Change the colour'), () => activate(one)),
      one?.t === 'color' && ibtn(ClipboardCopy, T('انسخ رمز اللون', 'Copy the colour code'), () => navigator.clipboard.writeText(one.hex).then(() => toast(T('نُسخ الرمز', 'Copied')), () => toast(one.hex))),
      one?.t === 'map' && ibtn(ZoomIn, T('كبّر الخريطة', 'Zoom in'), () => mapZoom(one, 1)),
      one?.t === 'map' && ibtn(ZoomOut, T('صغّر الخريطة', 'Zoom out'), () => mapZoom(one, -1)),
      (one?.t === 'map' || one?.t === 'file') && ibtn(ArrowUpRight, T('افتح', 'Open'), () => activate(one)),
      (one?.t === 'ink' || one?.t === 'sketch') && ibtn(Pencil, T('أكمل الرسم', 'Keep drawing'), () => activate(one)),
      cs.some(c => c.lock) && ibtn(LockOpen, T('افتح القفل', 'Unlock'), () => { for (const k of picked()) { delete k.lock; fill(k) } commit(); drawBar() }),
      cs.length > 1 && ibtn(Columns3, T('اجمعها في عمود', 'Group into a column'), group),
      cs.length > 1 && ibtn(Spline, T('صِلها بأسهم', 'Connect with arrows'), connect),
      ibtn(Copy, T('كرّر', 'Duplicate'), () => dup()), ibtn(Trash2, T('احذف', 'Delete'), () => del()),
    ].flat().filter(Boolean))
    bar.w = bar.offsetWidth
    placeBar()
  }
  const swatches = (cur, run) => COLORS.map((name, k) => h('button.sw.k' + k + (k === cur ? '.on' : ''), { 'aria-pressed': String(k === cur), type: 'button', title: name, 'aria-label': name, onclick: () => run(k) }))
  const lineItems = l => [
    { icon: Type, label: T('اكتب على السهم', 'Label the arrow'), run: () => nameLine(l) },
    { icon: ArrowLeftRight, label: T('اعكس الاتجاه', 'Reverse direction'), run: () => { [l.a, l.b] = [l.b, l.a]; lines(); commit() } },
    { icon: l.plain ? MoveUpRight : Minus, label: l.plain ? T('برأس سهم', 'With an arrowhead') : T('بلا رأس سهم', 'Without an arrowhead'), run: () => { l.plain = !l.plain || undefined; lines(); commit(); drawBar() } },
    { icon: Trash2, label: T('احذف', 'Delete'), hint: 'Del', danger: true, run: () => { selLine = l.id; del() } },
  ]
  async function nameLine(l) {
    const [x, y] = paths.get(l.id).mid
    const text = await ask({ x: box.left + v.x + x * v.z, y: box.top + v.y + y * v.z }, { value: l.text ?? '', label: T('نص على السهم', 'Arrow label') })
    if (dead || text == null) return
    l = body.lines.find(k => k.id === l.id)
    if (l) { l.text = text || undefined; lines(); commit() }
  }
  function placeBar() {
    const g = selLine && paths.get(selLine), free = g && body.lines.find(l => l.id === selLine), ends = free ? [byId.get(free.a), byId.get(free.b)] : []
    const r = !g ? bounds(picked()) : ends.every(c => c?.t === 'dot') ? bounds(ends) : { x: g.mid[0], y: g.mid[1], w: 0, h: 0 }
    const x = Math.max(onRight ? 8 : side, Math.min(box.width - bar.w - (onRight ? side : 8), v.x + (r.x + r.w / 2) * v.z - bar.w / 2))
    let y = v.y + r.y * v.z - 50
    const col = !g && sel.size === 1 && byId.get(picked()[0]?.col)
    if (col && y < v.y + (col.y + 58) * v.z) y = v.y + col.y * v.z - 50 // above the column, not over its name
    if (y < 8) y = Math.min(box.height - 52, v.y + (r.y + r.h) * v.z + 12)
    bar.style.transform = `translate(${Math.round(x)}px,${Math.round(Math.max(8, y))}px)`
  }

  // ---------- changing the board ----------
  const top = () => body.cards.reduce((m, c) => Math.max(m, c.z ?? 0), 0) + 1
  /** The free spot nearest the middle of the screen, so a new card never covers an old one. */
  function center(t, w = W[t]) {
    const m = toWorld(box.left + box.width / 2, box.top + box.height / 2), hh = t === 'image' || t === 'col' ? 220 : 110
    const x0 = m.x - w / 2, y0 = m.y - hh / 2, tops = body.cards.filter(c => !c.col)
    for (let ring = 0; ring < 14; ring++) for (const [i, j] of ring ? [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]] : [[0, 0]]) {
      const r = { x: x0 + i * ring * 60 - 14, y: y0 + j * ring * 40 - 14, w: w + 28, h: hh + 28 }
      if (!tops.some(c => hits(c, r))) return { x: Math.round(r.x + 14), y: Math.round(r.y + 14) }
    }
    return { x: Math.round(x0 + 20), y: Math.round(y0 + 20) }
  }
  function add(c, at) {
    const { col, ...xy } = at ?? center(c.t, c.w), into = !LOOSE.has(c.t) && byId.get(col)
    c = { id: uid(), w: W[c.t], z: top(), ...xy, ...c }
    body.cards.push(c)
    byId.set(c.id, c)
    into ? putIn(into, [c]) : mount(c)
    return c
  }
  function remove(ids) {
    const all = new Set(ids)
    for (const c of body.cards) if (all.has(c.col)) all.add(c.id)
    const cols = new Set([...all].map(i => byId.get(i)?.col).filter(i => i && !all.has(i)))
    body.cards = body.cards.filter(c => !all.has(c.id))
    body.lines = body.lines.filter(l => !all.has(l.a) && !all.has(l.b))
    for (const i of all) { forget(i); sel.delete(i) }
    index()
    cols.forEach(i => fill(byId.get(i)))
    lines()
  }
  function del() {
    let gone = 0
    if (selLine) { body.lines = body.lines.filter(l => l.id !== selLine); selLine = null; lines() }
    else {
      const go = picked().filter(c => !c.lock && !kids(c.id).some(k => k.lock))
      gone = go.length
      if (go.length < sel.size) toast(T('البطاقة المقفلة لا تُحذف، ولا العمود الذي فيه بطاقة مقفلة. افتح القفل أولاً.', 'A locked card is not deleted, nor a column that holds one. Unlock it first.'))
      remove(go.map(c => c.id))
    }
    selection(); commit(); board.focus({ preventScroll: true })
    const now = last
    if (gone && !sel.size) toast(gone === 1 ? T('حُذفت البطاقة', 'Card deleted') : T('حُذفت البطاقات', 'Cards deleted'), { label: T('تراجع', 'Undo'), here: true, run: () => { if (dead) return; pen?.end(); last === now && travel(undoS, redoS) } })
  }
  /** What a step did to pages: taking the step back puts them in the trash, where nothing is lost. */
  const pagesBorn = qs => qs.length ? { back: () => qs.forEach(q => trash(q, true)), go: () => qs.forEach(untrash) } : undefined
  /** Copies cards with fresh ids, keeping columns and the arrows between copied cards. A copied board is a real copy with its content. */
  function clone(cs, ls, dx, dy, record = true, into) {
    const qs = cs.map(c => c.t === 'page' && pages.get(c.page)).map(q => q && !q.trashed && q !== p && pages.get(q.parent)?.body.cards?.some(k => k.page === q.id) && duplicate(q, { title: titleOf(q) + T(' (نسخة)', ' (copy)'), parent: p.id, order: Date.now() }))
    const ids = new Map(cs.map(c => [c.id, uid()])), z = top()
    const out = cs.map((c, i) => ({ ...structuredClone(c), id: ids.get(c.id), col: ids.get(c.col), lock: undefined, z: z + i, x: (c.x ?? 0) + dx, y: (c.y ?? 0) + dy }))
    out.forEach((c, i) => { if (qs[i]) c.page = qs[i].id })
    body.cards.push(...out)
    body.lines.push(...ls.filter(l => ids.has(l.a) && ids.has(l.b)).map(l => ({ ...l, id: uid(), a: ids.get(l.a), b: ids.get(l.b) })))
    index()
    sel.clear()
    if (into && out.every(c => !c.col && !LOOSE.has(c.t))) putIn(into.col, out, into.before)
    else for (const c of out) if (!c.col) mount(c)
    lines(); selection(out.filter(c => !c.col || into).map(c => c.id))
    const made = pagesBorn(qs.filter(Boolean))
    if (record) commit(made)
    return made
  }
  function grab() {
    const cs = picked().map(c => c.col && !sel.has(c.col) ? { ...c, ...rect(c), col: undefined } : c)
    for (const c of body.cards) if (sel.has(c.col) && !sel.has(c.id)) cs.push(c)
    return cs
  }
  /** Moves cards into a column, before the given card or at the end. */
  function putIn(col, cs, before) {
    const set = new Set(cs), rest = body.cards.filter(c => !set.has(c))
    for (const c of set) { const el = els.get(c.id); if (el) ro.unobserve(el); mounted.delete(c.id); c.col = col.id }
    rest.splice(before ? rest.indexOf(before) : rest.length, 0, ...set)
    body.cards = rest
    delete col.shut
    fill(col)
  }
  function group() {
    const cs = picked().filter(c => !LOOSE.has(c.t)).map(c => [c, rect(c)]).sort((a, b) => a[1].y - b[1].y).map(a => a[0])
    if (!cs.length) return
    const r = bounds(cs), from = new Set(cs.map(c => c.col).filter(Boolean)), col = add({ t: 'col', title: '' }, { x: r.x, y: r.y })
    putIn(col, cs)
    from.forEach(i => fill(byId.get(i)))
    lines(); selection([col.id]); commit(); editCol(col)
  }
  function connect() {
    const ids = picked().filter(c => c.t !== 'dot').map(c => c.id)
    ids.slice(1).forEach((b, i) => { const a = ids[i]; if (!body.lines.some(l => l.a === a && l.b === b)) body.lines.push({ id: uid(), a, b }) })
    lines(); commit()
  }
  /** Ctrl+Enter: straight on to the next note, under this one or next in its column. */
  function nextNote() {
    const a = editing.c, r = rect(a), col = byId.get(a.col)
    if (isEmptyDoc(editing.ed.getJSON())) return
    stopEdit()
    const at = { x: r.x, y: Math.round(r.y + r.h + 12), w: a.w, h: 60 }
    for (let hit; (hit = body.cards.find(c => !c.col && hits(c, at)));) at.y = Math.round(hit.y + H(hit) + 12)
    const c = add({ t: 'note', doc: textDoc(''), w: a.w, color: a.color }, { x: at.x, y: at.y })
    if (col) { const list = kids(col.id); putIn(col, [c], list[list.indexOf(a) + 1]) }
    edit(c)
  }
  function dup() {
    const cs = picked(), col = byId.get(cs[0]?.col), list = col && kids(col.id)
    if (!col || cs.some(c => c.col !== col.id)) return clone(grab(), body.lines, 24, 24)
    clone(list.filter(c => sel.has(c.id)), body.lines, 0, 0, true, { col, before: list[list.findLastIndex(c => sel.has(c.id)) + 1] })
  }
  function toPage(c) {
    const doc = structuredClone(c.doc), first = doc.content?.[0]
    const text = first?.content?.every(n => n.type === 'text') ? first.content.map(n => n.text).join('') : '', title = text.length > 80 ? text.slice(0, 80).replace(/\s\S*$/, '') + '…' : text
    if (title && title === text && !first.content.some(n => n.marks?.length)) doc.content.shift() // a longer or styled line also stays in the page
    if (!doc.content?.length) doc.content = [{ type: 'paragraph' }]
    const q = newPage('doc', p.id, { title, body: doc })
    delete c.doc
    Object.assign(c, { t: 'page', page: q.id })
    fill(c); selection([c.id]); commit(pagesBorn([q]))
  }
  async function addLink(url, at) {
    const { id } = add({ t: 'link', url: url.trim() }, at)
    selection([id]); commit()
    try {
      const r = await host('link', { url: url.trim() }), c = byId.get(id)
      if (dead || !c) return
      late(c, { title: r.title, desc: r.desc, image: r.image && ASSETS + r.image })
      fill(c)
    } catch { /* offline or blocked: the card keeps its address */ }
  }
  function addImages(list, at) {
    const out = list.map((i, n) => add({ t: 'image', ...i, w: Math.min(W.image, i.w) }, at && { ...at, x: at.x + n * 32, y: at.y + n * 32 }))
    if (out.length) { selection(out.map(c => c.id)); commit() }
  }
  /** Any file: pictures become pictures, sound and film play on the board, the rest is kept as a file card. */
  async function take(files, at) {
    const pics = files.filter(f => PICS.test(f.type)), rest = files.filter(f => !PICS.test(f.type))
    if (pics.length) { const got = await importImages(pics); board1().addImages(got, at) }
    if (!rest.length) return
    let got = []
    try { got = await addFiles(rest) } catch { /* told below */ }
    if (got.length < rest.length) toast(T('تعذّر نسخ بعض الملفات. جرّب إضافتها من زر «ملف».', 'Some files could not be copied. Try the File button.'))
    board1().addGot(got, at)
  }
  function addGot(got, at) {
    const out = got.map(({ kind, ...g }, n) => add({ t: kind === 'audio' || kind === 'video' ? kind : 'file', ...g }, at && { ...at, x: at.x + n * 32, y: at.y + n * 32 }))
    if (out.length) { selection(out.map(c => c.id)); commit() }
  }
  const pick = (accept, at) => { const i = h('input', { type: 'file', multiple: true, accept, onchange: () => take([...i.files], at) }); i.click() }
  const screen = (at, btn) => btn ?? (at ? { x: box.left + v.x + at.x * v.z, y: box.top + v.y + at.y * v.z } : { x: innerWidth / 2, y: innerHeight / 3 })
  const noMap = () => toast(T('تعذّر جلب الخريطة. تأكد من اتصال الإنترنت وجرّب مرة أخرى.', 'Could not get the map. Check the internet connection and try again.'))
  async function addMap(at, btn) {
    const q = await ask(screen(at, btn), { label: T('اسم المكان أو رابطه', 'Place name or link'), ok: T('أضف', 'Add') })
    if (!q) return
    let r
    try { r = await host('map', { q, lang: T('ar', 'en') }) } catch { return noMap() }
    if (!r) return toast(T('لم أجد هذا المكان. جرّب اسماً أوضح، أو ألصق رابطه من خرائط غوغل.', 'No such place found. Try a fuller name, or paste its Google Maps link.'))
    board1().addMapCard(r, at)
  }
  function addMapCard(r, at) { selection([add({ t: 'map', ...r, image: ASSETS + r.image }, at).id]); commit() }
  const self = current = { p, addImages, addGot, addMapCard }, board1 = () => dead && current?.p === p ? current : self
  async function mapZoom(c, d) {
    if (c.zoom + d > 18 || c.zoom + d < 2) return
    try {
      const r = await host('map', { q: c.name, lang: '', lat: +c.lat, lon: +c.lon, zoom: c.zoom + d })
      c = byId.get(c.id)
      if (c) { Object.assign(c, { zoom: r.zoom, image: ASSETS + r.image }); fill(c); commit() }
    } catch { noMap() }
  }
  function startPen(c) {
    stopEdit(); selection([])
    const svg = els.get(c.id)?.querySelector('svg')
    if (!svg) return
    pen = penMode(board, tools, c, svg, { changed: () => save(p), done: () => {
      pen = null
      if (!c.ink.length) remove([c.id])
      else { if (c.t === 'ink') trim(c, svg); fill(c); put(c) }
      lines(); commit()
      if (!dead) board.focus({ preventScroll: true })
    } })
  }
  const arm = on => { armed = on; board.classList.toggle('line', on); tools.querySelector('[data-k=line]')?.classList.toggle('on', on) }
  const dot = (x, y) => add({ t: 'dot' }, { x: Math.round(x) - 6, y: Math.round(y) - 6 })
  function addLine(a, b) { const l = { id: uid(), a: a.id, b: b.id }; body.lines.push(l); selection([]); selLine = l.id; lines(); drawBar(); commit() }
  function subPage(type, at) { const q = newPage(type, p.id); selection([add({ t: 'page', page: q.id }, at).id]); commit(pagesBorn([q])) }
  const kinds = {
    note: at => edit(add({ t: 'note', doc: textDoc('') }, at)),
    todo: at => edit(add({ t: 'note', doc: { type: 'doc', content: [{ type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph' }] }] }] } }, at)),
    col: at => editCol(add({ t: 'col', title: '' }, at)),
    image: at => pick('image/*', at),
    audio: at => pick('audio/*', at),
    file: at => pick('', at),
    video: (at, btn) => menu(screen(at, btn), [{ icon: Upload, label: T('من جهازي', 'From my computer'), run: () => pick('video/*', at) }, { icon: Link2, label: T('رابط', 'Link'), run: () => kinds.link(at, btn) }]),
    map: addMap,
    line: at => at ? addLine(dot(at.x, at.y), dot(at.x + 180, at.y)) : arm(!armed),
    talk: at => edit(add({ t: 'note', talk: Date.now(), doc: textDoc('') }, at)),
    table: at => { const cell = type => ({ type, content: [{ type: 'paragraph' }] }), row = type => ({ type: 'tableRow', content: [cell(type), cell(type), cell(type)] }); edit(add({ t: 'note', w: 420, doc: { type: 'doc', content: [{ type: 'table', content: [row('tableHeader'), row('tableCell'), row('tableCell')] }] } }, at), undefined, 'start') },
    head: at => editCol(add({ t: 'head', title: '' }, at)),
    color: at => { const c = add({ t: 'color', hex: '#2f8f83' }, at); selection([c.id]); commit(); activate(c) },
    sketch: at => startPen(add({ t: 'sketch', ink: [], vw: 420, vh: 300, r: 1.4 }, at)),
    ink: () => startPen(add({ t: 'ink', ink: [], vw: 100, vh: 100, r: 1 }, toWorld(box.left + 100, box.top + 100))),
    link: async (at, btn) => { const u = await ask(screen(at, btn), { label: T('ألصق الرابط', 'Paste a link'), ok: T('أضف', 'Add') }); if (u) addLink(isUrl(u) ? u : 'https://' + u, at) },
    board: at => subPage('board', at),
    doc: at => subPage('doc', at),
  }
  const TOOLS = [['note', StickyNote, T('ملاحظة', 'Note')], ['link', Link2, T('رابط', 'Link')], ['todo', ListChecks, T('مهام', 'To-do')], ['line', MoveUpRight, T('سهم', 'Arrow')], ['board', PanelsTopLeft, T('لوحة', 'Board')], ['col', Columns3, T('عمود', 'Column')],
    ['talk', MessageSquare, T('تعليق', 'Comment')], ['table', TableIcon, T('جدول بسيط', 'Table')], ['sketch', PenLine, T('رسمة', 'Sketch')], ['color', SwatchBook, T('لون', 'Colour')], ['doc', FileText, T('صفحة', 'Page')], ['audio', AudioLines, T('صوت', 'Audio')],
    ['map', MapPin, T('خريطة', 'Map')], ['video', SquarePlay, T('فيديو', 'Video')], ['head', Heading, T('عنوان', 'Heading')], ['image', ImageIcon, T('صورة', 'Image')], ['file', Upload, T('ملف', 'File')], ['ink', Brush, T('قلم', 'Draw')]]
  const use = (k, at, btn) => { pen?.end(); if (k !== 'line') arm(false); kinds[k](at, btn) }
  for (const [k, i, label] of TOOLS) {
    const b = h('button', { type: 'button', 'data-k': k, title: TIPS[k] + (k === 'line' ? '' : T('\nاضغط للإضافة، أو اسحبها إلى مكانها', '\nClick to add, or drag into place')) }, icon(i, 19), h('span', label))
    // Click adds in the middle; dragging out of the bar drops it exactly where it is released.
    b.addEventListener('pointerdown', e => {
      if (e.button) return
      let ghost
      const move = m => {
        if (!ghost && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) > 6) { ghost = h('div.ghost', icon(i, 22)); document.body.append(ghost) }
        if (ghost) ghost.style.transform = `translate(${m.clientX - 22}px,${m.clientY - 22}px)`
      }
      const esc = k => { if (k.key === 'Escape' && ghost) { k.preventDefault(); k.stopPropagation(); up(k) } }
      const up = m => {
        removeEventListener('keydown', esc, true); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up)
        if (!ghost) return
        ghost.remove()
        b.skip = true
        addEventListener('pointerup', () => setTimeout(() => { b.skip = false }), { once: true }); if (m.type !== 'keydown') setTimeout(() => { b.skip = false })
        const t = m.type === 'pointerup' && document.elementFromPoint(m.clientX, m.clientY)
        if (t && board.contains(t) && !t.closest('.tools')) use(k, spot(m, 30, 20))
      }
      addEventListener('keydown', esc, true); addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up)
    })
    b.addEventListener('click', e => { if (!b.skip && e.detail < 2) use(k, undefined, b) })
    tools.append(b)
  }

  /** A place on the board under the pointer, and the column there if any. */
  function spot(e, dx = 0, dy = 0) {
    const w = toWorld(e.clientX, e.clientY), c = under(e)
    return { x: Math.round(w.x - dx), y: Math.round(w.y - dy), col: c?.t === 'col' ? c.id : c?.col }
  }

  // ---------- editing inside a card ----------
  function edit(c, ev, at = 'end') {
    if (editing?.c === c) return
    stopEdit()
    if (c.t === 'col' || c.t === 'head') return editCol(c)
    if (c.t !== 'note') return
    const el = els.get(c.id), slot = el.querySelector('.prose')
    slot.replaceChildren()
    el.classList.add('editing')
    const ed = createEditor(slot, {
      content: c.doc, page: p.id, full: false, placeholder: T('اكتب هنا', 'Write here'),
      onChange: j => { c.doc = j; save(p) }, onNext: nextNote,
      onLate: nodes => { const k = p.body.cards.find(k => k.id === c.id); if (!k?.doc) return; k.doc = { ...k.doc, content: [...k.doc.content, ...nodes] }; if (!dead) { fill(k); commit() } save(p) },
      // Going to another program to copy something is not the end of the note.
      onBlur: () => setTimeout(() => { if (document.hasFocus() && editing?.ed === ed && !ed.isFocused && !popupOpen()) stopEdit() }),
    })
    editing = { c, ed, el, was: c.doc, first: JSON.stringify(ed.getJSON()) }
    selection([c.id])
    focusAt(ed, at)
    if (ev) { const pos = ed.view.posAtCoords({ left: ev.clientX, top: ev.clientY }); if (pos) ed.commands.setTextSelection(pos.pos) }
    if (v.z < .6) { const r = rect(c); zoomAt(box.left + v.x + (r.x + r.w / 2) * v.z, box.top + v.y + (r.y + r.h / 2) * v.z, 1 / (target?.z || v.z)) } else reveal(c)
  }
  /** Keeps the card being written inside the window; when it is taller than the window, its end. */
  function reveal(c) {
    if (target?.z) return
    const r = rect(c), b = target ?? v, x = b.x + r.x * v.z, y = b.y + r.y * v.z, w = r.w * v.z, hh = r.h * v.z, m = 24
    const dx = x < m ? m - x : Math.min(0, box.width - m - x - w), dy = y + hh > box.height - m ? box.height - m - y - hh : Math.max(0, Math.min(m - y, box.height - m - y - hh))
    if (dx || dy) go({ x: b.x + dx, y: b.y + dy })
  }
  function stopEdit() {
    if (!editing) return
    const { c, ed, el, title, was, first } = editing
    editing = null
    if (title) {
      title.contentEditable = 'false'
      c.title = title.textContent.trim()
      if (!c.title) title.replaceChildren()
    } else {
      c.doc = ed.getJSON()
      if (JSON.stringify(c.doc) === first) c.doc = was // only looked at
      ed.destroy()
      el.classList.remove('editing')
      fill(c) // an empty card stays: it goes only when its owner deletes it
    }
    commit(); drawBar()
  }
  function editCol(c) {
    stopEdit()
    const title = els.get(c.id).querySelector('.colt,.hd')
    selection([c.id])
    title.contentEditable = 'plaintext-only'
    editing = { c, title }
    bar.hidden = true
    title.focus()
    getSelection().selectAllChildren(title)
    title.onblur = () => document.hasFocus() && editing?.title === title && stopEdit()
    title.onkeydown = e => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); board.focus({ preventScroll: true }) } }
  }
  /** Delete while writing: with nothing left to delete in front of the caret, it deletes the card. */
  function spent() {
    const { c, ed, title } = editing, root = title ?? ed.view.dom
    if (title ? !title.textContent : !/"type":"(text|pageLink|image|horizontalRule)"/.test(JSON.stringify(ed.getJSON()))) return !kids(c.id).length
    const s = getSelection()
    if (c.t === 'col' || !s.isCollapsed || !root.contains(s.anchorNode)) return false
    const r = s.getRangeAt(0).cloneRange() // asked of the page too: the editor hears of a moved caret a moment late
    r.setEnd(root, root.childNodes.length)
    if (r.toString()) return false
    if (title) return true
    const { doc, selection: { to, $to } } = ed.state
    return !ed.isActive('table') && doc.content.size - to <= $to.depth
  }
  let listOpen = false // Escape closes the "/" list first, and only then the card
  world.addEventListener('keydown', e => {
    listOpen = !!document.querySelector('.slash:not([hidden])')
    // Nothing was written yet, so undo means the step before: a card added by mistake goes away.
    if (editing && (e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && !e.shiftKey && (editing.title ? editing.title.textContent.trim() === (editing.c.title ?? '') : !editing.ed.can().undo())) {
      e.preventDefault(); e.stopPropagation()
      stopEdit(); travel(undoS, redoS)
      return board.focus({ preventScroll: true })
    }
    if (e.key !== 'Delete' || !editing || e.isComposing || e.ctrlKey || e.shiftKey || e.altKey) return
    // Someone deleting letter by letter must not lose the card with one press too many.
    if (e.repeat || editing.cut || !spent()) { editing.cut = true; return }
    e.preventDefault(); e.stopPropagation()
    const { c } = editing
    stopEdit(); selection([c.id]); del()
  }, true)
  const flushEdit = () => { pen?.end(); if (editing) { editing.ed ? editing.c.doc = editing.ed.getJSON() : editing.c.title = editing.title.textContent.trim(); save(p) } }
  beforeFlush.add(flushEdit)

  function activate(c) {
    if (c.t === 'page') { const q = pages.get(c.page); q && !q.trashed ? open(q.id) : toast(T('هذه الصفحة في المحذوفات. أرجعها من أسفل القائمة الجانبية.', 'This page is in the trash. Restore it from the bottom of the sidebar.')) }
    else if (c.t === 'link') host('open', { url: c.url })
    else if (c.t === 'map') host('open', { url: `https://www.google.com/maps/search/?api=1&query=${c.lat},${c.lon}` })
    else if (c.t === 'color') els.get(c.id).querySelector('.pick').showPicker()
    else if (c.t === 'ink' || c.t === 'sketch') startPen(c)
    else if (c.t === 'video' && els.get(c.id).querySelector('video')) play(c)
    else if (c.t === 'audio' && els.get(c.id).querySelector('audio')) { const a = els.get(c.id).querySelector('audio'); a.paused ? a.play() : a.pause() }
    else if (c.t === 'file' || c.t === 'audio' || c.t === 'video') host('openfile', { name: c.src.split('/').pop() }).catch(() => toast(T('تعذّر فتح الملف. ربما حُذف من مجلد كشكول. أضفه من جديد.', 'This file could not be opened. It may be gone from the Kashkool folder; add it again.')))
    else if (c.t === 'dot') return
    else if (c.t === 'image') { const d = h('dialog.light', { onclick: () => d.close(), onclose: () => d.remove() }, h('img', { src: c.src, alt: '' })); document.body.append(d); d.showModal() }
    else edit(c)
  }
  function play(c) { const el = els.get(c.id), m = el.querySelector('video'); if (!m) return activate(c); el.classList.add('playing'); m.controls = true; m.play() }
  function toggleTask(c, input) {
    const n = [...els.get(c.id).querySelectorAll('li[data-checked] > label input')].indexOf(input)
    let i = -1
    const walk = x => { if (x.type === 'taskItem' && ++i === n) x.attrs = { ...x.attrs, checked: !x.attrs?.checked }; x.content?.forEach(walk) }
    walk(c.doc)
    fill(c); commit()
  }

  // ---------- pointer ----------
  const cardAt = t => { const el = t?.closest?.('.card'); return el && world.contains(el) ? byId.get(el.id.slice(2)) : null }
  let presses = 0 // a double click that began on the page before is not meant for this board
  board.addEventListener('pointerdown', e => {
    presses++
    if (drag || e.target.closest('.tools,.selbar,.zoomer,.penbar')) return
    const c = cardAt(e.target)
    if (editing && c && editing.c === c) return // the text editor owns the pointer
    stopEdit(); settleNudge()
    if (document.activeElement !== board) board.focus({ preventScroll: true })
    target = null
    if (!e.button && !space && !armed && e.target.closest('audio,video[controls]')) { if (!sel.has(c.id)) selection([c.id]); return } // the player owns the pointer
    const grip = e.target.dataset?.h, line = e.target.closest('[data-line]')
    const base = { id: e.pointerId, sx: e.clientX, sy: e.clientY, t: e.target, grab: toWorld(e.clientX, e.clientY) }
    if (e.button === 1 || (e.button === 0 && space)) drag = { ...base, kind: 'pan', vx: v.x, vy: v.y }
    else if (e.button) return
    else if (armed) drag = { ...base, kind: 'connect', c: c && c.t !== 'dot' ? c : null, free: true, from: toWorld(e.clientX, e.clientY) }
    else if (grip === 'size') drag = { ...base, kind: 'size', c, w0: c.w }
    else if (grip === 'connect') drag = { ...base, kind: 'connect', c }
    else if (line) {
      selection([]); selLine = line.dataset.line; lines(); drawBar()
      const l = body.lines.find(l => l.id === selLine), ends = [byId.get(l.a), byId.get(l.b)]
      if (!ends.every(k => k.t === 'dot')) return
      drag = { ...base, kind: 'card', c: ends[0], ends } // a free line moves by its body
    }
    else if (c && byId.has(c.id)) {
      const was = sel.size === 1 && sel.has(c.id), mod = e.shiftKey || e.ctrlKey
      if (mod) { sel.has(c.id) ? sel.delete(c.id) : sel.add(c.id); selection() }
      else if (!sel.has(c.id)) selection([c.id])
      drag = { ...base, kind: 'card', c, was, mod }
    } else {
      if (!e.shiftKey) selection([])
      drag = { ...base, kind: 'box', keep: [...sel] }
    }
    e.preventDefault()
    board.setPointerCapture(e.pointerId)
    if (drag.kind === 'pan') board.classList.add('panning')
  })
  let mv = null, mq = 0, mouse = null
  board.addEventListener('pointermove', e => { mouse = e; if (drag && e.pointerId === drag.id) { mv = e; mq ||= requestAnimationFrame(step) } })
  function lift() {
    // Cards leave their column the moment they are dragged, at the spot where they were seen.
    if (drag.ends) for (const c of drag.ends) sel.add(c.id)
    if (mv.altKey) drag.made = clone(grab(), body.lines, 0, 0, false) // Alt leaves the original and drags a copy
    const set = picked().filter(c => !(c.col && sel.has(c.col)) && !c.lock)
    const from = new Set(), pos = set.map(c => [c, rect(c)])
    let z = top()
    for (const [c, r] of pos) {
      if (c.col) {
        from.add(c.col)
        Object.assign(c, { x: r.x, y: r.y, w: r.w })
        delete c.col
        mount(c)
      }
      c.z = z++
      put(c)
      els.get(c.id)?.classList.add('lift') // own layer: measured faster even with 1,000 cards
    }
    from.forEach(i => fill(byId.get(i)))
    const ids = new Set(sel)
    for (const c of body.cards) if (sel.has(c.col)) ids.add(c.id)
    Object.assign(drag, { on: true, set: pos.map(([c]) => [c, c.x, c.y]), ids, free: set.length && !set.some(c => LOOSE.has(c.t)) })
    const view = { ...toWorld(box.left, box.top), w: box.width / v.z, h: box.height / v.z }
    drag.box = bounds(set)
    drag.doors = body.cards.filter(c => !ids.has(c.id) && door(c))
    drag.near = [...mounted].map(i => byId.get(i)).filter(c => c && c.t !== 'dot' && !ids.has(c.id) && hits(c, view)).map(rect)
    bar.hidden = true
  }
  /** Pulls the dragged box onto the edges and centres of the cards in view, within 8 screen pixels. */
  function snap(mx, my) {
    const lim = 8 / v.z, b = drag.box, out = { mx, my, d: '' }
    for (const [p0, size, q0, span] of [['x', 'w', 'y', 'h'], ['y', 'h', 'x', 'w']]) {
      const m = p0 === 'x' ? mx : my, side = p0 === 'x' ? my : mx
      let best = lim, far = Infinity, hit = null
      for (const o of drag.near) for (const [i, j] of [[0, 0], [1, 1], [.5, .5], [0, 1], [1, 0]]) {
        const at = o[p0] + o[size] * j, d = at - (b[p0] + m + b[size] * i), gap = Math.abs(o[q0] - b[q0] - side)
        if (Math.abs(d) < best - .01 || (hit && Math.abs(Math.abs(d) - best) <= .01 && gap < far)) { best = Math.abs(d); far = gap; hit = { d, at, o } }
      }
      drag['s' + p0 + p0] = !!hit
      if (!hit) continue
      out['m' + p0] += hit.d
      hit.from = Math.min(hit.o[q0], b[q0] + side); hit.to = Math.max(hit.o[q0] + hit.o[span], b[q0] + side + b[span])
      out.d += p0 === 'x' ? `M${hit.at} ${hit.from}V${hit.to}` : `M${hit.from} ${hit.at}H${hit.to}`
    }
    return out
  }
  function step() {
    mq = 0
    if (!drag || dead) return
    const e = mv, dx = e.clientX - drag.sx, dy = e.clientY - drag.sy
    if (!drag.on) {
      if (Math.hypot(dx, dy) < 4) return
      drag.kind === 'card' ? lift() : drag.on = true
    }
    if (drag.kind === 'pan') { v.x = drag.vx + dx; v.y = drag.vy + dy; return apply() }
    if (drag.kind === 'size') {
      const c = drag.c
      c.w = Math.max(120, Math.round(drag.w0 + toWorld(e.clientX, 0).x - drag.grab.x))
      if (c.r && c.t !== 'video') c.h = Math.round(c.w / c.r)
      put(c)
      bar.hidden = true
      return lines(new Set([c.id]))
    }
    if (drag.kind === 'box') {
      const sx = box.left + v.x + drag.grab.x * v.z, sy = box.top + v.y + drag.grab.y * v.z, x = Math.min(sx, e.clientX), y = Math.min(sy, e.clientY), w = Math.abs(e.clientX - sx), hh = Math.abs(e.clientY - sy)
      marquee.hidden = false
      marquee.style.cssText = `transform:translate(${x - box.left}px,${y - box.top}px);width:${w}px;height:${hh}px`
      const r = { ...toWorld(x, y), w: w / v.z, h: hh / v.z }
      const now = new Set(drag.keep)
      for (const c of body.cards) if (!c.col && hits(c, r)) now.add(c.id)
      for (const i of sel) if (!now.has(i)) { sel.delete(i); els.get(i)?.classList.remove('sel') }
      for (const i of now) if (!sel.has(i)) { sel.add(i); els.get(i)?.classList.add('sel') }
      return
    }
    const w = toWorld(e.clientX, e.clientY)
    if (drag.kind === 'connect') {
      if (!drag.line) {
        drag.line = svg.appendChild(document.createElementNS(NS, 'path'))
        drag.line.setAttribute('class', 'ln sel')
        drag.line.setAttribute('marker-end', 'url(#tip)')
      }
      drag.to = under(e, drag.c)
      mark(drag.to)
      drag.line.setAttribute('d', curve(drag.c ? rect(drag.c) : { ...drag.from, w: 0, h: 0, dot: true }, drag.to ? rect(drag.to) : { x: w.x, y: w.y, w: 0, h: 0, dot: drag.free }).d)
      return
    }
    // Near an edge the board slides along with the card.
    const now = performance.now(), by = Math.min(40, now - (drag.at ?? now)) * .72 // pixels, the same speed on a 60 or a 180 Hz screen
    drag.at = now
    const ex = e.clientX < box.left + 28 ? by : e.clientX > box.right - 28 ? -by : 0, ey = e.clientY < box.top + 28 ? by : e.clientY > box.bottom - 28 ? -by : 0
    if (ex || ey) { v.x += ex; v.y += ey; apply(); mq ||= requestAnimationFrame(step) }
    if (drag.set.length === 1 && drag.c.t === 'dot') mark(drag.to = under(e, drag.c))
    if (drag.free) {
      const at = toWorld(e.clientX, e.clientY)
      drag.col = body.cards.find(c => c.t === 'col' && at.x >= c.x && at.x <= c.x + c.w && at.y >= c.y && at.y <= c.y + H(c)) ?? null
      mark(drag.col)
    }
    if (drag.set.length && drag.doors.length && !drag.ends && drag.c.t !== 'dot') {
      const at = toWorld(e.clientX, e.clientY)
      // The middle of a board card takes the cards in; its edges still mean a place in the column.
      drag.into = drag.doors.find(c => { const r = els.has(c.id) && rect(c); return r && at.x >= r.x && at.x <= r.x + r.w && at.y >= r.y + r.h * .2 && at.y <= r.y + r.h * .8 }) ?? null
      if (drag.into) drag.col = null
      mark(drag.into ?? drag.col ?? null)
    }
    let mx = toWorld(e.clientX, 0).x - drag.grab.x, my = toWorld(0, e.clientY).y - drag.grab.y, d = ''
    if (drag.set.length && !drag.col && !drag.into && !e.ctrlKey) ({ mx, my, d } = snap(mx, my))
    else drag.sxx = drag.syy = false
    if (guide.d !== d) guide.setAttribute('d', guide.d = d)
    for (const [c, x, y] of drag.set) { c.x = x + mx; c.y = y + my; const el = els.get(c.id); if (el) el.style.transform = `translate(${c.x}px,${c.y}px)` }
    if (body.lines.length) lines(drag.ids)
  }
  const under = (e, not) => document.elementsFromPoint(e.clientX, e.clientY).map(cardAt).find(c => c && c !== not && c.t !== 'dot') ?? null
  function mark(c) {
    if (hot === c) return
    if (hot) els.get(hot.id)?.classList.remove('hot')
    hot = c
    if (c) els.get(c.id)?.classList.add('hot')
  }
  const door = c => { const q = c.t === 'page' && pages.get(c.page); return q && q !== p && q.type === 'board' && !q.trashed && q }
  /** Moves cards, what is in them and the lines between them to the board behind a card. */
  function sendTo(c, cards) {
    const q = door(c), all = new Set(cards.map(k => k.id))
    for (const k of body.cards) if (all.has(k.col)) all.add(k.id)
    const ls = body.lines.filter(l => all.has(l.a) && all.has(l.b)), ends = new Set(ls.flatMap(l => [l.a, l.b]))
    const list = body.cards.filter(k => all.has(k.id) && (k.t !== 'dot' || ends.has(k.id)))
    const r = bounds(cards), there = q.body.cards.filter(k => !k.col), low = there.length ? bounds(there) : { x: 0, y: -40, h: 0 }
    const dx = Math.round(low.x - r.x), dy = Math.round(low.y + low.h + 40 - r.y)
    // Cards copied long ago may share an id with one that is already there.
    const taken = new Set([...q.body.cards, ...q.body.lines].map(k => k.id)), ids = new Map([...list, ...ls].filter(k => taken.has(k.id)).map(k => [k.id, uid()]))
    const moved = remap([list.map(k => k.col ? k : { ...k, x: k.x + dx, y: k.y + dy }), ls], ids), gone = new Set(moved.flat().map(k => k.id))
    const own = list.map(k => k.t === 'page' && pages.get(k.page)).filter(x => x && x.parent === p.id).map(x => [x, x.order])
    const s = {
      go() { const [a, b] = structuredClone(moved); q.body.cards.push(...a); q.body.lines.push(...b); delete q.view; own.forEach(([x]) => movePage(x, q.id, Date.now())); save(q); treeChanged() },
      back() { q.body.cards = q.body.cards.filter(k => !gone.has(k.id)); q.body.lines = q.body.lines.filter(l => !gone.has(l.id)); own.forEach(([x, o]) => movePage(x, p.id, o)); save(q); treeChanged() },
      /** Was anything of it changed over there, or tied to it? Taking it back would then lose that work. */
      stale() {
        const same = (a, b) => a.length === b.length && a.every(x => { const y = b.find(y => y.id === x.id); return y && plain(JSON.stringify(x)) === plain(JSON.stringify(y)) }), [a, b] = moved
        return !same(a, q.body.cards.filter(k => gone.has(k.id) || gone.has(k.col))) || !same(b, q.body.lines.filter(l => gone.has(l.id) || gone.has(l.a) || gone.has(l.b)))
      } }
    s.go() // first into the other board, then out of this one
    remove([...all]); commit(s)
    selection([])
    toast(T(`نُقلت إلى «${titleOf(q)}»`, `Moved to “${titleOf(q)}”`), { label: T('افتحها', 'Open'), run: () => open(q.id) })
  }
  function dropInto(col, e) {
    const { y } = toWorld(e.clientX, e.clientY), set = new Set(drag.set.map(([c]) => c))
    putIn(col, set, kids(col.id).find(k => { const r = rect(k); return !set.has(k) && y < r.y + r.h / 2 }))
  }
  function finish(e) {
    if (!drag || e.pointerId !== drag.id) return
    if (mq) {
      cancelAnimationFrame(mq)
      mq = 0
      if (e.type === 'pointerup') { mv = e; step(); cancelAnimationFrame(mq); mq = 0 }
    }
    const d = drag, up = e.type === 'pointerup'
    board.classList.remove('panning')
    marquee.hidden = true
    if (guide.d) guide.setAttribute('d', guide.d = '')
    // Released over the sidebar or the tools, a card would end up hidden under them.
    const astray = up && d.kind === 'card' && document.elementFromPoint(e.clientX, e.clientY)?.closest('.side,.tools')
    if ((!up || astray) && d.on && (d.kind === 'card' || d.kind === 'size')) { mark(null); drag = null; d.made?.back(); sel.clear(); return restore() }
    if (d.kind === 'card' && d.on && d.into) {
      mark(null); drag = null
      for (const [c] of d.set) els.get(c.id)?.classList.remove('lift')
      return sendTo(d.into, d.set.map(([c]) => c))
    }
    if (d.kind === 'card' && d.on) {
      // Off-guide drops settle on a 4 px grid, all cards by the same amount so their spacing holds.
      const f = d.set[0]?.[0], gx = f && !d.sxx ? Math.round(f.x / 4) * 4 - f.x : 0, gy = f && !d.syy ? Math.round(f.y / 4) * 4 - f.y : 0
      for (const [c] of d.set) { els.get(c.id)?.classList.remove('lift'); c.x += gx; c.y += gy; put(c) }
      if (d.col) dropInto(d.col, e)
      // A loose end dropped on a card holds on to it.
      if (d.to) for (const l of body.lines) { if (l.a === d.c.id && l.b !== d.to.id) l.a = d.to.id; else if (l.b === d.c.id && l.a !== d.to.id) l.b = d.to.id }
      lines(d.to ? undefined : d.ids)
      if (d.ends) sel.clear()
    }
    mark(null)
    drag = null
    if (d.kind === 'connect') {
      d.line?.remove()
      if (d.free) {
        arm(false)
        const w = toWorld(e.clientX, e.clientY)
        if (up && d.on) return addLine(d.c ?? dot(d.from.x, d.from.y), d.to ?? dot(w.x, w.y))
        return up ? kinds.line(d.from) : undefined
      }
      const slip = !d.to && up && (under(e) === d.c || Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 24) // let go at once, or back on its own card
      if (d.on && up && !slip) {
        const w = toWorld(e.clientX, e.clientY)
        const to = d.to ?? add({ t: 'note', doc: textDoc('') }, { x: Math.round(w.x - W.note / 2), y: Math.round(w.y) })
        if (!body.lines.some(l => l.a === d.c.id && l.b === to.id)) body.lines.push({ id: uid(), a: d.c.id, b: to.id })
        lines()
        if (!d.to) return edit(to)
      }
    }
    if (d.kind === 'card' && !d.on && up && !d.mod) {
      const a = d.t.closest('a[href]'), pl = d.t.closest('[data-page]'), task = d.t.closest('li[data-checked] > label')
      if (d.t.closest('.fold')) { d.c.shut = !d.c.shut || undefined; fill(d.c); lines(); selection(); return commit() }
      if (d.t.closest('.play')) return play(d.c)
      if (task) return toggleTask(d.c, task.querySelector('input'))
      if (pl) return open(pl.dataset.page)
      if (a) return host('open', { url: a.href })
      if (d.was && d.c.t === 'note') return edit(d.c, e)
      if (d.was && d.t.closest('.colh,.hd')) return editCol(d.c)
      if (sel.size > 1) return selection([d.c.id])
    }
    selection()
    if (d.on && d.kind !== 'box' && d.kind !== 'pan') commit(d.made)
  }
  board.addEventListener('pointerup', finish)
  board.addEventListener('pointercancel', finish)
  // Links and boxes in resting cards are handled above; the browser must not act on them too.
  world.addEventListener('click', e => { if (!e.target.closest('.editing') && e.target.closest('a,label,input,summary,button')) e.preventDefault() }, true)
  board.addEventListener('dblclick', e => {
    if (pen || presses < 2 || e.target.closest('.tools,.selbar,.zoomer,.penbar,.editing,.fold,audio,video[controls],[contenteditable="plaintext-only"]')) return
    const g = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-line]')
    if (g) return nameLine(body.lines.find(l => l.id === g.dataset.line))
    const c = cardAt(document.elementFromPoint(e.clientX, e.clientY))
    if (c) return activate(c)
    const w = toWorld(e.clientX, e.clientY)
    kinds.note({ x: Math.round(w.x - 20), y: Math.round(w.y - 20) })
  })
  // After a click the keys belong to the board again: Enter opens the card or ends the drawing, it does not press the same button twice.
  board.addEventListener('click', e => { const b = e.detail && e.target.closest('button'); if (b && b === document.activeElement) board.focus({ preventScroll: true }) }, true)
  const front = () => { let z = top(); for (const k of picked()) { k.z = z++; put(k) } commit() }
  const back = () => { const low = Math.min(...body.cards.map(k => k.z ?? 0)); for (const k of body.cards) { k.z = (k.z ?? 0) - low + 1; if (sel.has(k.id)) k.z = 0; put(k) } commit() }
  board.addEventListener('contextmenu', e => {
    if (e.target.closest('.editing,.tools,.penbar')) return
    e.preventDefault()
    if (pen) return pen.end()
    const c = cardAt(e.target), at = { x: e.clientX, y: e.clientY }, w = toWorld(e.clientX, e.clientY)
    const g = e.target.closest('[data-line]'), ln = g && body.lines.find(l => l.id === g.dataset.line)
    if (ln) { selection([]); selLine = ln.id; lines(); drawBar(); return menu(at, lineItems(ln)) }
    if (!c) return menu(at, [
      ...TOOLS.map(([k, i, label]) => ({ icon: i, label, run: () => use(k, { x: Math.round(w.x), y: Math.round(w.y) }) })), '-',
      { icon: Maximize, label: T('اعرض كل اللوحة', 'Fit the board'), hint: 'Z', run: () => fit() }])
    if (!sel.has(c.id)) selection([c.id])
    const one = sel.size === 1 && c.t
    menu(at, [
      (one === 'note' || one === 'col' || one === 'head') && { icon: Pencil, label: T('عدّل', 'Edit'), run: () => edit(c) },
      ['page', 'link', 'image', 'file', 'map', 'audio', 'video'].includes(one) && { icon: ArrowUpRight, label: T('افتح', 'Open'), run: () => activate(c) },
      pages.has(c.page) && one && { icon: Palette, label: T('الأيقونة واللون', 'Icon and colour'), run: () => pickIcon(at, pages.get(c.page)) },
      pages.has(c.page) && one && { icon: Pencil, label: T('غيّر الاسم', 'Rename'), run: async () => { const q = pages.get(c.page), n = await ask(at, { value: q.title, label: T('الاسم', 'Name') }); if (n != null) { q.title = n; save(q); treeChanged() } } },
      one === 'note' && !c.talk && { icon: FilePlus2, label: T('حوّلها إلى صفحة', 'Turn into a page'), run: () => toPage(c) },
      { icon: Copy, label: T('كرّر', 'Duplicate'), hint: 'Ctrl D', run: dup },
      sel.size > 1 && { icon: Columns3, label: T('اجمعها في عمود', 'Group into a column'), run: group },
      sel.size > 1 && { icon: Spline, label: T('صِلها بأسهم', 'Connect with arrows'), run: connect },
      { icon: BringToFront, label: T('إلى الأمام', 'Bring to front'), hint: 'Ctrl Shift ↑', run: front },
      { icon: SendToBack, label: T('إلى الخلف', 'Send to back'), hint: 'Ctrl Shift ↓', run: back },
      { icon: c.lock ? LockOpen : Lock, label: c.lock ? T('افتح القفل', 'Unlock') : T('اقفلها في مكانها', 'Lock in place'), run: () => { const on = !c.lock; for (const k of picked()) { k.lock = on || undefined; fill(k) } commit() } },
      '-', { icon: Trash2, label: T('احذف', 'Delete'), hint: 'Del', danger: true, run: del },
    ])
  })

  // ---------- files, text and pages dropped or pasted ----------
  board.addEventListener('dragover', e => e.preventDefault())
  board.addEventListener('drop', async e => {
    if (e.target.closest('.editing')) return
    e.preventDefault()
    const at = spot(e), dt = e.dataTransfer
    const id = dt.getData('kashkool/page'), url = dt.getData('text/uri-list'), text = dt.getData('text/plain')
    if (id) { if (id !== p.id) { selection([add({ t: 'page', page: id }, at).id]); commit() } return }
    if (dt.files.length) return take([...dt.files], at)
    if (url && isUrl(url)) return addLink(url, at)
    if (text) { selection([add({ t: 'note', doc: textDoc(text) }, at).id]); commit() }
  })
  async function onPaste(e) {
    if (isTyping(e.target) || popupOpen()) return
    const d = e.clipboardData, mine = d.getData(CLIP), text = d.getData('text/plain'), files = [...d.files]
    const at = mouse ? spot(mouse) : center('note'), col = byId.get(at.col)
    e.preventDefault()
    if (mine) {
      const { cards, lines: ls } = JSON.parse(mine), t = cards.filter(c => !c.col)
      return clone(cards, ls, at.x - Math.round(Math.min(...t.map(c => c.x))), at.y - Math.round(Math.min(...t.map(c => c.y))), true, col && { col })
    }
    if (files.length && !text) return take(files, at)
    if (!text.trim()) return
    if (isUrl(text)) return addLink(text, at)
    selection([add({ t: 'note', doc: textDoc(text.trim()) }, at).id]); commit()
  }
  function onCopy(e) {
    if (isTyping(e.target) || !sel.size || popupOpen()) return
    e.preventDefault()
    const cards = grab()
    e.clipboardData.setData(CLIP, JSON.stringify({ cards, lines: body.lines }))
    e.clipboardData.setData('text/plain', cards.map(c => c.t === 'note' ? plainText(c.doc) : c.url ?? c.title ?? c.hex ?? c.name ?? '').filter(Boolean).join('\n\n'))
    if (e.type === 'cut') del()
  }

  // ---------- keyboard (by key position, so it works on an Arabic layout) ----------
  let nudge = 0
  function settleNudge() { if (nudge) { clearTimeout(nudge); nudge = 0; commit() } }
  function onKey(e) {
    if (popupOpen() || document.querySelector('dialog[open]')) return
    if (isTyping(e.target)) { if (e.key === 'Escape' && editing && !listOpen) { e.preventDefault(); stopEdit(); board.focus({ preventScroll: true }) } return }
    const ctrl = e.ctrlKey || e.metaKey, k = e.code
    if (pen?.c.t === 'sketch' && e.key === 'Delete') { const { c } = pen; e.preventDefault(); pen.end(); selection([c.id]); return del() }
    if (pen && k !== 'Space' && !(e.target.matches('button:focus-visible') && k === 'Enter') && pen.key(e)) return e.preventDefault()
    if (e.target.matches('audio,video')) return // Space plays
    if (armed && k === 'Escape') return drag ? finish({ type: 'escape', pointerId: drag.id }) : arm(false)
    const run = f => { e.preventDefault(); f() }
    if (drag) { if (k === 'Escape') run(() => finish({ type: 'escape', pointerId: drag.id })); else if (ctrl) e.preventDefault(); return }
    if (e.target.matches('button:focus-visible') && (k === 'Space' || k === 'Enter')) return
    if (!ctrl && e.target !== document.body && !board.contains(e.target)) return // the sidebar has the keyboard
    if (k === 'Space') run(() => { space = true; board.classList.add('hand') })
    else if (ctrl && k === 'KeyZ') run(() => e.shiftKey ? travel(redoS, undoS) : travel(undoS, redoS))
    else if (ctrl && k === 'KeyY') run(() => travel(redoS, undoS))
    else if (ctrl && k === 'KeyA') run(() => selection(body.cards.filter(c => !c.col).map(c => c.id)))
    else if (ctrl && k === 'KeyD') run(() => sel.size && dup())
    else if (ctrl && (k === 'Equal' || k === 'NumpadAdd')) run(() => zoomBy(1.25))
    else if (ctrl && (k === 'Minus' || k === 'NumpadSubtract')) run(() => zoomBy(.8))
    else if (ctrl && (k === 'Digit0' || k === 'Numpad0')) run(actual)
    else if (ctrl && e.shiftKey && sel.size && (k === 'ArrowUp' || k === 'ArrowDown')) run(k === 'ArrowUp' ? front : back)
    else if (ctrl || e.altKey) return
    else if (k === 'KeyZ') run(() => fit())
    else if (e.shiftKey && k === 'Digit1') run(() => fit())
    else if (e.key === 'Delete' || k === 'Delete' || k === 'Backspace') run(() => (sel.size || selLine) && del())
    else if (k === 'Tab' && (e.target === board || e.target === document.body)) {
      const all = inOrder(), i = all.findLastIndex(c => sel.has(c.id)), c = sel.size ? all[i + (e.shiftKey ? -1 : 1)] : !e.shiftKey && all[0]
      if (c) run(() => { selection([c.id]); show(c) })
      else selection([]) // past the last card the keyboard goes on to the buttons
    }
    else if (k === 'Escape') selection([])
    else if (k === 'Enter' && selLine) run(() => nameLine(body.lines.find(l => l.id === selLine)))
    else if (k === 'Enter' && sel.size === 1 && !e.target.closest('button')) run(() => activate(picked()[0]))
    else if ((k === 'ArrowUp' || k === 'ArrowDown') && sel.size === 1 && picked()[0]?.col) run(() => {
      const c = picked()[0], col = byId.get(c.col), list = kids(col.id), i = list.indexOf(c), up = k === 'ArrowUp'
      if (!list[up ? i - 1 : i + 1]) return
      putIn(col, [c], list[up ? i - 1 : i + 2]); lines(); selection([c.id]); commit()
    })
    else if (k.startsWith('Arrow') && sel.size) run(() => {
      const s = e.shiftKey ? 40 : 4, dx = k === 'ArrowLeft' ? -s : k === 'ArrowRight' ? s : 0, dy = k === 'ArrowUp' ? -s : k === 'ArrowDown' ? s : 0
      for (const c of picked()) if (!c.col && !c.lock) { c.x += dx; c.y += dy; put(c) }
      lines(); placeBar()
      clearTimeout(nudge)
      nudge = setTimeout(settleNudge, 400)
    })
  }
  /** The cards as one reads them: row after row, and the cards of a column right after it. */
  function inOrder() {
    const left = body.cards.filter(c => !c.col).map(c => ({ c, r: rect(c) })).sort((a, b) => a.r.y - b.r.y), out = []
    while (left.length) {
      const { r } = left[0], n = left.findIndex(o => o.r.y > r.y + r.h / 2)
      out.push(...left.splice(0, n < 0 ? left.length : n).sort((a, b) => (a.r.x - b.r.x) * (lang === 'ar' ? -1 : 1)))
    }
    return out.flatMap(({ c }) => c.t === 'col' && !c.shut ? [c, ...kids(c.id)] : [c])
  }
  /** Moves the board just enough for the whole card to be seen. */
  function show(c) {
    const col = byId.get(c.col)
    if (col && !mounted.has(col.id)) mount(col)
    const r = rect(c), m = 70, x = r.x * v.z + v.x, y = r.y * v.z + v.y, w = r.w * v.z, hh = r.h * v.z
    target = null
    v.x += x < m || w > box.width - 2 * m ? m - x : Math.min(0, box.width - m - x - w)
    v.y += y < m || hh > box.height - 2 * m ? m - y : Math.min(0, box.height - m - y - hh)
    apply(); sync(true); placeBar()
  }
  const onUp = e => { if (e.code === 'Space') { space = false; board.classList.remove('hand') } }
  const onAway = () => onUp({ code: 'Space' })
  addEventListener('blur', onAway)
  const on = [['keydown', onKey], ['keyup', onUp], ['paste', onPaste], ['copy', onCopy], ['cut', onCopy]]
  on.forEach(([t, f]) => document.addEventListener(t, f))

  room()
  fresh && body.cards.length ? fit(true) : apply()
  sync(true); lines()
  if (!body.cards.length) {
    const hint = h('div.hint', h('p', T('اضغط مرتين في أي مكان لتكتب ملاحظة', 'Double-click anywhere to write a note')), h('p', T('أو ألصق صورة أو رابطاً، أو اسحب أداة من الشريط', 'Or paste an image or a link, or drag a tool from the bar')))
    board.append(hint)
    const t = new MutationObserver(() => { if (body.cards.length) { hint.remove(); t.disconnect() } })
    t.observe(world, { childList: true })
  }
  board.focus({ preventScroll: true })
  return {
    /** Goes to the first card that holds all these words. */
    find(words) {
      const c = body.cards.find(c => c.t !== 'col' && says(c, words)) ?? body.cards.find(c => says(c, words) || (c.t === 'page' && pages.has(c.page) && says({ title: pages.get(c.page).title }, words)))
      if (!c) return
      const col = byId.get(c.col)
      if (col?.shut) { delete col.shut; fill(col) }
      if (col && !mounted.has(col.id)) mount(col)
      const r = rect(c), z = Math.max(v.z, .8)
      target = null
      Object.assign(v, { z, x: box.width / 2 - (r.x + r.w / 2) * z, y: box.height / 2 - (r.y + Math.min(r.h, box.height * .8 / z) / 2) * z })
      apply(); sync(true); selection([c.id])
    },
    /** Draws every card, also the far ones, on one sheet as large as the board, for the time `run` takes. */
    async print(run) {
      pen?.end(); stopEdit(); settleNudge(); selection([])
      const tops = body.cards.filter(c => !c.col), r = tops.length ? bounds(tops) : { x: 0, y: 0, w: 800, h: 500 }, pad = 48
      const z = Math.min(1, 14000 / Math.max(r.w + 2 * pad, r.h + 2 * pad)), w = Math.ceil((r.w + 2 * pad) * z), hh = Math.ceil((r.h + 2 * pad) * z)
      target = null; printing = true
      try {
        for (const c of tops) if (!mounted.has(c.id)) mount(c)
        world.style.transform = `translate(${(pad - r.x) * z}px,${(pad - r.y) * z}px) scale(${z})`
        board.style.cssText = `--pw:${w}px;--ph:${hh}px`
        await Promise.all([...world.querySelectorAll('img')].map(i => { i.loading = 'eager'; return Promise.race([i.decode().catch(() => {}), new Promise(ok => setTimeout(ok, 4000))]) }))
        lines()
        return await run({ w, h: hh })
      } finally { printing = false; board.style.cssText = ''; if (!dead) { box = board.getBoundingClientRect(); apply(); sync(true) } }
    },
    destroy() {
      pen?.end(); stopEdit(); settleNudge(); commit()
      removeEventListener('blur', onAway)
      remember(p, { undo: undoS, redo: redoS, last })
      dead = true
      if (current === self) current = null
      clearTimeout(settle)
      p.view = { ...v }
      save(p, false)
      ro.disconnect(); ro0.disconnect(); offTree(); beforeFlush.delete(flushEdit)
      cancelAnimationFrame(raf); cancelAnimationFrame(chunk); cancelAnimationFrame(mq); cancelAnimationFrame(aq)
      on.forEach(([t, f]) => document.removeEventListener(t, f))
    },
  }
}
