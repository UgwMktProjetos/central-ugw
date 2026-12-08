// Receptor de webhooks do Chip Flow (função "chipflow-webhook", colar no editor do painel do Supabase).
// Guarda todo evento em chipflow_events e, em chip.disconnected / chip.banned COM assinatura válida,
// faz na hora o mesmo que a sincronização de 3 em 3 minutos: chip do Estoque que caiu → Desconectados (gera o aviso).
// Ativos (Leona), Em análise e Descartados não mudam.
// Assinatura: X-ChipFlow-Signature = v1=HMAC_SHA256(segredo, timestamp + "." + corpo_raw)
// Segredos (um por conta do Chip Flow): CHIPFLOW_WEBHOOK_SECRET (Vinícius) e CHIPFLOW_WEBHOOK_SECRET_UGW.
// No painel, deixe "Verify JWT" DESLIGADO nesta função (o Chip Flow não manda login do Supabase).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
const digits = (s: unknown) => String(s ?? '').replace(/\D/g, '')
function phoneKey(raw: string) {
  let d = digits(raw)
  if (d.length >= 12 && d.startsWith('55')) d = d.slice(2)
  return d.length >= 10 ? d.slice(0, 2) + d.slice(-8) : d
}
const SECRETS = ['CHIPFLOW_WEBHOOK_SECRET', 'CHIPFLOW_WEBHOOK_SECRET_UGW']
const TOKENS = ['CHIPFLOW_TOKEN_VINICIUS', 'CHIPFLOW_TOKEN_UGW']
const QUEDAS = ['chip.disconnected', 'chip.banned']

async function hmacHex(key: string, msg: string) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg))
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Telefone do chip do evento: vem no corpo ou, se não vier, busca pelo id na API */
async function phoneOf(body: any) {
  const d = body?.data ?? {}
  const inst = d.instance ?? d.chip ?? d
  let jid = inst.remote_jid ?? d.remote_jid ?? null
  let name = inst.name ?? d.name ?? null
  const id = inst.id ?? d.instance_id ?? d.chip_id ?? null
  if (!jid && id) for (const t of TOKENS) {
    const k = Deno.env.get(t)
    if (!k) continue
    const r = await fetch('https://api.chipflow.com.br/v1/instances/' + id, { headers: { 'X-API-Key': k, Accept: 'application/json' } })
    if (r.ok) { const j = await r.json(); jid = j.remote_jid ?? null; name = name ?? j.name; break }
  }
  const p = digits(String(jid ?? '').split('@')[0])
  return { phone: p.length >= 10 ? p : null, name, id }
}

async function agir(event: string, body: any) {
  const { phone, name } = await phoneOf(body)
  if (!phone) return 'sem telefone (chip ainda não pareado?)'
  const { data: chips, error } = await admin.from('chips').select('id, number, nickname, status, platform')
  if (error) throw new Error(error.message)
  const c = (chips ?? []).find((x) => phoneKey(x.number) === phoneKey(phone))
  if (!c) return 'número não está no app (' + (name ?? '') + ')'
  if (c.status !== 'estoque') return 'ignorado: ' + (c.nickname || name) + ' está em ' + c.status
  const patch: Record<string, unknown> = { status: 'desconectado', platform: 'Chip Flow', operation: '' }
  if (event === 'chip.banned') patch.ban_note = 'Banido pelo WhatsApp (aviso do Chip Flow)'
  const { error: e } = await admin.from('chips').update(patch).eq('id', c.id)
  if (e) throw new Error(e.message)
  return (event === 'chip.banned' ? 'banido → Desconectados: ' : 'caiu → Desconectados: ') + (c.nickname || name)
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('ok')
  const raw = await req.text()
  const headers = Object.fromEntries([...req.headers].filter(([k]) => !/^(authorization|apikey|cookie)$/i.test(k)))
  const sigHeader = req.headers.get('x-chipflow-signature') ?? ''
  const parts: Record<string, string> = {}
  for (const p of sigHeader.split(/[,;\s]+/).filter(Boolean)) { const i = p.indexOf('='); if (i > 0) parts[p.slice(0, i)] = p.slice(i + 1) }
  const ts = req.headers.get('x-chipflow-timestamp') ?? parts.t ?? ''
  let ok: boolean | null = null
  for (const name of SECRETS) {
    const secret = Deno.env.get(name)
    if (!secret || !parts.v1) continue
    ok = false
    // formato da doc (timestamp + "." + corpo); também aceita segredo sem prefixo e corpo puro
    const v1 = parts.v1.toLowerCase()
    for (const key of [secret, secret.replace(/^[a-z]+_/i, '')]) {
      for (const msg of [ts + '.' + raw, raw]) if ((await hmacHex(key, msg)) === v1) { ok = true; break }
      if (ok) break
    }
    if (ok) break
  }
  // rejeita reenvio de evento antigo (mais de 15 min)
  const fresh = !ts || Math.abs(Date.now() - Number(ts) * 1000) < 15 * 60_000
  let body: any = null
  try { body = JSON.parse(raw) } catch { body = { raw: raw.slice(0, 20000) } }
  const event = body?.event ?? body?.type ?? req.headers.get('x-chipflow-event') ?? null
  const delivery = req.headers.get('x-chipflow-delivery') ?? body?.id ?? null

  // o Chip Flow repete a entrega se falhar: não processa a mesma duas vezes
  if (delivery) {
    const { data: dup } = await admin.from('chipflow_events').select('id')
      .eq('headers->>x-chipflow-delivery', delivery).eq('body->>created_at', String(body?.created_at ?? '')).limit(1)
    if (dup?.length) return json({ received: true, duplicate: true })
  }
  let acao: string | null = null
  if (QUEDAS.includes(event)) {
    if (ok !== true) acao = 'não aplicado: assinatura ' + (ok === null ? 'sem segredo salvo' : 'inválida')
    else if (!fresh) acao = 'não aplicado: evento antigo'
    else { try { acao = await agir(event, body) } catch (e) { acao = 'erro: ' + (e as Error).message } }
  }
  const { error } = await admin.from('chipflow_events').insert({ event, signature_ok: ok, headers, body, acao })
  if (error) return json({ error: error.message }, 500)
  return json({ received: true, acao })
})
