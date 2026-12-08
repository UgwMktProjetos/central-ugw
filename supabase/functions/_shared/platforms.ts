// Adaptadores das plataformas
//
// Leona: cada conta é uma "operação" e é lida pelo Servidor MCP da Leona
// (Configurações → Ferramentas MCP → token). Secrets no Supabase:
//   LEONA_TOKEN_VINICIUS   conta "Operação Vinícius"
//   LEONA_TOKEN_UGW        conta "Operação UGW"
//
// Chip Flow (quando liberarem a API):
//   CHIPFLOW_API_URL   ex.: https://api.chipflow.../connections
//   CHIPFLOW_API_TOKEN
import { digits } from './common.ts'

export type ConnState = { ref: string; number: string; name: string; offer: string; connected: boolean; usable: boolean; raw: unknown }

export const LEONA_MCP_URL = 'https://apiaws.leonasolutions.io/mcp'
export const LEONA_OPERATIONS = [
  { label: 'Operação Vinícius', secret: 'LEONA_TOKEN_VINICIUS' },
  { label: 'Operação UGW', secret: 'LEONA_TOKEN_UGW' },
]

const CONNECTED = ['connected', 'open', 'online', 'active', 'ativo', 'conectado', 'ready', 'authenticated']

export function normalizeConn(c: any): ConnState {
  const number = digits(c.number ?? c.phone ?? c.phone_number ?? c.wid ?? c.jid ?? c.msisdn ?? '')
  const ref = String(c.id ?? c.connection_id ?? c.instance ?? c.instance_id ?? c.session ?? '')
  const st = String(c.status ?? c.state ?? c.connection_status ?? c.event ?? '').toLowerCase()
  const connected = typeof c.connected === 'boolean' ? c.connected
    : typeof c.is_connected === 'boolean' ? c.is_connected
    : CONNECTED.some((k) => st.includes(k)) && !st.includes('dis')
  return {
    ref, number, connected, raw: c,
    name: String(c.name ?? c.instanceName ?? ''),
    offer: String(c.default_flows?.welcome_flow?.name ?? ''),
    // conexão desativada ou marcada para exclusão na Leona não conta
    usable: c.active !== false && c.scheduled_for_deletion !== true,
  }
}

/** Lista as conexões de uma conta da Leona pelo Servidor MCP (JSON-RPC sobre HTTP). */
export async function fetchLeonaConnections(token: string): Promise<ConnState[]> {
  let session: string | null = null
  let seq = 1
  async function call(method: string, params?: unknown, notification = false) {
    const msg: Record<string, unknown> = { jsonrpc: '2.0', method }
    if (params) msg.params = params
    if (!notification) msg.id = seq++
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
    }
    if (session) headers['Mcp-Session-Id'] = session
    const res = await fetch(LEONA_MCP_URL, { method: 'POST', headers, body: JSON.stringify(msg) })
    session = res.headers.get('mcp-session-id') ?? session
    if (res.status === 401) throw new Error('token inválido ou expirado (401)')
    const text = await res.text()
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`)
    if (notification) return null
    let body: any = null
    if (/^\s*[{[]/.test(text)) body = JSON.parse(text)
    else for (const line of text.split('\n')) { // SSE: linhas "data: {...}"
      if (!line.startsWith('data:')) continue
      try { const j = JSON.parse(line.slice(5).trim()); if (j.id === msg.id) body = j } catch { /* linha parcial */ }
    }
    if (!body) throw new Error('resposta vazia do servidor MCP')
    if (body.error) throw new Error(`MCP ${body.error.code}: ${body.error.message}`)
    return body.result
  }

  await call('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'central-contingencia', version: '1.0' } })
  await call('notifications/initialized', undefined, true)
  const all: ConnState[] = []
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

/** Chip Flow: API REST genérica (ajuste quando a documentação sair) */
export async function fetchChipFlowConnections(): Promise<ConnState[] | null> {
  const url = Deno.env.get('CHIPFLOW_API_URL')
  const token = Deno.env.get('CHIPFLOW_API_TOKEN')
  if (!url) return null
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token ?? ''}`, 'x-api-key': token ?? '', Accept: 'application/json' },
  })
  if (!res.ok) throw new Error(`Chip Flow: HTTP ${res.status}`)
  const body = await res.json()
  const list = Array.isArray(body) ? body : body.data ?? body.connections ?? body.items ?? body.results ?? []
  return (list as any[]).map(normalizeConn)
}

/** Chave para comparar números com ou sem o 9 e com ou sem 55: DDD + 8 últimos dígitos */
export function phoneKey(raw: string) {
  let d = digits(raw)
  if (d.length >= 12 && d.startsWith('55')) d = d.slice(2)
  return d.length >= 10 ? d.slice(0, 2) + d.slice(-8) : d
}

/** Número no formato do app: 55 + DDD + 9 dígitos */
export function fullPhone(raw: string) {
  let d = digits(raw)
  if (d.length >= 12 && d.startsWith('55')) d = d.slice(2)
  if (d.length === 10) d = d.slice(0, 2) + '9' + d.slice(2)
  return '55' + d
}

/** Encontra o estado de conexão de um chip pela conexão vinculada ou pelo número */
export function matchChip(chip: { connection_ref: string; number: string }, conns: ConnState[]) {
  const k = phoneKey(chip.number)
  return conns.find((c) => chip.connection_ref && c.ref === chip.connection_ref)
    ?? conns.find((c) => c.number && phoneKey(c.number) === k)
}
