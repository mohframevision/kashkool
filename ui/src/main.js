import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Copy, Download, Ellipsis, FileDown, FilePlus2, FileText, FolderOpen, HardDriveDownload, History, Keyboard, Languages, LayoutTemplate, Menu, Moon, PanelsTopLeft, Palette, Pencil, Pin, PinOff, Plus, Search, Settings, Sun, SunMoon, TableProperties, Trash2, Undo2, Info } from 'lucide'
import { T, ask, closePopup, fmtDate, fmtSize, h, ibtn, icon, isTyping, lang, menu, popup, popupOpen, toast } from './util.js'
import { destroy, duplicate, flush, host, load, movePage, newPage, onHost, onTree, pages, path, restore, save, search, titleOf, trash, tree, treeChanged, typeName, wordsOf } from './store.js'
import { setOpener, textDoc } from './editor.js'
import { pageIcon, pickIcon } from './icons.js'
import { mountDoc } from './doc.js'
import { mountBoard } from './board.js'
import { mountTable } from './table.js'
import { backupBox, restored } from './backup.js'
import { mountHistory } from './history.js'
import { seed } from './seed.js'

const rtl = lang === 'ar'
document.documentElement.lang = lang
document.documentElement.dir = rtl ? 'rtl' : 'ltr'

// ---------- look ----------
const darkQ = matchMedia('(prefers-color-scheme: dark)')
function theme() {
  const dark = localStorage.theme === 'dark' || (localStorage.theme !== 'light' && darkQ.matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  host('cover', { color: dark ? '#0E2A25' : '#16423A' })
}
darkQ.addEventListener('change', theme)

// ---------- frame ----------
const side = h('nav.side', { 'aria-label': T('الصفحات', 'Pages') }), crumbs = h('div.crumbs'), view = h('main.view')
const pin = ibtn(Pin, T('ثبّت', 'Pin'), () => { cur.pinned = !cur.pinned; save(cur, false); treeChanged() })
const more = ibtn(Ellipsis, T('خيارات الصفحة', 'Page options'), () => pageMenu(cur, more))
const toggle = () => { document.body.classList.toggle('closed'); localStorage.closed = document.body.classList.contains('closed') ? 1 : '' }
document.body.append(side, h('div.stage', h('header.top', ibtn(Menu, T('أظهر القائمة أو أخفها (\u2066Ctrl \\\u2069)', 'Show or hide the sidebar (Ctrl \\)'), toggle), ibtn(rtl ? ArrowRight : ArrowLeft, T('رجوع', 'Back'), () => history.back()), ibtn(rtl ? ArrowLeft : ArrowRight, T('تقدّم', 'Forward'), () => history.forward()), crumbs, pin, more), view))
if (localStorage.closed) document.body.classList.add('closed')

// ---------- opening pages ----------
let cur = null, live = null
const MOUNT = { doc: mountDoc, board: mountBoard, table: mountTable }
const scrolls = new Map()
// pushState and show now: a hashchange arrives later, and the first letters typed would go to the old page.
const open = id => { if (location.hash !== '#' + id) history.pushState(null, '', '#' + id); show() }
setOpener(open)
const oldOf = () => location.hash.startsWith('#old-') ? location.hash.slice(5) : ''
function show() {
  let id = location.hash.slice(1)
  const p = pages.get(id)
  if (p?.trashed) { history.replaceState(null, '', '#trash'); id = 'trash' } // Back can lead to a page deleted since
  if (live?.scroller && cur) scrolls.set(cur.id, live.scroller.scrollTop)
  closePopup()
  document.querySelector('.toast.here')?.remove() // its Undo belongs to the page being left
  live?.destroy()
  live = null
  view.replaceChildren()
  cur = p && !p.trashed ? p : null
  if (cur) {
    live = MOUNT[cur.type](view, cur, open, nodes => pages.has(p.id) && append(p, nodes))
    if (live.scroller) live.scroller.scrollTop = scrolls.get(id) ?? 0
    localStorage.last = id
    const ex = expanded()
    path(cur).slice(0, -1).forEach(q => ex.add(q.id))
    keep(ex)
  } else if (id === 'trash') mountTrash()
  else if (pages.get(oldOf())) {
    const q = pages.get(oldOf())
    // Leaving takes the place of the list in the way back, so Back does not return to it.
    live = mountHistory(view, q, { mount: (box, v) => MOUNT[v.type](box, v, () => {}, () => {}), go: to => { history.replaceState(null, '', '#' + to); show() } })
  }
  else view.append(h('div.blank', h('h1', [...pages.values()].some(q => !q.trashed) ? T('حُذفت هذه الصفحة', 'This page was deleted') : T('كشكولك فارغ', 'Your Kashkool is empty')), h('p', T('ابدأ بصفحة للكتابة، أو لوحة لترتيب الأفكار، أو جدول للمتابعة.', 'Start with a page to write, a board to arrange ideas, or a table to keep track.')), h('div', newButtons())))
  drawTop(); drawSide()
  list.querySelector('.cur')?.scrollIntoView({ block: 'nearest' })
}
addEventListener('hashchange', show)
const create = (type, parent = null) => open(newPage(type, parent).id)
const KINDS = [['doc', FileText], ['board', PanelsTopLeft], ['table', TableProperties]]
const newItems = parent => KINDS.map(([t, i], n) => ({ icon: i, label: T(`${typeName(t)} ${t === 'doc' || t === 'board' ? 'جديدة' : 'جديد'}`, `New ${typeName(t).toLowerCase()}`), hint: !parent && n < 2 ? n ? 'Ctrl Shift N' : 'Ctrl N' : '', run: () => create(t, parent) }))
const templates = parent => [...pages.values()].filter(p => p.template && !p.trashed).map(p => ({ icon: pageIcon(p), label: T(`من قالب «${titleOf(p)}»`, `From “${titleOf(p)}”`), run: () => { flush(); open(duplicate(p, { title: titleOf(p), parent, order: Date.now() }).id) } }))
const newMenu = (at, parent) => { const t = templates(parent); menu(at, [...newItems(parent), ...t.length ? ['-', ...t] : []]) }
async function pdf(p) {
  const run = size => host('pdf', { title: titleOf(p), ...size }), root = document.documentElement.dataset
  root.theme = 'light' // paper is white
  try { if (await (live.print ? live.print(run) : run())) toast(T('حُفظ الملف', 'PDF saved')) } catch { toast(T('تعذّر حفظ الملف. أغلقه إن كان مفتوحاً وجرّب مرة أخرى.', 'Could not save the PDF. Close it if it is open, then try again.')) }
  theme()
}
const newButtons = () => newItems(null).map(i => h('button.start', { onclick: i.run }, icon(i.icon, 24), i.label))

function drawTop() {
  pin.hidden = more.hidden = !cur
  if (!cur) { crumbs.replaceChildren(h('b', location.hash === '#trash' ? T('المحذوفات', 'Trash') : pages.has(oldOf()) ? titleOf(pages.get(oldOf())) : '')); document.title = 'كشكول'; return }
  pin.replaceChildren(icon(cur.pinned ? PinOff : Pin)); pin.title = cur.pinned ? T('ألغِ التثبيت', 'Unpin') : T('ثبّت في الأعلى', 'Pin to top')
  document.title = titleOf(cur)
  const p = cur
  if (document.activeElement?.closest('.crumbs') && crumbs.page === p) return
  crumbs.page = p
  const all = path(p)
  const name = cur.type === 'board'
    ? h('input', { value: cur.title, placeholder: T('لوحة بلا عنوان', 'Untitled board'), 'aria-label': T('اسم اللوحة', 'Board name'), dir: 'auto', spellcheck: false, oninput: e => { p.title = e.target.value; save(p); treeChanged() }, onkeydown: e => { if (e.key === 'Enter') e.target.blur() } })
    : h('b', { dir: 'auto' }, titleOf(cur))
  const ups = all.slice(0, -1), mid = ups.length > 3 ? ups.splice(1, ups.length - 2) : [], arrow = () => icon(rtl ? ChevronLeft : ChevronRight, 14)
  const up = ups.flatMap(q => [h('button', { onclick: () => open(q.id), dir: 'auto' }, titleOf(q)), arrow()])
  if (mid.length) up.splice(2, 0, h('button', { title: T('الصفحات بينهما', 'Pages in between'), onclick: e => menu(e.currentTarget, mid.map(q => ({ icon: pageIcon(q), label: titleOf(q), run: () => open(q.id) }))) }, '…'), arrow())
  crumbs.replaceChildren(...up, name)
}

function pageMenu(p, at) {
  menu(at, [
    { icon: p.pinned ? PinOff : Pin, label: p.pinned ? T('ألغِ التثبيت', 'Unpin') : T('ثبّت في الأعلى', 'Pin to top'), run: () => { p.pinned = !p.pinned; save(p, false); treeChanged() } },
    { icon: Pencil, label: T('غيّر الاسم', 'Rename'), run: async () => { const n = await ask(at, { value: p.title, label: T('الاسم', 'Name') }); if (n != null) { p.title = n; save(p); treeChanged(); if (p === cur && p.type !== 'board') show() } } },
    { icon: Palette, label: T('الأيقونة واللون', 'Icon and colour'), run: () => pickIcon(at, p) },
    { icon: Copy, label: T('كرّر', 'Duplicate'), run: () => { flush(); open(duplicate(p).id) } },
    { icon: FilePlus2, label: T('أضف داخلها', 'Add inside'), run: () => newMenu(at, p.id) },
    { icon: LayoutTemplate, label: p.template ? T('أزلها من القوالب', 'Remove from templates') : T('احفظها قالباً', 'Save as a template'), run: () => { p.template = !p.template; save(p, false); if (p.template) toast(T('أصبحت الصفحة قالباً، وستجدها عند الضغط على «جديد».', 'Saved as a template. Find it under New.')) } },
    { icon: History, label: T('النسخ السابقة', 'Earlier versions'), run: () => open('old-' + p.id) },
    p === cur && { icon: FileDown, label: T('احفظها بصيغة بي دي إف', 'Save as PDF'), run: () => pdf(p) },
    '-',
    { icon: Trash2, label: T('انقلها إلى المحذوفات', 'Move to trash'), danger: true, run: () => { const up = p.parent; trash(p); if (cur?.trashed) pages.get(up) && !pages.get(up).trashed ? open(up) : goHome() } },
  ])
}
function goHome() {
  const p = [...pages.values()].filter(p => !p.trashed).sort((a, b) => b.updated - a.updated)[0]
  p ? open(p.id) : (location.hash = '')
  if (!p) show()
}

// ---------- sidebar ----------
const expanded = () => new Set(JSON.parse(localStorage.expanded ?? '[]'))
const keep = s => { localStorage.expanded = JSON.stringify([...s].filter(i => pages.has(i))) }
const list = h('div.list')
function buildSide() {
  const add = h('button', { onclick: () => newMenu(add, null) }, icon(Plus), h('span', T('جديد', 'New')))
  const gear = h('button', { onclick: () => settings(gear) }, icon(Settings), h('span', T('الإعدادات', 'Settings')))
  const bin = h('a.row', { href: '#trash' }, icon(Trash2), h('span', T('المحذوفات', 'Trash')))
  bin.addEventListener('dragover', e => e.preventDefault())
  bin.addEventListener('drop', e => { const p = pages.get(e.dataTransfer.getData('kashkool/page')); if (p) { e.preventDefault(); trash(p); if (cur?.trashed) goHome() } })
  side.append(h('div.acts', h('button', { onclick: palette }, icon(Search), h('span', T('ابحث', 'Search')), h('kbd', 'Ctrl K')), add), list, h('div.foot', bin, gear))
}
function row(p, t, ex, depth) {
  const kids = t.get(p.id) ?? [], isOpen = ex.has(p.id) && kids.length
  const el = h('div.row' + (p === cur || p.id === oldOf() ? '.cur' : ''), { draggable: 'true', style: `--d:${depth}`, oncontextmenu: e => { e.preventDefault(); pageMenu(p, { x: e.clientX, y: e.clientY }) } },
    h('button.tw' + (isOpen ? '.open' : ''), { disabled: !kids.length, 'aria-label': isOpen ? T('اطوِ', 'Collapse') : T('افتح الفروع', 'Expand'), onclick: () => { const s = expanded(); s.has(p.id) ? s.delete(p.id) : s.add(p.id); keep(s); drawSide() } }, kids.length ? icon(rtl ? ChevronLeft : ChevronRight, 14) : null),
    h('a', { href: '#' + p.id, draggable: 'false', 'aria-current': p === cur ? 'page' : null }, icon(pageIcon(p), 16), h('span', { dir: 'auto' }, titleOf(p))),
    ibtn(Ellipsis, T('خيارات', 'Options'), e => pageMenu(p, e.currentTarget), '.act'), ibtn(Plus, T('أضف داخلها', 'Add inside'), e => newMenu(e.currentTarget, p.id), '.act'))
  el.addEventListener('dragstart', e => { e.dataTransfer.setData('kashkool/page', p.id); e.dataTransfer.effectAllowed = 'all' })
  const zone = e => { const r = el.getBoundingClientRect(), y = (e.clientY - r.top) / r.height; return y < .28 ? 'before' : y > .72 ? 'after' : 'into' }
  el.addEventListener('dragover', e => { if (!e.dataTransfer.types.includes('kashkool/page')) return; e.preventDefault(); el.dataset.drop = zone(e) })
  el.addEventListener('dragleave', () => delete el.dataset.drop)
  el.addEventListener('drop', e => {
    const q = pages.get(e.dataTransfer.getData('kashkool/page')), z = zone(e)
    delete el.dataset.drop
    if (!q || q === p) return
    e.preventDefault()
    if (z === 'into') { const s = expanded(); s.add(p.id); keep(s); return movePage(q, p.id, Date.now()) }
    const sib = (tree().get(pages.has(p.parent) ? p.parent : null) ?? []).filter(x => x !== q), i = sib.indexOf(p) + (z === 'after' ? 1 : 0)
    const a = sib[i - 1]?.order ?? (sib[i]?.order ?? 0) - 2, b = sib[i]?.order ?? a + 2
    movePage(q, p.parent, (a + b) / 2)
  })
  return [el, ...isOpen ? kids.flatMap(k => row(k, t, ex, depth + 1)) : []]
}
function drawSide() {
  const t = tree(), ex = expanded(), pinned = [...pages.values()].filter(p => p.pinned && !p.trashed), y = list.scrollTop
  list.replaceChildren(...pinned.length ? [h('h2', T('المثبّتة', 'Pinned')), ...pinned.flatMap(p => row(p, new Map(), ex, 0)), h('h2', T('كل الصفحات', 'All pages'))] : [], ...(t.get(null) ?? []).flatMap(p => row(p, t, ex, 0)))
  list.scrollTop = y
}
onTree(() => { drawSide(); drawTop(); if (location.hash === '#trash' && !popupOpen()) { view.replaceChildren(); mountTrash() } })

// ---------- search and quick open ----------
function palette() {
  if (document.querySelector('.palette')) return
  let items = [], at = 0
  const input = h('input', { placeholder: T('ابحث في كل صفحاتك', 'Search all your pages'), 'aria-label': T('بحث', 'Search'), dir: 'auto' }), out = h('div.found')
  const d = h('dialog.palette', { onclose: () => d.remove(), onclick: e => e.target === d && d.close() }, h('div', icon(Search, 20), input), out)
  const run = i => { if (!items[i]) return; d.close(); items[i].run() }
  const mark = () => { [...out.children].forEach((c, i) => c.classList.toggle('on', i === at)); out.children[at]?.scrollIntoView({ block: 'nearest' }) }
  const fill = () => {
    const q = input.value.trim()
    items = search(q, q ? 40 : 12).map(({ p, snip }) => ({ icon: pageIcon(p), label: titleOf(p), snip, side: path(p).slice(0, -1).map(titleOf).join(' / ') || fmtDate(p.updated), run: () => { open(p.id); if (snip) live?.find?.(wordsOf(q)) } }))
    if (q) items.push(...KINDS.slice(0, 2).map(([t, i]) => ({ icon: i, label: T(`${typeName(t)} جديدة باسم «${q}»`, `New ${typeName(t).toLowerCase()} “${q}”`), run: () => open(newPage(t, null, { title: q }).id) })))
    at = 0
    out.replaceChildren(...items.map((x, i) => h('button', { type: 'button', onclick: () => run(i), onmousemove: () => { if (at !== i) { at = i; mark() } } }, icon(x.icon, 18), h('div', h('b', { dir: 'auto' }, x.label), x.snip && h('small', { dir: 'auto' }, x.snip)), x.side && h('small', { dir: 'auto' }, x.side))))
    mark()
  }
  input.addEventListener('input', fill)
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % (items.length || 1); mark() }
    else if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); run(at) }
  })
  document.body.append(d)
  d.showModal(); fill(); input.focus()
}

