// Agenda da UGW: calendário compartilhado (notas do dia, tarefas com responsável e o que foi feito).
// Tabela public.agenda_itens (supabase/sql/27_agenda.sql), ao vivo para todo o time.
// Sem a tabela (prévia / demo), usa exemplos guardados neste navegador.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { supabase } from './backendSupabase'
import { IS_DEMO, useStore } from './store'
import { comCor } from './cores'
import { addDaysISO, todayISO, uid } from './utils'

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

  const act = useMemo(() => {
    const autor = { autor: me?.user_id ?? null, autor_nome: me?.name ?? null }
    return {
      nota: (dia, texto, tag) => run(() => store.add({ dia, tipo: 'nota', texto, tag: tag || tagPadrao('nota'), ...autor })),
      review: (dia, texto, pendente) => run(() => store.add({ dia, tipo: 'review', texto: texto || '', pendente: pendente || null, ...autor }), 'Review do dia salvo'),
      feito: (dia, texto, tag) => run(() => store.add({ dia, tipo: 'feito', texto, tag: tag || tagPadrao('feito'), ...autor })),
      tarefa: (dia, texto, resp, tag) => run(() => store.add({ dia, tipo: 'tarefa', texto, tag: tag || tagPadrao('tarefa'), responsavel: resp?.user_id ?? null, responsavel_nome: resp?.name ?? null, ...autor })),
      marcar: (item, feito) => run(() => store.update(item.id, feito
        ? { feito: true, feito_por: me?.name ?? null, feito_em: new Date().toISOString() }
        : { feito: false, feito_por: null, feito_em: null })),
      editar: (item, texto) => run(() => store.update(item.id, { texto })),
      tag: (item, tag) => run(() => store.update(item.id, { tag: tag || null })),
      atualizar: (item, patch) => run(() => store.update(item.id, patch)),
      responsavel: (item, resp) => run(() => store.update(item.id, { responsavel: resp?.user_id ?? null, responsavel_nome: resp?.name ?? null })),
      mover: (item, dia) => run(() => store.update(item.id, { dia }), 'Tarefa movida'),
      excluir: (item) => run(() => store.remove(item.id)),
      resetPrevia: () => run(() => store.reset(), 'Prévia zerada'),
    }
  }, [run, store, me?.user_id, me?.name])

  // tarefas abertas de dias que já passaram
  const atrasadas = useMemo(() => {
    const hoje = todayISO()
    return (itens ?? []).filter((i) => i.tipo === 'tarefa' && !i.feito && i.dia < hoje)
  }, [itens])
  const minhasHoje = useMemo(() => {
    const hoje = todayISO()
    return (itens ?? []).filter((i) => i.tipo === 'tarefa' && !i.feito && i.dia <= hoje && (!i.responsavel || i.responsavel === me?.user_id)).length
  }, [itens, me?.user_id])

  const value = useMemo(() => ({ itens, atrasadas, minhasHoje, act, local: store.local }), [itens, atrasadas, minhasHoje, act, store.local])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
