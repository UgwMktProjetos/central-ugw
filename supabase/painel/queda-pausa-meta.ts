// Função "queda-pausa-meta" (colar no editor do painel do Supabase). Deixe 'Verify JWT' DESLIGADO.
//
// O QUE FAZ (pedido do Vinicius, 09/12/2026):
//   Quando um número cai na Leona, das 19h às 09h (horário de São Paulo), pausa na Meta TODAS as campanhas
//   ATIVAS que usam esse número e avisa no grupo do Telegram com: gasto de hoje, CPA e ROI no momento da queda,
//   e gasto, CPA e ROI de ontem. Fora da janela não faz nada (só registra).
//
// URL para colar no webhook da Leona (evento de conexão/desconexão):
//   https://<PROJECT_REF>.supabase.co/functions/v1/queda-pausa-meta?secret=<QUEDA_SECRET>
//
// SECRETS (Supabase → Edge Functions → Secrets):
//   META_TOKEN       token de Usuário do Sistema da Meta com ads_management e ads_read nas contas de anúncio
//   QUEDA_SECRET     qualquer texto longo; o mesmo vai no ?secret= da URL
//   META_CONTAS      (opcional) ids das contas separados por vírgula, ex.: 111111111111111,222222222222222; vazio = todas do token
//   já existentes: TELEGRAM_BOT_TOKEN, LEONA_TOKEN_VINICIUS, LEONA_TOKEN_UGW (grupo = settings.telegram_chat_id)
//
// COMO ACHA AS CAMPANHAS DO NÚMERO: o nome da campanha começa com os 4 últimos dígitos do número
//   ("1683 - TESTE - ORQUIDEA - ..."). Se o conjunto tiver o número do WhatsApp gravado (promoted_object) e ele
//   for OUTRO número com o mesmo final, a campanha fica de fora.
//
// MÉTRICAS: gasto pela Meta; vendas e faturamento SEMPRE pela Leona (list_sales_history, venda ligada ao ID do
//   anúncio), nunca compras do pixel. O gasto em dólar é convertido para a moeda das vendas pelo câmbio do dia
//   (awesomeapi). CPA = gasto ÷ vendas; ROI = faturamento ÷ gasto.
//
// NA CENTRAL: o que o robô faz fica na tabela quedas_pausas (supabase/sql/46_quedas_pausas.sql) e aparece na
//   tela Quedas e Pausas. O gatilho que chama o robô quando a Central vê a queda é o supabase/sql/47_queda_dispara_robo.sql.
//
// TESTE SEM PAUSAR NADA:
//   POST .../queda-pausa-meta?secret=<QUEDA_SECRET>&teste=1&numero=5547999999999
//   Ignora a janela de horário e a checagem na Leona, NÃO pausa, e manda no Telegram marcado "🧪 TESTE".
import { createClient } from 'npm:@supabase/supabase-js@2.45.4'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const digits = (s: unknown) => String(s ?? '').replace(/\D/g, '')
const TZ = 'America/Sao_Paulo'
const GRAPH = 'https://graph.facebook.com/v21.0'
const LEONA_MCP_URL = 'https://apiaws.leonasolutions.io/mcp'
const LEONA_CONTAS = [
  { label: 'Leona 1', secret: 'LEONA_TOKEN_VINICIUS' },
  { label: 'Leona 2', secret: 'LEONA_TOKEN_UGW' },
]
const VENDAS_QUE_CONTAM = ['approved_sale', 'ai_receipt', 'manual']   // mesma regra do app Copiloto
const HORA_INICIO = 19, HORA_FIM = 9                                    // 19:00 → 08:59

// ------------------------------------------------------------------ datas
const diaSP = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: TZ })
const horaSP = (d = new Date()) => Number(d.toLocaleString('en-US', { timeZone: TZ, hour: '2-digit', hour12: false })) % 24
const horaMinSP = (d = new Date()) => d.toLocaleTimeString('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })
function somaDias(iso: string, n: number) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d) + n * 86400000).toISOString().slice(0, 10)
}
const naJanela = (h: number) => h >= HORA_INICIO || h < HORA_FIM

