import { NodeSelection } from '@tiptap/pm/state'
import { ArrowDown, ArrowUp, Copy, GripVertical, Plus, Replace, Trash2 } from 'lucide'
import { T, h, icon, menu } from './util.js'
import { TURN, blockHere, copyBlock, createEditor, focusAt, moveBlock, relink, endLists } from './editor.js'
import { pageIcon } from './icons.js'
import { backlinks, pages, save, says, titleOf, treeChanged } from './store.js'

export function titleField(p, onEnter) {
  const el = h('h1.title', { contentEditable: 'plaintext-only', dir: 'auto', role: 'textbox', 'aria-label': T('العنوان', 'Title'), 'data-ph': T('بلا عنوان', 'Untitled'), spellcheck: false }, p.title)
  el.addEventListener('input', () => { p.title = el.textContent.replace(/\s+/g, ' ').trim(); if (!p.title) el.replaceChildren(); save(p); treeChanged() })
  el.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); onEnter?.() } })
  return el
}

/** The writing surface with its margin: "+" and the grip live beside the block under the pointer. */
export function writer(host, { content, page, onChange, onLate, placeholder }) {
  const surface = h('div.prose')
  const plus = h('button.ib', { type: 'button', title: T('أضف هنا', 'Add here'), 'aria-label': T('أضف هنا', 'Add here') }, icon(Plus, 16))
  const grip = h('button.ib.grip', { type: 'button', draggable: 'true', title: T('اسحب للنقل، واضغط للخيارات', 'Drag to move, click for options'), 'aria-label': T('خيارات السطر', 'Block options') }, icon(GripVertical, 16))
  const handles = h('div.handles', { hidden: true }, plus, grip)
  const wrap = h('div.writer', handles, surface)
  host.append(wrap)
  const ed = createEditor(surface, { content, page, onChange, onLate, placeholder })
  const view = ed.view, dom = view.dom
  let block = null, held = false // held: the pointer is down on a handle, so it keeps its block

  handles.addEventListener('pointerdown', () => { held = true })
  for (const t of ['pointerup', 'dragend']) wrap.addEventListener(t, () => { held = false })
  wrap.addEventListener('mousemove', e => {
    if (held && e.buttons) return
    const r = dom.getBoundingClientRect()
    let t = document.elementFromPoint(Math.max(r.left + 30, Math.min(r.right - 30, e.clientX)), e.clientY)
    if (!dom.contains(t) || t === dom) return
    const li = t.closest('li')
    if (li && dom.contains(li)) t = li
    else while (t.parentElement !== dom) t = t.parentElement
    if (t === block && !handles.hidden) return
    block = t
    handles.hidden = false
    const line = parseFloat(getComputedStyle(t).lineHeight) || 28
    handles.style.transform = `translateY(${Math.round(t.getBoundingClientRect().top - wrap.getBoundingClientRect().top + (Math.min(line, t.offsetHeight) - 26) / 2)}px)`
  })
  wrap.addEventListener('mouseleave', () => { handles.hidden = true })

  function posOf(el) {
    let found = null
    view.state.doc.descendants((n, pos) => {
      if (found != null || n.isInline) return false
      const d = view.nodeDOM(pos)
      if (d === el || (n.isAtom && d && el.contains(d))) { found = pos; return false }
      return !!d && !!d.contains?.(el)
    })
    return found
  }
  const withBlock = f => () => { const pos = block?.isConnected ? posOf(block) : null; if (pos != null) f(pos, view.state.doc.nodeAt(pos)) }

  plus.onclick = withBlock((pos, n) => {
    const item = n.type.name === 'taskItem' || n.type.name === 'listItem'
    const empty = n.type.name === 'paragraph' && !n.content.size
    const c = ed.chain()
    if (!empty) c.insertContentAt(pos + n.nodeSize, item ? { type: n.type.name, content: [{ type: 'paragraph' }] } : { type: 'paragraph' })
    c.focus(empty ? pos + 1 : pos + n.nodeSize + (item ? 2 : 1)).insertContent('/').run()
  })
  const blockMenu = (el, pos, node, box = el.getBoundingClientRect?.(), at = box ? { getBoundingClientRect: () => box } : el) => menu(at, [ // the grip hides when the pointer leaves, so its place is read once
    !node.isAtom && node.type.name !== 'table' && { icon: Replace, label: T('حوّله إلى', 'Turn into'), run: () => menu(at, TURN.map(t => ({ icon: t.icon, label: t.label, run: () => {
      let p = pos + 1
      view.state.doc.nodesBetween(pos, pos + node.nodeSize, (n, q) => { if (n.isTextblock && p === pos + 1) p = q + 1 })
      ed.commands.setTextSelection(p); t.run.turn(ed)
    } }))) },
    { icon: ArrowUp, label: T('إلى أعلى', 'Move up'), hint: 'Ctrl Shift ↑', run: () => moveBlock(ed, { pos, node }, -1) },
    { icon: ArrowDown, label: T('إلى أسفل', 'Move down'), hint: 'Ctrl Shift ↓', run: () => moveBlock(ed, { pos, node }, 1) },
    { icon: Copy, label: T('كرّر', 'Duplicate'), hint: 'Ctrl D', run: () => copyBlock(ed, { pos, node }) },
    '-',
    { icon: Trash2, label: T('احذف', 'Delete'), danger: true, run: () => { view.dispatch(view.state.tr.deleteRange(pos, pos + node.nodeSize)); view.focus() } },
  ])
  grip.onclick = withBlock((pos, n) => blockMenu(grip, pos, n))
  dom.addEventListener('keydown', e => {
    if (!e.ctrlKey || e.code !== 'Slash') return
    e.preventDefault()
    const b = blockHere(ed), c = view.coordsAtPos(view.state.selection.from)
    if (b) blockMenu({ x: c.left, y: c.bottom }, b.pos, b.node)
  })
  grip.addEventListener('dragstart', e => {
    const pos = block?.isConnected ? posOf(block) : null
    if (pos == null) return e.preventDefault()
    const sel = NodeSelection.create(view.state.doc, pos)
    view.dispatch(view.state.tr.setSelection(sel))
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/html', block.outerHTML)
    e.dataTransfer.setDragImage(block, 0, 0)
    view.dragging = { slice: sel.content(), move: true, node: sel }
  })
  grip.addEventListener('dragend', () => setTimeout(() => { view.dragging = null }, 50))
  ed.wrap = wrap
  return ed
}

