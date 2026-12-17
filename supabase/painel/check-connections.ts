// Versão em ARQUIVO ÚNICO da função check-connections, para colar no editor do painel do Supabase
// (Edge Functions → Deploy a new function → Via Editor). Mesma lógica de
// supabase/functions/check-connections + _shared/common.ts + _shared/platforms.ts.
//
// Sincroniza a aba Ativos com as conexões da Leona (Operação Vinícius e Operação UGW):
//   • conectado na Leona            → Ativos (se não existir no app, é criado)
//   • desconectado na Leona         → Ativos vira Desconectados; Estoque também, se a conexão ainda não era a dele
//     (chip que você mesmo tirou para o estoque com a conexão antiga caída fica no estoque)
//   • saiu da conta                 → Ativos vira Desconectados
//   • Em análise e Descartados só mudam quando o número reconecta (volta para Ativos)
// Números que não estão em nenhuma conta da Leona não são tocados.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
const digits = (s: unknown) => String(s ?? '').replace(/\D/g, '')

const LEONA_MCP_URL = 'https://apiaws.leonasolutions.io/mcp'
const LEONA_OPERATIONS = [
  { label: 'Operação Vinícius', secret: 'LEONA_TOKEN_VINICIUS' },
  { label: 'Operação UGW', secret: 'LEONA_TOKEN_UGW' },
]

async function checkCron(req: Request) {
  const got = req.headers.get('x-cron-secret')
  if (!got) return false
  const env = Deno.env.get('CRON_SECRET')
  if (env) return got === env
  const { data } = await admin.from('cron_config').select('secret').eq('id', 1).single()
  return !!data?.secret && data.secret === got
}

type Conn = { ref: string; number: string; name: string; offer: string; connected: boolean; usable: boolean }

function normalizeConn(c: any): Conn {
  const st = String(c.status ?? c.state ?? '').toLowerCase()
  const connected = typeof c.connected === 'boolean' ? c.connected
    : ['connected', 'open', 'online', 'conectado', 'ready', 'authenticated'].includes(st)
  return {
    ref: String(c.id ?? ''), number: digits(c.phone_number ?? c.number ?? c.phone ?? ''),
    name: String(c.name ?? ''), offer: String(c.default_flows?.welcome_flow?.name ?? ''),
    connected, usable: c.active !== false && c.scheduled_for_deletion !== true,
  }
}

