import { Check, Eraser, Undo2 } from 'lucide'
import { T, h, ibtn, icon } from './util.js'

const NS = 'http://www.w3.org/2000/svg'
const path = (d, cls, w) => { const e = document.createElementNS(NS, 'path'); e.setAttribute('d', d); e.setAttribute('class', cls); e.setAttribute('stroke-width', w); return e }
/** A stroke is {d, p: colour, w: width}; d holds only absolute "x y" pairs, so it can be moved by rewriting them. */
const draw = s => [path(s.d, 'hit', s.w + 14), path(s.d, 'p' + (s.p ?? 0), s.w)]

export function inkSvg(c) {
  const svg = document.createElementNS(NS, 'svg')
  svg.setAttribute('viewBox', `0 0 ${c.vw} ${c.vh}`)
  svg.setAttribute('class', 'inked')
  svg.append(...c.ink.flatMap(draw))
  return svg
}

const n1 = n => Math.round(n * 10) / 10
/** Curves through the middle of each pair of points: smooth, and cheap enough to rebuild every frame. */
function smooth(p) {
  if (p.length < 2) return `M${n1(p[0][0])} ${n1(p[0][1])}L${n1(p[0][0]) + .1} ${n1(p[0][1])}`
  let d = `M${n1(p[0][0])} ${n1(p[0][1])}`
  for (let i = 1; i < p.length - 1; i++) d += `Q${n1(p[i][0])} ${n1(p[i][1])} ${n1((p[i][0] + p[i + 1][0]) / 2)} ${n1((p[i][1] + p[i + 1][1]) / 2)}`
  return d + `L${n1(p.at(-1)[0])} ${n1(p.at(-1)[1])}`
}

/** Shrinks a free drawing's card to exactly what was drawn, without moving a single stroke on screen. */
export function trim(c, svg) {
  let x = Infinity, y = Infinity, X = -Infinity, Y = -Infinity
  svg.querySelectorAll('path:not(.hit)').forEach((e, i) => { const b = e.getBBox(), m = c.ink[i].w / 2 + 3; x = Math.min(x, b.x - m); y = Math.min(y, b.y - m); X = Math.max(X, b.x + b.width + m); Y = Math.max(Y, b.y + b.height + m) })
  const k = c.w / c.vw
  for (const s of c.ink) s.d = s.d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, a, b) => `${n1(a - x)} ${n1(b - y)}`)
  Object.assign(c, { x: c.x + x * k, y: c.y + y * k, w: (X - x) * k, vw: X - x, vh: Y - y, r: (X - x) / (Y - y) })
  delete c.h
}

