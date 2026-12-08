// Anotações pessoais (post-its): tabela public.notas_pessoais (supabase/sql/27_agenda.sql e 28_postit_dia.sql).
// Cada pessoa só vê as suas (RLS por auth.uid()). Sem a tabela (prévia / demo), fica neste navegador.
import { supabase } from './backendSupabase'
import { IS_DEMO } from './store'
import { comCor } from './cores'
import { addDaysISO, todayISO, uid } from './utils'

const LOCAL_KEY = 'cc-postits-previa-v4'
export const isMissingTable = (e) => /does not exist|schema cache|PGRST205|42P01/i.test(String(e?.message ?? e))
async function q(p) { const { data, error } = await p; if (error) throw error; return data }

/** a cor de cada post-it indica o que ele é, pela paleta única do app (src/lib/cores.js).
 *  As chaves (azul, rosa…) são as gravadas no banco e não mudam; a cor de cada uma segue a paleta.
 *  Minhas Anotações não é lista de tarefas: é o caderno de aprendizados e lembretes (tarefas vão na Agenda). */
export const CORES_POSTIT = [
  { key: 'azul', cor: 'azul', label: 'Aprendizados', icon: '🎓', porque: 'O que a operação ensinou: o que funcionou e por quê.' },
  { key: 'rosa', cor: 'vermelho', label: 'Erros a Evitar', icon: '🚫', porque: 'O que deu errado e não pode se repetir.' },
  { key: 'amarelo', cor: 'laranja', label: 'Lembretes', icon: '🧠', porque: 'Algo importante para não esquecer.' },
  { key: 'laranja', cor: 'teal', label: 'Ideias', icon: '💡', porque: 'Ideias para amadurecer antes de virar tarefa.' },
  { key: 'verde', cor: 'verde', label: 'Números e Resultados', icon: '📈', porque: 'Métricas e resultados que vale guardar.' },
  { key: 'lilas', cor: 'rosa', label: 'Contatos e Referências', icon: '🔗', porque: 'Contatos, links e materiais úteis.' },
].map(comCor)
export const corPostit = (k) => CORES_POSTIT.find((c) => c.key === k) ?? CORES_POSTIT[2]

export const PERIODOS = [
  { key: 'manha', label: 'Manhã', icon: '🌅' },
  { key: 'tarde', label: 'Tarde', icon: '☀️' },
  { key: 'noite', label: 'Noite', icon: '🌙' },
]
const periodoDaHora = (h) => (h < 12 ? 'manha' : h < 18 ? 'tarde' : 'noite')
export const periodoAgora = () => periodoDaHora(new Date().getHours())
/** período do quadro em que o post-it está */
export const periodoPostit = (n) => n.periodo ?? periodoDaHora(new Date(n.created_at).getHours())

export function makeRemote() {
  return {
    local: false,
    load: () => q(supabase.from('notas_pessoais').select('*').order('created_at', { ascending: false }).limit(3000)),
    add: async (row) => (await q(supabase.from('notas_pessoais').insert(row).select('*').single())),
    update: (id, patch) => q(supabase.from('notas_pessoais').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id)),
    remove: (id) => q(supabase.from('notas_pessoais').delete().eq('id', id)),
  }
}

function exemplo() {
  const hoje = todayISO()
  const seg = addDaysISO(hoje, -((new Date(hoje + 'T12:00:00').getDay() + 6) % 7)) // segunda desta semana
  const r = (diaSemana, periodo, texto, cor, fixado = false) => {
    const dia = addDaysISO(seg, diaSemana)
    const at = new Date(dia + 'T09:00:00').toISOString()
    return { id: uid(), dia, periodo, texto, cor, fixado, created_at: at, updated_at: at }
  }
  return [
    r(0, 'manha', 'Chip novo só entra no Leona depois de 5 dias de aquecimento. Antes disso cai rápido.', 'azul', true),
    r(0, 'tarde', 'Nunca subir mais de 3 criativos de uma vez na mesma conta.', 'rosa'),
    r(1, 'manha', 'Leads do México respondem mais com áudio curto no começo da conversa.', 'azul'),
    r(1, 'tarde', 'Melhor horário de venda no México: das 19h às 22h.', 'verde'),
    r(2, 'manha', 'Renovar o domínio do e-mail antes de 15/01.', 'amarelo'),
    r(2, 'noite', 'Testar um funil só com áudio, sem texto.', 'laranja'),
    r(3, 'tarde', 'CPA da semana caiu para R$ 23 depois de pausar os conjuntos frios.', 'verde'),
    r(3, 'noite', 'O SPEI trava quando o link expira: sempre mandar um novo em vez de reenviar o antigo.', 'rosa'),
    r(4, 'manha', 'Suporte da XPAG responde mais rápido pelo WhatsApp do que pelo e-mail.', 'lilas'),
    r(5, 'manha', 'Copy curta converte melhor no funil de receitas.', 'azul'),
    r(8, 'manha', 'Planilha de controle dos chips: pasta "Contingência" no Drive.', 'lilas'),
  ]
}

export function makeLocal() {
  const save = (d) => { try { localStorage.setItem(LOCAL_KEY, JSON.stringify(d)) } catch { /* sem storage */ } }
  const load = () => { try { const d = JSON.parse(localStorage.getItem(LOCAL_KEY)); if (d) return d } catch { /* nada */ } const d = exemplo(); save(d); return d }
  return {
    local: true,
    async load() { return load() },
    async add(row) { const n = { id: uid(), dia: todayISO(), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), fixado: false, ...row }; save([n, ...load()]); return n },
    async update(id, patch) { save(load().map((r) => (r.id === id ? { ...r, ...patch, updated_at: new Date().toISOString() } : r))) },
    async remove(id) { save(load().filter((r) => r.id !== id)) },
    async reset() { localStorage.removeItem(LOCAL_KEY) },
  }
}

/** dia em que o post-it está colado */
export const diaPostit = (n) => n.dia ?? new Date(n.created_at).toLocaleDateString('en-CA')

export const novoStore = () => (IS_DEMO || !supabase ? makeLocal() : makeRemote())
