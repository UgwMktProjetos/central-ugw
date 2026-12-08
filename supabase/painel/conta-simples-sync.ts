// Sincronização da Conta Simples (função "conta-simples-sync", colar no editor do painel do Supabase).
// Toda noite (00:10, horário de Brasília) puxa o extrato da conta dos últimos dias para public.fin_banco.
// Movimento novo já recebe a natureza pela regra da contraparte (public.fin_regras); o resto fica "A Classificar" na Central.
// Nunca muda a classificação de um movimento que já existe.
//
// Segredos (Edge Functions → Secrets): CONTA_SIMPLES_API_KEY e CONTA_SIMPLES_API_SECRET
//   (criados em ib.contasimples.com → Integrações → API Pública → Credenciais, só com leitura de extrato).
// Só aceita chamada do cron (header x-cron-secret = cron_config.secret). Deixe 'Verify JWT' DESLIGADO.
// Teste manual pelo SQL: select public.call_function('conta-simples-sync?dias=30');
import { createClient } from 'npm:@supabase/supabase-js@2.45.4'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const API = 'https://api.contasimples.com'
const UA = 'CentralUGW/1.0'
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })

const chaveDe = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim()
const spDate = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
const addMonth = (iso: string, n: number) => { const [y, m] = iso.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 10) }

async function token() {
  const key = Deno.env.get('CONTA_SIMPLES_API_KEY'), secret = Deno.env.get('CONTA_SIMPLES_API_SECRET')
  if (!key || !secret) throw new Error('Faltam os segredos CONTA_SIMPLES_API_KEY / CONTA_SIMPLES_API_SECRET')
  const r = await fetch(API + '/oauth/v1/access-token', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + btoa(key + ':' + secret), 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA },
    body: 'grant_type=client_credentials',
  })
  if (!r.ok) throw new Error('Conta Simples recusou o login (' + r.status + '): ' + (await r.text()).slice(0, 200))
  return (await r.json()).access_token as string
}

/** extrato da conta (PIX, TED, boletos, rendimento) entre duas datas, todas as páginas */
async function extrato(tk: string, ini: string, fim: string) {
  const out: any[] = []
  let next: string | null = null
  for (let i = 0; i < 100; i++) {
    const p = new URLSearchParams({ startDate: ini, endDate: fim, limit: '50', sorting: 'transactionDate:ASC', status: '2' })
    if (next) p.set('nextPageStartKey', next)
    let r = await fetch(API + '/statements/v1/banking?' + p, { headers: { Authorization: 'Bearer ' + tk, 'User-Agent': UA, Accept: 'application/json' } })
    if (r.status >= 500) { await new Promise((ok) => setTimeout(ok, 1500)); r = await fetch(API + '/statements/v1/banking?' + p, { headers: { Authorization: 'Bearer ' + tk, 'User-Agent': UA, Accept: 'application/json' } }) }
    if (!r.ok) throw new Error('Extrato (' + r.status + '): ' + (await r.text()).slice(0, 200))
    const j = await r.json()
    out.push(...(j.transactions ?? []))
    next = j.nextPageStartKey ?? null
    if (!next) break
  }
  return out
}

/** sinal do valor: a API não documenta o sinal; usa o sinal do brlAmount e, se vier positivo, o tipo do movimento */
function valorDe(t: any) {
  const v = Number(t.brlAmount ?? t.totalTransactionAmount ?? 0)
  if (v < 0) return v
  const tipo = chaveDe(t.transactionType?.description) + ' ' + chaveDe(t.transactionType?.subType)
  const saida = /ENVIAD|PAGAMENTO|DEBITO|SAQUE|TARIFA|COMPRA|TRANSFERENCIA ENVIADA|BOLETO PAGO|SAIDA/.test(tipo) && !/RECEBID|RECEBIMENTO|ESTORNO|DEVOLU/.test(tipo)
  return saida ? -Math.abs(v) : Math.abs(v)
}

Deno.serve(async (req) => {
  try {
    const { data: cfg } = await admin.from('cron_config').select('secret').eq('id', 1).single()
    if (!cfg?.secret || req.headers.get('x-cron-secret') !== cfg.secret) return json({ ok: false, erro: 'não autorizado' }, 401)
    const dias = Math.min(90, Math.max(1, Number(new URL(req.url).searchParams.get('dias')) || 3))
    const hoje = new Date()
    // a API NÃO inclui o endDate (testado em 02/12: pedir "até 01/12" trouxe só até 30/11), então pede até hoje = vem até ontem
    const fim = spDate(hoje)
    const ini = spDate(new Date(hoje.getTime() - dias * 86_400_000))
    const tk = await token()
    const txs = (await extrato(tk, ini, fim)).filter((t) => spDate(new Date(t.transactionDate)) < fim)

    const { data: regras } = await admin.from('fin_regras').select('*')
    const ids = txs.map((t) => 'cs-' + t.id)
    const { data: existentes } = ids.length ? await admin.from('fin_banco').select('id').in('id', ids) : { data: [] }
    const ja = new Set((existentes ?? []).map((x: any) => x.id))

    const novos: any[] = [], atualizar: any[] = []
    for (const t of txs) {
      const id = 'cs-' + t.id
      const valor = Math.round(valorDe(t) * 100) / 100
      if (!valor) continue
      const data = spDate(new Date(t.transactionDate))
      const tipo = t.transactionType?.description ?? ''
      const contraparte = t.sourceDestinationName ?? t.placeEstablishment ?? ''
      const base = { id, data, valor, tipo, contraparte, descricao: t.description ?? '', raw: t, updated_at: new Date().toISOString() }
      if (ja.has(id)) { atualizar.push(base); continue }
      const sentido = valor >= 0 ? 'entrada' : 'saida'
      const r = (regras ?? []).find((x: any) => x.chave === chaveDe(contraparte || tipo) && x.sentido === sentido)
      novos.push({
        ...base,
        natureza: r?.natureza ?? null, categoria: r?.categoria ?? null, socio: r?.socio ?? null,
        mes_ref: r?.natureza === 'distribuicao' ? addMonth(data.slice(0, 7) + '-01', -1) : null,
      })
    }
    if (novos.length) { const { error } = await admin.from('fin_banco').insert(novos); if (error) throw error }
    for (const a of atualizar) { const { id, ...rest } = a; await admin.from('fin_banco').update(rest).eq('id', id) }

    const { count } = await admin.from('fin_banco').select('id', { count: 'exact', head: true }).is('natureza', null)
    return json({ ok: true, periodo: ini + ' até antes de ' + fim, lidos: txs.length, novos: novos.length, classificados: novos.filter((n) => n.natureza).length, a_classificar: count ?? 0 })
  } catch (e) {
    return json({ ok: false, erro: (e as Error).message }, 500)
  }
})