// ------------------------------------------------------------------ dinheiro
const SIMBOLO: Record<string, string> = { BRL: 'R$', USD: 'US$', MXN: 'MX$' }
const dinheiro = (n: number, cur: string) => (SIMBOLO[cur] ?? cur) + ' ' + n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const cambios: Record<string, number> = {}
async function cambio(de: string, para: string) {
  if (de === para) return 1
  const k = de + '-' + para
  if (cambios[k]) return cambios[k]
  const r = await fetch('https://economia.awesomeapi.com.br/json/last/' + k)
  const j = await r.json()
  const v = Number(j?.[de + para]?.bid)
  if (!(v > 0)) throw new Error('câmbio ' + k + ' indisponível')
  return (cambios[k] = v)
}

// ------------------------------------------------------------------ Telegram
async function telegram(html: string) {
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN')
  const { data: s } = await admin.from('settings').select('telegram_chat_id').eq('id', 1).maybeSingle()
  if (!token || !s?.telegram_chat_id) throw new Error('Telegram não configurado')
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: s.telegram_chat_id, text: html.slice(0, 4000), parse_mode: 'HTML', disable_web_page_preview: true }),
  })
  if (!r.ok) throw new Error('Telegram HTTP ' + r.status + ': ' + (await r.text()).slice(0, 150))
}

// ------------------------------------------------------------------ Meta (Graph API)
async function graph(path: string, params: Record<string, string> = {}, method = 'GET') {
  const token = Deno.env.get('META_TOKEN')
  if (!token) throw new Error('falta o secret META_TOKEN')
  const u = new URL(GRAPH + path)
  const body = new URLSearchParams({ ...params, access_token: token })
  let r: Response
  if (method === 'GET') { body.forEach((v, k) => u.searchParams.set(k, v)); r = await fetch(u) }
  else r = await fetch(u, { method, body })
  const j = await r.json()
  if (j?.error) throw new Error('Meta: ' + (j.error.error_user_msg || j.error.message))
  return j
}
async function graphTudo(path: string, params: Record<string, string>) {
  const out: any[] = []
  let j = await graph(path, { limit: '500', ...params })
  for (let i = 0; i < 20; i++) {
    out.push(...(j.data ?? []))
    const next = j.paging?.next
    if (!next) break
    j = await (await fetch(next)).json()
    if (j?.error) throw new Error('Meta: ' + j.error.message)
  }
  return out
}
async function contasMeta() {
  const lista = (Deno.env.get('META_CONTAS') ?? '').split(',').map((s) => digits(s)).filter(Boolean)
  const todas = await graphTudo('/me/adaccounts', { fields: 'account_id,name,currency,account_status' })
  return todas.filter((c) => c.account_status === 1 && (!lista.length || lista.includes(String(c.account_id))))
}
const gastoDe = async (campanhaId: string, preset: 'today' | 'yesterday') =>
  Number((await graph('/' + campanhaId + '/insights', { fields: 'spend', date_preset: preset })).data?.[0]?.spend ?? 0)

// ------------------------------------------------------------------ Leona (Servidor MCP)
function clienteLeona(token: string) {
  let sessao: string | null = null, seq = 1, pronto = false
  async function rpc(method: string, params?: unknown, notificacao = false) {
    const msg: Record<string, unknown> = { jsonrpc: '2.0', method }
    if (params) msg.params = params
    if (!notificacao) msg.id = seq++
    const headers: Record<string, string> = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }
    if (sessao) headers['Mcp-Session-Id'] = sessao
    const res = await fetch(LEONA_MCP_URL, { method: 'POST', headers, body: JSON.stringify(msg) })
    sessao = res.headers.get('mcp-session-id') ?? sessao
    const text = await res.text()
    if (!res.ok) throw new Error(`Leona HTTP ${res.status}: ${text.slice(0, 150)}`)
    if (notificacao) return null
    let body: any = null
    if (/^\s*[{[]/.test(text)) body = JSON.parse(text)
    else for (const l of text.split('\n')) { if (!l.startsWith('data:')) continue; try { const j = JSON.parse(l.slice(5).trim()); if (j.id === msg.id) body = j } catch { /* parcial */ } }
    if (!body) throw new Error('Leona: resposta vazia')
    if (body.error) throw new Error('Leona MCP: ' + body.error.message)
    return body.result
  }
  async function tool(name: string, args: unknown) {
    if (!pronto) {
      await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'queda-pausa-meta', version: '1.0' } })
      await rpc('notifications/initialized', undefined, true)
      pronto = true
    }
    const r = await rpc('tools/call', { name, arguments: args })
    const txt = (r.content ?? []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('')
    if (r.isError) throw new Error(name + ': ' + txt.slice(0, 150))
    return r.structuredContent ?? JSON.parse(txt)
  }
  return { tool }
}
const leonas = () => LEONA_CONTAS.map((c) => ({ ...c, token: Deno.env.get(c.secret) })).filter((c) => c.token).map((c) => ({ label: c.label, cli: clienteLeona(c.token!) }))

