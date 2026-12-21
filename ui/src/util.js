import { createElement } from 'lucide'

export const lang = localStorage.lang === 'en' ? 'en' : 'ar'
export const T = (ar, en) => lang === 'ar' ? ar : en
export const uid = () => crypto.randomUUID().replaceAll('-', '').slice(0, 16)
export const COLORS = [T('أبيض', 'White'), T('أصفر', 'Yellow'), T('أزرق', 'Blue'), T('وردي', 'Pink'), T('أخضر', 'Green'), T('بنفسجي', 'Purple'), T('برتقالي', 'Orange'), T('فيروزي', 'Teal'), T('رمادي', 'Grey')]
export const ASSETS = 'https://assets.kashkool.example/'
const locale = lang === 'ar' ? 'ar-BH-u-nu-latn' : 'en-GB'
export const fmtDate = (d, o = { day: 'numeric', month: 'short', year: 'numeric' }) => new Intl.DateTimeFormat(locale, o).format(d)

export const fmtSize = n => n < 1e6 ? Math.max(1, Math.round(n / 1e3)) + T(' ك.ب', ' KB') : (n / 1e6).toFixed(1) + T(' م.ب', ' MB')

/** h('div.card#id', {onclick, title, ...}, child, 'text') */
export function h(sel, props, ...kids) {
  const [, tag, rest] = sel.match(/^([\w-]*)(.*)$/)
  const el = document.createElement(tag || 'div')
  for (const c of rest.matchAll(/\.([\w-]+)/g)) el.classList.add(c[1])
  if (props && (props.nodeType || typeof props !== 'object' || Array.isArray(props))) { kids.unshift(props); props = null }
  for (const k in props) {
    const v = props[k]
    if (v == null || v === false) continue
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else if (k === 'style') el.style.cssText = v
    else if (k in el && k !== 'list' && k !== 'draggable') el[k] = v
    else el.setAttribute(k, v === true ? '' : v)
  }
  el.append(...kids.flat().filter(k => k != null && k !== false))
  return el
}
export const icon = (i, size = 17) => createElement(i, { width: size, height: size, 'stroke-width': 1.8, 'aria-hidden': 'true' })
/** Icon-only button: the label is both tooltip and accessible name. */
export const ibtn = (i, label, onclick, cls = '') => h('button.ib' + cls, { type: 'button', title: label, 'aria-label': label, onclick }, icon(i))

const MARKS = /[ً-ْٰـ]/g
/** Where the n-th letter of the folded text stands in the text itself. */
export const unfold = (s, n) => { for (const m of s.matchAll(MARKS)) { if (m.index > n) break; n++ } return n }
/** Arabic-aware folding: hamza forms, taa marbuta, alef maqsura, harakat and tatweel do not matter when searching. */
export const norm = s => s.toLowerCase().replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660).replace(MARKS, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')

export const isTyping = t => !!t?.closest?.('input,textarea,select,[contenteditable=""],[contenteditable="true"],[contenteditable="plaintext-only"]')

// ---- popups ----
let open = null
export const closePopup = away => { const o = open; open = null; if (o) { o.el.remove(); o.onclose?.(away === 'away'); if (o.back?.isConnected && !document.activeElement?.closest('.ProseMirror')) o.back.focus?.({ preventScroll: true }) } }
export const popupOpen = () => !!open
addEventListener('pointerdown', e => { if (open && !open.el.contains(e.target)) closePopup('away') }, true)
addEventListener('keydown', e => { if (open && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePopup() } }, true)

export function place(el, at) {
  const r = at.getBoundingClientRect ? at.getBoundingClientRect() : { left: at.x, right: at.x, top: at.y, bottom: at.y }
  const { offsetWidth: w, offsetHeight: H } = el
  let x = lang === 'ar' ? r.right - w : r.left
  let y = r.bottom + 4
  if (y + H > innerHeight - 8) y = Math.max(8, r.top - H - 4)
  el.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px'
  el.style.top = y + 'px'
}
export function popup(at, el, onclose) {
  closePopup()
  const back = document.activeElement
  el.classList.add('pop')
  document.body.append(el)
  place(el, at)
  open = { el, onclose, back }
  return el
}

/** items: {icon,label,hint,run,danger,on} | '-' | Element */
export function menu(at, items) {
  const el = h('div.menu', { role: 'menu' }, items.filter(Boolean).map(i =>
    i === '-' ? h('hr') : i.nodeType ? i :
      h('button', { type: 'button', role: 'menuitem', class: '', className: i.danger ? 'danger' : i.on ? 'on' : '', onclick: () => { closePopup(); i.run() } },
        i.icon ? icon(i.icon, 16) : i.dot != null ? h('i.dot.k' + i.dot) : null, h('span', i.label), i.hint && h('kbd', i.hint))))
  el.addEventListener('keydown', e => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const b = [...el.querySelectorAll('button')], n = b.indexOf(document.activeElement)
    b[(n + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length]?.focus()
  })
  popup(at, el)
  el.querySelector('button')?.focus({ preventScroll: true })
  return el
}

/** Small one-line question. Resolves to the text, or null when dismissed. Clicking away keeps a changed name, as it does everywhere else; Escape never does. */
export const ask = (at, { value, label, ok = T('تم', 'Done') }) => new Promise(res => {
  let out = null
  const input = h('input', { value: value ?? '', 'aria-label': label, placeholder: label, dir: 'auto' })
  const f = h('form.ask', { onsubmit: e => { e.preventDefault(); out = input.value.trim(); closePopup() } }, input, h('button.pri', ok))
  popup(at, f, away => res(out ?? (away && value != null && input.value.trim() !== value ? input.value.trim() : null)))
  input.focus(); input.select()
})

let toastT
export function toast(msg, action, sticky) {
  document.querySelector('.toast')?.remove()
  clearTimeout(toastT)
  const el = h('div.toast' + (action?.here ? '.here' : ''), { role: 'status' }, h('span', msg), action && h('button', { onclick: () => { el.remove(); action.run() } }, action.label))
  document.body.append(el)
  if (!sticky) toastT = setTimeout(() => el.remove(), 6000)
}
