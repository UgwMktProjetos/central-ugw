// Função "leona-erro" (colar no editor do painel do Supabase). Deixe 'Verify JWT' DESLIGADO.
// O Leona chama quando dá erro no fluxo: POST JSON com cabeçalho x-leona-key = segredo LEONA_ERRO_SECRET.
//   { "tipo": "pagamento_recusado", "valor": 97, "funil": "MELHORA DE FUNIL", "nome": "Maria", "telefone": "5511999998888" }
// Grava em public.leona_erros (aparece na hora na aba "Erros do Leona") e manda no grupo do Telegram.
// O botão "Enviar aviso de teste" da Central também chama aqui, com o login de quem está no app (sem a chave).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-leona-key', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const digits = (s: unknown) => String(s ?? '').replace(/\D/g, '')

// aceita nomes de campo diferentes (o Leona pode mandar em inglês ou com outro nome)
// variável do Leona que não foi trocada pelo valor (ex.: "{full_name}") conta como vazia
const vazia = (v: unknown) => /^\s*\{+\s*[\w.\- ]+\s*\}+\s*$/.test(String(v ?? ''))
const pega = (o: any, ...ks: string[]) => { for (const k of ks) if (o?.[k] != null && o[k] !== '' && !vazia(o[k])) return o[k]; return null }
function numero(v: unknown) {
  if (v == null || v === '') return null
  if (typeof v === 'number') return v
  let s = String(v).replace(/[^\d,.-]/g, '')
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.')
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}
const fmtPhone = (d: string) => d.length === 13 ? '+' + d.slice(0, 2) + ' (' + d.slice(2, 4) + ') ' + d.slice(4, 9) + '-' + d.slice(9) : d
const fmtMoney = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
// mesma regra do app (src/lib/leonaErros.jsx): "erro_pagamento_spei" → "Erro de Pagamento SPEI"
const SIGLAS = new Set(['spei', 'pix', 'oxxo', 'api', 'cpf', 'cnpj', 'curp', 'rfc', 'clabe', 'url', 'qr', 'id', 'sms', 'otp', 'mx', 'br', 'usd', 'brl', 'mxn', 'ia', 'crm', 'cep', 'ted', 'doc'])
const MINUSCULAS = new Set(['de', 'do', 'da', 'dos', 'das', 'e', 'o', 'a', 'os', 'as', 'em', 'no', 'na', 'nos', 'nas', 'para', 'pra', 'por', 'pelo', 'pela', 'com', 'sem', 'ao', 'aos', 'à', 'às', 'um', 'uma', 'ou', 'del', 'la', 'el', 'los', 'las', 'en', 'y', 'con', 'al', 'of', 'the', 'to', 'in', 'on', 'and'])
const ACENTOS: Record<string, string> = { nao: 'não', cartao: 'cartão', invalido: 'inválido', invalida: 'inválida', codigo: 'código', integracao: 'integração', cobranca: 'cobrança', transferencia: 'transferência', deposito: 'depósito', numero: 'número', conexao: 'conexão', sessao: 'sessão', transacao: 'transação', verificacao: 'verificação', validacao: 'validação', aprovacao: 'aprovação', automacao: 'automação', tecnica: 'técnica', tecnico: 'técnico', critico: 'crítico', critica: 'crítica', generico: 'genérico', generica: 'genérica', temporario: 'temporário', temporaria: 'temporária', pagina: 'página', usuario: 'usuário', periodo: 'período', credito: 'crédito', debito: 'débito', metodo: 'método', invalidos: 'inválidos', expiracao: 'expiração', conteudo: 'conteúdo', midia: 'mídia', audio: 'áudio', video: 'vídeo', endereco: 'endereço', saida: 'saída', reembolsavel: 'reembolsável' }
// "erro_desconhecido" vira "Erro Desconhecido" (sem "de" antes de adjetivo); "erro_pagamento" vira "Erro de Pagamento"
const SUBSTANTIVOS = new Set(['pedido', 'dado', 'dados', 'estado', 'resultado', 'mercado', 'contrato', 'chamado', 'conteudo', 'conteúdo', 'metodo', 'método', 'periodo', 'período', 'credito', 'crédito', 'debito', 'débito', 'agendamento', 'canal', 'sinal', 'portal', 'total', 'jornal', 'cliente', 'agente', 'parente'])
const adjetivo = (w: string) => !SUBSTANTIVOS.has(w) && (/(ido|ida|ado|ada|ivel|ível|ico|ica|oso|osa|ente|ante|al|eiro|eira)$/.test(w) || ['grave', 'geral', 'interno', 'interna', 'externo', 'externa', 'temporario', 'temporário', 'inesperado', 'desconhecido', 'generico', 'genérico'].includes(w))
function nomeTipo(t: string) {
  const p = String(t || 'erro').trim().toLowerCase().split(/[\s_\-.]+/).filter(Boolean)
  if (['erro', 'falha'].includes(p[0]) && p[1] && !MINUSCULAS.has(p[1]) && !adjetivo(p[1])) p.splice(1, 0, 'de')
  return p.map((w0, i) => { if (SIGLAS.has(w0)) return w0.toUpperCase(); const w = ACENTOS[w0] ?? w0; return i > 0 && MINUSCULAS.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1) }).join(' ')
}