const last = { p: 0, w: 4 }
/** Pen mode over one drawing card. Wheel, zoom and Space still move the board. Returns {key, end}. */
export function penMode(board, tools, c, svg, { changed, done }) {
  const paper = c.t === 'sketch'
  let pts = null, live = null, rub = false, box, raf = 0
  const past = [], next = []
  const pad = h('div.pad'), dots = [0, 1, 2, 3, 4, 5].map(p => h('button.pen.p' + p, { type: 'button', 'aria-label': [T('حبر', 'Ink'), T('أحمر', 'Red'), T('أزرق', 'Blue'), T('أخضر', 'Green'), T('برتقالي', 'Orange'), T('بنفسجي', 'Purple')][p], title: [T('حبر', 'Ink'), T('أحمر', 'Red'), T('أزرق', 'Blue'), T('أخضر', 'Green'), T('برتقالي', 'Orange'), T('بنفسجي', 'Purple')][p], onclick: () => { last.p = p; rub = false; show() } }))
  const widths = [2, 4, 9].map((w, i) => h('button.nib', { type: 'button', 'aria-label': [T('رفيع', 'Thin'), T('متوسط', 'Medium'), T('عريض', 'Thick')][i], onclick: () => { last.w = w; rub = false; show() } }, h('i', { style: `height:${w}px` })))
  const eraser = ibtn(Eraser, T('ممحاة', 'Eraser'), () => { rub = !rub; show() })
  const bar = h('div.penbar', { role: 'toolbar', 'aria-label': T('القلم', 'Pen') }, dots, h('i.sep'), widths, h('i.sep'), eraser, ibtn(Undo2, T('تراجع', 'Undo'), () => undo()), h('button.pri', { type: 'button', onclick: end }, icon(Check, 16), T('تم', 'Done')))
  const show = () => { dots.forEach((b, i) => b.classList.toggle('on', !rub && i === last.p)); widths.forEach((b, i) => b.classList.toggle('on', !rub && [2, 4, 9][i] === last.w)); eraser.classList.toggle('on', rub); pad.classList.toggle('rub', rub) }
  show()
  tools.before(pad); board.append(bar)
  document.body.classList.add('penning')

  const redraw = () => svg.replaceChildren(...c.ink.flatMap(draw))
  const keep = () => { past.push([...c.ink]); next.length = 0 }
  function undo(from = past, to = next) { if (from.length) { to.push(c.ink); c.ink = from.pop(); redraw(); changed() } }
  const at = e => [(e.clientX - box.left) / box.width * c.vw, (e.clientY - box.top) / box.height * c.vh]
  function erase([x, y]) {
    const pt = new DOMPoint(x, y), gone = [...svg.querySelectorAll('.hit')].map(e => e.isPointInStroke(pt))
    if (!gone.includes(true)) return
    c.ink = c.ink.filter((_, i) => !gone[i]); redraw(); changed()
  }
  pad.addEventListener('pointerdown', e => {
    if (e.button || board.classList.contains('hand')) return // the board pans
    e.stopPropagation(); e.preventDefault()
    board.focus({ preventScroll: true }) // so Enter means done, not the last pen button pressed
    box = svg.getBoundingClientRect()
    if (paper && (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom)) return end()
    pad.setPointerCapture(e.pointerId)
    keep(); pts = [at(e)]
    if (rub) return erase(pts[0])
    live = path(smooth(pts), 'p' + last.p, n1(last.w * c.vw / c.w)); svg.append(live)
  })
  pad.addEventListener('pointermove', e => {
    if (!pts) return
    if (rub) return erase(at(e))
    for (const q of e.getCoalescedEvents?.() ?? [e]) { const p = at(q), l = pts.at(-1); if (Math.hypot(p[0] - l[0], p[1] - l[1]) * box.width / c.vw > 1.5) pts.push(p) }
    raf ||= requestAnimationFrame(() => { raf = 0; live?.setAttribute('d', smooth(pts)) })
  })
  const up = () => {
    if (!pts) return
    if (live) { const s = { d: smooth(pts), p: last.p, w: +live.getAttribute('stroke-width') }; live.remove(); live = null; c.ink = [...c.ink, s]; svg.append(...draw(s)); changed() }
    else if (past.at(-1)?.length === c.ink.length) past.pop() // the eraser touched nothing
    pts = null
  }
  pad.addEventListener('pointerup', up); pad.addEventListener('pointercancel', up)
  let over = false
  function end() {
    if (over) return
    over = true; up(); cancelAnimationFrame(raf); pad.remove(); bar.remove(); document.body.classList.remove('penning'); done()
  }
  return {
    c, end,
    /** True when the key belongs to the pen. */
    key(e) {
      const ctrl = e.ctrlKey || e.metaKey
      if (e.code === 'Escape' || e.code === 'Enter') end()
      else if (ctrl && (e.code === 'KeyY' || (e.code === 'KeyZ' && e.shiftKey))) undo(next, past)
      else if (ctrl && e.code === 'KeyZ') undo()
      else if (e.code === 'KeyE' && !ctrl) { rub = !rub; show() }
      else return !ctrl && e.code !== 'Space'
      return true
    },
  }
}
