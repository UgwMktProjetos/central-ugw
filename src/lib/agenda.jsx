// Agenda da UGW: calendário compartilhado (notas do dia, tarefas com responsável e o que foi feito).
// Tabela public.agenda_itens (supabase/sql/27_agenda.sql), ao vivo para todo o time.
// Sem a tabela (prévia / demo), usa exemplos guardados neste navegador.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from './backendSupabase'
import { IS_DEMO, useStore } from './store'
import { comCor } from './cores'
import { addDaysISO, fmtDate, todayISO, uid } from './utils'
import { playAlertSound, showLocalNotification } from './notify'
import { Button, Modal } from '../components/ui'

const LOCAL_KEY = 'cc-agenda-previa-v4'
const isMissingTable = (e) => /does not exist|schema cache|PGRST205|42P01/i.test(String(e?.message ?? e))
async function q(p) { const { data, error } = await p; if (error) throw error; return data }

/** etiquetas de cada post-it, com as cores da paleta única do app (src/lib/cores.js) */
export const TAGS = [
  { key: 'afazer', cor: 'azul', label: 'Tasks a Fazer', icon: '📌', porque: 'O que precisa ser feito, com responsável.' },
  { key: 'problema', cor: 'vermelho', label: 'Problemas na Operação', icon: '⚠️', porque: 'Algo deu errado ou está travando a operação.' },
  { key: 'reuniao', cor: 'laranja', label: 'Reuniões e Compromissos', icon: '🗓️', porque: 'Tem hora marcada: reunião, call ou entrega.' },
  { key: 'aviso', cor: 'amarelo', label: 'Avisos', icon: '📣', porque: 'Recados para o time ficar sabendo.' },
  { key: 'ideia', cor: 'teal', label: 'Ideias', icon: '💡', porque: 'Algo para testar ou discutir com o time.' },
  { key: 'financeiro', cor: 'verde', label: 'Financeiro', icon: '💰', porque: 'Pagamentos, saques, taxas e contas.' },
].map(comCor)
export const tagDe = (k) => TAGS.find((t) => t.key === k) ?? null
/** todo post-it tem cor (o branco é só do Review do Dia): sem etiqueta, tarefa vira Tasks a Fazer e o resto vira Avisos */
export const tagPadrao = (tipo) => (tipo === 'tarefa' ? 'afazer' : 'aviso')
export const corItem = (i) => tagDe(i.tag) ?? tagDe(tagPadrao(i.tipo))

/** cores das pessoas na Agenda (fundo de post-it claro, texto escuro). Uma tarefa de várias pessoas mistura as cores. */
export const CORES_PESSOA = [
  { key: 'azul', nome: 'Azul', hex: '#93c5fd' },
  { key: 'verde', nome: 'Verde', hex: '#86efac' },
  { key: 'roxo', nome: 'Roxo', hex: '#d8b4fe' },
  { key: 'rosa', nome: 'Rosa', hex: '#f9a8d4' },
  { key: 'laranja', nome: 'Laranja', hex: '#fdba74' },
  { key: 'amarelo', nome: 'Amarelo', hex: '#fde68a' },
  { key: 'teal', nome: 'Verde-água', hex: '#5eead4' },
  { key: 'vermelho', nome: 'Vermelho', hex: '#fca5a5' },
  { key: 'lima', nome: 'Lima', hex: '#d9f99d' },
  { key: 'ciano', nome: 'Ciano', hex: '#a5f3fc' },
  { key: 'indigo', nome: 'Índigo', hex: '#a5b4fc' },
  { key: 'pessego', nome: 'Pêssego', hex: '#fecaca' },
]
export const COR_TODOS = '#e5e7eb' // tarefa sem responsável (todo o time)
/** cor de cada pessoa: a escolhida (settings.cores_pessoas) ou uma automática pela ordem de entrada no time */
export function mapaCores(membros = [], escolhidas = {}) {
  const m = {}
  const usadas = new Set(Object.values(escolhidas ?? {}))
  const livres = CORES_PESSOA.filter((c) => !usadas.has(c.key))
  let k = 0
  for (const p of membros) {
    const esc = CORES_PESSOA.find((c) => c.key === escolhidas?.[p.user_id])
    m[p.user_id] = esc ?? livres[k++ % Math.max(livres.length, 1)] ?? CORES_PESSOA[0]
  }
  return m
}
/** pessoas que dão a cor ao post-it: responsáveis da tarefa ou quem escreveu a nota */
export const pessoasDoItem = (i) => (i.tipo === 'tarefa' ? respsDe(i).map((r) => r.user_id) : i.autor ? [i.autor] : [])
/** fundo do post-it: uma cor, a mistura (degradê) de várias, cinza para "Todos" e branco para o review */
export function fundoItem(i, cores) {
  if (i.tipo === 'review') return { background: '#ffffff' }
  const hex = pessoasDoItem(i).map((u) => cores?.[u]?.hex).filter(Boolean)
  if (!hex.length) return { background: COR_TODOS }
  if (hex.length === 1) return { background: hex[0] }
  return { background: `linear-gradient(135deg, ${hex.join(', ')})` }
}

