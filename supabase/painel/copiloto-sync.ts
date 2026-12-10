// Função "copiloto-sync" (colar no editor do painel do Supabase). Deixe 'Verify JWT' DESLIGADO.
//
// Alimenta a área Anúncios da Central (o Copiloto de Anúncios). Só LÊ: não muda nada na Meta nem na Leona.
//   1) Meta (Graph API): contas, campanhas, conjuntos, gasto por anúncio e por dia, e o histórico de mudanças de orçamento.
//   2) Leona: vendas por anúncio (source_id = ID do anúncio na Meta), em reais.
//   3) Leona2 (México): vendas em peso viram "ticket real × câmbio" (a Leona grava 100 MXN fixo); vendas em real
//      (a CONTA DÓLAR 6, doce de leite) entram com o valor real, somadas às da Leona principal.
//
// Quem chama:
//   - NÃO há agendamento: a leitura só roda quando alguém clica em "Atualizar Agora" (pedido do dono, 10/12/2026);
//   - pelo SQL, com o header x-cron-secret (public.call_function), para testar ou recarregar ?dias=30;
//   - o botão "Atualizar Agora" da Central, com o login de quem tem acesso ao financeiro.
//
// Segredos (Edge Functions → Secrets): usa os MESMOS que o meta-gasto, o leona-vendas e o robô de quedas já usam.
//   META_TOKEN            token da Meta (só precisa de ads_read para esta função)
//   LEONA_TOKEN_VINICIUS  Leona 1: operação Vini
//   LEONA_TOKEN_UGW       Leona 2: operação UGW. Opcional. (cop_vendas.mx = true marca as vendas dela)
//   Se as contas forem outras, crie META_ACCESS_TOKEN, LEONA_TOKEN_VENDAS ou LEONA_TOKEN_MX: eles têm prioridade.
//   META_API_VERSION      opcional (padrão v23.0)
//
// Teste manual pelo SQL: select public.call_function('copiloto-sync?dias=30');
import { createClient } from 'npm:@supabase/supabase-js@2.45.4'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-cron-secret', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
const GRAPH = 'https://graph.facebook.com/' + (Deno.env.get('META_API_VERSION') || 'v23.0')
const LEONA_MCP_URL = 'https://apiaws.leonasolutions.io/mcp'
const TZ = 'America/Sao_Paulo'

// mesmos padrões do Copiloto (cop_config pode trocar)
const PADRAO = { countedSources: ['approved_sale', 'ai_receipt', 'manual'], mxTicket: 125, mxFxBrl: 0.295, fxUsdBrl: 5.14 }

// ------------------------------------------------------------------ datas
const hojeSP = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ })
function addDays(iso: string, n: number) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d) + n * 86400000).toISOString().slice(0, 10)
}
function faixa(de: string, ate: string) { const out: string[] = []; for (let d = de; d <= ate; d = addDays(d, 1)) out.push(d); return out }
const r2 = (x: number) => Math.round(x * 100) / 100

// ------------------------------------------------------------------ quem pode chamar
async function autorizado(req: Request) {
  const cron = req.headers.get('x-cron-secret')
  if (cron) {
    const env = Deno.env.get('CRON_SECRET')
    if (env) return cron === env
    const { data } = await admin.from('cron_config').select('secret').eq('id', 1).single()
    return !!data?.secret && data.secret === cron
  }
  const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  if (!jwt) return false
  const { data: u } = await admin.auth.getUser(jwt)
  if (!u?.user) return false
  const { data: m } = await admin.from('team_members').select('role, financeiro').eq('user_id', u.user.id).maybeSingle()
  return !!m && (m.role === 'dono' || !!m.financeiro)
}

