import { Editor, Extension, InputRule, Node, getSchema, wrappingInputRule } from '@tiptap/core'
import { DOMSerializer, Node as PMNode } from '@tiptap/pm/model'
import { NodeSelection, Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import StarterKit from '@tiptap/starter-kit'
import Blockquote from '@tiptap/extension-blockquote'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import { Details, DetailsContent, DetailsSummary } from '@tiptap/extension-details'
import Image from '@tiptap/extension-image'
import Highlight from '@tiptap/extension-highlight'
import { Placeholder } from '@tiptap/extensions'
import Suggestion from '@tiptap/suggestion'
import { BubbleMenu } from '@tiptap/extension-bubble-menu'
import { BetweenHorizontalStart, BetweenVerticalStart, Bold, ChevronDown, Code, FilePlus2, FileText, Heading1, Heading2, Heading3, Highlighter, Image as ImageIcon, Italic, Lightbulb, Link, List, ListChecks, ListOrdered, Minus, PanelsTopLeft, Pilcrow, Quote, SquareCode, Strikethrough, Table as TableIcon, TableColumnsSplit, TableProperties, TableRowsSplit, Trash2, Underline } from 'lucide'
import { ASSETS, T, ask, h, ibtn, icon, norm, place, toast } from './util.js'
import { pageIcon } from './icons.js'
import { host, importImages, newPage, pages, pickImages, search, titleOf, typeName } from './store.js'

let openPage = () => {}
export const setOpener = f => { openPage = f }

const Callout = Node.create({
  name: 'callout', group: 'block', content: 'block+', defining: true,
  parseHTML: () => [{ tag: 'div.callout' }],
  renderHTML: () => ['div', { class: 'callout' }, 0],
})

function linkDom(id) {
  const p = pages.get(id), gone = !p || p.trashed
  return h('span.plink' + (gone ? '.gone' : ''), { 'data-page': id }, icon(pageIcon(p), 15), h('span', p ? titleOf(p) : T('صفحة محذوفة', 'Deleted page')))
}
const PageLink = Node.create({
  name: 'pageLink', group: 'inline', inline: true, atom: true,
  addAttributes: () => ({ page: { parseHTML: e => e.dataset.page, renderHTML: a => ({ 'data-page': a.page }) } }),
  parseHTML: () => [{ tag: 'span[data-page]' }],
  renderHTML: ({ node }) => linkDom(node.attrs.page),
  renderText: ({ node }) => titleOf(pages.get(node.attrs.page)),
})

// Text lines pick their own direction. Containers (lists, quotes) follow the first real letter inside them,
// so an Arabic list has its bullets and boxes on the right and an English one on the left.
const BOXES = new Set(['bulletList', 'orderedList', 'taskList', 'blockquote', 'callout', 'details'])
const dirOf = s => { const m = s.match(/[A-Za-z\u00C0-\u024F\u0590-\u08FF\uFB1D-\uFEFC]/); return m ? m[0] >= '\u0590' ? 'rtl' : 'ltr' : null }
const dirs = new WeakMap()
const Direction = Extension.create({
  name: 'direction',
  addGlobalAttributes: () => [{ types: ['paragraph', 'heading', 'detailsSummary'], attributes: { dir: { rendered: true, default: null, parseHTML: () => null, renderHTML: () => ({ dir: 'auto' }) } } }],
  addProseMirrorPlugins: () => [new Plugin({ props: { decorations(state) {
    const out = []
    let last = document.documentElement.dir // an empty line follows the one above it
    state.doc.descendants((n, pos) => {
      if (n.isTextblock) {
        if (n.childCount) { if (!dirs.has(n)) dirs.set(n, dirOf(n.textContent)); last = dirs.get(n) ?? last }
        else out.push(Decoration.node(pos, pos + n.nodeSize, { class: 'e-' + last }))
        return false
      }
      if (!BOXES.has(n.type.name)) return
      if (!dirs.has(n)) dirs.set(n, dirOf(n.textContent))
      const dir = dirs.get(n)
      if (dir) out.push(Decoration.node(pos, pos + n.nodeSize, { dir }))
    })
    return out.length ? DecorationSet.create(state.doc, out) : null
  } } })],
})

// ---- the "/" and "@" lists ----
const child = type => (ed, range) => {
  const p = newPage(type, ed.storage.host?.page ?? null)
  ed.chain().focus().deleteRange(range).insertContent([{ type: 'pageLink', attrs: { page: p.id } }, { type: 'text', text: ' ' }]).run()
  openPage(p.id)
}
/** `kind`: what the result is, for the two shapes that hold other lines and must be opened first when they become something else. */
const cmd = (f, kind) => Object.assign((ed, range) => f(ed.chain().focus().deleteRange(range)).run(), { turn: ed => {
  const { $from } = ed.state.selection, holder = () => { const { $from: f } = ed.state.selection, n = f.depth > 1 && f.node(-1); return n && /Item$/.test(n.type.name) && /List$/.test(n.lastChild.type.name) && n.type.name }
  if ($from.parent.type.name === 'detailsSummary') { if (kind === 'toggle') return; ed.commands.unsetDetails() }
  else if (!kind) for (let t; (t = holder()) && ed.commands.liftListItem(t););
  f(ed.chain().focus().clearNodes()).run()
} })
const commands = [
  [Pilcrow, T('نص عادي', 'Text'), 'text نص paragraph', cmd(c => c.setParagraph())],
  [Heading1, T('عنوان كبير', 'Heading 1'), 'h1 عنوان', cmd(c => c.setHeading({ level: 1 }))],
  [Heading2, T('عنوان متوسط', 'Heading 2'), 'h2 عنوان', cmd(c => c.setHeading({ level: 2 }))],
  [Heading3, T('عنوان صغير', 'Heading 3'), 'h3 عنوان', cmd(c => c.setHeading({ level: 3 }))],
  [ListChecks, T('قائمة مهام', 'To-do list'), 'todo task مهام', cmd(c => c.toggleTaskList(), 'list')],
  [List, T('قائمة نقاط', 'Bulleted list'), 'bullet ul نقاط', cmd(c => c.toggleBulletList(), 'list')],
  [ListOrdered, T('قائمة مرقّمة', 'Numbered list'), 'number ol ارقام', cmd(c => c.toggleOrderedList(), 'list')],
  [ChevronDown, T('قسم قابل للطي', 'Toggle'), 'toggle details طي', cmd(c => c.setDetails().updateAttributes('details', { open: true }), 'toggle'), 1],
  [Lightbulb, T('مربع تنبيه', 'Callout'), 'callout تنبيه', cmd(c => c.wrapIn('callout')), 1],
  [Quote, T('اقتباس', 'Quote'), 'quote اقتباس', cmd(c => c.setBlockquote())],
  [Minus, T('خط فاصل', 'Divider'), 'divider hr فاصل', cmd(c => c.setHorizontalRule())],
  [ImageIcon, T('صورة', 'Image'), 'image صوره', async (ed, range) => { const late = ed.storage.host?.onLate; ed.chain().focus().deleteRange(range).run(); insertImages(ed, await pickImages(), null, late) }, 1],
  [TableIcon, T('جدول بسيط', 'Simple table'), 'table جدول', cmd(c => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true })), 1],
  [SquareCode, T('شيفرة', 'Code block'), 'code كود شيفرة', cmd(c => c.setCodeBlock())],
  [FilePlus2, T('صفحة فرعية', 'Sub-page'), 'page صفحه', child('doc'), 1],
  [PanelsTopLeft, T('لوحة فرعية', 'Sub-board'), 'board لوحه', child('board'), 1],
  [TableProperties, T('جدول بيانات', 'Database table'), 'database بيانات جدول', child('table'), 1],
].map(([icon, label, keys, run, full]) => ({ icon, label, keys: norm(label + ' ' + keys), run, full }))

