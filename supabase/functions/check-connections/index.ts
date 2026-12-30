// Sincronização de conexões — chamada pelo pg_cron a cada minuto.
// Respeita settings.check_interval_min.
//
// Leona (Operação Vinícius e Operação UGW): a aba Ativos espelha o que está CONECTADO em cada conta.
//   • número conectado na Leona            → fica/volta para Ativos (se não existir no app, é criado)
//   • número desconectado na Leona         → Ativos vira Desconectados
//   • número que saiu da conta da Leona    → Ativos vira Desconectados
// Números que não estão em nenhuma conta da Leona (estoque, robô afiliado, API…) não são tocados.
// Cada mudança de status passa pelo trigger do banco, que grava o histórico e dispara o alerta.
import { admin, checkCron, digits, getSettings, json } from '../_shared/common.ts'
import { fetchChipFlowConnections, fetchLeonaConnections, fullPhone, LEONA_OPERATIONS, matchChip, phoneKey } from '../_shared/platforms.ts'

Deno.serve(async (req) => {
  if (!(await checkCron(req))) return json({ error: 'unauthorized' }, 401)
  // relatório na hora, para teste: ...check-connections?report=1
  if (new URL(req.url).searchParams.get('report') === '1') {
    const { data: st } = await admin.from('settings').select('*').eq('id', 1).single()
    return json(await dailyReport(st, true))
  }
  const s = await getSettings()
  const force = new URL(req.url).searchParams.get('force') === '1'
  const due = !s?.last_check_at || Date.now() - new Date(s.last_check_at).getTime() >= (s.check_interval_min - 0.25) * 60_000
  if (!due && !force) return json({ skipped: true })
  await admin.from('settings').update({ last_check_at: new Date().toISOString() }).eq('id', 1)

  const result: Record<string, unknown> = {}

  if (s?.leona_monitor) {
    for (const op of LEONA_OPERATIONS) {
      const token = Deno.env.get(op.secret)
      if (!token) { result[op.label] = `sem token (${op.secret})`; continue }
      try { result[op.label] = await syncLeona(op.label, token) } catch (e) { result[op.label] = `erro: ${e.message}` }
    }
  }

  if (s?.chipflow_monitor) {
    try {
      const conns = await fetchChipFlowConnections()
      if (!conns) result['Chip Flow'] = 'sem API configurada'
      else {
        const { data: chips } = await admin.from('chips').select('id, number, connection_ref, status')
          .eq('platform', 'Chip Flow').in('status', ['ativo', 'desconectado'])
        let down = 0, up = 0
        for (const chip of chips ?? []) {
          const c = matchChip(chip, conns)
          const connected = c ? c.connected : false
          if (chip.status === 'ativo' && !connected) { await setStatus(chip.id, 'desconectado'); down++ }
          else if (chip.status === 'desconectado' && connected) { await setStatus(chip.id, 'ativo'); up++ }
        }
        result['Chip Flow'] = { checked: chips?.length ?? 0, down, up }
      }
    } catch (e) { result['Chip Flow'] = `erro: ${e.message}` }
  }
  try { result['Parados em análise'] = await checkStuck(s) } catch (e) { result['Parados em análise'] = 'erro: ' + (e as Error).message }
  try { const r = await dailyReport(s); if (r) result['Relatório diário'] = r } catch (e) { result['Relatório diário'] = 'erro: ' + (e as Error).message }
  return json(result)
})

// ---------------------------------------------------------------------------
// Aviso de números parados em análise
// Em análise há mais de X horas (Ajustes; padrão 30h) sem reconectar na Leona → mensagem no Telegram
// listando todos. Avisa quando um número novo passa do prazo e relembra a cada 24h enquanto houver algum.
// ---------------------------------------------------------------------------
const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
function fmtPhone(n: string) {
  const d = digits(n)
  return d.length === 13 ? '+' + d.slice(0, 2) + ' (' + d.slice(2, 4) + ') ' + d.slice(4, 9) + '-' + d.slice(9) : d
}

async function sendTelegram(chatId: string, html: string) {
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN')
  if (!token || !chatId) return false
  const res = await fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text: html, parse_mode: 'HTML', disable_web_page_preview: true }),
  })
  if (!res.ok) throw new Error('Telegram HTTP ' + res.status + ': ' + (await res.text()).slice(0, 150))
  return true
}

