// Recebe webhooks de conexão/desconexão enviados pela Leona ou Chip Flow.
// URL para cadastrar na plataforma:
//   https://<PROJECT_REF>.supabase.co/functions/v1/connection-webhook?platform=leona&secret=<WEBHOOK_SECRET>
//   (platform=chipflow para o Chip Flow)
// Publique com: supabase functions deploy connection-webhook --no-verify-jwt
import { admin, digits, json } from '../_shared/common.ts'
import { normalizeConn } from '../_shared/platforms.ts'

Deno.serve(async (req) => {
  const url = new URL(req.url)
  if (url.searchParams.get('secret') !== Deno.env.get('WEBHOOK_SECRET')) return json({ error: 'unauthorized' }, 401)
  const platform = url.searchParams.get('platform') === 'chipflow' ? 'Chip Flow' : 'Leona'

  let body: any = {}
  try { body = await req.json() } catch { /* vazio */ }
  const items = Array.isArray(body) ? body : [body.data ?? body.connection ?? body]
  const out = []

  for (const item of items) {
    const c = normalizeConn(item)
    let q = admin.from('chips').select('id, number, status, connection_ref').eq('platform', platform)
    q = c.ref ? q.or(`connection_ref.eq.${c.ref},number.ilike.%${c.number.slice(-8) || '___'}%`) : q.ilike('number', `%${c.number.slice(-8)}%`)
    const { data: chips } = await q
    const chip = (chips ?? []).find((x) => (c.ref && x.connection_ref === c.ref) || (c.number && digits(x.number).endsWith(c.number.slice(-10))))
    if (!chip) { out.push({ ...c, raw: undefined, matched: false }); continue }
    if (!c.connected && chip.status === 'ativo') {
      await admin.from('chips').update({ status: 'desconectado' }).eq('id', chip.id)
    } else if (c.connected && chip.status === 'desconectado') {
      await admin.from('chips').update({ status: 'ativo' }).eq('id', chip.id)
    }
    out.push({ id: chip.id, connected: c.connected, matched: true })
  }
  return json({ ok: true, results: out })
})
