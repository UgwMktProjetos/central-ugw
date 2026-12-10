// Função "kiwify-pix" (colar no editor do painel do Supabase). Deixe 'Verify JWT' DESLIGADO.
// O cron (supabase/sql/57_pix_kiwify_cron.sql) chama a cada 5 minutos com o header x-cron-secret.
//
// Lê o extrato da Conta Digital Kiwify e grava em public.fin_pix cada Pix que ENTROU.
// Pix a partir do limite (fin_config.pix_limite, padrão R$ 100) é "alto": vai para o grupo do Telegram da Central
// e fica "A Conferir" no Financeiro → Banco. O motivo: o cliente digita o valor à mão e um zero a mais vira
// R$ 100 ou R$ 1.000; é preciso conferir e, se foi engano, devolver (devolver é sempre feito à mão, na Kiwify).
// É a mesma vigia que rodava no PC (Copiloto\pix-alto.js), agora na nuvem: não depende do PC ligado.
//
// Só LEITURA: a credencial da Kiwify usada tem só "ver saldo / ver conta / ver transações". Não move dinheiro.
//
// Segredos (Edge Functions → Secrets):
//   KIWIFY_ACCESS_ID   = o accessId da credencial (Copiloto\kiwify.json)
//   KIWIFY_PRIVATE_KEY = o conteúdo inteiro do arquivo Copiloto\kiwify-key (começa com -----BEGIN PRIVATE KEY-----)
//   TELEGRAM_BOT_TOKEN = já existe (o mesmo dos outros avisos)
//
// Testes manuais pelo SQL:
//   select public.call_function('kiwify-pix');                 -- uma leitura normal
//   select public.call_function('kiwify-pix?paginas=30');      -- puxa mais para trás (até 3.000 movimentos)
//   select public.call_function('kiwify-pix?seco=1');          -- só lê e responde, não grava nem avisa
// A resposta aparece em: select status_code, content from net._http_response order by id desc limit 1;
import { createClient } from 'npm:@supabase/supabase-js@2.45.4'
import * as ed from 'npm:@noble/ed25519@2.1.0'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const API = 'https://conta-public-api.kiwify.com'
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const spDate = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
const spHora = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
const brl = (v: number) => 'R$ ' + v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
/** CPF/CNPJ pela metade no Telegram (o grupo tem mais gente); inteiro fica só na Central */
const meioDoc = (d: string) => { const n = d.replace(/\D/g, ''); return n.length >= 11 ? '•••' + n.slice(3, n.length - 2).slice(0, 6) + '••' : '' }

async function cronOk(req: Request) {
  const got = req.headers.get('x-cron-secret')
  if (!got) return false
  const env = Deno.env.get('CRON_SECRET')
  if (env) return got === env
  const { data } = await admin.from('cron_config').select('secret').eq('id', 1).single()
  return !!data?.secret && data.secret === got
}

// ------------------------------------------------------------------ assinatura da Kiwify (Ed25519, prova de posse)
// A cada chamada assina "{uri}:{método}:{corpo}:{timestamp em ms}" com a chave privada e manda nos headers.
let semente: Uint8Array | null = null
function chavePrivada() {
  if (semente) return semente
  const pem = Deno.env.get('KIWIFY_PRIVATE_KEY')
  if (!pem) throw new Error('Falta o segredo KIWIFY_PRIVATE_KEY')
  // aceita colado com quebras de linha, numa linha só ou com "\n" escrito
  const b64 = pem.replace(/-----[^-]+-----/g, '').replace(/\\n/g, '').replace(/\s+/g, '')
  const der = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
  // PKCS#8 de uma chave Ed25519 tem 48 bytes: os 32 últimos são a semente da chave
  if (der.length !== 48) throw new Error('KIWIFY_PRIVATE_KEY não parece uma chave Ed25519 em PKCS#8 (' + der.length + ' bytes)')
  semente = der.slice(16)
  return semente
}
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

async function kiwifyGet(uri: string) {
  const accessId = Deno.env.get('KIWIFY_ACCESS_ID')
  if (!accessId) throw new Error('Falta o segredo KIWIFY_ACCESS_ID')
  const ts = String(Date.now())
  const sig = await ed.signAsync(new TextEncoder().encode(uri + ':GET::' + ts), chavePrivada())
  // base64URL, e não base64 comum: a Kiwify recusa o base64 comum com "Invalid signature format" (testado em 28/09 no PC)
  const r = await fetch(API + uri, {
    headers: { Accept: 'application/json', 'x-access-id': accessId, 'X-PoP-Signature': b64url(sig), 'X-PoP-Challenge': ts, 'X-PoP-Format': 'service-account' },
  })
  const txt = await r.text()
  if (!r.ok) throw new Error('Kiwify respondeu ' + r.status + ': ' + txt.slice(0, 200))
  return JSON.parse(txt)
}

/** só ENTRADA de Pix (a mesma regra da vigia do PC) */
const ehPixRecebido = (t: any) => t?.category === 'credit' && String(t?.type ?? '').toLowerCase().includes('pix')