/** posição do post-it no dia: a ordem manual ou, sem ela, tarefas antes de notas, feitas no fim, mais antigas em cima */
const PESO_TIPO = { tarefa: 0, nota: 1, feito: 2, review: 3 }
export const chaveOrdem = (i) => (i.ordem ?? ((PESO_TIPO[i.tipo] ?? 2) + (i.feito ? 0.5 : 0)) * 1e14 + (Date.parse(i.created_at) || 0))
export const porOrdem = (a, b) => chaveOrdem(a) - chaveOrdem(b) || String(a.id).localeCompare(String(b.id))

/** responsáveis de uma tarefa: [{ user_id, name }] (vazio = Todos). Lê a lista nova e, se não houver, o campo antigo. */
export function respsDe(i) {
  if (i?.responsaveis?.length) return i.responsaveis.map((id, k) => ({ user_id: id, name: i.responsaveis_nomes?.[k] || '' }))
  return i?.responsavel ? [{ user_id: i.responsavel, name: i.responsavel_nome || '' }] : []
}
export const ehResp = (i, uid) => respsDe(i).some((r) => r.user_id === uid)
/** tarefa é da pessoa: ela está entre os responsáveis ou a tarefa é de Todos */
export const tarefaDe = (i, uid) => !respsDe(i).length || ehResp(i, uid)
export const nomesResp = (i) => respsDe(i).map((r) => r.name).filter(Boolean).join(', ') || 'Todos'
/** campos para gravar a lista de responsáveis (o 1º também vai no campo antigo) */
export function camposResp(lista) {
  const l = (Array.isArray(lista) ? lista : lista ? [lista] : []).filter((r) => r?.user_id)
  return {
    responsavel: l[0]?.user_id ?? null, responsavel_nome: l[0]?.name ?? null,
    responsaveis: l.length ? l.map((r) => r.user_id) : null, responsaveis_nomes: l.length ? l.map((r) => r.name ?? '') : null,
  }
}

/** dia local (yyyy-mm-dd) de uma data/hora */
export const diaDe = (v) => (v ? new Date(v).toLocaleDateString('en-CA') : null)

function makeRemote() {
  return {
    local: false,
    load: () => q(supabase.from('agenda_itens').select('*').order('created_at').limit(5000)),
    subscribe(fn) {
      const ch = supabase.channel('agenda-realtime').on('postgres_changes', { event: '*', schema: 'public', table: 'agenda_itens' }, fn)
      ch.subscribe()
      return () => supabase.removeChannel(ch)
    },
    add: (row) => q(supabase.from('agenda_itens').insert(row)),
    update: (id, patch) => q(supabase.from('agenda_itens').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id)),
    remove: (id) => q(supabase.from('agenda_itens').delete().eq('id', id)),
  }
}