// ---------- trash ----------
function mountTrash() {
  const all = [...pages.values()].filter(p => p.trashed).sort((a, b) => b.trashed - a.trashed)
  const forever = (ps, at, label) => menu(at, [{ icon: Trash2, label, danger: true, run: () => { ps.filter(p => p.trashed).forEach(destroy); show() } }])
  view.append(h('div.scroll', h('div.sheet.bin', h('h1.title', T('المحذوفات', 'Trash')),
    all.length ? h('button.tag', { onclick: e => forever(all, e.currentTarget, T('احذفها كلها نهائياً، بلا رجوع', 'Delete everything for good, no undo')) }, T('أفرغ المحذوفات', 'Empty trash')) : h('p.muted', T('لا توجد صفحات محذوفة. تبقى الصفحات هنا بعد حذفها حتى تُفرغ المحذوفات بنفسك.', 'Nothing here. Deleted pages wait here until you empty the trash yourself.')),
    all.map(p => h('div.binrow', icon(pageIcon(p)), h('span', { dir: 'auto' }, titleOf(p)), h('small', fmtDate(p.trashed)), h('button.tag', { onclick: () => { restore(p); open(p.id) } }, icon(Undo2, 14), T('أرجعها', 'Restore')), ibtn(Trash2, T('احذفها نهائياً', 'Delete for good'), e => forever([p], e.currentTarget, T('احذفها نهائياً، بلا رجوع', 'Delete for good, no undo'))))))))
}