/** Situação do número agora na Leona: 'conectado' | 'desconectado' | 'nao_achei' */
async function situacaoNaLeona(numero: string) {
  const fim = numero.slice(-8)
  let achou: any = null
  for (const l of leonas()) {
    const r = await l.cli.tool('list_connections', { search: numero.slice(-4), limit: 100, skip_total_count: true }).catch(() => null)
    for (const c of r?.connections ?? r?.data ?? []) {
      if (!digits(c.phone_number ?? c.number ?? '').endsWith(fim)) continue
      achou = { ...c, leona: l.label }
      if (String(c.status ?? '').toLowerCase() === 'connected') return { situacao: 'conectado', conexao: achou }
    }
  }
  return { situacao: achou ? 'desconectado' : 'nao_achei', conexao: achou }
}

/** Vendas da Leona (as duas contas) num dia, agrupadas por ID de anúncio. */
async function vendasDoDia(dia: string) {
  const porAnuncio = new Map<string, { n: number; valor: number; moeda: string }>()
  const vistos = new Set<string>()
  for (const l of leonas()) {
    for (let page = 1; page <= 60; page++) {
      const r = await l.cli.tool('list_sales_history', { start_date: dia, end_date: dia, limit: 100, page })
      const lista = r?.sales ?? []
      for (const v of lista) {
        const id = l.label + '#' + v.id
        if (vistos.has(id)) continue
        vistos.add(id)
        if (String(v.sold_at ?? '').slice(0, 10) !== dia) continue
        if (!VENDAS_QUE_CONTAM.includes(v.source)) continue
        const ad = String(v.source_id ?? '').trim()
        if (!ad) continue
        const a = porAnuncio.get(ad) ?? { n: 0, valor: 0, moeda: v.currency || 'BRL' }
        a.n++
        a.valor += Number(v.amount) || 0
        porAnuncio.set(ad, a)
      }
      if (!r?.pagination?.has_more || !lista.length) break
    }
  }
  return porAnuncio
}

// ------------------------------------------------------------------ métricas de uma campanha
type Metrica = { gasto: number; gastoConv: number; vendas: number; faturamento: number; moeda: string }
function metrica(gasto: number, anuncios: string[], vendas: Map<string, { n: number; valor: number; moeda: string }>, moeda: string, fx: number): Metrica {
  let n = 0, valor = 0
  for (const ad of anuncios) { const v = vendas.get(ad); if (v && v.moeda === moeda) { n += v.n; valor += v.valor } }
  return { gasto, gastoConv: gasto * fx, vendas: n, faturamento: valor, moeda }
}
function linhaMetrica(titulo: string, m: Metrica, moedaConta: string) {
  const gasto = moedaConta === m.moeda ? dinheiro(m.gasto, m.moeda) : `${dinheiro(m.gasto, moedaConta)} (${dinheiro(m.gastoConv, m.moeda)})`
  const cpa = m.vendas ? dinheiro(m.gastoConv / m.vendas, m.moeda) : (m.gasto > 0 ? 'sem venda' : '—')
  const roi = m.gastoConv > 0 ? (m.faturamento / m.gastoConv).toFixed(2).replace('.', ',') : '—'
  return `<b>${titulo}</b>: gasto ${gasto} · ${m.vendas} venda${m.vendas === 1 ? '' : 's'} · CPA ${cpa} · ROI ${roi}`
}

