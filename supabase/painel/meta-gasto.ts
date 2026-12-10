// Função "meta-gasto" (colar no editor do painel do Supabase). Deixe 'Verify JWT' DESLIGADO.
//
// O QUE FAZ: lê na Meta o gasto de TODAS as contas de anúncio do META_TOKEN, por anúncio e por dia, e grava em
//   public.meta_gasto (com conta, campanha e conjunto). Depois soma as contas que entram no Faturamento (Contas Dólar)
//   e escreve o "Gasto US$" do dia em public.fin_dias, com a cotação do dólar. Só LÊ a Meta: nunca muda campanha.
//
// QUANDO RODA (supabase/sql/49_meta_gasto_cron.sql): a cada 30 min (hoje e ontem) e às 00:05 de Brasília (3 últimos dias).
//
// FATURAMENTO: o dia que alguém digitou à mão (gasto_fonte = 'manual', ou valor digitado antes desta função) não é
//   sobrescrito; a tela mostra o valor da Meta ao lado, com um botão para usar.
//
// SEGREDOS (os mesmos do robô de quedas, já cadastrados): META_TOKEN e, opcional, META_CONTAS (ids separados por vírgula).
//
// TESTE / CARGA DO PASSADO pelo SQL Editor (só quem tem o cron_config consegue chamar):
//   select public.call_function('meta-gasto?dias=10');                        -- últimos 10 dias
//   select public.call_function('meta-gasto?ini=2026-12-01&fim=2026-12-09');  -- um período (até 31 dias por vez)
//   O resultado aparece em net._http_response (coluna content), ou direto nas tabelas.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
const digits = (s: unknown) => String(s ?? '').replace(/\D/g, '')
const TZ = 'America/Sao_Paulo'
const GRAPH = 'https://graph.facebook.com/v21.0'
const diaSP = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: TZ })
function somaDias(iso: string, n: number) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d) + n * 86400000).toISOString().slice(0, 10)
}
const ISO = /^\d{4}-\d{2}-\d{2}$/

// ------------------------------------------------------------------ Meta (Graph API), só leitura
async function graph(path: string, params: Record<string, string> = {}) {
  const token = Deno.env.get('META_TOKEN')
  if (!token) throw new Error('falta o segredo META_TOKEN')
  const u = new URL(GRAPH + path)
  for (const [k, v] of Object.entries({ ...params, access_token: token })) u.searchParams.set(k, v)
  const j = await (await fetch(u)).json()
  if (j?.error) throw new Error('Meta: ' + (j.error.error_user_msg || j.error.message))
  return j
}
async function graphTudo(path: string, params: Record<string, string>) {
  const out: any[] = []
  let j = await graph(path, { limit: '500', ...params })
  for (let i = 0; i < 100; i++) {
    out.push(...(j.data ?? []))
    const next = j.paging?.next
    if (!next) break
    j = await (await fetch(next)).json()
    if (j?.error) throw new Error('Meta: ' + j.error.message)
  }
  return out
}

// ------------------------------------------------------------------ cotação do dólar em R$ (a mesma fonte do Faturamento)
async function cotacaoUsd(dia: string, hoje: string) {
  const base = 'https://economia.awesomeapi.com.br/json'
  if (dia >= hoje) {
    const r = await (await fetch(base + '/last/USD-BRL')).json()
    const v = Number(r?.USDBRL?.bid)
    return v > 0 ? v : null
  }
  // fechamento do dia (fim de semana e feriado: o último dia útil antes)
  const ini = somaDias(dia, -5).replace(/-/g, ''), fim = dia.replace(/-/g, '')
  const r = await (await fetch(`${base}/daily/USD-BRL/10?start_date=${ini}&end_date=${fim}`)).json()
  const v = Array.isArray(r) && r.length ? Number(r[0].bid) : NaN
  return v > 0 ? v : null
}

