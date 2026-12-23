import { T, uid } from './util.js'
import { newPage, pages, save } from './store.js'

const t = s => ({ type: 'text', text: s })
const para = s => ({ type: 'paragraph', content: [t(s)] })
const li = s => ({ type: 'taskItem', attrs: { checked: false }, content: [para(s)] })
const note = (x, y, color, ...content) => ({ id: uid(), t: 'note', x, y, w: 270, color, z: 1, doc: { type: 'doc', content } })
const head = s => ({ type: 'heading', attrs: { level: 3 }, content: [t(s)] })

/** First run only: a small board that teaches by being used, and can be thrown away. */
export function seed() {
  const p = newPage('board', null, { title: T('ابدأ هنا', 'Start here') })
  const page = newPage('doc', p.id, { title: T('أفكار', 'Ideas'), order: 1 })
  const day = newPage('table', p.id, { title: T('مهامي', 'My tasks'), order: 2 })
  const a = note(0, 0, 1, head(T('هذه لوحة', 'This is a board')), para(T('اسحب البطاقات إلى حيث تريد. اضغط مرتين في الفراغ لتكتب ملاحظة جديدة.', 'Drag cards anywhere. Double-click empty space to write a new one.')))
  const b = note(340, 30, 0, head(T('جرّب', 'Try it')), { type: 'taskList', content: [li(T('ألصق صورة أو رابطاً هنا', 'Paste an image or a link here')), li(T('اسحب الدائرة على طرف البطاقة لترسم سهماً', 'Drag the dot on a card’s edge to draw an arrow')), li(T('غيّر لون بطاقة', 'Change a card’s colour'))] })
  const c = note(0, 230, 2, head(T('عمل أسرع بلوحة المفاتيح', 'Faster from the keyboard')), para(T('للبحث في كل شيء: Ctrl K. ولملاحظة سريعة من أي برنامج: Ctrl Alt N.', 'Ctrl K searches everything. Ctrl Alt N takes a quick note from any app.')))
  const card = (q, y) => ({ id: uid(), t: 'page', page: q.id, x: 700, y, w: 240, color: 0, z: 1 })
  const d = card(page, 20), e = card(day, 140)
  if (T(true, false)) for (const k of [a, b, c, d, e]) k.x = 940 - k.x - k.w // Arabic reads from the right
  p.body = { cards: [a, b, c, d, e], lines: [{ id: uid(), a: a.id, b: b.id }, { id: uid(), a: b.id, b: d.id }] }
  save(p)
  localStorage.expanded = JSON.stringify([p.id])
  return p
}
