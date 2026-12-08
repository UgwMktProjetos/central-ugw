// Resumo diário — o cron chama de hora em hora; só envia na hora configurada (fuso de São Paulo).
// Teste manual: POST .../functions/v1/daily-summary?force=1 com o header x-cron-secret.
import { admin, broadcast, checkCron, getSettings, json, sendPushAll } from '../_shared/common.ts'

const DAY = 86_400_000

Deno.serve(async (req) => {
  if (!(await checkCron(req))) return json({ error: 'unauthorized' }, 401)
  const s = await getSettings()
  const force = new URL(req.url).searchParams.get('force') === '1'
  const hourSP = Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hour12: false, timeZone: 'America/Sao_Paulo' }).format(new Date()))
  if (!force && hourSP !== s.daily_summary_hour) return json({ skipped: true, hourSP })

  const since = new Date(Date.now() - DAY).toISOString()
  const [{ data: dropEvents }, { data: chips }] = await Promise.all([
    admin.from('events').select('chip_id, number, platform, offer, type').in('type', ['disconnected', 'banned']).gte('created_at', since).order('created_at'),
    admin.from('chips').select('*'),
  ])
  // um chip que desconectou e depois foi banido conta uma vez (fica o último evento)
  const drops = [...new Map((dropEvents ?? []).map((e) => [e.chip_id, e])).values()]
  const all = chips ?? []
  const now = Date.now()
  const longAnalysis = all.filter((c) => c.status === 'em_analise' && c.analysis_submitted_at &&
    now - new Date(c.analysis_submitted_at).getTime() >= s.analysis_alert_days * DAY)
  const down = all.filter((c) => c.status === 'desconectado')
  const recharge = all.filter((c) => !['perdido'].includes(c.status) && c.recharge_due_at &&
    new Date(c.recharge_due_at).getTime() - now <= s.recharge_warn_days * DAY)

  const lines = [
    `📋 <b>Resumo diário — Central de Contingência</b>`,
    ``,
    `⬇️ Quedas nas últimas 24h: <b>${drops?.length ?? 0}</b>`,
    ...(drops ?? []).slice(0, 10).map((d) => `  • ${d.number} (${d.platform}) — ${d.type === 'banned' ? 'banido' : 'desconectado'}${d.offer ? ` · ${d.offer}` : ''}`),
    ``,
    `⏳ Em análise há ${s.analysis_alert_days}+ dias: <b>${longAnalysis.length}</b>`,
    ...longAnalysis.slice(0, 10).map((c) => `  • ${c.number} — ${Math.floor((now - new Date(c.analysis_submitted_at).getTime()) / DAY)} dias (reenviar)`),
    ``,
    `⚡ Desconectados aguardando ação: <b>${down.length}</b>`,
    ``,
    `💳 Recargas vencendo em até ${s.recharge_warn_days} dias: <b>${recharge.length}</b>`,
    ...recharge.slice(0, 10).map((c) => `  • ${c.number} — vence ${new Date(c.recharge_due_at + 'T12:00:00').toLocaleDateString('pt-BR')}`),
  ]
  const html = lines.join('\n')
  const text = html.replace(/<[^>]+>/g, '')

  await sendPushAll({
    title: '📋 Resumo diário',
    body: `${drops?.length ?? 0} quedas em 24h · ${down.length} desconectados · ${longAnalysis.length} análises atrasadas · ${recharge.length} recargas vencendo`,
    tag: 'daily-summary', url: '/',
  })
  await broadcast(s, 'Resumo diário — Central de Contingência', text, html)
  return json({ ok: true })
})
