// Leitura e organização de planilhas de chips (Google Planilhas / Excel / CSV).
// Sem dependências do React, para poder ser testado isoladamente.

const strip = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim()
const onlyDigits = (s) => String(s ?? '').replace(/\D/g, '')

// ------------------------------------------------------------------ leitura

/** Texto colado (do Google Planilhas vem separado por TAB) ou CSV → matriz de células */
export function parseText(text) {
  const t = String(text ?? '').replace(/\r\n?/g, '\n')
  if (!t.trim()) return []
  const firstLines = t.split('\n').slice(0, 20).join('\n')
  const sep = firstLines.includes('\t') ? '\t' : (firstLines.split(';').length > firstLines.split(',').length ? ';' : ',')
  const rows = []
  let row = [], cell = '', q = false
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]
    if (q) {
      if (ch === '"' && t[i + 1] === '"') { cell += '"'; i++ }
      else if (ch === '"') q = false
      else cell += ch
    } else if (ch === '"' && cell === '') q = true
    else if (ch === sep) { row.push(cell); cell = '' }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = '' }
    else cell += ch
  }
  row.push(cell); rows.push(row)
  return rows.map((r) => r.map((c) => c.trim()))
}

/** Arquivo .xlsx/.xls/.ods/.csv → [{ name, rows }] (uma entrada por aba) */
export async function parseFile(file) {
  const name = file.name.toLowerCase()
  if (/\.(csv|tsv|txt)$/.test(name)) return [{ name: file.name, rows: parseText(await file.text()) }]
  const XLSX = await import('xlsx')
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' })
  return wb.SheetNames.map((n) => ({
    name: n,
    rows: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: false, defval: '' }).map((r) => r.map((c) => String(c ?? '').trim())),
  }))
}

// ------------------------------------------------------------------ telefone

/** Qualquer formato → "55" + DDD + 9 dígitos. Acrescenta o 9 que falta em celulares antigos. */
export function normalizePhone(raw, defaultDDD = '') {
  let d = onlyDigits(raw)
  if (!d) return null
  if (d.length >= 12 && d.startsWith('55')) d = d.slice(2)
  if (d.length === 8 || d.length === 9) { if (!defaultDDD) return null; d = defaultDDD + d }
  if (d.length === 10 && /[6-9]/.test(d[2])) d = d.slice(0, 2) + '9' + d.slice(2) // celular sem o 9
  if (d.length !== 11 || d[2] !== '9') return null
  return '55' + d
}

const looksLikePhone = (s) => {
  const d = onlyDigits(s)
  return d.length >= 8 && d.length <= 13 && onlyDigits(s).length / String(s).replace(/\s/g, '').length > 0.7
}

// ------------------------------------------------------------------ status

/**
 * Texto livre de status → { status, stage, running_on, platform, note, recharge }
 * status: ativo | desconectado | em_analise | estoque | perdido
 */
