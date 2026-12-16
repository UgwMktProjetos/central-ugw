// Email Worker da Cloudflare (Workers & Pages → Create → "Hello World" → colar este código → Deploy).
// No domínio: Email → Email Routing → Routing rules → Catch-all → Send to a Worker → este Worker.
// Variável (Settings → Variables and Secrets, tipo Secret): EMAIL_SECRET = o mesmo valor de EMAIL_ENTRADA_SECRET no Supabase.
// Repassa para a função "email-entrada" da Central SÓ os e-mails de código (WhatsApp, Meta/Facebook/Instagram)
// e a confirmação de encaminhamento do Gmail. O resto é aceito e descartado em silêncio: assim os e-mails
// que o Gmail encaminha e não interessam à Central nunca voltam como "erro de encaminhamento".
const DESTINO = 'https://nbqyfxbadjmxjxwjxnud.supabase.co/functions/v1/email-entrada'

// remetente ou assunto que a Central quer receber
const INTERESSA = /whatsapp|facebookmail|facebook\.com|instagram|@meta\.com|\bmeta\b|forwarding-noreply@google\.com|encaminhamento do gmail|gmail forwarding confirmation/i

export default {
  async email(message, env) {
    const de = message.headers.get('from') || ''
    const assunto = message.headers.get('subject') || ''
    if (!INTERESSA.test(de + ' ' + assunto)) return // não é de código: descarta sem erro

    const raw = await new Response(message.raw).arrayBuffer()
    const r = await fetch(DESTINO, {
      method: 'POST',
      headers: { 'Content-Type': 'message/rfc822', 'x-email-secret': env.EMAIL_SECRET, 'x-para': message.to, 'x-de': message.from },
      body: raw,
    })
    // e-mail de código que a Central não conseguiu guardar: devolve erro temporário e o Gmail tenta de novo depois
    if (!r.ok) throw new Error('Central respondeu ' + r.status + ': ' + (await r.text()).slice(0, 200))
  },
}