async function fetchLeona(token: string): Promise<Conn[]> {
  let session: string | null = null
  let seq = 1
  async function call(method: string, params?: unknown, notification = false) {
    const msg: Record<string, unknown> = { jsonrpc: '2.0', method }
    if (params) msg.params = params
    if (!notification) msg.id = seq++
    const headers: Record<string, string> = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }
    if (session) headers['Mcp-Session-Id'] = session
    const res = await fetch(LEONA_MCP_URL, { method: 'POST', headers, body: JSON.stringify(msg) })
    session = res.headers.get('mcp-session-id') ?? session
    if (res.status === 401) throw new Error('token inválido ou expirado (401)')
    const text = await res.text()
    if (!res.ok) throw new Error('HTTP ' + res.status + ': ' + text.slice(0, 200))
    if (notification) return null
    let body: any = null
    if (/^\s*[{[]/.test(text)) body = JSON.parse(text)
    else for (const line of text.split('\n')) {
      if (!line.startsWith('data:')) continue
      try { const j = JSON.parse(line.slice(5).trim()); if (j.id === msg.id) body = j } catch { /* parcial */ }
    }
    if (!body) throw new Error('resposta vazia do servidor MCP')
    if (body.error) throw new Error('MCP ' + body.error.code + ': ' + body.error.message)
    return body.result
  }
  await call('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'central-contingencia', version: '1.0' } })
  await call('notifications/initialized', undefined, true)
  const all: Conn[] = []
  for (let page = 1; page <= 30; page++) {
    const r = await call('tools/call', { name: 'list_connections', arguments: { page, limit: 100, skip_total_count: true } })
    const txt = (r.content ?? []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('')
    if (r.isError) throw new Error('list_connections: ' + txt.slice(0, 200))
    const body = r.structuredContent ?? JSON.parse(txt)
    const list = body.connections ?? body.data ?? []
    all.push(...list.map(normalizeConn))
    if (!body.pagination?.has_more || !list.length) break
  }
  return all
}

/** DDD + 8 últimos dígitos: casa números com ou sem 55 e com ou sem o 9 */
function phoneKey(raw: string) {
  let d = digits(raw)
  if (d.length >= 12 && d.startsWith('55')) d = d.slice(2)
  return d.length >= 10 ? d.slice(0, 2) + d.slice(-8) : d
}
function fullPhone(raw: string) {
  let d = digits(raw)
  if (d.length >= 12 && d.startsWith('55')) d = d.slice(2)
  if (d.length === 10) d = d.slice(0, 2) + '9' + d.slice(2)
  return '55' + d
}

async function setStatus(id: string, status: string, extra: Record<string, unknown> = {}) {
  const { error } = await admin.from('chips').update({ status, ...extra }).eq('id', id)
  if (error) throw new Error(error.message)
}

// O mesmo número pode estar nas DUAS contas (ex.: caiu na UGW e foi reconectado na Vinícius).
// Por isso as contas são lidas primeiro e juntadas: vale a conexão CONECTADA; se nenhuma estiver, vale a primeira.
async function syncLeona(sources: { operation: string; conns: Conn[] }[]) {
  const best = new Map<string, Conn & { operation: string }>()
  for (const s of sources) for (const c of s.conns) {
    if (!c.usable || !c.number) continue
    if (c.connected) checkName(s.operation.replace('Operação ', 'Leona '), c.ref, c.name, c.number)
    const key = phoneKey(c.number)
    const cur = best.get(key)
    if (!cur || (c.connected && !cur.connected)) best.set(key, { ...c, operation: s.operation })
  }
  const { data: chips, error } = await admin.from('chips').select('id, number, connection_ref, status, operation, platform, nickname, carrier, offer, running_on')
  if (error) throw new Error(error.message)
  const byKey = new Map<string, any>()
  for (const chip of chips ?? []) byKey.set(phoneKey(chip.number), chip)

  let up = 0, down = 0, created = 0, filled = 0
  for (const [key, c] of best) {
    const chip = byKey.get(key)
    if (!chip) {
      // número desconectado que não está no app (ex.: foi excluído): não recria
      if (!c.connected) continue
      const { error: e } = await admin.from('chips').insert({
        number: fullPhone(c.number), nickname: c.name, platform: 'Leona', operation: c.operation, carrier: carrierOf(c.name), needs_info: true,
        connection_ref: c.ref, offer: c.offer, status: c.connected ? 'ativo' : 'desconectado', activated_at: c.connected ? new Date().toISOString().slice(0, 10) : null,
      })
      if (e) throw new Error(e.message)
      created++
      continue
    }
    const link = { operation: c.operation, platform: 'Leona', connection_ref: c.ref }
    // completa a ficha com o que a Leona sabe (só campos em branco; o que não sabe fica vazio)
    const fill: Record<string, unknown> = {}
    if (!chip.nickname && c.name) fill.nickname = c.name
    if (!chip.carrier && carrierOf(c.name)) fill.carrier = carrierOf(c.name)
    if (!chip.offer && c.offer) fill.offer = c.offer
    if (!chip.running_on) fill.running_on = c.operation === 'Operação UGW' ? 'Leona UGW' : 'Leona Vinícius'
    if (Object.keys(fill).length) { const { error: ef } = await admin.from('chips').update(fill).eq('id', chip.id); if (ef) throw new Error(ef.message); filled++ }
    if (c.connected && chip.status !== 'ativo') { await setStatus(chip.id, 'ativo', link); up++ }
    else if (!c.connected && (chip.status === 'ativo' || (chip.status === 'estoque' && chip.platform !== 'Chip Flow' && chip.connection_ref !== c.ref))) { await setStatus(chip.id, 'desconectado', link); down++ }
    else if (c.connected && (chip.operation !== c.operation || chip.connection_ref !== c.ref)) await admin.from('chips').update(link).eq('id', chip.id)
  }
  // saiu da conta: só para contas lidas com sucesso nesta rodada
  const ops = new Set(sources.map((s) => s.operation))
  for (const chip of chips ?? []) {
    // Ativo que não está em NENHUMA conta da Leona (com as duas contas lidas) → Desconectados
    if ((ops.has(chip.operation) || ops.size === LEONA_OPERATIONS.length) && chip.status === 'ativo' && chip.platform !== 'Chip Flow' && !best.has(phoneKey(chip.number))) { await setStatus(chip.id, 'desconectado'); down++ }
  }
  const all = [...best.values()]
  return { numeros: all.length, conectados: all.filter((c) => c.connected).length, voltaram: up, cairam: down, novos: created, fichas_completadas: filled }
}

// ---------------------------------------------------------------------------
// Aviso de números parados em análise
// Em análise há mais de X horas (Ajustes; padrão 30h) sem reconectar na Leona → mensagem no Telegram
// listando todos. Avisa quando um número novo passa do prazo e relembra a cada 24h enquanto houver algum.
// ---------------------------------------------------------------------------
const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
function fmtPhone(n: string) {
  const d = digits(n)
  return d.length === 13 ? '+' + d.slice(0, 2) + ' (' + d.slice(2, 4) + ') ' + d.slice(4, 9) + '-' + d.slice(9) : d
}

async function sendTelegram(chatId: string, html: string) {
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN')
  if (!token || !chatId) return false
  const res = await fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text: html, parse_mode: 'HTML', disable_web_page_preview: true }),
  })
  if (!res.ok) throw new Error('Telegram HTTP ' + res.status + ': ' + (await res.text()).slice(0, 150))
  return true
}

async function checkStuck(s: any) {
  const hours = Number(s?.analysis_alert_hours) || 30
  const limit = new Date(Date.now() - hours * 3600_000).toISOString()
  const { data: rows, error } = await admin.from('chips')
    .select('id, number, nickname, operation, status_changed_at, analysis_submitted_at, stuck_alerted_at')
    .eq('status', 'em_analise')
  if (error) throw new Error(error.message)
  const since = (c: any) => c.analysis_submitted_at || c.status_changed_at
  const stuck = (rows ?? []).filter((c) => since(c) && since(c) <= limit)
    .sort((a, b) => since(a).localeCompare(since(b)))
  if (!stuck.length) return { parados: 0 }

  const novos = stuck.filter((c) => !c.stuck_alerted_at)
  const lembrete = !s?.stuck_reminded_at || Date.now() - new Date(s.stuck_reminded_at).getTime() >= 24 * 3600_000
  if (!novos.length && !lembrete) return { parados: stuck.length, enviado: false }

  const linhas = stuck.map((c) => {
    const h = Math.floor((Date.now() - new Date(since(c)).getTime()) / 3600_000)
    const tempo = h >= 48 ? Math.floor(h / 24) + ' dias' : h + 'h'
    return '• <b>' + esc(c.nickname || 'Sem nome') + '</b> — ' + fmtPhone(c.number) + (c.operation ? ' — ' + esc(c.operation) : '') + ' — há ' + tempo
  })
  const html = '🟡 <b>' + stuck.length + ' número(s) parado(s) em análise há mais de ' + hours + 'h</b>\n' +
    'Ainda não reconectaram na Leona:\n\n' + linhas.join('\n') +
    '\n\n❓ Algum deles já voltou ou teve resposta? Se não, reenviem a análise ou descartem o número no app.'
  const sent = await sendTelegram(s?.telegram_chat_id, html)
  if (!sent) return { parados: stuck.length, enviado: false, motivo: 'Telegram não configurado' }

  const now = new Date().toISOString()
  if (novos.length) await admin.from('chips').update({ stuck_alerted_at: now }).in('id', novos.map((c) => c.id))
  await admin.from('settings').update({ stuck_reminded_at: now }).eq('id', 1)
  return { parados: stuck.length, novos: novos.length, enviado: true }
}