export function classifyStatus(raw) {
  const s = strip(raw).replace(/\*+/g, '').trim()
  const out = { status: 'estoque', stage: 'novo', running_on: '', platform: '', note: '', recharge: false }
  if (!s) return out // status em branco na planilha: sem observação
  if (looksLikePhone(raw)) { out.note = `Outro número citado: ${raw}`; return out }

  if (/SUMIU|DESCART|PERDID|MORT|EXTRAVI/.test(s)) return { ...out, status: 'perdido', stage: null, note: titleCase(raw) }
  if (/ANALISE|REVISAO|SEGURANCA/.test(s)) return { ...out, status: 'em_analise', stage: null }
  if (/CODIGO/.test(s)) return { ...out, status: 'em_analise', stage: null, note: 'Aguardando código' }
  if (/NAO CONECT|DESCONECT|CAIU|BANID|OFFLINE/.test(s)) return { ...out, status: 'desconectado', stage: null, note: /CAIU|BANID/.test(s) ? titleCase(raw) : '' }

  const leona = s.match(/Leona\s*(.*)$/)
  if (leona) return { ...out, status: 'ativo', stage: null, platform: 'Leona', running_on: ('Leona ' + titleCase(leona[1])).trim() }
  const flow = s.match(/CHIP\s*FLOW\s*(.*)$/)
  if (flow) return { ...out, status: 'ativo', stage: null, platform: 'Chip Flow', running_on: ('Chip Flow ' + titleCase(flow[1])).trim() }
  if (/AFILIAD/.test(s)) return { ...out, status: 'ativo', stage: null, running_on: 'Robô afiliado' }
  if (/^API\b/.test(s)) return { ...out, status: 'ativo', stage: null, running_on: 'API' }
  if (/^USADO\s*(.*)$/.test(s)) return { ...out, status: 'ativo', stage: null, running_on: titleCase(s.replace(/^USADO\s*/, '')) || '' }
  if (/^CONECTADO|^ATIVO|EM USO|RODANDO|SENDO UTILIZADO/.test(s)) {
    const extra = String(raw).match(/\((.*)\)?/)
    return { ...out, status: 'ativo', stage: null, note: extra ? extra[1].replace(/\)$/, '') : '' }
  }

  if (/AQUEC/.test(s)) return { ...out, stage: 'aquecendo' }
  if (/PRONTO/.test(s)) return { ...out, stage: 'pronto' }
  if (/CADASTR/.test(s)) return { ...out, stage: 'cadastrado' }
  if (/NOVO/.test(s)) return { ...out, stage: 'novo' }
  if (/RECARG|RECARR/.test(s)) return { ...out, stage: 'novo', recharge: true, note: 'Precisa recarregar' }
  if (/SEM WHATS/.test(s)) return { ...out, note: 'Sem WhatsApp' }
  if (/SEM CEL/.test(s)) return { ...out, note: 'Sem celular' }
  return { ...out, note: titleCase(raw) }
}

