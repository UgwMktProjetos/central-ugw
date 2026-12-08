// Importar entradas/saídas de uma planilha (Excel, Google Planilhas colado, CSV).
// Reconhece as colunas pelo título: Data, Tipo, Categoria, Descrição, Valor — ou colunas separadas de Entrada e Saída.
import { parseText } from './importSheet'
import { n2, parseMoney } from './finance'

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

/** arquivo → [{ name, rows }] com datas do Excel já como Date */
export async function readFinanceFile(file) {
  if (/\.(csv|tsv|txt)$/i.test(file.name)) return [{ name: file.name, rows: parseText(await file.text()) }]
  const XLSX = await import('xlsx')
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true })
  return wb.SheetNames.map((n) => ({ name: n, rows: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' }) }))
}

const pad = (n) => String(n).padStart(2, '0')
/** Date · número de série do Excel · "dd/mm/aaaa" · "dd/mm/aa" · "dd/mm" · "aaaa-mm-dd" → 'aaaa-mm-dd' */
export function parseDate(v, year = new Date().getFullYear()) {
  if (v instanceof Date && !isNaN(v)) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`
  if (typeof v === 'number' && v > 20000 && v < 80000) { const d = new Date(Math.round((v - 25569) * 86400000)); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` }
  const s = String(v ?? '').trim()
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?/)
  if (m) {
    let y = m[3] ? Number(m[3]) : year
    if (y < 100) y += 2000
    const d = Number(m[1]), mo = Number(m[2])
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return `${y}-${pad(mo)}-${pad(d)}`
  }
  return null
}

const COLS = {
  data: /^(data|dia|date|vencimento|pagamento|competencia)/,
  tipo: /^(tipo|natureza|e\/s|entrada\s*\/\s*saida|mov)/,
  categoria: /^(categoria|grupo|conta|centro|classifica)/,
  descricao: /^(descri|historico|obs|detalhe|nome|item|lancamento)/,
  valor: /^(valor|montante|quantia|total|r\$)/,
  entrada: /^(entrada|receita|credito|faturamento|recebido)/,
  saida: /^(saida|despesa|custo|debito|pago|gasto)/,
}

/** acha a linha de títulos e o número de cada coluna */
export function detectColumns(rows) {
  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const cells = rows[r].map(norm)
    const idx = {}
    for (const [k, re] of Object.entries(COLS)) {
      const i = cells.findIndex((c, j) => re.test(c) && !Object.values(idx).includes(j))
      if (i >= 0) idx[k] = i
    }
    if (idx.data != null && (idx.valor != null || idx.entrada != null || idx.saida != null)) return { header: r, idx }
  }
  return null
}

const isSaida = (s) => /sai|desp|cust|deb|pag|gasto|^-$|^s$/.test(norm(s))

/** linhas da planilha → lançamentos prontos; defTipo vale quando a planilha não diz se é entrada ou saída */
export function buildRows(rows, det, defTipo = 'entrada', existing = []) {
  const { header, idx } = det
  const seen = new Set(existing.map((l) => key(l)))
  const out = [], skipped = []
  for (let r = header + 1; r < rows.length; r++) {
    const row = rows[r]
    if (!row || row.every((c) => String(c ?? '').trim() === '')) continue
    const data = parseDate(row[idx.data])
    let tipo, valor
    if (idx.entrada != null || idx.saida != null) {
      const e = idx.entrada != null ? parseMoney(row[idx.entrada]) : NaN
      const s = idx.saida != null ? parseMoney(row[idx.saida]) : NaN
      if (Math.abs(e) > 0) { tipo = 'entrada'; valor = Math.abs(e) } else if (Math.abs(s) > 0) { tipo = 'saida'; valor = Math.abs(s) }
    }
    if (valor == null && idx.valor != null) {
      const v = parseMoney(row[idx.valor])
      if (Math.abs(v) > 0) {
        valor = Math.abs(v)
        tipo = idx.tipo != null && String(row[idx.tipo] ?? '').trim() ? (isSaida(row[idx.tipo]) ? 'saida' : 'entrada') : v < 0 ? 'saida' : defTipo
      }
    }
    const linha = r + 1
    if (!data) { skipped.push({ linha, motivo: 'data inválida' }); continue }
    if (!(valor > 0)) { skipped.push({ linha, motivo: 'sem valor' }); continue }
    const item = {
      data, tipo, valor: n2(valor),
      categoria: idx.categoria != null ? String(row[idx.categoria] ?? '').trim() : '',
      descricao: idx.descricao != null ? String(row[idx.descricao] ?? '').trim() : '',
    }
    const k = key(item)
    item.duplicado = seen.has(k)
    out.push(item)
  }
  return { items: out, skipped }
}
const key = (l) => [l.data, l.tipo, n2(l.valor), norm(l.descricao)].join('|')