// ---------- settings ----------
function settings(at) {
  const t = localStorage.theme ?? 'auto', pick = (k, v) => async () => { if (k === 'lang' && !(await flush()).every(Boolean)) return toast(T('لم تتغير اللغة لأن بعض الصفحات لم تُحفظ بعد.', 'The language was not changed because some pages are not saved yet.')); localStorage[k] = v; if (k === 'lang') { await flush(); location.reload() } else theme() }
  const news = localStorage.news !== 'off'
  menu(at, [
    { icon: Sun, label: T('فاتح', 'Light'), on: t === 'light', run: pick('theme', 'light') },
    { icon: Moon, label: T('داكن', 'Dark'), on: t === 'dark', run: pick('theme', 'dark') },
    { icon: SunMoon, label: T('مثل ويندوز', 'Match Windows'), on: t === 'auto', run: pick('theme', 'auto') }, '-',
    { icon: Languages, label: T('English', 'العربية'), run: pick('lang', T('en', 'ar')) },
    { icon: FolderOpen, label: T('افتح مجلد ملفاتي', 'Open my files folder'), run: () => host('folder') },
    { icon: HardDriveDownload, label: T('النسخة الاحتياطية', 'Backup'), run: backupBox },
    { icon: Trash2, label: T('احذف الملفات غير المستعملة', 'Delete unused files'), run: unused },
    { icon: Keyboard, label: T('الاختصارات', 'Shortcuts'), run: () => shortcuts(at) }, '-',
    { icon: Download, label: T('أخبرني بالإصدارات الجديدة', 'Tell me about new versions'), on: news, run: () => { localStorage.news = news ? 'off' : ''; checkNews() } },
    { icon: Info, label: T('كشكول 1.2.1، وأخطاؤه المعروفة', 'Kashkool 1.2.1 and its known mistakes'), run: site },
  ])
}
const site = () => host('open', { url: T('https://torilu.com/100.html', 'https://torilu.com/en/100.html') })
/** Once a day at most, and only if the owner has not turned it off: is there a newer Kashkool? */
async function checkNews() {
  const on = localStorage.news !== 'off', ask = on && !(Date.now() - (localStorage.asked || 0) < 864e5)
  if (ask) localStorage.asked = Date.now()
  const v = on && await host('news', { ask: +ask, known: localStorage.newest ?? '' }).catch(() => '')
  if (on) localStorage.newest = v
  document.querySelector('.news')?.remove()
  if (v) document.querySelector('.side .foot').prepend(h('button.news', { onclick: site }, icon(Download), h('span', T(`إصدار جديد: ${v}`, `New version: ${v}`))))
}
// A copied picture may be pasted after its page is gone, so the last copy counts as a use of it.
for (const t of ['copy', 'cut']) addEventListener(t, e => { const d = e.clipboardData; if (d.types.length) localStorage.copied = [...d.types].filter(k => k !== 'Files').flatMap(k => d.getData(k).match(/[0-9a-f]{32}\.[a-z0-9]{1,10}/g) ?? []).join(' ') })
/** Pictures and files that no page, earlier version or daily copy names any more. */
async function unused() {
  const fail = () => toast(T('تعذّر فحص كل الصفحات، فلم يُحذف شيء.', 'Not every page could be checked, so nothing was deleted.'))
  if (!(await flush()).every(Boolean)) return fail()
  const s = await host('unused', { keep: localStorage.copied ?? '' }).catch(() => null)
  if (!s) return fail()
  if (!s.count) return toast(T('لا توجد ملفات غير مستعملة.', 'There are no unused files.'))
  toast(T(`مساحة الملفات غير المستعملة: ${fmtSize(s.size)}. لا يمكن إرجاعها بعد الحذف.`, `Unused files take ${fmtSize(s.size)}. They cannot be brought back once deleted.`), { label: T('احذفها', 'Delete them'), run: async () => {
    if (!(await flush()).every(Boolean)) return fail()
    const d = await host('unused', { clean: 1, keep: localStorage.copied ?? '' }).catch(() => null)
    if (!d) return fail()
    sessionStorage.freed = d.size
    location.reload() // Undo must not bring back a card whose picture is gone
  } }, true)
}
const KEYS = [
  [T('في كل مكان', 'Everywhere'), ['Ctrl Z', T('تراجع', 'Undo')], ['Ctrl Y', T('إعادة', 'Redo')], ['Ctrl K', T('البحث في كل شيء', 'Search everything')], ['Ctrl Alt N', T('ملاحظة سريعة من أي برنامج', 'Quick note from any app')], ['Ctrl N', T('صفحة جديدة', 'New page')], ['Ctrl Shift N', T('لوحة جديدة', 'New board')], ['Ctrl [ ]', T('رجوع وتقدّم', 'Back and forward')], ['Ctrl \\', T('القائمة الجانبية', 'Sidebar')], ['Ctrl Shift L', T('فاتح أو داكن', 'Light or dark')]],
  [T('في اللوحة', 'On a board'), [T('سحب مع مفتاح المسافة', 'Space + drag'), T('تحريك اللوحة', 'Move the board')], [T('عجلة مع Ctrl', 'Ctrl + wheel'), T('تكبير وتصغير', 'Zoom')], ['Z', T('عرض كل اللوحة', 'Fit the board')], ['Ctrl 0', T('الحجم الأصلي', 'Actual size')], ['Tab', T('البطاقة التالية', 'Next card')], ['Enter', T('فتح البطاقة أو الكتابة فيها', 'Open or write in the card')], ['Delete', T('حذف المحدد', 'Delete the selection')], ['Ctrl D', T('تكرار', 'Duplicate')], ['Ctrl A', T('تحديد الكل', 'Select all')], [T('سحب مع Alt', 'Alt + drag'), T('سحب نسخة', 'Drag a copy')], [T('سحب مع Ctrl', 'Ctrl while dragging'), T('بلا محاذاة', 'No snapping')], ['Ctrl Enter', T('الملاحظة التالية', 'Next note')], ['Ctrl Shift ↑ ↓', T('إلى الأمام أو الخلف', 'Forward or back')]],
  [T('في الكتابة', 'While writing'), ['/', T('إضافة عنصر', 'Insert')], [T('@ أو \u2066[[\u2069', '@ or [['), T('ربط صفحة', 'Link a page')], ['Ctrl Shift 0-8', T('تغيير نوع السطر', 'Turn into')], ['Ctrl Shift ↑ ↓', T('نقل السطر', 'Move the block')], ['Ctrl D', T('تكرار السطر', 'Duplicate')], ['Ctrl /', T('خيارات السطر', 'Block options')], ['Ctrl Enter', T('علامة صح للمهمة', 'Check the to-do')], ['Ctrl K', T('رابط على النص المحدد', 'Link on the selected text')]],
  [T('في الجدول', 'In a table'), ['← ↑ ↓ →', T('التنقل بين الخلايا', 'Move between cells')], ['Enter', T('الكتابة في الخلية', 'Write in the cell')], ['Tab', T('الخلية التالية', 'Next cell')], ['Esc', T('الخروج بلا حفظ التعديل', 'Leave without keeping the change')], ['Delete', T('مسح الخلية', 'Clear the cell')], ['Ctrl F', T('البحث في الجدول', 'Search the table')]],
]
const shortcuts = at => popup(at, h('div.keys', KEYS.map(([name, ...keys]) => h('section', h('h2', name), h('dl', keys.flatMap(([k, v]) => [h('dt', h('kbd', { style: /[ء-ي]/.test(k) ? 'direction:rtl' : '' }, k)), h('dd', v)]))))))

