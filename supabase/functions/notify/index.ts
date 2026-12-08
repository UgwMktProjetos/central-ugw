// Alerta imediato — chamado pelo trigger do banco a cada evento de desconexão/banimento.
import { admin, broadcast, checkCron, getSettings, json, sendPushAll } from '../_shared/common.ts'

const REASONS: Record<string, string> = {
  volume: 'Volume de disparos', denuncias: 'Denúncias', chip_novo: 'Chip novo', conteudo: 'Conteúdo', desconhecido: 'Desconhecido',
}

Deno.serve(async (req) => {
  if (!(await checkCron(req))) return json({ error: 'unauthorized' }, 401)
  const { event_id } = await req.json()
  const { data: ev } = await admin.from('events').select('*').eq('id', event_id).single()
  if (!ev) return json({ error: 'event not found' }, 404)
  const { data: chip } = await admin.from('chips').select('nickname').eq('id', ev.chip_id).maybeSingle()
  const s = await getSettings()

  const isBan = ev.type === 'banned'
  const name = chip?.nickname ? `${chip.nickname} · ` : ''
  // cor pela plataforma: queda na Leona = vermelho, queda no Chip Flow = amarelo
  const cf = ev.platform === 'Chip Flow'
  const title = (cf ? '🟡' : '🔴') + (isBan ? ' Chip BANIDO' : ' Chip DESCONECTADO') + (cf ? ' no Chip Flow' : ' na Leona')
  const body = `${name}${ev.number} — ${ev.platform}${ev.offer ? ` — oferta: ${ev.offer}` : ''}` +
    (isBan && ev.payload?.reason ? ` — motivo: ${REASONS[ev.payload.reason] ?? ev.payload.reason}` : '') +
    ` (por ${ev.actor_name})`

  await sendPushAll({ title, body, tag: `chip-${ev.chip_id}`, url: `/?chip=${ev.chip_id}`, urgent: true })
  await broadcast(s, `${title}: ${ev.number}`, `${title}\n${body}`, `<b>${title}</b>\n${body}`)
  return json({ ok: true })
})