// ---------------------------------------------------------------------------
// Relatório diário (Telegram), todo dia na hora de Ajustes (padrão 07h, horário de Brasília),
// mesmo que nada tenha caído: quedas das últimas 24h, quem está desconectado agora e quem aguarda análise,
// sempre dizendo se é Chip Flow ou Leona (e de qual operação).
// ---------------------------------------------------------------------------
const TZ = 'America/Sao_Paulo'
const spHour = (d = new Date()) => Number(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' }).format(d))
const spDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d) // AAAA-MM-DD
const spShort = (iso: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
const origem = (c: any) => c.platform === 'Chip Flow' ? 'Chip Flow' : 'Leona — ' + (c.operation || 'operação não identificada')
const desde = (iso: string) => {
  const h = Math.floor((Date.now() - new Date(iso).getTime()) / 3600_000)
  return h >= 48 ? Math.floor(h / 24) + ' dias' : h + 'h'
}
function lista(items: string[], max = 30) {
  return items.slice(0, max).join('\n') + (items.length > max ? '\n… e mais ' + (items.length - max) : '')
}

async function buildDailyReport() {
  const since24 = new Date(Date.now() - 24 * 3600_000).toISOString()
  const [{ data: chips, error: e1 }, { data: evs, error: e2 }] = await Promise.all([
    admin.from('chips').select('id, number, nickname, status, platform, operation, status_changed_at, analysis_submitted_at'),
    admin.from('events').select('chip_id, number, platform, created_at').eq('type', 'disconnected').gte('created_at', since24).order('created_at'),
  ])
  if (e1) throw new Error(e1.message)
  if (e2) throw new Error(e2.message)
  const byId = new Map((chips ?? []).map((c: any) => [c.id, c]))
  const nome = (c: any) => '<b>' + esc(c?.nickname || 'Sem nome') + '</b> — ' + fmtPhone(c?.number ?? '')
  const of = (st: string) => (chips ?? []).filter((c: any) => c.status === st)

  const ativos = of('ativo')
  const contar = (arr: any[]) => {
    const n: Record<string, number> = {}
    for (const c of arr) { const k = c.platform === 'Chip Flow' ? 'Chip Flow' : (c.operation || 'Leona sem operação'); n[k] = (n[k] ?? 0) + 1 }
    return Object.entries(n).sort().map(([k, v]) => k + ': ' + v).join(' · ')
  }
  const quedas = (evs ?? []).map((e: any) => {
    const c = byId.get(e.chip_id) ?? { number: e.number, platform: e.platform }
    return '• ' + nome(c) + ' — ' + esc(origem(c)) + ' — caiu ' + spShort(e.created_at)
  })
  const desconectados = of('desconectado').sort((a: any, b: any) => a.status_changed_at.localeCompare(b.status_changed_at))
    .map((c: any) => '• ' + nome(c) + ' — ' + esc(origem(c)) + ' — há ' + desde(c.status_changed_at))
  const analise = of('em_analise').map((c: any) => ({ c, t: c.analysis_submitted_at || c.status_changed_at }))
    .sort((a: any, b: any) => a.t.localeCompare(b.t))
    .map(({ c, t }: any) => '• ' + nome(c) + ' — ' + esc(origem(c)) + ' — há ' + desde(t))

  const hoje = new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, weekday: 'long', day: '2-digit', month: '2-digit' }).format(new Date())
  return [
    '⚪ <b>Relatório diário — ' + hoje + '</b>',
    '',
    // ativos e em análise: só a quantidade, sem lista
    '🟣 <b>LEONA: ' + ativos.length + '</b>',
    '🔴 <b>Desconectados agora: ' + desconectados.length + '</b>',
    '🟡 <b>Aguardando análise: ' + analise.length + '</b>',
    '',
    '⚡ <b>Quedas nas últimas 24h (' + quedas.length + ')</b>',
    quedas.length ? lista(quedas) : 'Nenhum número caiu ✅',
    '',
    '🔴 <b>Desconectados agora</b>',
    desconectados.length ? lista(desconectados) : 'Nenhum ✅',
  ].join('\n')
}

async function dailyReport(s: any, forcar = false) {
  const hour = Number.isFinite(Number(s?.daily_summary_hour)) ? Number(s.daily_summary_hour) : 7
  const today = spDate()
  if (!forcar && (spHour() !== hour || s?.last_summary_on === today)) return null
  const html = await buildDailyReport()
  const sent = await sendTelegram(s?.telegram_chat_id, html.length > 4000 ? html.slice(0, 3990) + '…' : html)
  if (!sent) return { enviado: false, motivo: 'Telegram não configurado' }
  if (!forcar) await admin.from('settings').update({ last_summary_on: today }).eq('id', 1)
  return { enviado: true }
}