function linhaDe(t: any, limite: number) {
  const v = t.details?.value ?? {}, s = v.sender ?? {}
  const valor = Math.round(Number(t.amount_in_cents) || 0) / 100
  const quando = t.completed_at || t.created_at
  return {
    id: 'kw-' + t.id,
    quando,
    dia: spDate(new Date(quando)),
    valor,
    nome: String(s.name || t.counterparty || ''),
    documento: String(s.document || ''),
    banco: String(s.bank || ''),
    chave: String(v.pix_key || ''),
    e2e: String(t.end_to_end_id || t.external_id || ''),
    descricao: String(t.description || v.message || ''),
    situacao: String(t.status || ''),
    alto: valor >= limite,
  }
}

Deno.serve(async (req) => {
  try {
    if (!(await cronOk(req))) return json({ ok: false, erro: 'não autorizado' }, 401)
    const url = new URL(req.url)
    const paginas = Math.min(100, Math.max(1, Number(url.searchParams.get('paginas')) || 4))
    const seco = url.searchParams.get('seco') === '1'
    const forcar = url.searchParams.has('paginas') // pediu N páginas: lê todas, mesmo achando Pix já gravados

    const [{ data: cfg }, { count: antes }] = await Promise.all([
      admin.from('fin_config').select('pix_limite').eq('id', 1).maybeSingle(),
      admin.from('fin_pix').select('id', { count: 'exact', head: true }),
    ])
    const limite = Number(cfg?.pix_limite) || 100
    const primeira = !antes // tabela vazia: grava tudo, mas não avisa nada (senão chegariam de uma vez os Pix altos antigos)

    // lê do mais novo para o mais antigo, até achar uma página em que todos os Pix já estavam gravados
    const achados: any[] = []
    let cursor: string | null = null, lidos = 0, pags = 0
    for (; pags < paginas; ) {
      const j = await kiwifyGet('/v1/transactions?limit=100' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''))
      pags++
      const trans: any[] = j.transactions ?? []
      lidos += trans.length
      const pix = trans.filter(ehPixRecebido).map((t) => linhaDe(t, limite)).filter((p) => p.valor > 0 && p.quando)
      if (pix.length) {
        const { data: ja } = await admin.from('fin_pix').select('id').in('id', pix.map((p) => p.id))
        const jaSet = new Set((ja ?? []).map((x: any) => x.id))
        const novos = pix.filter((p) => !jaSet.has(p.id))
        achados.push(...novos)
        if (!novos.length && !primeira && !forcar) break
      }
      cursor = j.next_cursor ?? null
      if (!cursor || !trans.length) break
    }

    if (seco) return json({ ok: true, seco: true, limite, paginas_lidas: pags, movimentos_lidos: lidos, pix_novos: achados.length, altos_novos: achados.filter((p) => p.alto).map((p) => ({ valor: p.valor, quando: p.quando })) })

    if (achados.length) {
      const agora = new Date().toISOString()
      const rows = achados.map((p) => (primeira ? { ...p, avisado_em: agora } : p))
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await admin.from('fin_pix').upsert(rows.slice(i, i + 500), { onConflict: 'id', ignoreDuplicates: true })
        if (error) throw error
      }
    }

    // aviso no Telegram: Pix altos das últimas 12h que ainda não foram avisados (se o envio falhar, tenta de novo em 5 min)
    let avisados = 0, avisoErro: string | null = null
    const desde = new Date(Date.now() - 12 * 3600_000).toISOString()
    const { data: pend } = await admin.from('fin_pix').select('*').eq('alto', true).is('avisado_em', null).gte('quando', desde).order('quando')
    if (pend?.length) {
      const token = Deno.env.get('TELEGRAM_BOT_TOKEN')
      const { data: s } = await admin.from('settings').select('telegram_chat_id').eq('id', 1).maybeSingle()
      if (!token || !s?.telegram_chat_id) avisoErro = 'Telegram não configurado'
      else {
        const linhas = pend.slice(0, 15).map((p: any) => {
          const doc = meioDoc(p.documento)
          return `💰 <b>${esc(brl(Number(p.valor)))}</b> às ${esc(spHora(p.quando))}\n   de ${esc(p.nome || 'desconhecido')}${doc ? ' (' + esc(doc) + ')' : ''}${p.banco ? ' · ' + esc(p.banco) : ''}`
        })
        if (pend.length > 15) linhas.push(`… e mais ${pend.length - 15}`)
        const titulo = pend.length === 1 ? '🚨 <b>Pix alto recebido</b> · Conta Kiwify' : `🚨 <b>${pend.length} Pix altos recebidos</b> · Conta Kiwify`
        const html = [titulo, '', ...linhas, '', `Confira se foi intencional. Na Central: Financeiro → Banco → Pix da Kiwify (marque "Conferido").`].join('\n')
        const r = await fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: s.telegram_chat_id, text: html, parse_mode: 'HTML', disable_web_page_preview: true }),
        })
        if (r.ok) {
          await admin.from('fin_pix').update({ avisado_em: new Date().toISOString() }).in('id', pend.map((p: any) => p.id))
          avisados = pend.length
        } else avisoErro = 'Telegram respondeu ' + r.status + ': ' + (await r.text()).slice(0, 200)
      }
    }

    return json({
      ok: !avisoErro, primeira_leitura: primeira, limite, paginas_lidas: pags, movimentos_lidos: lidos,
      pix_novos: achados.length, altos_novos: achados.filter((p) => p.alto).length, avisados, ...(avisoErro ? { erro: avisoErro } : {}),
    }, avisoErro ? 500 : 200)
  } catch (e) {
    return json({ ok: false, erro: (e as Error).message }, 500)
  }
})