async function checkStuck(s: any) {
  const hours = Number(s?.analysis_alert_hours) || 30
  const limit = new Date(Date.now() - hours * 3600_000).toISOString()
  const { data: rows, error } = await admin.from('chips')
    .select('id, number, nickname, operation, status_changed_at, analysis_submitted_at, stuck_alerted_at')
    .eq('status', 'em_analise')
  if (error) throw new Error(error.message)
  const since = (c: any) => c.analysis_submitted_at || c.status_changed_at
  const stuck = (rows ?? []).filter((c) => since(c) && since(c) <= limit)
    .sort((a, b) => since(a).localeCompare(since(b)))
  if (!stuck.length) return { parados: 0 }

  const novos = stuck.filter((c) => !c.stuck_alerted_at)
  const lembrete = !s?.stuck_reminded_at || Date.now() - new Date(s.stuck_reminded_at).getTime() >= 24 * 3600_000
  if (!novos.length && !lembrete) return { parados: stuck.length, enviado: false }

  const linhas = stuck.map((c) => {
    const h = Math.floor((Date.now() - new Date(since(c)).getTime()) / 3600_000)
    const tempo = h >= 48 ? Math.floor(h / 24) + ' dias' : h + 'h'
    return '• <b>' + esc(c.nickname || 'Sem nome') + '</b> — ' + fmtPhone(c.number) + (c.operation ? ' — ' + esc(c.operation) : '') + ' — há ' + tempo
  })
  const html = '⏰ <b>' + stuck.length + ' número(s) parado(s) em análise há mais de ' + hours + 'h</b>\n' +
    'Ainda não reconectaram na Leona:\n\n' + linhas.join('\n') +
    '\n\n❓ Algum deles já voltou ou teve resposta? Se não, reenviem a análise ou descartem o número no app.'
  const sent = await sendTelegram(s?.telegram_chat_id, html)
  if (!sent) return { parados: stuck.length, enviado: false, motivo: 'Telegram não configurado' }

  const now = new Date().toISOString()
  if (novos.length) await admin.from('chips').update({ stuck_alerted_at: now }).in('id', novos.map((c) => c.id))
  await admin.from('settings').update({ stuck_reminded_at: now }).eq('id', 1)
  return { parados: stuck.length, novos: novos.length, enviado: true }
}

// ---------------------------------------------------------------------------
// Relatório diário (Telegram), todo dia na hora de Ajustes (padrão 07h, horário de Brasília),
// mesmo que nada tenha caído: quedas das últimas 24h, quem está desconectado agora e quem aguarda análise,
// sempre dizendo se é Chip Flow ou Leona (e de qual operação).
// ---------------------------------------------------------------------------
const TZ = 'America/Sao_Paulo'
const spHour = (d = new Date()) => Number(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' }).format(d))
const spDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d) // AAAA-MM-DD
const spShort = (iso: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
const origem = (c: any) => c.platform === 'Chip Flow' ? 'Chip Flow' : 'Leona — ' + (c.operation || 'operação não identificada')
const desde = (iso: string) => {
  const h = Math.floor((Date.now() - new Date(iso).getTime()) / 3600_000)
  return h >= 48 ? Math.floor(h / 24) + ' dias' : h + 'h'
}
function lista(items: string[], max = 30) {
  return items.slice(0, max).join('\n') + (items.length > max ? '\n… e mais ' + (items.length - max) : '')
}

async function buildDailyReport() {
  const since24 = new Date(Date.now() - 24 * 3600_000).toISOString()
  const [{ data: chips, error: e1 }, { data: evs, error: e2 }] = await Promise.all([
    admin.from('chips').select('id, number, nickname, status, platform, operation, status_changed_at, analysis_submitted_at'),
    admin.from('events').select('chip_id, number, platform, created_at').eq('type', 'disconnected').gte('created_at', since24).order('created_at'),
  ])
  if (e1) throw new Error(e1.message)
  if (e2) throw new Error(e2.message)
  const byId = new Map((chips ?? []).map((c: any) => [c.id, c]))
  const nome = (c: any) => '<b>' + esc(c?.nickname || 'Sem nome') + '</b> — ' + fmtPhone(c?.number ?? '')
  const of = (st: string) => (chips ?? []).filter((c: any) => c.status === st)

  const ativos = of('ativo')
  const contar = (arr: any[]) => {
    const n: Record<string, number> = {}
    for (const c of arr) { const k = c.platform === 'Chip Flow' ? 'Chip Flow' : (c.operation || 'Leona sem operação'); n[k] = (n[k] ?? 0) + 1 }
    return Object.entries(n).sort().map(([k, v]) => k + ': ' + v).join(' · ')
  }
  const quedas = (evs ?? []).map((e: any) => {
    const c = byId.get(e.chip_id) ?? { number: e.number, platform: e.platform }
    return '• ' + nome(c) + ' — ' + esc(origem(c)) + ' — caiu ' + spShort(e.created_at)
  })
  const desconectados = of('desconectado').sort((a: any, b: any) => a.status_changed_at.localeCompare(b.status_changed_at))
    .map((c: any) => '• ' + nome(c) + ' — ' + esc(origem(c)) + ' — há ' + desde(c.status_changed_at))
  const analise = of('em_analise').map((c: any) => ({ c, t: c.analysis_submitted_at || c.status_changed_at }))
    .sort((a: any, b: any) => a.t.localeCompare(b.t))
    .map(({ c, t }: any) => '• ' + nome(c) + ' — ' + esc(origem(c)) + ' — há ' + desde(t))

  const hoje = new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, weekday: 'long', day: '2-digit', month: '2-digit' }).format(new Date())
  return [
    '📋 <b>Relatório diário — ' + hoje + '</b>',
    '',
    '🟢 <b>Ativos: ' + ativos.length + '</b>' + (ativos.length ? '\n' + contar(ativos) : ''),
    '🔴 <b>Desconectados agora: ' + desconectados.length + '</b>',
    '🟡 <b>Aguardando análise: ' + analise.length + '</b>',
    '',
    '⚡ <b>Quedas nas últimas 24h (' + quedas.length + ')</b>',
    quedas.length ? lista(quedas) : 'Nenhum número caiu ✅',
    '',
    '🔴 <b>Desconectados agora</b>',
    desconectados.length ? lista(desconectados) : 'Nenhum ✅',
    '',
    '🟡 <b>Aguardando análise</b>',
    analise.length ? lista(analise) : 'Nenhum ✅',
  ].join('\n')
}