// ---------------------------------------------------------------------------
// Chip Flow (duas contas, Vinícius e UGW, chips compartilhados — sem operação). A PLATAFORMA MANDA.
// Casa pelo telefone (remote_jid); sem telefone, pelo nome "TIM 38 - 5442".
//   • conectado no Chip Flow → Aquecimento (Estoque + Chip Flow), mesmo que no app esteja Desconectado/Em análise/Descartado
//   • caiu no Chip Flow      → Desconectados (gera o aviso). Em análise é movido UMA vez: se alguém subir
//                              para análise de novo, fica como a pessoa deixou (chipflow_down_at)
//   • número novo conectado  → entra em Aquecimento
//   • saiu do Chip Flow      → deixa de ser Aquecimento (Estoque comum)
//   • conectado na Leona (Ativos) → a Leona manda, o Chip Flow não mexe
// ---------------------------------------------------------------------------
const CHIPFLOW_ACCOUNTS = [
  { label: 'Vinícius', secret: 'CHIPFLOW_TOKEN_VINICIUS' },
  { label: 'UGW', secret: 'CHIPFLOW_TOKEN_UGW' },
]
async function fetchChipFlow(token: string): Promise<any[]> {
  const r = await fetch('https://api.chipflow.com.br/v1/instances', { headers: { 'X-API-Key': token, Accept: 'application/json' } })
  if (!r.ok) throw new Error('HTTP ' + r.status)
  const b = await r.json()
  return Array.isArray(b) ? b : (b.items ?? b.data ?? [])
}
const chipNum = (s: unknown) => { const m = String(s ?? '').match(/\b(?:TIM|CHIP|CEL|VIVO|CLARO|OI)\s*0*(\d{1,3})\b/i); return m ? m[1] : null }
// operadora pelo nome do chip ("TIM 38 - 5442" → TIM)
const carrierOf = (s: unknown) => { const w = String(s ?? '').toUpperCase().split(/[^A-Z]+/).find((x) => ['TIM', 'VIVO', 'CLARO', 'OI'].includes(x)); return !w ? '' : w === 'TIM' ? 'TIM' : w[0] + w.slice(1).toLowerCase() }
const nameEnd = (s: unknown) => { const f = String(s ?? '').match(/\b\d{4}\b/g); return f ? f[f.length - 1] : null }

async function syncChipFlow(dry: boolean) {
  // Conectado = is_active, sem deactivated_at e sem transport_dead (o campo status vem sempre "IDLE").
  const cfUp = (i: any) => i.is_active !== false && !i.deactivated_at && !i.transport_dead
  // pronto = fase final (MATURE) no Chip Flow → vira Chip Forte no app
  const cfReady = (i: any) => i.onboarding_stage === 'MATURE'
  const cfPhone = (i: any) => { const d = digits(String(i.remote_jid ?? '').split('@')[0]); return d.length >= 10 ? d : null }
  const best = new Map<string, any>()
  const contas: Record<string, unknown> = {}
  let todasOk = true
  for (const a of CHIPFLOW_ACCOUNTS) {
    const t = Deno.env.get(a.secret)
    if (!t) { todasOk = false; continue }
    try {
      const l = await fetchChipFlow(t)
      contas[a.label] = l.length
      for (const i of l) {
        const p = cfPhone(i)
        if (!dry && cfUp(i)) checkName('Chip Flow ' + a.label, String(i.id), i.name, p)
        const key = p ? 'p' + phoneKey(p) : 'n' + String(i.name ?? '') + '#' + i.id
        const cur = best.get(key)
        if (!cur || (cfUp(i) && !cfUp(cur))) best.set(key, { ...i, _phone: p, _conta: a.label })
      }
    } catch (e) { todasOk = false; contas[a.label] = 'erro: ' + (e as Error).message }
  }
  if (!Object.values(contas).some((v) => typeof v === 'number')) return { contas }

  const { data: chips, error } = await admin.from('chips').select('id, number, nickname, status, stage, platform, operation, chipflow_account, chipflow_down_at, carrier, warmup_started_at, running_on')
  if (error) throw new Error(error.message)
  const byKey = new Map<string, any>()
  const byEnd = new Map<string, any[]>()
  for (const c of chips ?? []) {
    byKey.set(phoneKey(c.number), c)
    const f = digits(c.number).slice(-4)
    if (!byEnd.has(f)) byEnd.set(f, [])
    byEnd.get(f)!.push(c)
  }
  const findByName = (name: unknown) => {
    const fim = nameEnd(name), n = chipNum(name)
    let cands = fim ? (byEnd.get(fim) ?? []) : (chips ?? []).filter((c) => n && chipNum(c.nickname) === n)
    if (cands.length > 1 && n) cands = cands.filter((c) => chipNum(c.nickname) === n)
    return cands.length === 1 ? cands[0] : null
  }

  const agora = new Date().toISOString()
  const ops: { kind: string; id?: string; nome: string; patch: Record<string, unknown> }[] = []
  const semPar: string[] = []
  const caidosCF: string[] = []
  const usados = new Set<string>()
  for (const i of best.values()) {
    const up = cfUp(i)
    const conta = i._conta
    const c = (i._phone && byKey.get(phoneKey(i._phone))) || findByName(i.name)
    if (!c) {
      // número novo no Chip Flow: entra no app em Aquecimento (só se estiver conectado)
      if (i._phone && up) ops.push({ kind: 'novo', nome: String(i.name) + ' · ' + conta, patch: { number: fullPhone(i._phone), nickname: String(i.name ?? ''), platform: 'Chip Flow', chipflow_account: conta, operation: '', status: 'estoque', stage: cfReady(i) ? 'pronto' : 'aquecendo', carrier: carrierOf(i.name), warmup_started_at: i.created_at ? String(i.created_at).slice(0, 10) : null, needs_info: true } })
      else semPar.push(String(i.name) + (up ? '' : ' (caído)'))
      continue
    }
    if (usados.has(c.id)) continue
    usados.add(c.id)
    const nome = c.nickname || String(i.name)
    // completa a ficha com o que o Chip Flow sabe (só campos em branco)
    const extra: Record<string, unknown> = {}
    if (!c.carrier && carrierOf(i.name)) extra.carrier = carrierOf(i.name)
    if (!c.warmup_started_at && i.created_at) extra.warmup_started_at = String(i.created_at).slice(0, 10)
    if (!c.nickname && i.name) extra.nickname = String(i.name)
    if (!c.running_on && c.status !== 'ativo') extra.running_on = 'Chip Flow ' + conta
    if (Object.keys(extra).length) ops.push({ kind: 'ficha', id: c.id, nome, patch: extra })
    if (!up) caidosCF.push(nome + ' [' + c.status + ']')
    // Ativo de verdade = conectado na Leona (a Leona manda). Ativo marcado como Chip Flow não está na Leona:
    // foi posto em uso à mão — o Chip Flow decide (conectado → Aquecimento, caiu → Desconectados)
    if (c.status === 'ativo' && c.platform !== 'Chip Flow') continue

    if (up) {
      if (c.status === 'estoque') {
        // já está em Aquecimento (ou no Estoque): garante Chip Flow + conta + etapa
        const patch: Record<string, unknown> = {}
        if (c.platform !== 'Chip Flow') patch.platform = 'Chip Flow'
        if (c.operation) patch.operation = ''
        if (c.chipflow_account !== conta) patch.chipflow_account = conta
        if (c.chipflow_down_at) patch.chipflow_down_at = null
        const etapa = cfReady(i) ? 'pronto' : 'aquecendo'
        if (c.stage !== etapa) patch.stage = etapa
        if (Object.keys(patch).length) ops.push({ kind: 'marcar', id: c.id, nome, patch })
      } else {
        // Desconectado / Em análise / Descartado, mas CONECTADO no Chip Flow → a plataforma manda: Aquecimento
        ops.push({ kind: 'aquecimento', id: c.id, nome: nome + ' (estava ' + c.status + ')', patch: {
          status: 'estoque', platform: 'Chip Flow', operation: '', chipflow_account: conta, chipflow_down_at: null,
          stage: cfReady(i) ? 'pronto' : 'aquecendo',
        } })
      }
    } else if (i._phone) {
      // caiu no Chip Flow (sem telefone = ainda não pareado, não é queda)
      if (c.status === 'estoque' || c.status === 'ativo' || (c.status === 'em_analise' && !c.chipflow_down_at)) {
        // Em análise só é movido uma vez: se alguém subir para análise de novo, fica como a pessoa deixou
        ops.push({ kind: 'caiu', id: c.id, nome: nome + (c.status === 'em_analise' ? ' (estava em análise)' : ''), patch: {
          status: 'desconectado', platform: 'Chip Flow', operation: '', chipflow_account: conta, chipflow_down_at: agora,
        } })
      } else if (!c.chipflow_down_at || c.chipflow_account !== conta) {
        // já está em Desconectados/Em análise/Descartados: só registra a queda (não muda a situação)
        ops.push({ kind: 'anotar', id: c.id, nome, patch: { chipflow_down_at: c.chipflow_down_at ?? agora, chipflow_account: conta } })
      }
    }
  }
  // saiu do Chip Flow (excluído lá) e não está em nenhuma conta → Desconectados (se estivesse na Leona, já seria Ativo)
  if (todasOk) for (const c of chips ?? []) {
    if ((c.status === 'estoque' || c.status === 'ativo') && c.platform === 'Chip Flow' && !usados.has(c.id)) {
      ops.push({ kind: 'saiu', id: c.id, nome: c.nickname || fmtPhone(c.number), patch: { status: 'desconectado' } })
    }
  }

  if (!dry) for (const o of ops) {
    const { error: e } = o.kind === 'novo'
      ? await admin.from('chips').insert(o.patch)
      : await admin.from('chips').update(o.patch).eq('id', o.id!)
    if (e) throw new Error(e.message)
  }
  const count = (k: string) => ops.filter((o) => o.kind === k).length
  const all = [...best.values()]
  return {
    contas, chips: all.length, conectados: all.filter(cfUp).length, prontos: all.filter((i) => cfUp(i) && cfReady(i)).length,
    cairam: count('caiu'), para_aquecimento: count('aquecimento'), novos: count('novo'), sairam: count('saiu'), marcados: count('marcar'), anotados: count('anotar'), fichas_completadas: count('ficha'),
    ...(dry ? { mudancas: ops.filter((o) => !['marcar', 'anotar', 'ficha'].includes(o.kind)).map((o) => o.kind + ': ' + o.nome) } : {}),
    caidos_no_chipflow: caidosCF, sem_par: semPar,
  }
}

