// Função "rotinas-vigia" (colar no editor do painel do Supabase). Deixe 'Verify JWT' DESLIGADO.
// O cron (supabase/sql/55_saude_rotinas_vigia.sql) chama a cada 5 minutos com o header x-cron-secret.
// Olha a tabela public.rotinas e avisa no grupo do Telegram (settings.telegram_chat_id), numa mensagem só:
//   • rotina que deu erro na última execução;
//   • rotina que não rodou no horário esperado (a cada X min, ou nos horários do dia, com a tolerância);
//   • rotina que voltou ao normal.
// Avisa quando a situação muda e lembra a cada 24 h se o problema continuar. Rotina pausada (vigiar = false),
// silenciada ou que nunca mandou registro não gera aviso.
// O botão "Conferir Agora" da tela chama aqui com o login de quem está na Central.
// A regra de atraso é a mesma da tela (src/lib/rotinas.js): mude nos dois lugares.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-cron-secret', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const MIN = 60_000
const SP = -3 * 60 * MIN // São Paulo, sem horário de verão
const LEMBRAR_A_CADA = 24 * 60 * MIN

async function autorizado(req: Request) {
  const got = req.headers.get('x-cron-secret')
  if (got) {
    const env = Deno.env.get('CRON_SECRET')
    if (env) return got === env
    const { data } = await admin.from('cron_config').select('secret').eq('id', 1).single()
    return !!data?.secret && data.secret === got
  }
  const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!jwt) return false
  const { data } = await admin.auth.getUser(jwt)
  if (!data?.user) return false
  const { data: m } = await admin.from('team_members').select('user_id').eq('user_id', data.user.id).maybeSingle()
  return !!m
}

// ------------------------------------------------------------ mesma regra de src/lib/rotinas.js
/** horário mais recente em que a rotina já deveria ter rodado (com a tolerância), ou null */
function ultimoEsperado(r: any, now: number): number | null {
  const tol = (r.tolerancia_min ?? 15) * MIN
  if (r.a_cada_min) return now - r.a_cada_min * MIN - tol
  const hs: string[] = (r.horarios ?? []).filter((h: string) => /^\d{1,2}:\d{2}$/.test(h))
  if (!hs.length) return null
  const dias: number[] = r.dias?.length ? r.dias : [0, 1, 2, 3, 4, 5, 6]
  const spHoje = new Date(now + SP)
  let melhor: number | null = null
  for (let d = 0; d <= 8; d++) {
    const base = Date.UTC(spHoje.getUTCFullYear(), spHoje.getUTCMonth(), spHoje.getUTCDate() - d)
    if (!dias.includes(new Date(base).getUTCDay())) continue
    for (const h of hs) {
      const [hh, mm] = h.split(':').map(Number)
      const t = base + (hh * 60 + mm) * MIN - SP
      if (t + tol <= now && (melhor == null || t > melhor)) melhor = t
    }
    if (melhor != null) break
  }
  return melhor
}
function situacao(r: any, now: number) {
  if (!r.vigiar) return 'pausada'
  if (!r.ultima_em) return 'aguardando'
  if (r.ultima_ok === false) return 'erro'
  const esp = ultimoEsperado(r, now)
  if (esp == null) return 'ok'
  const ultima = new Date(r.ultima_em).getTime()
  // nos horários fixos, aceita a execução até 10 min antes do horário
  const limite = r.a_cada_min ? esp : esp - 10 * MIN
  return ultima < limite ? 'atrasada' : 'ok'
}
// ------------------------------------------------------------