function exemplo(members) {
  const hoje = todayISO()
  const m = (i) => members[i % Math.max(members.length, 1)] ?? { user_id: null, name: 'Time' }
  const at = (dia, h) => new Date(`${dia}T${String(h).padStart(2, '0')}:00:00`).toISOString()
  const r = (dia, tipo, texto, extra = {}) => ({ id: uid(), dia, tipo, texto, responsavel: null, responsavel_nome: null, feito: false, feito_por: null, feito_em: null, autor: m(0).user_id, autor_nome: m(0).name, created_at: at(dia, 9), updated_at: at(dia, 9), ...extra })
  const ontem = addDaysISO(hoje, -1), anteontem = addDaysISO(hoje, -2), amanha = addDaysISO(hoje, 1)
  const resp = (i) => ({ responsavel: m(i).user_id, responsavel_nome: m(i).name })
  const feito = (i, dia, h) => ({ feito: true, feito_por: m(i).name, feito_em: at(dia, h) })
  return [
    r(anteontem, 'nota', 'Reunião rápida: foco da semana é baixar o custo por venda no México.', { tag: 'reuniao' }),
    r(anteontem, 'tarefa', 'Subir 3 criativos novos no funil de receitas', { tag: 'afazer', ...resp(1), ...feito(1, anteontem, 16) }),
    r(ontem, 'tarefa', 'Revisar respostas do fluxo de pagamento SPEI', { tag: 'problema', ...resp(0) }),
    r(ontem, 'tarefa', 'Aquecer os chips novos do ChipFlow', { tag: 'afazer', ...resp(2), ...feito(2, ontem, 15) }),
    r(ontem, 'feito', 'Organizei as contas de anúncio e pausei os conjuntos ruins.', { autor: m(1).user_id, autor_nome: m(1).name, created_at: at(ontem, 18) }),
    r(hoje, 'nota', 'Hoje: conferir os erros do Leona logo cedo e responder as leads paradas.', { tag: 'aviso', created_at: at(hoje, 8) }),
    r(hoje, 'nota', 'Testar um funil só com áudio no começo da conversa, para ver se a lead responde mais.', { tag: 'ideia', autor: m(1).user_id, autor_nome: m(1).name, created_at: at(hoje, 10) }),
    r(hoje, 'nota', 'Dois chips caíram de manhã e o fluxo ficou sem número reserva por 1 hora.', { tag: 'problema', autor: m(2).user_id, autor_nome: m(2).name, created_at: at(hoje, 11) }),
    r(hoje, 'tarefa', 'Conferir saques da XPAG e lançar as taxas', { tag: 'financeiro', ...resp(0) }),
    r(hoje, 'tarefa', 'Gravar 2 vídeos novos para o funil de melhora', { tag: 'afazer', ...resp(1), ...feito(1, hoje, 11) }),
    r(hoje, 'tarefa', 'Passar a limpo a lista de chips em descanso', { ...resp(2) }),
    r(hoje, 'feito', 'Respondi 14 leads que travaram no fluxo.', { autor: m(2).user_id, autor_nome: m(2).name, created_at: at(hoje, 12) }),
    r(amanha, 'tarefa', 'Fechar o relatório da semana', { tag: 'afazer', responsavel: null, responsavel_nome: null }),
    r(amanha, 'nota', 'Call com o gestor de tráfego às 15h', { tag: 'reuniao' }),
    r(addDaysISO(hoje, 2), 'tarefa', 'Pagar a fatura do cartão de anúncios', { tag: 'financeiro', ...resp(0) }),
    r(anteontem, 'review', 'O SPEI ficou fora do ar das 14h às 15h e perdemos umas 6 vendas.', { pendente: 'Não terminei o fluxo de pagamento porque o SPEI travou; fica para amanhã cedo.', created_at: at(anteontem, 20) }),
    r(ontem, 'review', 'Dois criativos foram reprovados pelo Meta.', { pendente: '', autor: m(1).user_id, autor_nome: m(1).name, created_at: at(ontem, 21) }),
    r(addDaysISO(hoje, 3), 'nota', 'Natal: pausar os anúncios no dia 24 à noite', { tag: 'aviso', autor: m(1).user_id, autor_nome: m(1).name }),
  ]
}

