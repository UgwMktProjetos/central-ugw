// Email Worker da Cloudflare (Workers & Pages → Create → "Hello World" → colar este código → Deploy).
// No domínio: Email → Email Routing → Routing rules → Catch-all → Send to a Worker → este Worker.
// Variável (Settings → Variables and Secrets, tipo Secret): EMAIL_SECRET = o mesmo valor de EMAIL_ENTRADA_SECRET no Supabase.
// Repassa o e-mail bruto para a função "email-entrada" da Central, que guarda e acha o código.
const DESTINO = 'https://nbqyfxbadjmxjxwjxnud.supabase.co/functions/v1/email-entrada'

export default {
  async email(message, env) {
    const raw = await new Response(message.raw).arrayBuffer()
    const r = await fetch(DESTINO, {
      method: 'POST',
      headers: { 'Content-Type': 'message/rfc822', 'x-email-secret': env.EMAIL_SECRET, 'x-para': message.to, 'x-de': message.from },
      body: raw,
    })
    // se a Central falhar, a Cloudflare devolve o e-mail com erro temporário e o remetente tenta de novo depois
    if (!r.ok) throw new Error('Central respondeu ' + r.status + ': ' + (await r.text()).slice(0, 200))
  },
}
