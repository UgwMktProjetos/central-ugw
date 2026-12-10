// Função "rotina-ping" (colar no editor do painel do Supabase). Deixe 'Verify JWT' DESLIGADO.
// Endereço que qualquer rotina chama ao terminar, para a Central saber que ela rodou (tela "Saúde das Rotinas").
// Precisa do SQL 54 rodado. O segredo fica no banco (rotinas_config) e aparece na tela, já dentro dos trechos prontos.
//
// Jeito mais simples (abrir o endereço já registra):
//   GET  .../functions/v1/rotina-ping?k=SEGREDO&rotina=cambio-do-dia&ok=1&maquina=PC-Vinicius&msg=tudo+certo
// Ou POST JSON com o cabeçalho x-rotina-key = SEGREDO:
//   { "rotina": "cambio-do-dia", "ok": true, "maquina": "PC-Vinicius", "mensagem": "câmbio 5,41", "duracao_s": 12 }
// ok: true/false (também aceita 1/0, "sim"/"nao", "erro"). Sem ok, conta como deu certo.
// O botão "Testar" da tela chama aqui com o login de quem está na Central (sem o segredo).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-rotina-key', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' }
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

async function autorizado(req: Request, url: URL) {
  const got = req.headers.get('x-rotina-key') ?? url.searchParams.get('k') ?? url.searchParams.get('key')
  if (got) {
    const { data } = await admin.from('rotinas_config').select('segredo').eq('id', 1).maybeSingle()
    return !!data?.segredo && data.segredo === got.trim()
  }
  // teste pela tela: alguém do time logado na Central
  const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!jwt) return false
  const { data } = await admin.auth.getUser(jwt)
  if (!data?.user) return false
  const { data: m } = await admin.from('team_members').select('user_id').eq('user_id', data.user.id).maybeSingle()
  return !!m
}

function okDe(v: unknown) {
  if (v == null || v === '') return true
  if (typeof v === 'boolean') return v
  const s = String(v).trim().toLowerCase()
  return !['0', 'false', 'nao', 'não', 'no', 'erro', 'error', 'falha', 'fail', 'failed'].includes(s)
}
const num = (v: unknown) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  try {
    const url = new URL(req.url)
    if (!(await autorizado(req, url))) return json({ ok: false, erro: 'não autorizado: confira o segredo (k= ou cabeçalho x-rotina-key)' }, 401)
    let b: Record<string, any> = Object.fromEntries(url.searchParams)
    if (req.method === 'POST') {
      const txt = await req.text()
      if (txt.trim()) {
        try { const j = JSON.parse(txt); b = { ...b, ...(Array.isArray(j) ? j[0] : j) } } catch { return json({ ok: false, erro: 'mande JSON no corpo' }, 400) }
      }
    }
    const rotina = String(b.rotina ?? b.nome ?? b.name ?? b.job ?? '').trim()
    if (!rotina) return json({ ok: false, erro: 'falta o campo rotina' }, 400)
    const ok = okDe(b.ok ?? b.status ?? b.sucesso)
    const mensagem = b.mensagem ?? b.msg ?? b.message ?? b.erro ?? b.error ?? null
    const duracao = num(b.duracao_ms) ?? (num(b.duracao_s ?? b.duracao) != null ? Math.round(num(b.duracao_s ?? b.duracao)! * 1000) : null)
    const { error } = await admin.rpc('rotina_registrar', {
      p_rotina: rotina,
      p_ok: ok,
      p_mensagem: mensagem == null ? null : String(typeof mensagem === 'object' ? JSON.stringify(mensagem) : mensagem).slice(0, 1000),
      p_maquina: b.maquina ?? b.machine ?? b.host ?? null,
      p_duracao_ms: duracao,
      p_dados: b.dados && typeof b.dados === 'object' ? b.dados : null,
    })
    if (error) return json({ ok: false, erro: error.message }, 500)
    return json({ ok: true, rotina, registrado: ok ? 'deu certo' : 'deu erro' })
  } catch (e) {
    return json({ ok: false, erro: (e as Error).message }, 500)
  }
})