/** What a block can become: everything above that changes the line itself. */
export const TURN = [...commands.slice(0, 10), commands.find(c => c.icon === SquareCode)]

// ---- whole blocks: a list item, or a top-level block ----
export function blockHere(ed) {
  const { $from, node } = ed.state.selection
  if (!$from.depth) return node && { pos: $from.pos, node }
  let d = $from.depth
  while (d > 1 && !/Item$/.test($from.node(d).type.name)) d--
  return { pos: $from.before(d), node: $from.node(d) }
}
export function moveBlock(ed, { pos, node }, dir) {
  const { doc, selection: s, tr } = ed.state, $p = doc.resolve(pos), j = $p.index() + dir, par = $p.parent
  if (j < 0 || j >= par.childCount) return true
  const to = pos + dir * par.child(j).nodeSize, inside = s.from > pos && s.to < pos + node.nodeSize
  tr.delete(pos, pos + node.nodeSize).insert(to, node)
  tr.setSelection(inside ? TextSelection.create(tr.doc, s.anchor + to - pos, s.head + to - pos) : NodeSelection.create(tr.doc, to))
  ed.view.dispatch(tr.scrollIntoView())
  return true
}
export const copyBlock = (ed, { pos, node }) => { ed.view.dispatch(ed.state.tr.insert(pos + node.nodeSize, node)); return true }
async function askLink(ed) {
  const at = ed.view.coordsAtPos(ed.state.selection.from)
  const url = await ask({ x: at.left, y: at.bottom }, { value: ed.getAttributes('link').href ?? '', label: T('ألصق الرابط', 'Paste a link') })
  if (url == null || ed.isDestroyed) return
  const c = ed.chain().focus().extendMarkRange('link')
  url ? c.setLink({ href: /^[a-z]+:/i.test(url) ? url : 'https://' + url }).run() : c.unsetLink().run()
}

