// Função "review-lembrete" (colar no editor do painel do Supabase). Deixe 'Verify JWT' DESLIGADO.
// O cron (supabase/sql/31_review_lembrete.sql) chama todo dia às 18h de São Paulo com o header x-cron-secret.
// Manda no grupo do Telegram quem ainda não fez o 📝 Review do Dia na Agenda. Se todos fizeram, não manda nada.
// Teste manual: POST .../functions/v1/review-lembrete?force=1 com o header x-cron-secret (manda mesmo se todos fizeram).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

async function cronOk(req: Request) {
  const got = req.headers.get('x-cron-secret')
  if (!got) return false
  const env = Deno.env.get('CRON_SECRET')
  if (env) return got === env
  const { data } = await admin.from('cron_config').select('secret').eq('id', 1).single()
  return !!data?.secret && data.secret === got
}

Deno.serve(async (req) => {
  if (!(await cronOk(req))) return json({ error: 'unauthorized' }, 401)
  const force = new URL(req.url).searchParams.get('force') === '1'
  const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })

  const [{ data: membros }, { data: reviews }, { data: s }] = await Promise.all([
    admin.from('team_members').select('user_id, name').order('name'),
    admin.from('agenda_itens').select('autor').eq('tipo', 'review').eq('dia', hoje),
    admin.from('settings').select('telegram_chat_id').eq('id', 1).maybeSingle(),
  ])
  const fizeram = new Set((reviews ?? []).map((r) => r.autor))
  const faltam = (membros ?? []).filter((m) => !fizeram.has(m.user_id))
  if (!faltam.length && !force) return json({ ok: true, enviado: false, motivo: 'todos fizeram' })

  const token = Deno.env.get('TELEGRAM_BOT_TOKEN')
  if (!token || !s?.telegram_chat_id) return json({ ok: false, erro: 'Telegram não configurado' }, 500)
  const data = new Date(hoje + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' })
  const html = faltam.length
    ? [`📝 <b>Review do Dia</b> · ${esc(data)}`, ``, `Ainda falta preencher:`, ...faltam.map((m) => `  • ${esc(m.name)}`), ``,
       `Aconteceu algo de ruim? Algo ficou sem terminar? Anote na Agenda da Central.`].join('\n')
    : `📝 <b>Review do Dia</b> · ${esc(data)}\n\nTodos já preencheram. 👏`
  const r = await fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: s.telegram_chat_id, text: html, parse_mode: 'HTML', disable_web_page_preview: true }),
  })
  return json({ ok: r.ok, enviado: r.ok, faltam: faltam.map((m) => m.name) })
})
