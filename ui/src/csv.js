/** Comma, semicolon or tab separated text with quoted fields. Returns rows of strings. */
export function parseCsv(text) {
  text = text.replace(/^﻿/, '')
  const line = text.split('\n', 1)[0], sep = ['\t', ';', ','].reduce((a, s) => line.split(s).length > line.split(a).length ? s : a, ',')
  const rows = []
  let row = [], cur = '', q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++ } else q = false } else cur += c }
    else if (c === '"' && !cur) q = true
    else if (c === sep) { row.push(cur); cur = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = '' }
    else cur += c
  }
  if (cur || row.length) { row.push(cur); rows.push(row) }
  return rows.filter(r => r.some(Boolean))
}
export const toCsv = rows => rows.map(r => r.map(v => /[",;\t\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v).join(',')).join('\r\n')