// The same keys and typing shortcuts as Notion, so the hands already know them.
const Keys = Extension.create({
  name: 'keys', priority: 1000,
  addOptions: () => ({ full: true, next: null }),
  addKeyboardShortcuts() {
    const ed = this.editor, { full, next } = this.options, on = f => () => { const b = blockHere(ed); return b ? f(b) : false }
    const keys = {
      'Mod-Enter': () => {
        if (next) { next(); return true }
        if (ed.isActive('taskItem')) return ed.commands.updateAttributes('taskItem', { checked: !ed.getAttributes('taskItem').checked })
        return false
      },
      'Mod-k': () => { if (ed.state.selection.empty) return false; askLink(ed); return true },
      'Mod-Shift-ArrowUp': on(b => moveBlock(ed, b, -1)), 'Mod-Shift-ArrowDown': on(b => moveBlock(ed, b, 1)),
      'Mod-d': on(b => copyBlock(ed, b)),
    }
    ;[0, 1, 2, 3, 4, 5, 6, 7, 10].forEach((t, n) => { if (full || !TURN[t].full) keys['Mod-Shift-' + n] = () => { TURN[t].run.turn(ed); return true } })
    if (full) keys.Escape = () => {
      if (document.querySelector('.slash:not([hidden])') || ed.state.selection instanceof NodeSelection) return false
      const b = blockHere(ed)
      return !!b && ed.commands.setNodeSelection(b.pos)
    }
    return keys
  },
  addInputRules: () => [new InputRule({ find: /^>\s$/, handler: ({ range, chain }) => { chain().deleteRange(range).setDetails().updateAttributes('details', { open: true }).run() } })],
})