// ------------------------------------------------------------------ Meta (Graph API)
async function graph(path: string, params: Record<string, unknown>, token: string) {
  const u = new URL(path.startsWith('http') ? path : GRAPH + path)
  if (!path.startsWith('http')) {
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, typeof v === 'string' ? v : JSON.stringify(v))
    u.searchParams.set('access_token', token)
  }
  for (let tentativa = 0; ; tentativa++) {
    const res = await fetch(u)
    const body = await res.json().catch(() => ({}))
    if (res.ok) return body
    const e = body?.error || {}
    // limite de chamadas da Meta: espera e tenta de novo uma vez
    if (tentativa === 0 && (res.status === 429 || [4, 17, 32, 613, 80004].includes(e.code))) { await new Promise((r) => setTimeout(r, 4000)); continue }
    throw new Error('Meta ' + res.status + (e.code ? ' (' + e.code + ')' : '') + ': ' + (e.message || 'erro'))
  }
}
/** todas as páginas de uma lista do Graph */
async function graphAll(path: string, params: Record<string, unknown>, token: string, max = 50) {
  const out: any[] = []
  let body = await graph(path, params, token)
  for (let i = 0; i < max; i++) {
    out.push(...(body.data || []))
    const next = body.paging?.next
    if (!next || !(body.data || []).length) break
    body = await graph(next, {}, token)
  }
  return out
}
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0 }
/** orçamento do Graph vem em centavos da moeda da conta */
const orc = (v: unknown) => { const n = num(v); return n > 0 ? r2(n / 100) : null }
async function lerContas(token: string) {
  const lista = await graphAll('/me/adaccounts', { fields: 'account_id,name,currency,account_status', limit: 200 }, token)
  const { data: atuais } = await admin.from('cop_contas').select('id, usar')
  const jaTem = new Map((atuais || []).map((c: any) => [c.id, c.usar]))
  const rows = lista.map((a: any) => {
    const id = String(a.account_id), business = ''   // o campo business pede a permissão business_management, que o token não tem
    return {
      id, nome: a.name || id, moeda: a.currency || 'USD', status: String(a.account_status ?? ''), business,
      // conta nova: liga sozinha se estiver ativa (1), como no Gasto da Meta; conta conhecida: mantém a escolha da tela (Anúncios → Regras)
      usar: jaTem.has(id) ? jaTem.get(id) : Number(a.account_status) === 1,
      atualizado_em: new Date().toISOString(),
    }
  })
  if (rows.length) { const { error } = await admin.from('cop_contas').upsert(rows); if (error) throw new Error('cop_contas: ' + error.message) }
  return rows.filter((r: any) => r.usar)
}

async function lerConta(conta: any, de: string, ate: string, token: string) {
  const act = '/act_' + conta.id
  const time_range = { since: de, until: ate }
  // gasto por anúncio e por dia (o insights só devolve o que teve entrega)
  const ins = await graphAll(act + '/insights', { level: 'ad', time_increment: 1, time_range, fields: 'ad_id,ad_name,adset_id,campaign_id,spend', limit: 500 }, token, 200)
  // total da conta por dia: conferência de leitura incompleta (aconteceu na DÓLAR 2 em 08/12/2026)
  const tot = await graphAll(act + '/insights', { level: 'account', time_increment: 1, time_range, fields: 'spend', limit: 100 }, token).catch(() => null)
  const campanhas = await graphAll(act + '/campaigns', { fields: 'id,name,effective_status,daily_budget,lifetime_budget', limit: 500 }, token)
  const conjIds = [...new Set(ins.map((x: any) => String(x.adset_id || '')).filter(Boolean))]
  const conjuntos: any[] = []
  for (let i = 0; i < conjIds.length; i += 50) {
    // (o parâmetro ?ids= foi desativado pela Meta a partir da v26; o filtro por id na conta faz o mesmo)
    const r = await graphAll(act + '/adsets', { fields: 'id,name,campaign_id,daily_budget,lifetime_budget', limit: 100,
      filtering: [{ field: 'id', operator: 'IN', value: conjIds.slice(i, i + 50) }] }, token)
    conjuntos.push(...r)
  }
  // histórico de orçamento das últimas 48 h (qualquer origem)
  const desde = Math.floor((Date.now() - 48 * 3600000) / 1000)
  const atividades = await graphAll(act + '/activities', { fields: 'event_time,event_type,object_id,object_name,extra_data,application_name', since: desde, limit: 200 }, token, 5).catch(() => [])
  return { ins, tot, campanhas, conjuntos, atividades }
}