const fmtHora = (iso: string | number) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
function esperado(r: any) {
  if (r.a_cada_min) return 'a cada ' + (r.a_cada_min >= 60 && r.a_cada_min % 60 === 0 ? r.a_cada_min / 60 + ' h' : r.a_cada_min + ' min')
  if (r.horarios?.length) return 'às ' + r.horarios.join(', ')
  return ''
}
function linha(r: any, sit: string, erros24: number, lembrete: boolean) {
  const nome = '<b>' + esc(r.nome || r.chave) + '</b>' + (r.maquina && r.maquina !== 'Supabase' ? ' (' + esc(r.ultima_maquina || r.maquina) + ')' : '')
  const ult = r.ultima_em ? fmtHora(r.ultima_em) : 'nunca'
  if (sit === 'erro') {
    return (lembrete ? '❌ Continua com erro: ' : '❌ Deu erro: ') + nome + '\n   ' + esc(String(r.ultima_msg ?? 'sem detalhe').slice(0, 240)) +
      '\n   Última vez: ' + ult + (erros24 > 1 ? ' · ' + erros24 + ' erros em 24 h' : '')
  }
  if (sit === 'atrasada') {
    return (lembrete ? '⏰ Continua parada: ' : '⏰ Não rodou no horário: ') + nome + '\n   Era para rodar ' + esperado(r) + '. A última vez foi ' + ult + '.'
  }
  return '✅ Voltou ao normal: ' + nome + ' (rodou ' + ult + ')'
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  try {
    if (!(await autorizado(req))) return json({ ok: false, erro: 'não autorizado' }, 401)
    const now = Date.now()
    const { data: rotinas, error } = await admin.from('rotinas').select('*')
    if (error) return json({ ok: false, erro: error.message }, 500)

    const desde = new Date(now - 24 * 60 * MIN).toISOString()
    const { data: errosDia } = await admin.from('rotinas_execucoes').select('rotina, vezes').eq('ok', false).gte('created_at', desde)
    const erros24: Record<string, number> = {}
    for (const e of errosDia ?? []) erros24[e.rotina] = (erros24[e.rotina] ?? 0) + (e.vezes ?? 1)

    const linhas: string[] = []
    const mudancas: { chave: string; sit: string }[] = []
    const contagem: Record<string, number> = {}
    for (const r of rotinas ?? []) {
      const sit = situacao(r, now)
      contagem[sit] = (contagem[sit] ?? 0) + 1
      if (sit === 'pausada' || sit === 'aguardando') continue
      const silenciada = r.silenciar_ate && new Date(r.silenciar_ate).getTime() > now
      const ruim = sit === 'erro' || sit === 'atrasada'
      const antes = r.alerta_situacao ?? 'ok'
      const mudou = sit !== antes
      const lembrete = !mudou && ruim && r.alerta_em && now - new Date(r.alerta_em).getTime() >= LEMBRAR_A_CADA
      if (!mudou && !lembrete) continue
      // voltou ao normal só é aviso se antes tinha avisado um problema
      const avisar = !silenciada && (ruim || (antes === 'erro' || antes === 'atrasada'))
      if (avisar) linhas.push(linha(r, sit, erros24[r.chave] ?? 0, !!lembrete))
      mudancas.push({ chave: r.chave, sit })
    }

    let telegram: boolean | null = null
    if (linhas.length) {
      const token = Deno.env.get('TELEGRAM_BOT_TOKEN')
      const { data: s } = await admin.from('settings').select('telegram_chat_id').eq('id', 1).maybeSingle()
      if (token && s?.telegram_chat_id) {
        const texto = '🩺 <b>Saúde das Rotinas</b>\n\n' + linhas.join('\n\n') + '\n\nDetalhes na Central: Saúde das Rotinas.'
        const r = await fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: s.telegram_chat_id, text: texto.slice(0, 4000), parse_mode: 'HTML', disable_web_page_preview: true }),
        })
        telegram = r.ok
      } else telegram = false
    }
    // só marca como avisado se a mensagem saiu (senão tenta de novo na próxima volta)
    if (telegram !== false) {
      for (const m of mudancas) await admin.from('rotinas').update({ alerta_situacao: m.sit, alerta_em: new Date(now).toISOString() }).eq('chave', m.chave)
    }
    return json({ ok: telegram !== false, situacoes: contagem, avisos: linhas.length, telegram, ...(telegram === false ? { erro: 'Telegram não configurado ou recusou a mensagem' } : {}) })
  } catch (e) {
    return json({ ok: false, erro: (e as Error).message }, 500)
  }
})
