// Função "email-entrada" (colar no editor do painel do Supabase). Deixe 'Verify JWT' DESLIGADO.
// Recebe o e-mail bruto que o Email Worker da Cloudflare manda (domínio com Email Routing "Catch-all" → Worker),
// separa remetente / assunto / texto, acha o código (Meta / WhatsApp) e grava em public.email_mensagens.
// Gmail: cada Gmail da empresa encaminha (Configurações → Encaminhamento) para "<mesmo nome>@mailugw.online".
// A mensagem vai para a caixa do Gmail: acha pelo endereço, pelos cabeçalhos do encaminhamento ou pelo nome antes do @.
// Segredo (Edge Functions → Secrets): EMAIL_ENTRADA_SECRET — o mesmo valor da variável EMAIL_SECRET no Worker.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4'
import PostalMime from 'npm:postal-mime@2.3.2'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })

function plataformaDe(de = '', assunto = '') {
  const s = (de + ' ' + assunto).toLowerCase()
  if (/whatsapp/.test(s)) return 'whatsapp'
  if (/facebook|facebookmail|instagram|meta\.com|\bmeta\b/.test(s)) return 'meta'
  return 'outro'
}

// mesma regra do app (src/lib/emails.jsx): números dentro de links não são código
const semLinks = (s = '') => String(s ?? '').replace(/\bhttps?:\/\/[^\s<>"'`]+|\bwww\.[^\s<>"'`]+/gi, ' ')
function acharCodigo(assunto = '', texto = '') {
  assunto = semLinks(assunto); texto = semLinks(texto)
  const tudo = `${assunto}\n${texto}`
  const limpa = (c: string) => c.replace(/[\s-]/g, '')
  let m = tudo.match(/\bFB-(\d{5,8})\b/)
  if (m) return m[1]
  m = tudo.match(/(c[oó]digo|code|c[oó]d\.?|pin)[^0-9\n]{0,60}(\d{3}[ -]\d{3}|\d{4,8})\b/i)
  if (m) return limpa(m[2])
  m = assunto.match(/\b(\d{3}[ -]\d{3}|\d{4,8})\b/)
  if (m) return limpa(m[1])
  m = texto.match(/\b(\d{3}-\d{3}|\d{6})\b/)
  return m ? limpa(m[1]) : null
}

const semHtml = (h: string) => h.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, '').replace(/<br\s*\/?>|<\/p>|<\/div>|<\/tr>/gi, '\n')
  .replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"')
  .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()

Deno.serve(async (req) => {
  try {
    const secret = Deno.env.get('EMAIL_ENTRADA_SECRET')
    if (!secret || req.headers.get('x-email-secret') !== secret) return json({ ok: false, erro: 'não autorizado' }, 401)
    const raw = new Uint8Array(await req.arrayBuffer())
    const email = await PostalMime.parse(raw)
    const para = String(req.headers.get('x-para') || email.to?.[0]?.address || '').toLowerCase().trim()
    const de = String(req.headers.get('x-de') || email.from?.address || '').toLowerCase()
    const assunto = email.subject ?? ''
    const html = email.html ? String(email.html).slice(0, 300_000) : null
    const texto = (email.text?.trim() || (html ? semHtml(html) : '')).slice(0, 50_000)

    // endereços que podem ser a caixa de verdade: o de entrega, quem encaminhou (Gmail) e o "Para" original
    const achar = (v: unknown) => (String(v ?? '').toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) ?? [])
    const cab = (k: string) => (email.headers ?? []).filter((h: { key: string }) => h.key === k).map((h: { value: string }) => h.value).join(' ')
    const candidatos = [...new Set([para, ...achar(cab('x-forwarded-for')), ...(email.to ?? []).map((t: { address?: string }) => (t.address ?? '').toLowerCase()), ...achar(cab('delivered-to'))].filter(Boolean))]
    const { data: caixas } = await admin.from('email_caixas').select('id, endereco').in('endereco', candidatos)
    let caixa = candidatos.map((c) => caixas?.find((x) => x.endereco === c)).find(Boolean) ?? null
    if (!caixa && para.includes('@')) {
      // "leandro.moura1560@mailugw.online" → caixa "leandro.moura1560@gmail.com"
      const nome = para.split('@')[0]
      const { data: todas } = await admin.from('email_caixas').select('id, endereco').eq('arquivado', false)
      const mesmoNome = (todas ?? []).filter((x) => x.endereco.split('@')[0] === nome)
      if (mesmoNome.length === 1) caixa = mesmoNome[0]
    }
    const row = {
      caixa_id: caixa?.id ?? null, para: caixa?.endereco ?? para, de, de_nome: email.from?.name || null, assunto, texto, html,
      codigo: acharCodigo(assunto, texto), plataforma: plataformaDe(de + ' ' + (email.from?.name ?? ''), assunto),
      recebido_em: email.date ? new Date(email.date).toISOString() : new Date().toISOString(),
    }
    const { error } = await admin.from('email_mensagens').insert(row)
    if (error) throw error
    return json({ ok: true, para: row.para, codigo: row.codigo })
  } catch (e) {
    return json({ ok: false, erro: (e as Error).message }, 500)
  }
})