// ------------------------------------------------------------------ principal
Deno.serve(async (req) => {
  const url = new URL(req.url)
  const segredo = Deno.env.get('QUEDA_SECRET')
  let autorizado = !!segredo && url.searchParams.get('secret') === segredo
  const cronSecret = req.headers.get('x-cron-secret')   // teste pelo banco: select public.call_function('queda-pausa-meta', '{"teste":1,"numero":"..."}')
  if (!autorizado && cronSecret) {
    const { data } = await admin.from('cron_config').select('secret').eq('id', 1).single()
    autorizado = !!data?.secret && data.secret === cronSecret
  }
  if (!autorizado) return json({ error: 'unauthorized' }, 401)

  let body: any = {}
  try { body = await req.json() } catch { /* sem corpo */ }
  const teste = url.searchParams.get('teste') === '1' || String(body?.teste ?? '') === '1'
  if (body?.numero && !url.searchParams.get('numero')) url.searchParams.set('numero', String(body.numero))
  const item = body?.data ?? body?.connection ?? body
  const numero = digits(url.searchParams.get('numero') ?? item?.phone_number ?? item?.phone ?? item?.number ?? item?.wid ?? item?.jid ?? '')
  const status = String(item?.status ?? item?.state ?? item?.event ?? body?.event ?? '').toLowerCase()
  const agora = new Date()
  const log = async (resultado: string, extra: Record<string, unknown> = {}) => {
    await admin.from('quedas_pausas').insert({ numero, resultado, teste, payload: body, detalhe: extra }).then(() => {}, () => {})
    // Saúde das Rotinas (supabase/sql/54): erro ou pausa incompleta vira aviso. Pelo gatilho (call_function) o "ok": false
    // já é registrado; pelo webhook da Leona registra aqui. Se a rotina_registrar ainda não existir, só ignora.
    const falhou = resultado === 'erro' || resultado === 'pausou_com_falhas'
    const erro = falhou ? String(extra.erro ?? 'não consegui pausar todas as campanhas') : undefined
    if (!cronSecret && !teste) {
      await admin.rpc('rotina_registrar', { p_rotina: 'queda-pausa-meta', p_ok: !falhou, p_mensagem: erro ?? resultado, p_maquina: 'Supabase' }).then(() => {}, () => {})
    }
    return json({ ok: !falhou, numero, resultado, ...(erro ? { erro } : {}), ...extra })
  }

  if (numero.length < 8) return log('sem_numero_no_webhook')
  if (!teste) {
    // webhook de RECONEXÃO não é queda
    if (/(^|[^s])connected|open|online|conectado/.test(status) && !/dis|desc|close|off/.test(status)) return log('evento_nao_e_queda', { status })
    if (!naJanela(horaSP(agora))) return log('fora_da_janela', { hora: horaMinSP(agora) })
  }

  // trava contra webhook repetido (a Leona pode mandar o mesmo evento várias vezes)
  const chave = `queda#${numero}#${diaSP(agora)}#${horaSP(agora)}`
  if (!teste) {
    const { error } = await admin.from('telegram_sent').insert({ key: chave })
    if (error) return log('repetido', { chave })
  }

  try {
    // confere na Leona que o número está mesmo fora (evita pausar por alarme falso)
    const leona = teste ? { situacao: 'teste', conexao: null } : await situacaoNaLeona(numero)
    if (leona.situacao === 'conectado') {
      await admin.from('telegram_sent').delete().eq('key', chave)
      return log('leona_diz_conectado')
    }
    const final4 = numero.slice(-4)
    const nomeChip = leona.conexao?.name ? ` — ${esc(leona.conexao.name)}` : ''

    // campanhas ativas cujo nome começa com o final do número, em todas as contas
    const contas = await contasMeta()
    const alvo: { conta: any; camp: any }[] = []
    for (const conta of contas) {
      const camps = await graphTudo(`/act_${conta.account_id}/campaigns`, {
        fields: 'id,name,effective_status', effective_status: JSON.stringify(['ACTIVE']),
      })
      for (const camp of camps) {
        if (!new RegExp('^\\s*' + final4 + '(\\D|$)').test(camp.name ?? '')) continue
        // se o conjunto tem o número gravado e é OUTRO número com o mesmo final, não é essa
        const conjuntos = await graphTudo(`/${camp.id}/adsets`, { fields: 'promoted_object' }).catch(() => [])
        const numsConjunto = conjuntos.map((c: any) => digits(c.promoted_object?.whatsapp_phone_number ?? '')).filter(Boolean)
        if (numsConjunto.length && !numsConjunto.some((n: string) => n.slice(-8) === numero.slice(-8))) continue
        alvo.push({ conta, camp })
      }
    }

    const cab = (teste ? '🧪 <b>TESTE — nada foi pausado</b>\n' : '') + `🔴 <b>NÚMERO CAIU</b> · ${horaMinSP(agora)}\n📱 final ${final4}${nomeChip}`
    if (!alvo.length) {
      await telegram(`${cab}\n\nNenhuma campanha ativa com "${final4}" no começo do nome — nada para pausar.`)
      return log('nenhuma_campanha')
    }

    // pausa primeiro (é o que importa), métricas depois
    const pausadas: typeof alvo = [], falhas: { camp: any; erro: string }[] = []
    for (const a of alvo) {
      if (teste) { pausadas.push(a); continue }
      try {
        await graph('/' + a.camp.id, { status: 'PAUSED' }, 'POST')
        const conf = await graph('/' + a.camp.id, { fields: 'status' })
        if (conf.status === 'PAUSED') pausadas.push(a)
        else falhas.push({ camp: a.camp, erro: 'status continua ' + conf.status })
      } catch (e) { falhas.push({ camp: a.camp, erro: String((e as Error).message) }) }
    }

    // métricas: hoje (até a queda) e ontem
    const hoje = diaSP(agora), ontem = somaDias(hoje, -1)
    let blocos: string[] = []
    try {
      const [vHoje, vOntem] = await Promise.all([vendasDoDia(hoje), vendasDoDia(ontem)])
      for (const a of pausadas) {
        const moedaConta = a.conta.currency || 'USD'
        const anuncios = (await graphTudo(`/${a.camp.id}/ads`, { fields: 'id' })).map((x: any) => String(x.id))
        const [gHoje, gOntem] = await Promise.all([gastoDe(a.camp.id, 'today'), gastoDe(a.camp.id, 'yesterday')])
        // moeda das vendas desse anúncio (R$ no Brasil, MX$ no México); sem venda nenhuma, fica na moeda da conta
        let moeda = moedaConta
        for (const ad of anuncios) { const v = vHoje.get(ad) ?? vOntem.get(ad); if (v) { moeda = v.moeda; break } }
        const fx = await cambio(moedaConta, moeda)
        const mHoje = metrica(gHoje, anuncios, vHoje, moeda, fx)
        const mOntem = metrica(gOntem, anuncios, vOntem, moeda, fx)
        blocos.push(`⏸️ <b>${esc(a.camp.name)}</b>\n🏦 ${esc(a.conta.name)}\n${linhaMetrica('Hoje (na queda)', mHoje, moedaConta)}\n${linhaMetrica('Ontem', mOntem, moedaConta)}`)
      }
    } catch (e) {
      blocos = pausadas.map((a) => `⏸️ <b>${esc(a.camp.name)}</b>\n🏦 ${esc(a.conta.name)}`)
      blocos.push(`⚠️ Não consegui calcular as métricas: ${esc((e as Error).message)}`)
    }

    const partes = [cab, '', `✅ <b>${teste ? 'Pausaria' : 'Pausei'} ${pausadas.length} campanha${pausadas.length === 1 ? '' : 's'}</b>`, '', blocos.join('\n\n')]
    if (falhas.length) partes.push('', '❌ <b>NÃO consegui pausar — pausar na mão:</b>', ...falhas.map((f) => `• ${esc(f.camp.name)} (${esc(f.erro)})`))
    await telegram(partes.join('\n'))
    return log(falhas.length ? 'pausou_com_falhas' : 'pausou', {
      pausadas: pausadas.map((a) => a.camp.id),
      campanhas: pausadas.map((a) => ({ id: a.camp.id, nome: a.camp.name, conta: a.conta.name })),   // para a tela Quedas e Pausas
      falhas,
    })
  } catch (e) {
    const msg = String((e as Error).message)
    await telegram(`🔴 <b>NÚMERO CAIU</b> (final ${numero.slice(-4)}) · ${horaMinSP(agora)}\n❌ O robô deu erro e <b>não pausou nada</b>: ${esc(msg)}\nPausar na mão.`).catch(() => {})
    return log('erro', { erro: msg })
  }
})