/** The last few documents keep their editor when they are left, so undo still works on return. */
const kept = new Map()

export function mountDoc(root, p, open, onLate) {
  const sheet = h('article.sheet')
  root.append(h('div.scroll', sheet))
  const title = titleField(p, () => focusAt(ed, 'start'))
  sheet.append(title)
  const old = kept.get(p.id)
  kept.delete(p.id)
  if (old && old.body !== p.body) old.ed.destroy() // changed from elsewhere meanwhile
  const again = old?.body === p.body && old.ed
  if (again) { sheet.append(again.wrap); relink(again.wrap) }
  const ed = again || writer(sheet, {
    content: p.body, page: p.id, onChange: j => { p.body = ed.saw = j; save(p) }, onLate,
    placeholder: T('اكتب، أو اضغط / لإضافة عنصر، أو @ لربط صفحة', 'Write, or press / to add something, or @ to link a page'),
  })
  ed.saw = p.body // what this editor shows; the page may be given another text while it is still open
  const back = backlinks(p)
  if (back.length) sheet.append(h('footer.back', h('h2', T('صفحات تشير إلى هذه', 'Pages that link here')), back.map(q => h('button.plink', { onclick: () => open(q.id) }, icon(pageIcon(q), 15), h('span', titleOf(q))))))
  // Clicking the empty space under the text continues writing.
  sheet.addEventListener('click', e => { if (e.target === sheet) focusAt(ed, 'end') })
  if (!p.title && ed.isEmpty) title.focus()
  return {
    scroller: root.firstChild,
    append: nodes => ed.commands.insertContentAt(ed.state.doc.content.size, nodes),
    find(words) {
      let at = null, some = null
      ed.state.doc.descendants((n, pos) => { if (at != null) return false; if (!n.isTextblock) return; const x = { text: n.textContent }; if (says(x, words)) at = pos; else if (some == null && says(x, words.slice(0, 1))) some = pos; return false })
      if ((at ??= some) == null) return
      focusAt(ed, { from: at + 1, to: at + 1 + ed.state.doc.nodeAt(at).content.size })
      ed.view.nodeDOM(at)?.scrollIntoView({ block: 'center' })
    },
    destroy() {
      if (!pages.has(p.id)) return ed.destroy() // deleted, or a look at an earlier version
      endLists(ed); ed.view.dom.blur()
      kept.set(p.id, { ed, body: ed.saw })
      if (kept.size > 4) { const [id, k] = kept.entries().next().value; kept.delete(id); k.ed.destroy() }
    },
  }
}