/** "update_campaign_budget" / "update_ad_set_budget" → registro de mudança de orçamento */
function lerAtividade(e: any, conta: any) {
  const tipo = String(e.event_type || '')
  if (!/budget/i.test(tipo)) return null
  const nivel = /ad_?set/i.test(tipo) ? 'adset' : /campaign/i.test(tipo) ? 'campaign' : null
  if (!nivel || !e.object_id) return null
  let x = e.extra_data
  if (typeof x === 'string') { try { x = JSON.parse(x) } catch { x = null } }
  const val = (v: any, k: string) => (v == null ? null : typeof v === 'number' ? v : typeof v[k] === 'number' ? v[k] : Number(v[k] ?? v.value))
  const de = val(x?.old_value, 'old_value'), para = val(x?.new_value, 'new_value')
  if (!Number.isFinite(de) || !Number.isFinite(para)) return null
  const em = new Date(e.event_time).toISOString()
  const adicional = String(x?.new_value?.additional_value ?? x?.old_value?.additional_value ?? '')
  return {
    id: e.object_id + '|' + em + '|' + para, nivel, entidade: String(e.object_id), nome: e.object_name || '', conta: conta.id, em,
    de: r2(de! / 100), para: r2(para! / 100), moeda: x?.new_value?.currency || x?.old_value?.currency || conta.moeda,
    app: e.application_name || '', diario: !adicional || /day|daily|di[áa]rio/i.test(adicional),
  }
}