// ---------------------------------------------------------------------------
// Conferência "nome x número": chip cujo NOME (ex.: "TIM 19 - 4681") não bate com o WhatsApp
// conectado nele (QR lido com o celular errado). Avisa o grupo do Telegram uma vez por caso;
// se o caso sumir e voltar, avisa de novo.
// ---------------------------------------------------------------------------
const MISMATCHES: { key: string; texto: string }[] = []
function checkName(origem: string, ref: string, name: unknown, phone: string | null) {
  const p = digits(phone ?? '')
  if (p.length < 10) return
  const fim = nameEnd(name)
  if (!fim || fim === p.slice(-4)) return
  MISMATCHES.push({ key: origem + '#' + ref + '#' + p.slice(-4), texto: '• <b>' + esc(origem) + '</b>: "' + esc(name) + '" está conectado com o WhatsApp de final <b>' + p.slice(-4) + '</b>' })
}
async function alertMismatches(s: any) {
  const { data: old, error } = await admin.from('name_mismatch_alerts').select('key')
  if (error) throw new Error(error.message)
  const known = new Set((old ?? []).map((r: any) => r.key))
  const agora = new Set(MISMATCHES.map((m) => m.key))
  const resolvidos = [...known].filter((k) => !agora.has(k))
  if (resolvidos.length) await admin.from('name_mismatch_alerts').delete().in('key', resolvidos)
  const novos = MISMATCHES.filter((m) => !known.has(m.key))
  if (!novos.length) return { casos: MISMATCHES.length, avisados: 0 }
  const html = '🟤 <b>Nome do chip não bate com o número conectado</b>\n\n' + novos.map((m) => m.texto).join('\n') +
    '\n\nProvável QR lido com o celular errado — confira o aparelho e reconecte com o chip certo.'
  const sent = await sendTelegram(s?.telegram_chat_id, html)
  if (sent) await admin.from('name_mismatch_alerts').insert(novos.map((m) => ({ key: m.key })))
  return { casos: MISMATCHES.length, avisados: sent ? novos.length : 0 }
}