Deno.serve(async (req) => {
  try {
    const { data: cfg } = await admin.from('cron_config').select('secret').eq('id', 1).single()
    if (!cfg?.secret || req.headers.get('x-cron-secret') !== cfg.secret) return json({ ok: false, erro: 'não autorizado' }, 401)

    const url = new URL(req.url)
    const hoje = diaSP()
    let ini = url.searchParams.get('ini') ?? '', fim = url.searchParams.get('fim') ?? ''
    if (!ISO.test(ini) || !ISO.test(fim)) {
      const dias = Math.min(31, Math.max(1, Number(url.searchParams.get('dias')) || 2))
      fim = hoje; ini = somaDias(hoje, -(dias - 1))
    }
    if (fim > hoje) fim = hoje
    if (ini > fim) return json({ ok: false, erro: 'ini depois de fim' }, 400)
    if (somaDias(ini, 31) <= fim) ini = somaDias(fim, -30)

    // 1. contas de anúncio
    const filtro = (Deno.env.get('META_CONTAS') ?? '').split(',').map(digits).filter(Boolean)
    const todas = await graphTudo('/me/adaccounts', { fields: 'account_id,name,currency,account_status,timezone_name' })
    const contas = todas.filter((c) => !filtro.length || filtro.includes(String(c.account_id)))
    const { data: jaTem } = await admin.from('meta_contas').select('id, entra_faturamento')
    const decisao = new Map((jaTem ?? []).map((c: any) => [c.id, c.entra_faturamento]))
    const agora = new Date().toISOString()
    const linhasConta = contas.map((c) => ({
      id: String(c.account_id), nome: c.name ?? '', moeda: c.currency ?? 'USD', fuso: c.timezone_name ?? null, status: c.account_status ?? null,
      // conta nova: entra no Faturamento se for em dólar; conta que já existe: mantém o que foi escolhido na tela
      entra_faturamento: decisao.get(String(c.account_id)) ?? (c.currency === 'USD'),
      atualizado_em: agora,
    }))
    if (linhasConta.length) {
      const { error } = await admin.from('meta_contas').upsert(linhasConta, { onConflict: 'id' })
      if (error) throw new Error('meta_contas: ' + error.message)
    }

    // 2. gasto por anúncio e dia, conta por conta
    let linhas = 0
    const erros: string[] = []
    for (const c of contas) {
      try {
        const rows = await graphTudo(`/act_${c.account_id}/insights`, {
          level: 'ad', time_increment: '1',
          time_range: JSON.stringify({ since: ini, until: fim }),
          fields: 'date_start,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,spend,impressions,inline_link_clicks',
        })
        const reg = rows.filter((r) => r.ad_id).map((r) => ({
          dia: r.date_start, anuncio_id: String(r.ad_id), anuncio_nome: r.ad_name ?? '',
          conjunto_id: r.adset_id ? String(r.adset_id) : null, conjunto_nome: r.adset_name ?? '',
          campanha_id: String(r.campaign_id), campanha_nome: r.campaign_name ?? '',
          conta_id: String(c.account_id), moeda: c.currency ?? 'USD',
          gasto: Math.round((Number(r.spend) || 0) * 100) / 100,
          impressoes: Number(r.impressions) || 0, cliques: Number(r.inline_link_clicks) || 0,
          atualizado_em: agora,
        }))
        for (let i = 0; i < reg.length; i += 500) {
          const { error } = await admin.from('meta_gasto').upsert(reg.slice(i, i + 500), { onConflict: 'dia,anuncio_id' })
          if (error) throw new Error(error.message)
        }
        linhas += reg.length
      } catch (e) {
        erros.push(`${c.name ?? c.account_id}: ${(e as Error).message}`)
      }
    }

    // 3. Faturamento: "Gasto US$" de cada dia = soma das contas em dólar marcadas para entrar
    const { data: totais, error: eTot } = await admin.from('meta_gasto_dia').select('dia, gasto_usd').gte('dia', ini).lte('dia', fim)
    if (eTot) throw new Error('meta_gasto_dia: ' + eTot.message)
    const { data: existentes } = await admin.from('fin_dias').select('dia, gasto_usd, cot_usd, gasto_fonte').gte('dia', ini).lte('dia', fim)
    const porDia = new Map((existentes ?? []).map((d: any) => [d.dia, d]))
    const faturamento: Record<string, string> = {}
    for (const t of totais ?? []) {
      const d: any = porDia.get(t.dia)
      const digitado = d && (d.gasto_fonte === 'manual' || (d.gasto_fonte == null && d.gasto_usd != null))
      if (digitado) { faturamento[t.dia] = 'digitado à mão, não mexi'; continue }
      const gasto = Number(t.gasto_usd) || 0
      if (!d && gasto <= 0) continue
      const row: Record<string, unknown> = { dia: t.dia, gasto_usd: gasto, gasto_fonte: 'meta', gasto_meta_em: agora, updated_at: agora }
      // cotação: hoje acompanha o dólar do momento; dia passado fica com a que já tinha (ou a do fechamento)
      if (!d?.cot_usd || t.dia === hoje) {
        const cot = await cotacaoUsd(t.dia, hoje).catch(() => null)
        if (cot) { row.cot_usd = Math.round(cot * 1e6) / 1e6; row.cot_em = agora }
      }
      const { error } = await admin.from('fin_dias').upsert(row, { onConflict: 'dia' })
      faturamento[t.dia] = error ? 'erro: ' + error.message : 'US$ ' + gasto.toFixed(2)
    }

    return json({ ok: !erros.length, ini, fim, contas: contas.length, linhas, faturamento, erros })
  } catch (e) {
    return json({ ok: false, erro: String((e as Error).message) }, 500)
  }
})