async function sendTelegram(html: string) {
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN')
  const { data: s } = await admin.from('settings').select('telegram_chat_id').eq('id', 1).maybeSingle()
  if (!token || !s?.telegram_chat_id) return false
  const r = await fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: s.telegram_chat_id, text: html, parse_mode: 'HTML', disable_web_page_preview: true }),
  })
  return r.ok
}

async function autorizado(req: Request) {
  const secret = Deno.env.get('LEONA_ERRO_SECRET')
  if (secret && req.headers.get('x-leona-key') === secret) return { ok: true, teste: false }
  // teste pelo app: precisa ser alguém do time logado na Central
  const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!jwt) return { ok: false }
  const { data } = await admin.auth.getUser(jwt)
  if (!data?.user) return { ok: false }
  const { data: m } = await admin.from('team_members').select('user_id').eq('user_id', data.user.id).maybeSingle()
  return { ok: !!m, teste: true }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  try {
    const auth = await autorizado(req)
    if (!auth.ok) return json({ ok: false, erro: 'não autorizado' }, 401)
    let body: any = {}
    try { body = await req.json() } catch { return json({ ok: false, erro: 'mande JSON no corpo' }, 400) }
    if (Array.isArray(body)) body = body[0] ?? {}
    const lead = body.lead ?? body.contato ?? {}
    const row = {
      tipo: String(pega(body, 'tipo', 'type', 'erro', 'error', 'evento', 'event') ?? 'erro').trim().slice(0, 120),
      valor: numero(pega(body, 'valor', 'value', 'amount', 'preco', 'price')),
      funil: pega(body, 'funil', 'funnel', 'fluxo', 'flow') ? String(pega(body, 'funil', 'funnel', 'fluxo', 'flow')).slice(0, 200) : null,
      nome: (pega(body, 'nome', 'name', 'lead_nome', 'lead_name') ?? pega(lead, 'nome', 'name')) ? String(pega(body, 'nome', 'name', 'lead_nome', 'lead_name') ?? pega(lead, 'nome', 'name')).slice(0, 200) : null,
      telefone: digits(pega(body, 'telefone', 'phone', 'whatsapp', 'numero', 'lead_telefone', 'lead_phone') ?? pega(lead, 'telefone', 'phone', 'whatsapp')) || null,
      dados: body,
      teste: auth.teste || body.teste === true,
    }
    const { data: salvo, error } = await admin.from('leona_erros').insert(row).select('id').single()
    if (error) throw error

    const linhas = [
      `🚨 <b>Erro no Leona${row.teste ? ' (TESTE)' : ''}</b> — ${esc(nomeTipo(row.tipo))}`,
      row.funil && `Funil: <b>${esc(row.funil)}</b>`,
      (row.nome || row.telefone) && `Lead: ${esc(row.nome ?? '')}${row.telefone ? ' · ' + fmtPhone(row.telefone) : ''}`,
      row.valor != null && `Valor: <b>${fmtMoney(row.valor)}</b>`,
    ].filter(Boolean)
    let telegram = false
    try { telegram = await sendTelegram(linhas.join('\n')) } catch { telegram = false }
    await admin.from('leona_erros').update({ telegram_ok: telegram }).eq('id', salvo.id)
    return json({ ok: true, id: salvo.id, telegram })
  } catch (e) {
    return json({ ok: false, erro: (e as Error).message }, 500)
  }
})