// ------------------------------------------------------------------ Leona (MCP)
async function leona(token: string) {
  let session: string | null = null, seq = 1
  async function call(method: string, params?: unknown, notification = false) {
    const msg: Record<string, unknown> = { jsonrpc: '2.0', method }
    if (params) msg.params = params
    if (!notification) msg.id = seq++
    const headers: Record<string, string> = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }
    if (session) headers['Mcp-Session-Id'] = session
    const res = await fetch(LEONA_MCP_URL, { method: 'POST', headers, body: JSON.stringify(msg) })
    session = res.headers.get('mcp-session-id') ?? session
    if (res.status === 401) throw new Error('token da Leona inválido ou expirado (401)')
    const text = await res.text()
    if (!res.ok) throw new Error('Leona HTTP ' + res.status + ': ' + text.slice(0, 200))
    if (notification) return null
    let body: any = null
    if (/^\s*[{[]/.test(text)) body = JSON.parse(text)
    else for (const line of text.split('\n')) {
      if (!line.startsWith('data:')) continue
      try { const j = JSON.parse(line.slice(5).trim()); if (j.id === msg.id) body = j } catch { /* parcial */ }
    }
    if (!body) throw new Error('resposta vazia da Leona')
    if (body.error) throw new Error('Leona ' + body.error.code + ': ' + body.error.message)
    return body.result
  }
  await call('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'central-copiloto', version: '1.0' } })
  await call('notifications/initialized', undefined, true)
  return async (tool: string, args: Record<string, unknown>) => {
    const r = await call('tools/call', { name: tool, arguments: args })
    const txt = (r.content ?? []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('')
    if (r.isError) throw new Error(tool + ': ' + txt.slice(0, 200))
    return r.structuredContent ?? JSON.parse(txt)
  }
}
/** todas as vendas do período (4 páginas por vez, sem repetir id) */
async function lerVendas(token: string, de: string, ate: string) {
  const tool = await leona(token)
  const vendas = new Map<string, any>()
  let pagina = 1, fim = false, cortou = false
  while (!fim) {
    if (pagina > 200) { cortou = true; break }
    const lote = await Promise.all([0, 1, 2, 3].map((i) => tool('list_sales_history', { start_date: de, end_date: ate, limit: 100, page: pagina + i })))
    for (const r of lote) {
      const l = r?.sales || []
      l.forEach((x: any) => vendas.set(String(x.id), x))
      if (!r?.pagination?.has_more || !l.length) { fim = true; break }
    }
    pagina += 4
  }
  return { linhas: [...vendas.values()], cortou }
}
type Agg = Record<string, Record<string, { s: number; r: number; p: Record<string, number>; c: Record<string, number>; m?: boolean }>>
/** vendas → { dia: { anúncio: { s, r, p, c } } }, como o aggregateSales do Copiloto */
function agregar(linhas: any[], moeda: string, contadas: string[], hoje: string, fora: Record<string, number>) {
  const dias: Agg = {}
  for (const v of linhas) {
    const dia = String(v.sold_at || '').slice(0, 10)
    if (!dia) continue
    if (dia > hoje) { fora.futuro = (fora.futuro || 0) + 1; continue }
    if (!contadas.includes(v.source)) continue
    if (v.currency && v.currency !== moeda) continue
    const ad = v.source_id ? String(v.source_id).trim() : ''
    if (!ad) { fora.semAnuncio = (fora.semAnuncio || 0) + 1; fora.semAnuncioValor = r2((fora.semAnuncioValor || 0) + num(v.amount)); continue }
    const d = dias[dia] || (dias[dia] = {})
    const a = d[ad] || (d[ad] = { s: 0, r: 0, p: {}, c: {} })
    a.s++; a.r += num(v.amount)
    const prod = v.product_name || 'Sem produto', con = v.instance_name || (v.connection_id ? 'Conexão ' + v.connection_id : 'Sem conexão')
    a.p[prod] = (a.p[prod] || 0) + 1
    a.c[con] = (a.c[con] || 0) + 1
  }
  return dias
}

// ------------------------------------------------------------------ banco
async function apagarFaixa(tabela: string, de: string, ate: string, extra?: (q: any) => any) {
  let q = admin.from(tabela).delete().gte('dia', de).lte('dia', ate)
  if (extra) q = extra(q)
  const { error } = await q
  if (error) throw new Error(tabela + ': ' + error.message)
}
async function gravar(tabela: string, rows: any[], onConflict?: string) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await admin.from(tabela).upsert(rows.slice(i, i + 500), onConflict ? { onConflict } : undefined)
    if (error) throw new Error(tabela + ': ' + error.message)
  }
}
async function cambioUsd() {
  try {
    const r = await fetch('https://economia.awesomeapi.com.br/json/last/USD-BRL').then((x) => x.json())
    const v = Number(r?.USDBRL?.bid)
    if (v > 0) return { v, fonte: 'awesomeapi' }
  } catch { /* tenta a outra fonte */ }
  try {
    const r = await fetch('https://open.er-api.com/v6/latest/USD').then((x) => x.json())
    const v = Number(r?.rates?.BRL)
    return v > 0 ? { v, fonte: 'open.er-api' } : null
  } catch { return null }
}

// ------------------------------------------------------------------ principal
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (!(await autorizado(req))) return json({ error: 'não autorizado' }, 401)

  const url = new URL(req.url)
  const hoje = hojeSP()
  const { data: syncAntes } = await admin.from('cop_sync').select('detalhes').eq('id', 1).single()
  const antes = syncAntes?.detalhes || {}
  // primeira leitura (ou pedido explícito): 30 dias. Depois: 3 dias, ou desde 2 dias antes da última leitura boa
  let dias = Math.min(60, Math.max(0, parseInt(url.searchParams.get('dias') || '0', 10) || 0))
  if (!dias) {
    dias = 3
    if (!antes.coberturaDe) dias = 30
    else if (antes.ultimoDiaOk && antes.ultimoDiaOk < addDays(hoje, -2)) dias = Math.min(30, Math.round((Date.parse(hoje) - Date.parse(antes.ultimoDiaOk)) / 86400000) + 3)
  }
  const de = addDays(hoje, -(dias - 1))
  const t0 = Date.now()
  const avisos: string[] = []
  const det: Record<string, unknown> = { ...antes, leitura: { de, ate: hoje, dias } }

  const { data: cfgRow } = await admin.from('cop_config').select('valores').eq('id', 1).single()
  const cfg = { ...PADRAO, ...(cfgRow?.valores || {}) }

  try {
    const cam = await cambioUsd()
    const fx = cam?.v || Number(antes.fx) || Number(cfg.fxUsdBrl) || PADRAO.fxUsdBrl
    if (!cam) avisos.push('Não consegui a cotação do dólar agora; usei ' + fx.toFixed(4) + '.')
    det.fx = fx; det.fxEm = new Date().toISOString()

    // ---------------- Meta
    const metaToken = (Deno.env.get('META_ACCESS_TOKEN') || Deno.env.get('META_TOKEN'))
    let metaOk = false
    if (!metaToken) avisos.push('Falta o segredo META_TOKEN: o gasto da Meta não foi lido.')
    else {
      const contas = await lerContas(metaToken)
      if (!contas.length) avisos.push('Nenhuma conta de anúncio marcada para leitura.')
      const leituras = await Promise.all(contas.map((c: any) => lerConta(c, de, hoje, metaToken).then((r) => ({ c, r }), (e) => ({ c, e }))))
      const gasto: any[] = [], anuncios = new Map<string, any>(), camps: any[] = [], conjs: any[] = [], logs: any[] = [], lidas: any[] = [], incompletas: any[] = []
      for (const x of leituras as any[]) {
        if (x.e) { avisos.push('Meta, ' + x.c.nome + ': ' + (x.e.message || x.e)); continue }
        const c = x.c, rate = c.moeda === 'BRL' ? 1 : c.moeda === 'USD' ? fx : null
        if (rate == null) { avisos.push(c.nome + ': moeda ' + c.moeda + ' não suportada.'); continue }
        const porDia: Record<string, number> = {}
        let total = 0
        for (const r of x.r.ins) {
          const v = num(r.spend), dia = String(r.date_start).slice(0, 10)
          if (!(v > 0) || !r.ad_id) continue
          gasto.push({ anuncio: String(r.ad_id), dia, conta: c.id, gasto: r2(v), gasto_brl: r2(v * rate) })
          anuncios.set(String(r.ad_id), { id: String(r.ad_id), conta: c.id, conjunto: r.adset_id ? String(r.adset_id) : null, campanha: r.campaign_id ? String(r.campaign_id) : null, nome: r.ad_name || '', atualizado_em: new Date().toISOString() })
          porDia[dia] = (porDia[dia] || 0) + v; total += v
        }
        if (x.r.tot) for (const t of x.r.tot) {
          const dia = String(t.date_start).slice(0, 10), conta = num(t.spend), soma = porDia[dia] || 0
          if (conta - soma > Math.max(0.5, conta * 0.01)) incompletas.push({ conta: c.nome, dia, conta_gasto: conta, anuncios: r2(soma) })
        }
        for (const k of x.r.campanhas) camps.push({ id: String(k.id), conta: c.id, nome: k.name || '', status: k.effective_status || null, orc_diario: orc(k.daily_budget), orc_vitalicio: orc(k.lifetime_budget), atualizado_em: new Date().toISOString() })
        for (const s of x.r.conjuntos) if (s?.id) conjs.push({ id: String(s.id), conta: c.id, campanha: s.campaign_id ? String(s.campaign_id) : null, nome: s.name || '', orc_diario: orc(s.daily_budget), orc_vitalicio: orc(s.lifetime_budget), atualizado_em: new Date().toISOString() })
        for (const a of x.r.atividades) { const v = lerAtividade(a, c); if (v) logs.push(v) }
        lidas.push({ id: c.id, nome: c.nome, moeda: c.moeda, gasto: r2(total), anuncios: new Set(x.r.ins.map((r: any) => r.ad_id)).size })
      }
      const falhou = leituras.filter((x: any) => x.e).length
      // PROTEÇÃO (22/09/2026 no Copiloto): leitura que volta sem gasto não apaga o histórico bom
      const totalLido = gasto.reduce((s, g) => s + g.gasto, 0)
      const { count: jaTinha } = await admin.from('cop_gasto').select('anuncio', { count: 'exact', head: true }).gte('dia', de)
      if (totalLido <= 0 && (jaTinha || 0) > 0) avisos.push('A Meta devolveu as campanhas sem o valor gasto; o histórico salvo foi mantido.')
      else {
        // troca o gasto do período só das contas lidas com sucesso (a leitura nova é a verdade para esses dias)
        const ok = lidas.map((l) => l.id)
        if (ok.length) await apagarFaixa('cop_gasto', de, hoje, (q) => q.in('conta', ok))
        await gravar('cop_gasto', gasto)
        metaOk = !falhou
      }
      await gravar('cop_anuncios', [...anuncios.values()])
      await gravar('cop_campanhas', camps)
      await gravar('cop_conjuntos', conjs)
      await gravar('cop_orcamentos_log', logs)
      await admin.from('cop_orcamentos_log').delete().lt('em', new Date(Date.now() - 7 * 86400000).toISOString())
      det.contas = lidas; det.incompletas = incompletas
      if (incompletas.length) avisos.push('O gasto por anúncio veio menor que o total da conta em ' + [...new Set(incompletas.map((i) => i.conta))].join(', ') + '. Rode de novo; se repetir, o custo por compra dessas contas pode estar abaixo do real.')
      if (metaOk) {
        // dias em que o gasto é conhecido: só esses entram nas contas (senão o ROAS fica inflado)
        det.coberturaDe = antes.coberturaDe && antes.coberturaDe <= de && antes.ultimoDiaOk && antes.ultimoDiaOk >= addDays(de, -1) ? antes.coberturaDe : de
        det.ultimoDiaOk = hoje
      }
    }

    // ---------------- Leona (Brasil) + Leona2 (México e conta 6)
    const contadas = cfg.countedSources || PADRAO.countedSources
    const fora: Record<string, number> = {}
    const vendasDia: Agg = {}
    let vendasOk = true
    const tokBr = (Deno.env.get('LEONA_TOKEN_VENDAS') || Deno.env.get('LEONA_TOKEN_VINICIUS')), tokMx = (Deno.env.get('LEONA_TOKEN_MX') || Deno.env.get('LEONA_TOKEN_UGW'))
    if (!tokBr) { avisos.push('Falta o segredo LEONA_TOKEN_VINICIUS: as vendas do Brasil não foram lidas.'); vendasOk = false }
    else {
      try {
        const v = await lerVendas(tokBr, de, hoje)
        if (v.cortou) { avisos.push('Leona: limite de páginas atingido, parte das vendas ficou de fora.'); vendasOk = false }
        Object.assign(vendasDia, agregar(v.linhas, 'BRL', contadas, hoje, fora))
        det.vendasLidas = v.linhas.length
      } catch (e) { avisos.push('Leona: ' + ((e as Error).message || e)); vendasOk = false }
    }
    let mxOk = !tokMx
    if (tokMx) {
      try {
        const v = await lerVendas(tokMx, de, hoje)
        const br = agregar(v.linhas, 'BRL', contadas, hoje, fora), mx = agregar(v.linhas, 'MXN', contadas, hoje, fora)
        for (const [dia, ads] of Object.entries(br)) for (const [id, x] of Object.entries(ads)) {
          const d = vendasDia[dia] || (vendasDia[dia] = {}), a = d[id] || (d[id] = { s: 0, r: 0, p: {}, c: {} })
          a.s += x.s; a.r += x.r; a.m = true
          for (const k in x.p) a.p[k] = (a.p[k] || 0) + x.p[k]
          for (const k in x.c) a.c[k] = (a.c[k] || 0) + x.c[k]
        }
        const valor = (Number(cfg.mxTicket) || PADRAO.mxTicket) * (Number(cfg.mxFxBrl) || PADRAO.mxFxBrl)
        for (const [dia, ads] of Object.entries(mx)) for (const [id, x] of Object.entries(ads)) {
          const d = vendasDia[dia] || (vendasDia[dia] = {})
          d[id] = { s: x.s, r: x.s * valor, p: x.p, c: x.c, m: true }
        }
        det.vendasLidasMx = v.linhas.length
        mxOk = !v.cortou
      } catch (e) { avisos.push('Leona 2 (UGW): ' + ((e as Error).message || e) + '. As vendas já salvas de lá foram mantidas.') }
    }
    if (vendasOk) {
      const rows: any[] = []
      for (const [dia, ads] of Object.entries(vendasDia)) for (const [id, x] of Object.entries(ads)) {
        if (!x.s && !x.r) continue
        rows.push({ anuncio: id, dia, vendas: x.s, faturamento: r2(x.r), mx: !!x.m, produtos: x.p, conexoes: x.c })
      }
      // se a Leona2 falhou, o que já estava salvo dela não pode ser zerado
      await apagarFaixa('cop_vendas', de, hoje, mxOk ? undefined : (q) => q.eq('mx', false))
      await gravar('cop_vendas', mxOk ? rows : rows.filter((r) => !r.mx))
      det.foraDasContas = fora
      det.vendasAte = hoje
    }
    // limpeza: guarda 90 dias
    const corte = addDays(hoje, -90)
    await admin.from('cop_gasto').delete().lt('dia', corte)
    await admin.from('cop_vendas').delete().lt('dia', corte)

    det.avisos = avisos; det.segundos = Math.round((Date.now() - t0) / 100) / 10
    await admin.from('cop_sync').update({ em: new Date().toISOString(), ok: !avisos.length, detalhes: det, erro: null }).eq('id', 1)
    return json({ ok: true, dias, avisos, segundos: det.segundos })
  } catch (e) {
    const msg = (e as Error).message || String(e)
    await admin.from('cop_sync').update({ em: new Date().toISOString(), ok: false, detalhes: { ...det, avisos }, erro: msg }).eq('id', 1)
    return json({ ok: false, error: msg, avisos }, 500)
  }
})