addEventListener('keydown', e => {
  if (e.key === 'F5' || (e.ctrlKey && e.code === 'KeyR')) return e.preventDefault()
  if (!e.ctrlKey || e.altKey || e.defaultPrevented) return
  const k = e.code, run = f => { e.preventDefault(); f() }
  if (k === 'KeyK' || k === 'KeyP' || (k === 'KeyF' && cur?.type === 'board')) run(() => { closePopup(); palette() })
  else if (k === 'KeyN') run(() => e.repeat || create(e.shiftKey ? 'board' : 'doc'))
  else if (k === 'Backslash') run(toggle)
  else if (k === 'KeyS') run(flush)
  else if (k === 'BracketLeft') run(() => history.back())
  else if (k === 'BracketRight') run(() => history.forward())
  else if (k === 'KeyL' && e.shiftKey) run(() => { localStorage.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; theme() })
})
// A file dropped outside a page must not replace the app with the file.
addEventListener('dragover', e => { if (!isTyping(e.target)) e.preventDefault() })
addEventListener('drop', e => { if (!isTyping(e.target)) e.preventDefault() })

// ---------- quick note ----------
/** Adds lines at the end of a page, whether it is open or not. */
function append(p, nodes) {
  if (cur === p) return live.append(nodes)
  p.body = { ...p.body, content: [...p.body.content.filter((n, i, a) => a.length > 1 || n.content), ...nodes] }
  save(p)
}
onHost('capture', ({ text }) => {
  // A damaged inbox file is left alone for its owner to repair; notes go to a second inbox meanwhile.
  const id = pages.has('inbox0000000') || !bad.includes('inbox0000000.json') ? 'inbox0000000' : 'inbox0000001'
  let p = pages.get(id)
  if (!p) p = newPage('doc', null, { id, title: T('الوارد', 'Inbox'), pinned: true, body: { type: 'doc', content: [] } })
  if (p.trashed) restore(p)
  append(p, textDoc(text).content)
})

// ---------- start ----------
theme()
host('lang', { lang })
const bad = await load()
// replaceState, not location.hash: that would fire hashchange and draw the first page twice.
const goto = id => history.replaceState(null, '', '#' + id)
if (!pages.size && !bad.length) goto(seed().id)
else if (!pages.has(location.hash.slice(1)) && pages.has(localStorage.last)) goto(localStorage.last)
buildSide()
show()
if (!cur && pages.size) goHome()
if (bad.length) toast(T(`تعذّرت قراءة هذه الملفات: ${bad.join('، ')}. لم يتغيّر فيها شيء، وقد تجد نسخة سليمة منها في النسخ الاحتياطية.`, `Could not read: ${bad.join(', ')}. The files are untouched; a backup may hold a good copy.`), { label: T('استرجعها', 'Restore them'), run: backupBox }, true)
restored()
if (sessionStorage.freed) { toast(T('المساحة التي أُخليت: ', 'Space freed: ') + fmtSize(+sessionStorage.freed)); delete sessionStorage.freed }
setTimeout(checkNews, 1500)
setInterval(checkNews, 36e5)
performance.mark('ready')
