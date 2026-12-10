// Função "leona-vendas" (colar no editor do painel do Supabase). Deixe 'Verify JWT' DESLIGADO.
//
// O QUE FAZ: copia o histórico de vendas das DUAS contas da Leona (list_sales_history do Servidor MCP) para
//   public.leona_vendas, com o anúncio da Meta de onde a venda veio (source_id). É a base da tela
//   "ROI por Campanha e Chip": venda → anúncio → campanha → chip (4 últimos dígitos no começo do nome da campanha).
//   Regra da casa: vendas sempre pela Leona. Não guarda nome nem telefone do cliente.
//
// QUANDO RODA (supabase/sql/51_leona_vendas_cron.sql): a cada 30 min (hoje e ontem) e às 00:10 de Brasília (3 últimos dias).
//   Cada leitura substitui as vendas daqueles dias: venda apagada ou mudada na Leona some ou muda aqui também.
//
// SEGREDOS (os mesmos do robô de quedas, já cadastrados): LEONA_TOKEN_VINICIUS (Leona 1) e LEONA_TOKEN_UGW (Leona 2).
//
// TESTE / CARGA DO PASSADO pelo SQL Editor:
//   select public.call_function('leona-vendas?dias=7');
//   select public.call_function('leona-vendas?ini=2026-12-01&fim=2026-12-05');   -- até 10 dias por vez
import { createClient } from 'npm:@supabase/supabase-js@2.45.4'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
const TZ = 'America/Sao_Paulo'
const LEONA_MCP_URL = 'https://apiaws.leonasolutions.io/mcp'
const LEONA_CONTAS = [
  { label: 'Leona 1', prefixo: 'L1', secret: 'LEONA_TOKEN_VINICIUS' },
  { label: 'Leona 2', prefixo: 'L2', secret: 'LEONA_TOKEN_UGW' },
]
const VENDAS_QUE_CONTAM = ['approved_sale', 'ai_receipt', 'manual']   // mesma regra do robô de quedas e do Copiloto
const diaSP = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: TZ })
function somaDias(iso: string, n: number) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d) + n * 86400000).toISOString().slice(0, 10)
}
const ISO = /^\d{4}-\d{2}-\d{2}$/

// ------------------------------------------------------------------ Leona (Servidor MCP), igual ao robô de quedas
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
      await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'leona-vendas', version: '1.0' } })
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

/** todas as vendas de uma conta da Leona num dia */
async function vendasDoDia(cli: ReturnType<typeof clienteLeona>, dia: string) {
  const out: any[] = []
  const vistos = new Set<number>()
  for (let page = 1; page <= 300; page++) {
    const r = await cli.tool('list_sales_history', { start_date: dia, end_date: dia, limit: 100, page })
    const lista = r?.sales ?? []
    for (const v of lista) {
      if (vistos.has(v.id)) continue
      vistos.add(v.id)
      out.push(v)
    }
    if (!r?.pagination?.has_more || !lista.length) break
  }
  return out
}

Deno.serve(async (req) => {
  try {
    const { data: cfg } = await admin.from('cron_config').select('secret').eq('id', 1).single()
    if (!cfg?.secret || req.headers.get('x-cron-secret') !== cfg.secret) return json({ ok: false, erro: 'não autorizado' }, 401)

    const url = new URL(req.url)
    const hoje = diaSP()
    let ini = url.searchParams.get('ini') ?? '', fim = url.searchParams.get('fim') ?? ''
    if (!ISO.test(ini) || !ISO.test(fim)) {
      const dias = Math.min(10, Math.max(1, Number(url.searchParams.get('dias')) || 2))
      fim = hoje; ini = somaDias(hoje, -(dias - 1))
    }
    if (fim > hoje) fim = hoje
    if (ini > fim) return json({ ok: false, erro: 'ini depois de fim' }, 400)
    if (somaDias(ini, 10) <= fim) ini = somaDias(fim, -9)

    const agora = new Date().toISOString()
    const resumo: Record<string, Record<string, number | string>> = {}
    for (const conta of LEONA_CONTAS) {
      const token = Deno.env.get(conta.secret)
      if (!token) { resumo[conta.label] = { erro: 'falta o segredo ' + conta.secret }; continue }
      const cli = clienteLeona(token)
      resumo[conta.label] = {}
      for (let dia = ini; dia <= fim; dia = somaDias(dia, 1)) {
        try {
          const vendas = await vendasDoDia(cli, dia)
          const linhas = vendas
            .filter((v) => String(v.sold_at ?? '').slice(0, 10) === dia)
            .map((v) => ({
              id: `${conta.prefixo}-${v.id}`, leona: conta.label, venda_id: v.id,
              vendido_em: v.sold_at, dia,
              valor: Math.round((Number(v.amount) || 0) * 100) / 100, moeda: v.currency || 'BRL',
              origem: v.source ?? '', conta: VENDAS_QUE_CONTAM.includes(v.source),
              anuncio_id: String(v.source_id ?? '').trim() || null,
              conexao_id: v.connection_id ?? null,
              instancia_numero: v.instance_number ? String(v.instance_number) : null,
              instancia_nome: v.instance_name ?? null,
              produto: v.product_name ?? null,
              atualizado_em: agora,
            }))
          for (let i = 0; i < linhas.length; i += 500) {
            const { error } = await admin.from('leona_vendas').upsert(linhas.slice(i, i + 500), { onConflict: 'id' })
            if (error) throw new Error(error.message)
          }
          // o que sumiu na Leona naquele dia sai daqui também
          const ids = new Set(linhas.map((l) => l.id))
          const { data: antes } = await admin.from('leona_vendas').select('id').eq('leona', conta.label).eq('dia', dia)
          const sumiram = (antes ?? []).map((x: any) => x.id).filter((id: string) => !ids.has(id))
          for (let i = 0; i < sumiram.length; i += 200) await admin.from('leona_vendas').delete().in('id', sumiram.slice(i, i + 200))
          resumo[conta.label][dia] = linhas.length
        } catch (e) {
          resumo[conta.label][dia] = 'erro: ' + (e as Error).message
        }
      }
    }
    const ok = !JSON.stringify(resumo).includes('erro')
    return json({ ok, ini, fim, vendas: resumo })
  } catch (e) {
    return json({ ok: false, erro: String((e as Error).message) }, 500)
  }
})