function titleCase(s) {
  const t = String(s ?? '').trim().toLowerCase()
  return t.replace(/(^|\s)(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).replace(/\bUgw\b/g, 'UGW').replace(/\bApi\b/g, 'API')
}

// ------------------------------------------------------------------ colunas

export const FIELDS = [
  { key: 'number', label: 'Telefone' },
  { key: 'number2', label: 'Outro telefone' },
  { key: 'nickname', label: 'Chip / apelido' },
  { key: 'status', label: 'Status' },
  { key: 'device', label: 'Aparelho' },
  { key: 'wa_account', label: 'Conta WB' },
  { key: 'running_on', label: 'Onde roda' },
  { key: 'carrier', label: 'Operadora' },
  { key: 'offer', label: 'Oferta / funil' },
  { key: 'cost', label: 'Custo' },
]

const HEADER_RULES = [
  ['device', /MODELO|APARELHO|DISPOSITIVO|CELULAR\s*\(?MOD/],
  ['wa_account', /CONTA|\bWB\b|BUSINESS/],
  ['running_on', /ONDE RODA|OPERACAO|PLATAFORMA|\bUSO\b/],
  ['status', /STATUS|SITUA|ESTADO|DEU BO/],
  ['carrier', /OPERADORA/],
  ['offer', /OFERTA|FUNIL|FLUXO/],
  ['cost', /CUSTO|VALOR|PRECO/],
  ['number', /TELEFONE|NUMERO|\bFONE\b|WHATS|\bTEL\b|CELULAR/],
  ['nickname', /CHIP|APELIDO|\bNOME\b|IDENTIF|TIM XX/],
]

/** Descobre a linha de cabeçalho e o que cada coluna significa */
export function detectColumns(rows) {
  const width = Math.max(0, ...rows.map((r) => r.length))
  const map = {}
  let headerRow = -1
  for (let i = 0; i < Math.min(rows.length, 15) && headerRow < 0; i++) {
    const found = {}
    rows[i].forEach((cell, c) => {
      const s = strip(cell)
      if (!s || s.length > 30) return
      for (const [key, re] of HEADER_RULES) if (!found[key] && re.test(s)) { found[key] = c; break }
    })
    if (Object.keys(found).length >= 2 && ('number' in found || 'nickname' in found)) { headerRow = i; Object.assign(map, found) }
  }

  // sem cabeçalho (ou faltando coluna de telefone): deduz pelo conteúdo
  const body = rows.slice(headerRow + 1)
  const score = (c, test) => body.reduce((n, r) => n + (r[c] && test(r[c]) ? 1 : 0), 0)
  const used = new Set(Object.values(map))
  if (map.number == null) {
    const phones = [...Array(width).keys()].filter((c) => !used.has(c)).map((c) => [c, score(c, looksLikePhone)]).filter(([, n]) => n >= 3).sort((a, b) => a[0] - b[0])
    if (phones[0]) { map.number = phones[0][0]; used.add(phones[0][0]) }
    if (phones[1] && map.number2 == null) { map.number2 = phones[1][0]; used.add(phones[1][0]) }
  }
  if (map.nickname == null) {
    const c = [...Array(width).keys()].filter((c) => !used.has(c)).map((c) => [c, score(c, (v) => /^(TIM|VIVO|CLARO|OI)\s*\d+/i.test(v.trim()))]).sort((a, b) => b[1] - a[1])[0]
    if (c && c[1] >= 3) { map.nickname = c[0]; used.add(c[0]) }
  }
  if (map.status == null) {
    const c = [...Array(width).keys()].filter((c) => !used.has(c)).map((c) => [c, score(c, (v) => /CONECT|AQUEC|ANALISE|Leona|ATIVO|PRONTO|SUMIU|CODIGO|SEM WHATS/i.test(strip(v)))]).sort((a, b) => b[1] - a[1])[0]
    if (c && c[1] >= 3) { map.status = c[0]; used.add(c[0]) }
  }
  // demais colunas com conteúdo viram observação (menos a legenda "-> NOVO" etc.)
  map.notes = [...Array(width).keys()].filter((c) => !Object.values(map).includes(c) && score(c, (v) => !v.startsWith('->')) > 0)
  return { headerRow, map, headers: headerRow >= 0 ? rows[headerRow] : [] }
}

// ------------------------------------------------------------------ organização

/**
 * Gera a prévia da importação.
 * existing: chips já cadastrados no app (para não duplicar).
 * Retorna { items, summary } — cada item: { action: 'novo'|'atualizar'|'ignorar', reason, chip, line, raw }
 */
export function buildImport(rows, { map, headerRow }, existing = [], opts = {}) {
  const body = rows.slice(headerRow + 1).map((r, i) => ({ r, line: headerRow + 2 + i }))
  const get = (r, k) => (map[k] != null ? String(r[map[k]] ?? '').trim() : '')

  // DDD mais comum, para números escritos sem DDD
  const ddds = {}
  body.forEach(({ r }) => { const d = onlyDigits(get(r, 'number')).replace(/^55/, ''); if (d.length >= 10) ddds[d.slice(0, 2)] = (ddds[d.slice(0, 2)] ?? 0) + 1 })
  const defaultDDD = Object.entries(ddds).sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''

  const byNumber = new Map(existing.map((c) => [onlyDigits(c.number), c]))
  const seen = new Map()
  const items = []

  for (const { r, line } of body) {
    if (r.every((c) => !String(c).trim())) continue
    const rawNumber = get(r, 'number')
    const rawNick = get(r, 'nickname')
    const rawStatus = get(r, 'status')
    let number = normalizePhone(rawNumber, defaultDDD)
    const number2 = normalizePhone(get(r, 'number2'), defaultDDD)
    const notes = []
    if (!number && number2) { number = number2 } else if (number2 && number2 !== number) notes.push(`Outro número: ${fmt(number2)}`)

    // "TIM 04 (CEL)" → apelido "TIM 04", operadora TIM, observação "(CEL)"
    const nickMatch = rawNick.match(/^\s*([^()]+?)\s*(?:\((.*)\))?\s*$/)
    const nickname = nickMatch ? nickMatch[1].replace(/\s+/g, ' ').trim().toUpperCase() : rawNick
    const tag = nickMatch?.[2]?.trim()
    const carrierFromNick = (nickname.match(/^(TIM|VIVO|CLARO|OI)\b/i)?.[1] ?? '').toUpperCase()
    const carrier = get(r, 'carrier') || (carrierFromNick === 'TIM' ? 'TIM' : carrierFromNick ? carrierFromNick[0] + carrierFromNick.slice(1).toLowerCase() : '')

    const cls = classifyStatus(rawStatus)
    if (cls.note) notes.push(cls.note)
    if (tag && !/^cel$/i.test(tag)) notes.push(tag) // "cel" (celular físico) não vira observação
    const sideNotes = []
    for (const c of map.notes ?? []) { const v = String(r[c] ?? '').trim(); if (v && !v.startsWith('->')) sideNotes.push(v) }
    notes.push(...sideNotes)
    // anotações nas colunas laterais que mudam a situação
    const side = strip(sideNotes.join(' '))
    if (/SUMIU|DESCART/.test(side) && cls.status !== 'perdido') Object.assign(cls, { status: 'perdido', stage: null })
    else if (/ANALISE|CODIGO/.test(side) && cls.status === 'desconectado') Object.assign(cls, { status: 'em_analise', stage: null })
    if (/RECARG|RECARR/.test(side)) cls.recharge = true

    const device = get(r, 'device') || (tag && /^cel$/i.test(tag) ? 'Celular' : '')
    const runningCol = get(r, 'running_on')
    const chip = {
      number,
      nickname,
      carrier,
      platform: cls.platform || (/CHIP ?FLOW/i.test(runningCol) ? 'Chip Flow' : 'Leona'),
      status: cls.status,
      stage: cls.stage,
      running_on: cls.running_on || runningCol,
      wa_account: get(r, 'wa_account').toUpperCase(),
      device: device.replace(/^iphone/i, 'iPhone').replace(/^redmi/i, 'Redmi'),
      offer: get(r, 'offer'),
      cost: Number(String(get(r, 'cost')).replace(/[^\d,.-]/g, '').replace(',', '.')) || 0,
      notes: [...new Set(notes)].join(' · '),
      recharge: cls.recharge,
    }
    const raw = { number: rawNumber, nickname: rawNick, status: rawStatus }

    if (!number) {
      items.push({ action: 'ignorar', reason: rawNumber ? 'Telefone inválido' : 'Sem telefone', chip, line, raw })
      continue
    }
    if (seen.has(number)) {
      const first = seen.get(number)
      const also = nickname && nickname !== first.chip.nickname
        ? `Também aparece na planilha como ${nickname}`
        : `Aparece repetido na planilha (linha ${line})`
      first.chip.notes = [first.chip.notes, also].filter(Boolean).join(' · ')
      items.push({ action: 'ignorar', reason: `Repetido (igual ao ${first.chip.nickname || 'linha ' + first.line})`, chip, line, raw })
      continue
    }
    const ex = byNumber.get(number)
    const item = { action: ex ? 'atualizar' : 'novo', reason: ex ? `Já existe no app (${ex.nickname || fmt(ex.number)})` : '', chip, line, raw, existing: ex }
    seen.set(number, item)
    items.push(item)
  }

  const summary = {
    novo: items.filter((i) => i.action === 'novo').length,
    atualizar: items.filter((i) => i.action === 'atualizar').length,
    ignorar: items.filter((i) => i.action === 'ignorar').length,
    byStatus: items.filter((i) => i.action !== 'ignorar').reduce((o, i) => ({ ...o, [i.chip.status]: (o[i.chip.status] ?? 0) + 1 }), {}),
  }
  return { items, summary, defaultDDD }
}

/** Campos a gravar para um chip já existente: só preenche o que está vazio (e o status, se pedido) */
export function mergePatch(existing, chip, { overwriteStatus = false } = {}) {
  const patch = {}
  for (const k of ['nickname', 'carrier', 'running_on', 'wa_account', 'device', 'offer']) {
    if (chip[k] && !existing[k]) patch[k] = chip[k]
  }
  if (chip.cost && !Number(existing.cost)) patch.cost = chip.cost
  if (chip.notes && !(existing.notes ?? '').includes(chip.notes)) patch.notes = [existing.notes, chip.notes].filter(Boolean).join(' · ')
  if (overwriteStatus && chip.status !== existing.status) { patch.status = chip.status; patch.stage = chip.stage }
  return patch
}

function fmt(n) {
  const d = onlyDigits(n)
  return d.length === 13 ? `(${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}` : n
}