// ---------------------------------------------------------------------------
// Quedas no Chip Flow (pela sincronização ou pelo webhook) → aviso AMARELO no Telegram, uma vez por queda.
// (As quedas da Leona são avisadas em vermelho pelo Monitor do Google Apps Script.)
// ---------------------------------------------------------------------------
async function alertChipFlowDrops(s: any) {
  // A queda do Chip Flow só é registrada depois de 15 min de tolerância (script 59), e o histórico guarda
  // a hora em que caiu de verdade. Por isso a janela tem de ser bem maior que 15 min, senão a queda já
  // nasce "velha" e nunca é avisada (foi o que aconteceu de 11/12 a 17/12). Cada queda só é avisada uma vez (telegram_sent).
  const desde = new Date(Date.now() - 3 * 60 * 60_000).toISOString()
  const { data: evs, error } = await admin.from('events').select('id, chip_id, type, number, created_at')
    .in('type', ['disconnected', 'banned']).eq('platform', 'Chip Flow').gte('created_at', desde).order('id')
  if (error) throw new Error(error.message)
  if (!evs?.length) return { quedas: 0, avisados: 0 }
  const { data: old, error: e2 } = await admin.from('telegram_sent').select('key').in('key', evs.map((e: any) => 'cfq#' + e.id))
  if (e2) throw new Error(e2.message)
  const ja = new Set((old ?? []).map((r: any) => r.key))
  const novos = evs.filter((e: any) => !ja.has('cfq#' + e.id))
  if (!novos.length) return { quedas: evs.length, avisados: 0 }
  const { data: chips } = await admin.from('chips').select('id, nickname, chipflow_account, warmup_started_at, ban_note').in('id', novos.map((e: any) => e.chip_id))
  const byId = new Map((chips ?? []).map((c: any) => [c.id, c]))
  let avisados = 0
  for (const e of novos.slice(0, 10)) {
    const c: any = byId.get(e.chip_id) ?? {}
    const ban = e.type === 'banned' || /banido/i.test(c.ban_note ?? '')
    const dias = c.warmup_started_at ? Math.max(0, Math.floor((Date.parse(e.created_at) - Date.parse(c.warmup_started_at)) / 86_400_000)) : null
    const html = '🟢 <b>' + (ban ? 'Chip BANIDO' : 'Chip DESCONECTADO') + ' no Chip Flow</b>\n' +
      '📱 ' + fmtPhone(e.number) + (c.nickname ? ' — ' + esc(c.nickname) : '') + '\n' +
      '🔌 Chip Flow' + (c.chipflow_account ? ' ' + esc(c.chipflow_account) : '') + (dias != null ? ' — aqueceu ' + dias + ' dia(s)' : '') + '\n' +
      '🕒 ' + spShort(e.created_at)
    if (await sendTelegram(s?.telegram_chat_id, html)) { await admin.from('telegram_sent').insert({ key: 'cfq#' + e.id }); avisados++ }
  }
  return { quedas: evs.length, avisados }
}

// ---------------------------------------------------------------------------
// Novo Chip Forte → aviso VERDE no Telegram, uma vez por vez que o chip vira forte.
//   • Leona: 15 dias seguidos como Ativo (mesma conta do app)   • Chip Flow: pronto (fim do aquecimento)
// Na primeira vez só registra os fortes que já existem (não manda aviso atrasado de todos).
// ---------------------------------------------------------------------------
const STRONG_DAYS = 15
function leonaSince(c: any) {
  const moved = c.status_changed_at && c.created_at && Date.parse(c.status_changed_at) - Date.parse(c.created_at) > 60_000
  return moved ? c.status_changed_at : (c.activated_at || c.created_at || c.status_changed_at)
}
async function alertNewStrong(s: any) {
  const { data: chips, error } = await admin.from('chips')
    .select('id, number, nickname, status, platform, stage, operation, chipflow_account, warmup_started_at, activated_at, created_at, status_changed_at')
    .in('status', ['ativo', 'estoque'])
  if (error) throw new Error(error.message)
  const fortes: { key: string; linha: string }[] = []
  for (const c of chips ?? []) {
    const nome = '<b>' + esc(c.nickname || 'Sem nome') + '</b> — ' + fmtPhone(c.number)
    if (c.status === 'ativo' && c.platform !== 'Chip Flow') {
      const since = leonaSince(c)
      const dias = since ? Math.floor((Date.now() - Date.parse(since)) / 86_400_000) : 0
      if (dias >= STRONG_DAYS) fortes.push({ key: 'forte#' + c.id + '#' + since, linha: '• ' + nome + ' — ' + esc(c.operation || 'Leona') + ' — ' + dias + ' dias seguidos na Leona' })
    } else if (c.status === 'estoque' && c.platform === 'Chip Flow' && c.stage === 'pronto') {
      const dias = c.warmup_started_at ? Math.floor((Date.now() - Date.parse(c.warmup_started_at)) / 86_400_000) : null
      // um aviso só por chip do Chip Flow: cair e voltar não faz o chip virar forte de novo
      fortes.push({ key: 'forte#' + c.id + '#cf', linha: '• ' + nome + ' — Chip Flow' + (c.chipflow_account ? ' ' + esc(c.chipflow_account) : '') + ' — pronto' + (dias != null ? ' (aqueceu ' + dias + ' dias)' : '') })
    }
  }
  const { data: old, error: e2 } = await admin.from('telegram_sent').select('key').like('key', 'forte#%')
  if (e2) throw new Error(e2.message)
  const known = new Set((old ?? []).map((r: any) => r.key))
  // Chip Flow: já avisado antes (inclusive pela chave antiga, que tinha a data da última mudança) = não é novo
  const cfAvisado = new Set([...known].filter((k) => k.includes('#cf')).map((k) => k.split('#cf')[0] + '#cf'))
  const novos = fortes.filter((f) => !known.has(f.key) && !cfAvisado.has(f.key))
  if (!novos.length) return { fortes: fortes.length, avisados: 0 }
  if (!known.size) { // primeira vez: só registra
    await admin.from('telegram_sent').insert(novos.map((f) => ({ key: f.key })))
    return { fortes: fortes.length, avisados: 0, registrados: novos.length }
  }
  const html = '🔵 <b>' + (novos.length === 1 ? 'Novo Chip Forte' : novos.length + ' novos Chips Fortes') + '</b> 💎\n\n' + novos.map((f) => f.linha).join('\n')
  const sent = await sendTelegram(s?.telegram_chat_id, html)
  if (sent) await admin.from('telegram_sent').insert(novos.map((f) => ({ key: f.key })))
  return { fortes: fortes.length, avisados: sent ? novos.length : 0 }
}

