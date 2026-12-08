export const DAY = 86_400_000

export const cx = (...a) => a.filter(Boolean).join(' ')

export const todayISO = () => new Date().toLocaleDateString('en-CA') // yyyy-mm-dd local
export const addDaysISO = (iso, n) => {
  const d = new Date((iso ?? todayISO()) + 'T12:00:00')
  d.setDate(d.getDate() + n)
  return d.toLocaleDateString('en-CA')
}
const toDate = (v) => (v ? new Date(v.length === 10 ? v + 'T12:00:00' : v) : null)

/** dias inteiros desde a data (>= 0) */
/** Horas desde que o chip entrou em análise */
export function analysisHours(chip) {
  const d = toDate(chip.analysis_submitted_at ?? chip.status_changed_at)
  return d ? Math.max(0, Math.floor((Date.now() - d.getTime()) / 3600000)) : 0
}
/** "31h" ou "3 dias" */
export function fmtHours(h) { return h >= 48 ? `${Math.floor(h / 24)} dias` : `${h}h` }

export function daysSince(v) {
  const d = toDate(v)
  if (!d) return null
  return Math.max(0, Math.floor((Date.now() - d.getTime()) / DAY))
}
/** dias até a data (negativo = venceu) */
export function daysUntil(v) {
  const d = toDate(v)
  if (!d) return null
  const a = new Date(); a.setHours(12, 0, 0, 0)
  return Math.round((d.getTime() - a.getTime()) / DAY)
}

export const fmtDate = (v) => (v ? toDate(v).toLocaleDateString('pt-BR') : '—')
export const fmtDateTime = (v) =>
  v ? new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'
export const fmtMoney = (n) => (Number(n) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
export function fmtAgo(v) {
  if (!v) return ''
  const s = (Date.now() - new Date(v).getTime()) / 1000
  if (s < 60) return 'agora'
  if (s < 3600) return `há ${Math.floor(s / 60)} min`
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`
  return `há ${Math.floor(s / 86400)} d`
}
export function fmtPhone(n) {
  const d = (n ?? '').replace(/\D/g, '')
  if (d.length === 13) return `+${d.slice(0, 2)} (${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}`
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
  return n
}
export const digits = (s) => (s ?? '').replace(/\D/g, '')

export function toCSV(rows, columns) {
  const esc = (v) => {
    const s = v == null ? '' : String(v)
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const head = columns.map((c) => esc(c.label)).join(';')
  const body = rows.map((r) => columns.map((c) => esc(c.get(r))).join(';')).join('\n')
  return '﻿' + head + '\n' + body
}
export function downloadFile(name, content, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36))

/** Ordem padrão de chips em TODAS as abas: pelo número do chip (TIM 2 antes de TIM 10); sem número vai para o fim */
export function byChipNumber(a, b) {
  const n = (c) => { const m = (c.nickname ?? '').match(/\d+/); return m ? Number(m[0]) : Infinity }
  const x = n(a), y = n(b)
  if (x !== y) return x - y
  return (a.nickname ?? '').localeCompare(b.nickname ?? '') || String(a.number ?? '').localeCompare(String(b.number ?? ''))
}