/** Keyboard-driven list that follows the caret. */
function listRender() {
  let el, items = [], at = 0, props
  const pick = i => items[i] && props.command(items[i])
  const draw = p => {
    props = p; items = p.items; at = Math.min(at, Math.max(0, items.length - 1))
    el.replaceChildren(...items.map((it, i) => h('button', { type: 'button', className: i === at ? 'on' : '', onpointerdown: e => { e.preventDefault(); pick(i) } }, icon(it.icon, 16), h('span', it.label), it.hint && h('small', it.hint))))
    el.hidden = !items.length
    const r = p.clientRect?.()
    if (r) place(el, { getBoundingClientRect: () => r })
    el.children[at]?.scrollIntoView({ block: 'nearest' })
  }
  return {
    onStart: p => { at = 0; el = h('div.menu.pop.slash', { onmousedown: e => e.preventDefault() }); document.body.append(el); draw(p) },
    onUpdate: p => { at = 0; draw(p) },
    onKeyDown: ({ event: e }) => {
      if (!items.length) return false
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { at = (at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; draw(props); return true }
      if (e.key === 'Enter' || e.key === 'Tab') { pick(at); return true }
      return false
    },
    onExit: () => el?.remove(),
  }
}
const LISTS = { '/': new PluginKey('slash'), '@': new PluginKey('link@'), '[[': new PluginKey('link[[') }
/** Closes the "/" or "@" list of a text that is being left. */
export function endLists(ed) {
  if (ed.isDestroyed || !document.querySelector('.slash')) return
  const { tr } = ed.state
  for (const k of Object.values(LISTS)) tr.setMeta(k, { exit: true })
  ed.view.dispatch(tr)
}
const Menus = Extension.create({
  name: 'menus',
  addOptions: () => ({ full: true }),
  addProseMirrorPlugins() {
    const full = this.options.full
    // Names have spaces in them, so a space does not close the list; it closes when nothing is called that any more.
    const open = (char, some) => ({ char, allowSpaces: true, allow: ({ state, range }) => { if (state.doc.resolve(range.from).parent.type.spec.code) return false; const q = state.doc.textBetween(range.from + char.length, range.to); return !/^\s/.test(q) && (!/\s/.test(q) || (q.length < 60 && some(q))) } })
    const slash = q => { q = norm(q); return commands.filter(c => (full || !c.full) && c.keys.includes(q)) }
    const named = q => search(q, 40).filter(({ p }) => norm(titleOf(p)).includes(norm(q)))
    const linkList = char => Suggestion({
      editor: this.editor, ...open(char, q => named(q).length), pluginKey: LISTS[char], render: listRender,
      items: ({ query }) => {
        const r = (/\s/.test(query) ? named(query) : search(query, 8)).slice(0, 8).map(({ p }) => ({ icon: pageIcon(p), label: titleOf(p), hint: typeName(p.type), id: p.id }))
        if (query.trim() && !/\s$/.test(query)) r.push({ icon: FilePlus2, label: T(`صفحة جديدة: ${query}`, `New page: ${query}`), create: query })
        return r
      },
      command: ({ editor, range, props }) => {
        const id = props.id ?? newPage('doc', editor.storage.host?.page ?? null, { title: props.create }).id
        editor.chain().focus().deleteRange(range).insertContent([{ type: 'pageLink', attrs: { page: id } }, { type: 'text', text: ' ' }]).run()
      },
    })
    return [
      Suggestion({
        editor: this.editor, ...open('/', q => slash(q).length), pluginKey: LISTS['/'], render: listRender,
        items: ({ query }) => slash(query),
        command: ({ editor, range, props }) => props.run(editor, range),
      }),
      linkList('@'), linkList('[['),
    ]
  },
})

const base = [
  StarterKit.configure({ blockquote: false, link: { openOnClick: false, autolink: true, defaultProtocol: 'https', protocols: ['mailto'] }, heading: { levels: [1, 2, 3] } }),
  Blockquote.extend({ addInputRules() { return [wrappingInputRule({ find: /^"\s$/, type: this.type })] } }),
  Direction, TaskList, TaskItem.configure({ nested: true }), Highlight, Callout, PageLink,
  Details.configure({ persist: true }), DetailsSummary.extend({ content: 'inline*' }), DetailsContent,
  Image.configure({ resize: { enabled: true, directions: ['bottom-left', 'bottom-right'], minWidth: 80, minHeight: 40, alwaysPreserveAspectRatio: true } }),
  TableKit.configure({ table: { resizable: true } }),
]
const schema = getSchema(base), serializer = DOMSerializer.fromSchema(schema)

/** Brings the names and icons of linked pages up to date in an editor that was put aside. */
export const relink = el => { for (const a of el.querySelectorAll('.plink[data-page]')) { const b = linkDom(a.dataset.page); a.className = b.className; a.replaceChildren(...b.childNodes) } }

/** Read-only rendering for board cards: no editor instance, so a thousand notes cost a thousand small trees and nothing more. */
export function renderStatic(json) {
  const f = serializer.serializeFragment(PMNode.fromJSON(schema, json).content)
  for (const e of f.querySelectorAll('ul,ol,blockquote,.callout,details')) { const d = dirOf(e.textContent); if (d) e.dir = d }
  return f
}
export const textDoc = text => ({ type: 'doc', content: text.split(/\r?\n/).map(t => ({ type: 'paragraph', ...(t && { content: [{ type: 'text', text: t }] }) })) })
export const isEmptyDoc = d => !JSON.stringify(d).match(/"type":"(text|pageLink|image|horizontalRule|taskItem|table)"/)

/** `late` gets the pictures when the writing was closed before they were ready. */
export function insertImages(ed, imgs, pos, late) {
  if (!imgs.length) return
  const nodes = imgs.map(i => ({ type: 'image', attrs: { src: i.src, width: Math.min(i.w, 640), height: Math.round(Math.min(i.w, 640) / i.r) } }))
  // A page that was left may have been given more text since, so its old editor must not write it.
  if (ed.isDestroyed || (late && !ed.view.dom.isConnected)) return late?.(nodes)
  const $at = ed.state.doc.resolve(pos ?? ed.state.selection.from)
  if ($at.parent.type.name === 'detailsSummary') pos = $at.after($at.depth - 1) // a title holds no pictures: after the whole section
  const c = ed.chain().focus()
  ;(pos == null ? c.insertContent(nodes) : c.insertContentAt(pos, nodes)).command(({ tr }) => {
    // The caret goes to an empty line under the picture, or the next letter would replace the picture.
    const s = tr.selection
    if (!(s instanceof NodeSelection) || s.node.isInline) return true
    const next = tr.doc.resolve(s.to).nodeAfter
    if (next?.type.name !== 'paragraph' || next.content.size) tr.insert(s.to, ed.schema.nodes.paragraph.create())
    tr.setSelection(TextSelection.create(tr.doc, s.to + 1))
    return true
  }).run()
}

function bubble(getEd) {
  const marks = [[Bold, T('عريض', 'Bold'), 'bold'], [Italic, T('مائل', 'Italic'), 'italic'], [Underline, T('تحته خط', 'Underline'), 'underline'], [Strikethrough, T('مشطوب', 'Strikethrough'), 'strike'], [Highlighter, T('تظليل', 'Highlight'), 'highlight'], [Code, T('شيفرة', 'Code'), 'code']]
  const btns = marks.map(([i, l, m]) => Object.assign(ibtn(i, l, () => getEd().chain().focus().toggleMark(m).run()), { mark: m }))
  const link = Object.assign(ibtn(Link, T('رابط', 'Link'), () => askLink(getEd())), { mark: 'link' })
  const el = h('div.bubble', { onpointerdown: e => e.preventDefault() }, btns, link)
  el.sync = ed => [...btns, link].forEach(b => b.classList.toggle('on', ed.isActive(b.mark)))
  return el
}

/** Rows and columns of a simple table, shown over the table while the caret is in it. */
const tableBar = getEd => h('div.bubble', { onpointerdown: e => e.preventDefault() }, [
  [BetweenHorizontalStart, T('صف تحته', 'Row below'), 'addRowAfter'], [BetweenVerticalStart, T('عمود بعده', 'Column after'), 'addColumnAfter'],
  [TableRowsSplit, T('احذف الصف', 'Delete row'), 'deleteRow'], [TableColumnsSplit, T('احذف العمود', 'Delete column'), 'deleteColumn'], [Trash2, T('احذف الجدول', 'Delete table'), 'deleteTable'],
].map(([i, l, c]) => ibtn(i, l, () => getEd().chain().focus()[c]().run())))

/** Moves the caret now. The library's own focus command waits a frame, and a fast typist's first letters would land elsewhere. */
export function focusAt(ed, at) {
  ed.commands.setTextSelection(at === 'start' ? 0 : at === 'end' ? ed.state.doc.content.size : at)
  ed.view.focus()
}

export function createEditor(el, { content, page = null, full = true, autofocus = false, placeholder, onChange, onLate, onBlur, onNext }) {
  let ed
  const bar = bubble(() => ed)
  const tbar = tableBar(() => ed)
  ed = new Editor({
    element: el, content, autofocus,
    extensions: [...base, Menus.configure({ full }), Keys.configure({ full, next: onNext }),
      Placeholder.configure({ placeholder: ({ node }) => node.type.name === 'heading' ? T('عنوان', 'Heading') : node.type.name === 'detailsSummary' ? T('عنوان القسم', 'Section title') : placeholder ?? '' }),
      BubbleMenu.extend({ name: 'tableBar' }).configure({ element: tbar, pluginKey: 'tableBar', updateDelay: 80, shouldShow: ({ editor, from, to }) => from === to && editor.isActive('table'),
        getReferencedVirtualElement: () => { if (!ed || ed.isDestroyed || !ed.isActive('table')) return null; const t = ed.view.domAtPos(ed.state.selection.from).node, e = (t.nodeType === 1 ? t : t.parentElement).closest('table'); return e && { getBoundingClientRect: () => e.getBoundingClientRect(), getClientRects: () => [e.getBoundingClientRect()] } } }),
      BubbleMenu.configure({ element: bar, updateDelay: 80, shouldShow: ({ editor, from, to }) => from !== to && !editor.isActive('image') && !editor.isActive('codeBlock') && editor.state.doc.textBetween(from, to).length > 0 })],
    editorProps: {
      // Pictures on other sites cannot load here, so only their text is pasted.
      transformPastedHTML: s => { const d = new DOMParser().parseFromString(s, 'text/html'); d.querySelectorAll('img').forEach(i => i.src.startsWith(ASSETS) || i.remove()); return d.body.innerHTML },
      // A letter typed while a whole line is selected goes to its end; it must not replace the line.
      handleTextInput: (v, _, __, text) => {
        const s = v.state.selection
        if (!(s instanceof NodeSelection) || s.node.isAtom) return false
        const end = TextSelection.near(v.state.doc.resolve(s.to), -1)
        v.dispatch(v.state.tr.setSelection(end).insertText(text))
        return true
      },
      handlePaste: (_, e) => takeFiles(e.clipboardData, null),
      handleDrop: (v, e) => dropPage(v, e) || takeFiles(e.dataTransfer, v.posAtCoords({ left: e.clientX, top: e.clientY })?.pos),
      handleClick: (_, __, e) => {
        const l = e.target.closest?.('[data-page]'), a = e.target.closest?.('a[href]')
        if (l) { const q = pages.get(l.dataset.page); q && !q.trashed ? openPage(q.id) : toast(q ? T('هذه الصفحة في المحذوفات. أرجعها من أسفل القائمة الجانبية.', 'This page is in the trash. Restore it from the bottom of the sidebar.') : T('حُذفت هذه الصفحة نهائياً.', 'This page was deleted for good.')); return true }
        if (a && (e.ctrlKey || full)) { host('open', { url: a.href }); return true }
      },
    },
    onUpdate: () => onChange?.(ed.getJSON()),
    onSelectionUpdate: () => bar.sync(ed),
    onTransaction: () => bar.sync(ed),
    onBlur: ({ event }) => { if (document.hasFocus()) endLists(ed); if (!event?.relatedTarget?.closest?.('.pop,.bubble')) onBlur?.() },
  })
  ed.storage.host = { page, onLate }
  /** A page dragged from the sidebar becomes a link where it is dropped. */
  function dropPage(v, e) {
    const id = e.dataTransfer?.getData('kashkool/page'), at = v.posAtCoords({ left: e.clientX, top: e.clientY })?.pos
    if (!id || at == null) return false
    const $at = v.state.doc.resolve(at), link = [{ type: 'pageLink', attrs: { page: id } }, { type: 'text', text: ' ' }]
    const inText = $at.parent.inlineContent && !$at.parent.type.spec.code
    ed.chain().focus().insertContentAt(inText || !$at.depth ? at : $at.after(1), inText ? link : { type: 'paragraph', content: link }).run()
    return true
  }
  function takeFiles(dt, pos) {
    const all = [...(dt?.files ?? [])], files = all.filter(f => f.type.startsWith('image/'))
    if (all.length && !files.length && !dt.getData('text/plain')) { toast(T('الصفحات تقبل الصور فقط. لإضافة ملف آخر، ضعه في لوحة.', 'Pages take images only. To add another file, put it on a board.')); return true }
    // Word and Excel put a picture of the text on the clipboard too; the text is what people want.
    if (!files.length || dt.getData('text/plain')) return false
    // Writing goes on while they are copied: the place where they were dropped moves with the text.
    const follow = ({ transaction: t }) => { if (pos != null) pos = t.mapping.map(pos) }
    ed.on('transaction', follow)
    importImages(files).then(i => { ed.off('transaction', follow); insertImages(ed, i, pos, onLate) })
    return true
  }
  return ed
}