// ---------------------------------------------------------------------------
// Timer por chip (Desconectados / Restrição) acabou → aviso no Telegram, uma vez por timer.
// ---------------------------------------------------------------------------
async function alertTimers(s: any) {
  const { data: chips, error } = await admin.from('chips')
    .select('id, number, nickname, status, platform, operation, chipflow_account, timer_until')
    .in('status', ['desconectado', 'restricao']).not('timer_until', 'is', null).lte('timer_until', new Date().toISOString())
  if (error) throw new Error(error.message)
  if (!chips?.length) return { acabaram: 0, avisados: 0 }
  const keys = chips.map((c: any) => 'timer#' + c.id + '#' + c.timer_until)
  const { data: old, error: e2 } = await admin.from('telegram_sent').select('key').in('key', keys)
  if (e2) throw new Error(e2.message)
  const ja = new Set((old ?? []).map((r: any) => r.key))
  const novos = chips.filter((c: any) => !ja.has('timer#' + c.id + '#' + c.timer_until))
  if (!novos.length) return { acabaram: chips.length, avisados: 0 }
  const linhas = novos.map((c: any) => '• <b>' + esc(c.nickname || 'Sem nome') + '</b> — ' + fmtPhone(c.number) + ' — ' +
    (c.status === 'restricao' ? 'Restrição' : 'Desconectado') + ' — ' +
    esc(c.platform === 'Chip Flow' ? 'Chip Flow' + (c.chipflow_account ? ' ' + c.chipflow_account : '') : (c.operation || c.platform || '')) +
    ' — timer era até ' + spShort(c.timer_until))
  const html = (novos.every((c: any) => c.status === 'restricao') ? '🟠' : '🔴') + ' ⏰ <b>' + (novos.length === 1 ? 'Timer acabou' : novos.length + ' timers acabaram') + '</b>\n\n' + linhas.join('\n') + '\n\n<i>Hora de tentar de novo.</i>'
  const sent = await sendTelegram(s?.telegram_chat_id, html)
  if (sent) await admin.from('telegram_sent').insert(novos.map((c: any) => ({ key: 'timer#' + c.id + '#' + c.timer_until })))
  return { acabaram: chips.length, avisados: sent ? novos.length : 0 }
}