function makeLocal(members) {
  const listeners = new Set()
  const save = (d) => { try { localStorage.setItem(LOCAL_KEY, JSON.stringify(d)) } catch { /* sem storage */ } }
  const load = () => { try { const d = JSON.parse(localStorage.getItem(LOCAL_KEY)); if (d) return d } catch { /* nada */ } const d = exemplo(members); save(d); return d }
  const fire = () => listeners.forEach((fn) => fn())
  return {
    local: true,
    async load() { return load() },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    async add(row) { save([...load(), { id: uid(), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), feito: false, ...row }]); fire() },
    async update(id, patch) { save(load().map((r) => (r.id === id ? { ...r, ...patch, updated_at: new Date().toISOString() } : r))); fire() },
    async remove(id) { save(load().filter((r) => r.id !== id)); fire() },
    async reset() { localStorage.removeItem(LOCAL_KEY); fire() },
  }
}

const Ctx = createContext(null)
export const useAgenda = () => useContext(Ctx)

export function AgendaProvider({ children }) {
  const { data, derived, toast } = useStore()
  const me = derived?.me
  const logado = !!me
  const [store, setStore] = useState(() => (IS_DEMO || !supabase ? makeLocal(data.members ?? []) : makeRemote()))
  const [itens, setItens] = useState(null)

  const reload = useCallback(async () => {
    try { setItens(await store.load()) } catch (e) {
      if (!store.local && isMissingTable(e)) setStore(makeLocal(data.members ?? []))
      else toast?.(e.message || String(e), 'err', 6000)
    }
  }, [store, toast, data.members])

  useEffect(() => {
    if (!logado) return
    reload()
    let t
    return store.subscribe(() => { clearTimeout(t); t = setTimeout(reload, 150) })
  }, [logado, store, reload])

  const run = useCallback(async (fn, ok) => {
    try { await fn(); await reload(); if (ok) toast(ok) } catch (e) { toast(e.message || String(e), 'err', 6000) }
  }, [toast, reload])

  // aviso quando alguém passa uma tarefa para mim (pop-up + som + notificação do sistema).
  // Guarda neste navegador quais já foram avisadas, para avisar também do que chegou com a Central fechada.
  const avisadas = useRef(null)
  const [novas, setNovas] = useState([])
  const marcarAvisada = useCallback((keys) => {
    if (!avisadas.current || !me?.user_id) return
    keys.forEach((k) => avisadas.current.add(k))
    try { localStorage.setItem(`ugw-tarefas-avisadas-${me.user_id}`, JSON.stringify([...avisadas.current].slice(-500))) } catch { /* sem storage */ }
  }, [me?.user_id])
  useEffect(() => {
    if (!itens || !me?.user_id) return
    const chave = (i) => `${i.id}:${me.user_id}`
    const minhas = itens.filter((i) => i.tipo === 'tarefa' && !i.feito && ehResp(i, me.user_id) && i.autor !== me.user_id)
    if (!avisadas.current) {
      let salvo = null
      try { salvo = JSON.parse(localStorage.getItem(`ugw-tarefas-avisadas-${me.user_id}`)) } catch { /* nada */ }
      avisadas.current = new Set(salvo ?? [])
      if (!salvo) { marcarAvisada(minhas.map(chave)); return } // 1ª vez neste navegador: não avisa do que já existia
    }
    const chegaram = minhas.filter((i) => !avisadas.current.has(chave(i)))
    if (!chegaram.length) return
    marcarAvisada(chegaram.map(chave))
    setNovas((v) => [...v, ...chegaram.filter((i) => !v.some((x) => x.id === i.id))])
    playAlertSound()
    const t = chegaram[0]
    showLocalNotification(chegaram.length > 1 ? `📌 ${chegaram.length} tarefas novas para você` : `📌 ${t.autor_nome || 'Alguém'} te passou uma tarefa`,
      chegaram.map((i) => i.texto).join(' · ').slice(0, 180), `tarefa-${t.id}`, './#/agenda')
  }, [itens, me?.user_id, marcarAvisada])

  const act = useMemo(() => {
    const autor = { autor: me?.user_id ?? null, autor_nome: me?.name ?? null }
    return {
      nota: (dia, texto, tag) => run(() => store.add({ dia, tipo: 'nota', texto, tag: tag || tagPadrao('nota'), ...autor })),
      review: (dia, texto, pendente) => run(() => store.add({ dia, tipo: 'review', texto: texto || '', pendente: pendente || null, ...autor }), 'Review do dia salvo'),
      feito: (dia, texto, tag) => run(() => store.add({ dia, tipo: 'feito', texto, tag: tag || tagPadrao('feito'), ...autor })),
      // resp: uma pessoa ou uma lista de pessoas ({ user_id, name }); vazio = Todos
      tarefa: (dia, texto, resp, tag) => run(() => store.add({ dia, tipo: 'tarefa', texto, tag: tag || tagPadrao('tarefa'), ...camposResp(resp), ...autor })),
      marcar: (item, feito) => run(() => store.update(item.id, feito
        ? { feito: true, feito_por: me?.name ?? null, feito_em: new Date().toISOString() }
        : { feito: false, feito_por: null, feito_em: null })),
      editar: (item, texto) => run(() => store.update(item.id, { texto })),
      tag: (item, tag) => run(() => store.update(item.id, { tag: tag || null })),
      atualizar: (item, patch) => {
        if (patch.responsaveis?.includes(me?.user_id)) marcarAvisada([`${item.id}:${me.user_id}`]) // eu mesmo me coloquei: sem aviso
        return run(() => store.update(item.id, patch))
      },
      responsavel: (item, resp) => {
        const c = camposResp(resp)
        if (c.responsaveis?.includes(me?.user_id)) marcarAvisada([`${item.id}:${me.user_id}`])
        return run(() => store.update(item.id, c))
      },
      mover: (item, dia) => run(() => store.update(item.id, { dia }), 'Tarefa movida'),
      // grava a ordem do dia inteiro (1º, 2º, 3º…): só muda quem mudou de lugar ou de dia
      ordenar: (dia, lista) => run(() => Promise.all(lista.map((x, k) => {
        const ordem = (k + 1) * 1000
        return x.ordem === ordem && x.dia === dia ? null : store.update(x.id, { dia, ordem })
      }))),
      excluir: (item) => run(() => store.remove(item.id)),
      resetPrevia: () => run(() => store.reset(), 'Prévia zerada'),
    }
  }, [run, store, me?.user_id, me?.name, marcarAvisada])

  // tarefas abertas de dias que já passaram
  const atrasadas = useMemo(() => {
    const hoje = todayISO()
    return (itens ?? []).filter((i) => i.tipo === 'tarefa' && !i.feito && i.dia < hoje)
  }, [itens])
  const minhasHoje = useMemo(() => {
    const hoje = todayISO()
    return (itens ?? []).filter((i) => i.tipo === 'tarefa' && !i.feito && i.dia <= hoje && tarefaDe(i, me?.user_id)).length
  }, [itens, me?.user_id])

  const value = useMemo(() => ({ itens, atrasadas, minhasHoje, act, local: store.local }), [itens, atrasadas, minhasHoje, act, store.local])
  const fecharAviso = () => setNovas([])
  return (
    <Ctx.Provider value={value}>
      {children}
      <Modal open={novas.length > 0} onClose={fecharAviso} title={novas.length > 1 ? `📌 ${novas.length} tarefas novas para você` : '📌 Nova tarefa para você'}
        footer={<>
          <Button onClick={fecharAviso}>Ok, vi</Button>
          <Button variant="primary" onClick={() => { fecharAviso(); window.location.hash = '/agenda' }}>Abrir a Agenda</Button>
        </>}>
        <div className="space-y-2">
          {novas.map((i) => (
            <div key={i.id} className="rounded-xl bg-sky-500/10 ring-1 ring-sky-400/30 px-3 py-2.5">
              <div className="text-sm text-white whitespace-pre-wrap break-words">{i.texto}</div>
              <div className="text-xs text-slate-400 mt-1">
                De <b className="text-slate-200">{i.autor_nome || 'alguém do time'}</b> · {i.dia === todayISO() ? 'para hoje' : `para ${fmtDate(i.dia)}`}
                {respsDe(i).length > 1 && ` · junto com ${respsDe(i).filter((r) => r.user_id !== me?.user_id).map((r) => r.name).join(', ')}`}
              </div>
            </div>
          ))}
        </div>
      </Modal>
    </Ctx.Provider>
  )
}