async function dailyReport(s: any, forcar = false) {
  const hour = Number.isFinite(Number(s?.daily_summary_hour)) ? Number(s.daily_summary_hour) : 7
  const today = spDate()
  if (!forcar && (spHour() !== hour || s?.last_summary_on === today)) return null
  const html = await buildDailyReport()
  const sent = await sendTelegram(s?.telegram_chat_id, html.length > 4000 ? html.slice(0, 3990) + '…' : html)
  if (!sent) return { enviado: false, motivo: 'Telegram não configurado' }
  if (!forcar) await admin.from('settings').update({ last_summary_on: today }).eq('id', 1)
  return { enviado: true }
}

async function setStatus(id: string, status: string, extra: Record<string, unknown> = {}) {
  const { error } = await admin.from('chips').update({ status, ...extra }).eq('id', id)
  if (error) throw new Error(error.message)
}

async function syncLeona(operation: string, token: string) {
  const conns = (await fetchLeonaConnections(token)).filter((c) => c.usable && c.number)
  const { data: chips, error } = await admin.from('chips').select('id, number, connection_ref, status, operation, platform')
  if (error) throw new Error(error.message)

  const byKey = new Map<string, any>()
  for (const chip of chips ?? []) byKey.set(phoneKey(chip.number), chip)

  let up = 0, down = 0, created = 0
  const seen = new Set<string>()
  for (const c of conns) {
    const key = phoneKey(c.number)
    seen.add(key)
    const chip = byKey.get(key)
    if (!chip) {
      const { error: e } = await admin.from('chips').insert({
        number: fullPhone(c.number), nickname: c.name, platform: 'Leona', operation,
        connection_ref: c.ref, offer: c.offer, status: c.connected ? 'ativo' : 'desconectado', activated_at: c.connected ? new Date().toISOString().slice(0, 10) : null,
      })
      if (e) throw new Error(e.message)
      created++
      continue
    }
    const link = { operation, platform: 'Leona', connection_ref: c.ref }
    // Conectou na Leona → ativo (regra do Vinícius). Exceção: na API oficial (meta_cloud) a Leona mostra
    // "conectado" mesmo com o número em análise, então um chip em análise/restrição na API oficial só volta à mão.
    const oficial = String((c.raw as any)?.api_provider ?? '') === 'meta_cloud'
    if (c.connected && chip.status !== 'ativo' && !(oficial && (chip.status === 'em_analise' || chip.status === 'restricao'))) { await setStatus(chip.id, 'ativo', link); up++ }
    else if (!c.connected && (chip.status === 'ativo' || chip.status === 'estoque')) { await setStatus(chip.id, 'desconectado', link); down++ }
    else if (chip.operation !== operation || chip.connection_ref !== c.ref) {
      await admin.from('chips').update(link).eq('id', chip.id)
    }
  }

  // ativos desta operação que sumiram da conta da Leona
  for (const chip of chips ?? []) {
    if (chip.operation === operation && chip.status === 'ativo' && !seen.has(phoneKey(chip.number))) {
      await setStatus(chip.id, 'desconectado'); down++
    }
  }
  return { conexoes: conns.length, conectadas: conns.filter((c) => c.connected).length, voltaram: up, cairam: down, novos: created }
}