Deno.serve(async (req) => {
  if (!(await checkCron(req))) return json({ error: 'unauthorized' }, 401)
  // relatório na hora, para teste: ...check-connections?report=1
  if (new URL(req.url).searchParams.get('report') === '1') {
    const { data: st } = await admin.from('settings').select('*').eq('id', 1).single()
    return json(await dailyReport(st, true))
  }
  // teste do aviso "timer acabou" no grupo do Telegram: ...check-connections?teste_timer=1
  if (new URL(req.url).searchParams.get('teste_timer') === '1') {
    const { data: st } = await admin.from('settings').select('*').eq('id', 1).single()
    const html = '🔴 ⏰ <b>Timer acabou</b>\n\n' +
      '• <b>TIM 00</b> — +55 (47) 90000-0000 — Desconectado — Operação Vinícius — timer era até ' + spShort(new Date().toISOString()) + '\n\n' +
      '<i>Hora de tentar de novo.</i>\n\n🧪 <i>Mensagem de TESTE — é assim que o aviso vai chegar.</i>'
    return json({ enviado: await sendTelegram(st?.telegram_chat_id, html) })
  }
  // teste do aviso "novo Chip Forte" no grupo do Telegram: ...check-connections?teste_forte=1
  if (new URL(req.url).searchParams.get('teste_forte') === '1') {
    const { data: st } = await admin.from('settings').select('*').eq('id', 1).single()
    const html = '🔵 <b>Novo Chip Forte</b> 💎\n\n' +
      '• <b>TIM 00</b> — +55 (47) 90000-0000 — Operação Vinícius — 15 dias seguidos na Leona\n\n' +
      '🧪 <i>Mensagem de TESTE — é assim que o aviso vai chegar.</i>'
    return json({ enviado: await sendTelegram(st?.telegram_chat_id, html) })
  }
  // teste do aviso "nome x número" no grupo do Telegram: ...check-connections?teste_nome=1
  if (new URL(req.url).searchParams.get('teste_nome') === '1') {
    const { data: st } = await admin.from('settings').select('*').eq('id', 1).single()
    const html = '🧪 <b>TESTE</b> — é assim que o aviso vai chegar:\n\n🟤 <b>Nome do chip não bate com o número conectado</b>\n\n' +
      '• <b>Chip Flow Vinícius</b>: "TIM 19 - 4681" está conectado com o WhatsApp de final <b>0978</b>\n\n' +
      'Provável QR lido com o celular errado — confira o aparelho e reconecte com o chip certo.'
    return json({ enviado: await sendTelegram(st?.telegram_chat_id, html) })
  }
  // conferência: chip do Chip Flow cujo NOME não bate com o WhatsApp conectado nele: ...check-connections?chipflow=4
  if (new URL(req.url).searchParams.get('chipflow') === '4') {
    const { data: chips } = await admin.from('chips').select('number, nickname, status')
    const byKey = new Map((chips ?? []).map((c: any) => [phoneKey(c.number), c]))
    const out: unknown[] = []
    for (const a of CHIPFLOW_ACCOUNTS) {
      const t = Deno.env.get(a.secret)
      if (!t) continue
      for (const i of await fetchChipFlow(t)) {
        const p = digits(String(i.remote_jid ?? '').split('@')[0])
        if (p.length < 10) continue
        const fim = nameEnd(i.name)
        if (!fim || fim === p.slice(-4)) continue
        const app = byKey.get(phoneKey(p)) as any
        out.push({ conta: a.label, nome_no_chipflow: i.name, whatsapp_conectado_final: p.slice(-4), no_app_esse_numero_e: app ? app.nickname + ' [' + app.status + ']' : 'não está no app', ativo_no_chipflow: i.is_active !== false && !i.deactivated_at })
      }
    }
    return json(out)
  }
  // procurar um número/nome nas contas do Chip Flow: ...check-connections?chipflow=3&q=0978
  if (new URL(req.url).searchParams.get('chipflow') === '3') {
    const q = (new URL(req.url).searchParams.get('q') ?? '').toLowerCase()
    const out: unknown[] = []
    for (const a of CHIPFLOW_ACCOUNTS) {
      const t = Deno.env.get(a.secret)
      if (!t || !q) continue
      for (const i of await fetchChipFlow(t)) {
        if (!String(i.name ?? '').toLowerCase().includes(q) && !String(i.remote_jid ?? '').includes(q)) continue
        out.push({ conta: a.label, id: i.id, name: i.name, jid: i.remote_jid ? String(i.remote_jid).split('@')[0].slice(-4) : null, is_active: i.is_active, deactivated_at: i.deactivated_at, transport_dead: i.transport_dead, created_at: i.created_at })
      }
    }
    return json(out)
  }
  // simulação do Chip Flow, sem gravar nada: ...check-connections?chipflow=2
  if (new URL(req.url).searchParams.get('chipflow') === '2') return json(await syncChipFlow(true))
  // leitura de teste do Chip Flow (só formato, números mascarados): ...check-connections?chipflow=1
  if (new URL(req.url).searchParams.get('chipflow') === '1') {
    const out: Record<string, unknown> = {}
    for (const [label, sec] of [['Operação Vinícius', 'CHIPFLOW_TOKEN_VINICIUS'], ['Operação UGW', 'CHIPFLOW_TOKEN_UGW']]) {
      const t = Deno.env.get(sec)
      if (!t) { out[label] = 'sem token (' + sec + ')'; continue }
      const r = await fetch('https://api.chipflow.com.br/v1/instances', { headers: { 'X-API-Key': t, Accept: 'application/json' } })
      const txt = await r.text()
      let body: any = null
      try { body = JSON.parse(txt) } catch { body = txt.slice(0, 200) }
      const list = Array.isArray(body) ? body : (body?.data ?? body?.instances ?? body?.items ?? body?.results ?? [])
      const mask = (v: any) => typeof v === 'string' && /\d{8,}/.test(v) ? v.replace(/\d(?=\d{4})/g, '*') : v
      const show = (x: any) => Object.fromEntries(Object.entries(x ?? {}).map(([k, v]) => [k, v && typeof v === 'object' ? mask(JSON.stringify(v).slice(0, 160)) : mask(v)]))
      out[label] = {
        http: r.status, topo: body && typeof body === 'object' && !Array.isArray(body) ? Object.keys(body) : typeof body,
        total: Array.isArray(list) ? list.length : null, exemplos: Array.isArray(list) ? list.slice(0, 3).map(show) : null,
        paginacao: body?.pagination ?? body?.meta ?? body?.next ?? null,
        status: Array.isArray(list) ? list.reduce((o: any, x: any) => { o[x.status] = (o[x.status] ?? 0) + 1; return o }, {}) : null,
        detalhe: Array.isArray(list) && list[0] ? await fetch('https://api.chipflow.com.br/v1/instances/' + list[0].id, { headers: { 'X-API-Key': t, Accept: 'application/json' } }).then(async (x) => x.status + ' ' + mask((await x.text()).slice(0, 900))) : null,
      }
    }
    return json(out)
  }
  const { data: s } = await admin.from('settings').select('*').eq('id', 1).single()
  const force = new URL(req.url).searchParams.get('force') === '1'
  const due = !s?.last_check_at || Date.now() - new Date(s.last_check_at).getTime() >= (s.check_interval_min - 0.25) * 60_000
  if (!due && !force) return json({ skipped: true })
  await admin.from('settings').update({ last_check_at: new Date().toISOString() }).eq('id', 1)

  const result: Record<string, unknown> = {}
  MISMATCHES.length = 0
  if (s?.leona_monitor) {
    const sources: { operation: string; conns: Conn[] }[] = []
    for (const op of LEONA_OPERATIONS) {
      const token = Deno.env.get(op.secret)
      if (!token) { result[op.label] = 'sem token (' + op.secret + ')'; continue }
      try { const conns = await fetchLeona(token); sources.push({ operation: op.label, conns }); result[op.label] = conns.length + ' conexões' } catch (e) { result[op.label] = 'erro: ' + (e as Error).message }
    }
    if (sources.length) { try { result['Leona'] = await syncLeona(sources) } catch (e) { result['Leona'] = 'erro: ' + (e as Error).message } }
  }
  if (s?.chipflow_monitor) { try { result['Chip Flow'] = await syncChipFlow(false) } catch (e) { result['Chip Flow'] = 'erro: ' + (e as Error).message } }
  try { result['Quedas Chip Flow'] = await alertChipFlowDrops(s) } catch (e) { result['Quedas Chip Flow'] = 'erro: ' + (e as Error).message }
  try { result['Timers'] = await alertTimers(s) } catch (e) { result['Timers'] = 'erro: ' + (e as Error).message }
  try { result['Novos fortes'] = await alertNewStrong(s) } catch (e) { result['Novos fortes'] = 'erro: ' + (e as Error).message }
  try { result['Nome x número'] = await alertMismatches(s) } catch (e) { result['Nome x número'] = 'erro: ' + (e as Error).message }
  try { result['Parados em análise'] = await checkStuck(s) } catch (e) { result['Parados em análise'] = 'erro: ' + (e as Error).message }
  try { const r = await dailyReport(s); if (r) result['Relatório diário'] = r } catch (e) { result['Relatório diário'] = 'erro: ' + (e as Error).message }
  console.log(JSON.stringify(result))
  return json(result)
})
