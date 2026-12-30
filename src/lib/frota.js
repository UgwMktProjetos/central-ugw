// Frota de Aparelhos (Contingência → Frota de Aparelhos).
// Tabelas public.aparelhos e public.aparelho_perfis (supabase/sql/52_frota_aparelhos.sql) e a atualização
// pelo Claude com o cabo (função frota_importar, supabase/sql/53_frota_importar.sql).
// O número de cada perfil vem do chip ligado a ele (chips.number). Sem as tabelas (modo demonstração ou
// script ainda não rodado), guarda neste navegador.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { APARELHOS, registrarFrota } from './constants'
import { supabase } from './backendSupabase'
import { IS_DEMO, useStore } from './store'
import { uid } from './utils'

const LOCAL_KEY = 'cc-frota-v1'
const DIA = 86_400_000
/** o WhatsApp desconecta os aparelhos ligados (Leona) depois de 14 dias sem o celular abrir */
export const DIAS_LIMITE = 14
/** a partir de quantos dias sem abrir já avisa */
export const DIAS_AVISO = 10

export const ROOT = [
  { value: '', label: 'Não Informado' }, { value: 'sim', label: 'Sim' }, { value: 'nao', label: 'Não' },
  { value: 'possivel', label: 'Possível' }, { value: 'impossivel', label: 'Impossível' },
]
export const SITUACAO = [
  { value: 'ok', label: 'OK', tone: 'green' }, { value: 'atencao', label: 'Atenção', tone: 'amber' },
  { value: 'travado', label: 'Travado', tone: 'red' }, { value: 'defeito', label: 'Com Defeito', tone: 'orange' },
  { value: 'fora', label: 'Fora de Uso', tone: 'slate' },
]
export const TIPO = [
  { value: 'principal', label: 'Principal (Dono)' }, { value: 'usuario', label: 'Perfil de Usuário' },
  { value: 'trabalho', label: 'Perfil de Trabalho' }, { value: 'dual', label: 'Dual Messenger / Apps Duplos' },
  { value: 'privado', label: 'Espaço Privado' }, { value: 'clone', label: 'App Clonado' },
]
export const APP = [{ value: 'business', label: 'WhatsApp Business' }, { value: 'comum', label: 'WhatsApp Comum' }]
export const labelDe = (lista, v) => lista.find((o) => o.value === (v ?? ''))?.label ?? (v || '—')

/** Perfil com WhatsApp conectado na Leona: NUNCA abrir o WhatsApp dele (regra do Vinícius) */
// Com chip ligado, quem manda é a tabela geral (Todos os Números): situação e plataforma do chip.
// Sem chip, vale a marcação feita no perfil.
export const naLeona = (perfil, chip) => (chip ? chip.status === 'ativo' && chip.platform !== 'Chip Flow' : !!perfil.leona)

/** Situação de reconexão de um perfil: o que fazer e com que urgência (nivel 2 = agora, 1 = em breve, 0 = ok) */
export function alertaPerfil(perfil, chip) {
  if (chip?.status === 'desconectado') return { nivel: 2, tone: 'red', label: 'Caiu: Reconectar', dica: 'O chip está desconectado na Central.' }
  // conectado na Leona: não se abre o WhatsApp, então não há aviso de "abrir até"
  if (naLeona(perfil, chip) || !perfil.ultimo_acesso) return null
  const dias = Math.floor((Date.now() - new Date(perfil.ultimo_acesso).getTime()) / DIA)
  const limite = new Date(new Date(perfil.ultimo_acesso).getTime() + DIAS_LIMITE * DIA)
  const data = limite.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
  if (dias >= DIAS_LIMITE) return { nivel: 2, tone: 'red', label: `${dias} Dias Sem Usar`, dica: `Passou de ${DIAS_LIMITE} dias sem usar o WhatsApp deste perfil: confira se ainda está conectado.` }
  if (dias >= DIAS_AVISO) return { nivel: 1, tone: 'amber', label: `Usar Até ${data}`, dica: `Sem uso há ${dias} dias. Use o WhatsApp deste perfil até ${data} para não desconectar.` }
  return { nivel: 0, tone: 'green', label: dias === 0 ? 'Usado Hoje' : `Usado há ${dias} ${dias === 1 ? 'Dia' : 'Dias'}`, dica: `Prazo: ${data}.` }
}

// ---------------------------------------------------------------- dados
const isMissingTable = (e) => /does not exist|schema cache|PGRST205|42P01/i.test(String(e?.message ?? e))
async function q(p) { const { data, error } = await p; if (error) throw new Error(error.message); return data }

const COLUNAS = {
  aparelhos: ['codigo', 'modelo', 'ram', 'root', 'root_motivo', 'limite_perfis', 'situacao', 'onde_fica', 'observacoes', 'ordem'],
  aparelho_perfis: ['aparelho_id', 'nome', 'tipo', 'app', 'chip_id', 'registrado', 'leona', 'ultimo_acesso', 'observacoes', 'ordem'],
}
/** só as colunas da tabela (a tela junta chip, alerta etc. em cada linha) */
const limpo = (tabela, row) => Object.fromEntries(COLUNAS[tabela].filter((k) => k in row).map((k) => [k, row[k] === '' ? null : row[k]]))

function makeRemote() {
  return {
    local: false,
    async load() {
      const [aparelhos, perfis] = await Promise.all([
        q(supabase.from('aparelhos').select('*').order('ordem').order('modelo')),
        q(supabase.from('aparelho_perfis').select('*').order('ordem').order('nome')),
      ])
      return { aparelhos, perfis }
    },
    subscribe(fn) {
      const ch = supabase.channel('frota-realtime-' + Math.random().toString(36).slice(2))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'aparelhos' }, fn)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'aparelho_perfis' }, fn)
      ch.subscribe()
      return () => supabase.removeChannel(ch)
    },
    salvar(tabela, row) {
      const r = limpo(tabela, row)
      return row.id ? q(supabase.from(tabela).update(r).eq('id', row.id)) : q(supabase.from(tabela).insert(r))
    },
    remover: (tabela, id) => q(supabase.from(tabela).delete().eq('id', id)),
    chave: async (nova = false) => q(supabase.rpc('frota_chave', { nova })),
  }
}

/** lista inicial do modo demonstração (os códigos que já existem no campo Celular dos chips) */
function inicial() {
  const aparelhos = APARELHOS.map((a, i) => ({ id: uid(), codigo: a.value, modelo: a.label, observacoes: a.info, limite_perfis: a.whats, situacao: 'ok', ordem: i + 1 }))
  const perfis = aparelhos.flatMap((a) => Array.from({ length: a.limite_perfis }, (_, i) => ({
    id: uid(), aparelho_id: a.id, nome: a.limite_perfis > 1 ? `WB${i + 1}` : 'Principal', tipo: i ? 'usuario' : 'principal', app: 'business', registrado: false, leona: false, ordem: i + 1,
  })))
  return { aparelhos, perfis }
}
function makeLocal() {
  const listeners = new Set()
  const save = (d) => { try { localStorage.setItem(LOCAL_KEY, JSON.stringify(d)) } catch { /* sem storage */ } }
  const load = () => {
    try { const d = JSON.parse(localStorage.getItem(LOCAL_KEY)); if (d) return d } catch { /* lista nova */ }
    const d = inicial(); save(d); return d
  }
  const fire = () => listeners.forEach((fn) => fn())
  return {
    local: true,
    async load() { return load() },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    async salvar(tabela, row) {
      const d = load(), k = tabela === 'aparelhos' ? 'aparelhos' : 'perfis'
      row = { ...limpo(tabela, row), ...(row.id ? { id: row.id } : {}) }
      if (row.chip_id) d.perfis = d.perfis.map((p) => (p.chip_id === row.chip_id && p.id !== row.id ? { ...p, chip_id: null } : p))
      d[k] = row.id ? d[k].map((x) => (x.id === row.id ? { ...x, ...row } : x)) : [...d[k], { ordem: 100, ...row, id: uid() }]
      save(d); fire()
    },
    async remover(tabela, id) {
      const d = load()
      if (tabela === 'aparelhos') { d.aparelhos = d.aparelhos.filter((a) => a.id !== id); d.perfis = d.perfis.filter((p) => p.aparelho_id !== id) }
      else d.perfis = d.perfis.filter((p) => p.id !== id)
      save(d); fire()
    },
    chave: async () => null,
  }
}

/** Mesma regra do banco (frota_perfil_do_chip, script 62): para qual perfil do aparelho a Conta WB do chip aponta */
export function perfilDoChip(perfis, conta) {
  const t = String(conta ?? '').trim().toLowerCase()
  const n = String(conta ?? '').replace(/\D/g, '').replace(/^0+/, '')
  const dig = (s) => String(s ?? '').replace(/\D/g, '').replace(/^0+/, '')
  if (!t) return perfis.length === 1 ? perfis[0] : null
  if (n && n.length <= 3) {
    const r = perfis.find((p) => dig(p.nome) === n)
    if (r) return r
    return perfis.some((p) => /\d/.test(p.nome ?? '')) ? null : perfis[Number(n) - 1] ?? null
  }
  if (/maleta|trabalho/.test(t)) return perfis.find((p) => p.tipo === 'trabalho') ?? null
  if (/propriet|dono|principal|business/.test(t) || /^w\.?\s*b\.?$/.test(t)) return perfis.find((p) => p.tipo === 'principal') ?? null
  return null
}

/** Onde a Frota e a tabela geral (Todos os Números, que é quem manda) não batem */
function divergenciasDe(aparelhos) {
  const nome = (c) => c.nickname || c.number || 'Chip'
  const conta = (c) => (c.wa_account ?? '').trim()
  const out = []
  for (const a of aparelhos) {
    for (const p of a.perfis) {
      const c = p.chip
      if (!c) continue
      if (c.status === 'perdido') out.push({ id: 'pd' + p.id, aparelho: a, perfil: p, chip: c, texto: `${nome(c)} está como Perdido na tabela, mas continua no perfil ${p.nome} do ${a.modelo}.` })
      else if (c.celular !== a.codigo) out.push({ id: 'cel' + p.id, aparelho: a, perfil: p, chip: c, texto: `Na Frota, ${nome(c)} está no ${a.modelo} (${p.nome}), mas na tabela o Celular dele é ${c.celular || 'vazio'}.` })
      else if (!conta(c) && a.perfis.length > 1) out.push({ id: 'cv' + p.id, aparelho: a, perfil: p, chip: c, leve: true, texto: `${nome(c)} está no perfil ${p.nome} do ${a.modelo}, mas a Conta WB dele está vazia na tabela.` })
      else if (conta(c) && perfilDoChip(a.perfis, c.wa_account)?.id !== p.id) out.push({ id: 'cw' + p.id, aparelho: a, perfil: p, chip: c, texto: `Na Frota, ${nome(c)} está no perfil ${p.nome} do ${a.modelo}, mas a Conta WB dele na tabela é "${conta(c)}".` })
    }
    for (const c of a.soltos) {
      const alvo = perfilDoChip(a.perfis, c.wa_account)
      const texto = !alvo
        ? (conta(c)
          ? `Na tabela, ${nome(c)} está no ${a.modelo} com Conta WB "${conta(c)}", que não bate com nenhum perfil desse aparelho.`
          : `Na tabela, ${nome(c)} está no ${a.modelo}, mas sem Conta WB: não dá para saber em qual perfil.`)
        : alvo.chip
          ? `Na tabela, ${nome(c)} é o ${alvo.nome} do ${a.modelo}, mas na Frota esse perfil está com ${nome(alvo.chip)}.`
          : `Na tabela, ${nome(c)} é o ${alvo.nome} do ${a.modelo}, mas na Frota o perfil está vazio.`
      out.push({ id: 'sl' + c.id, aparelho: a, perfil: alvo, chip: c, texto })
    }
  }
  // o mesmo chip ligado em dois perfis
  const vistos = new Map()
  for (const a of aparelhos) for (const p of a.perfis) if (p.chip) {
    const antes = vistos.get(p.chip.id)
    if (antes) out.push({ id: 'dup' + p.id, aparelho: a, perfil: p, chip: p.chip, texto: `${nome(p.chip)} aparece em dois perfis: ${antes.a.modelo} (${antes.p.nome}) e ${a.modelo} (${p.nome}).` })
    else vistos.set(p.chip.id, { a, p })
  }
  return out.sort((x, y) => (x.leve ? 1 : 0) - (y.leve ? 1 : 0))
}

/** Dados da frota com os chips da Central já cruzados */
export function useFrota() {
  const ctx = useStore()
  const { data, derived, toast } = ctx
  const logado = !!derived?.me
  const [store, setStore] = useState(() => (IS_DEMO || !supabase ? makeLocal() : makeRemote()))
  const [bruto, setBruto] = useState(null)
  const [semTabela, setSemTabela] = useState(false)
  const toastRef = useRef(toast)
  toastRef.current = toast

  const reload = useCallback(async () => {
    try { setBruto(await store.load()) } catch (e) {
      if (!store.local && isMissingTable(e)) { setSemTabela(true); setStore(makeLocal()) }
      else toastRef.current?.(e.message || String(e), 'err', 6000)
    }
  }, [store])

  useEffect(() => {
    if (!logado) return
    reload()
    let t
    return store.subscribe(() => { clearTimeout(t); t = setTimeout(reload, 150) })
  }, [logado, store, reload])

  const run = useCallback(async (fn, ok) => {
    try { const r = await fn(); await reload(); if (ok) toastRef.current?.(ok); return r } catch (e) { toastRef.current?.(e.message || String(e), 'err', 6000); throw e }
  }, [reload])

  const act = useMemo(() => ({
    salvarAparelho: (row) => run(() => store.salvar('aparelhos', row), row.id ? 'Aparelho atualizado' : 'Aparelho cadastrado'),
    removerAparelho: (id) => run(() => store.remover('aparelhos', id), 'Aparelho apagado'),
    salvarPerfil: (row) => run(() => store.salvar('aparelho_perfis', row), row.id ? 'Perfil atualizado' : 'Perfil criado'),
    removerPerfil: (id) => run(() => store.remover('aparelho_perfis', id), 'Perfil apagado'),
    abriAgora: (p) => run(() => store.salvar('aparelho_perfis', { id: p.id, ultimo_acesso: new Date().toISOString() }), `${p.nome}: usado agora`),
    chave: (nova) => store.chave(nova),
  }), [run, store])

  const frota = useMemo(() => {
    if (!bruto) return null
    const chipPorId = new Map(data.chips.map((c) => [c.id, c]))
    const ligados = new Set(bruto.perfis.filter((p) => p.app !== 'comum').map((p) => p.chip_id).filter(Boolean))
    const aparelhos = bruto.aparelhos.map((a) => {
      // só WhatsApp Business conta: o WhatsApp comum não é usado (fica fora da lista e da contagem)
      const perfis = bruto.perfis.filter((p) => p.aparelho_id === a.id && p.app !== 'comum').map((p) => {
        const chip = p.chip_id ? chipPorId.get(p.chip_id) ?? null : null
        return { ...p, chip, leonaAtivo: naLeona(p, chip), alerta: alertaPerfil(p, chip) }
      })
      // chips com o Celular deste aparelho que ainda não estão em nenhum perfil
      const soltos = data.chips.filter((c) => c.celular === a.codigo && !ligados.has(c.id) && c.status !== 'perdido')
      return { ...a, perfis, soltos }
    })
    const perfis = aparelhos.flatMap((a) => a.perfis.map((p) => ({ ...p, aparelho: a })))
    return {
      aparelhos,
      perfis,
      reconectar: perfis.filter((p) => p.alerta?.nivel >= 1).sort((x, y) => y.alerta.nivel - x.alerta.nivel),
      naLeona: perfis.filter((p) => p.leonaAtivo),
      codigos: new Set(bruto.aparelhos.map((a) => a.codigo)),
      divergencias: divergenciasDe(aparelhos),
    }
  }, [bruto, data.chips])

  return { frota, act, local: store.local, semTabela }
}

// ---------------------------------------------------------------- lista de celulares para o campo Celular
// Lê os aparelhos da Frota uma vez (e de novo quando a Frota muda) e registra em constants, para que o
// seletor de Celular e os nomes mostrem todos os aparelhos cadastrados, não só a lista fixa antiga.
let carregando = null
const ouvintes = new Set()
let versao = 0
async function carregarCelulares() {
  if (IS_DEMO || !supabase) return
  try {
    const lista = await q(supabase.from('aparelhos').select('codigo, modelo, limite_perfis, observacoes, ordem').order('ordem').order('modelo'))
    registrarFrota(lista)
    versao++
    ouvintes.forEach((fn) => fn(versao))
  } catch { /* sem a tabela: fica a lista fixa */ }
}
/** devolve um número que muda quando a lista de celulares muda (use para redesenhar) */
export function useCelulares() {
  const { derived } = useStore()
  const logado = !!derived?.me
  const [v, setV] = useState(versao)
  useEffect(() => {
    ouvintes.add(setV)
    if (logado && !carregando) {
      carregando = carregarCelulares()
      if (supabase && !IS_DEMO) {
        let t
        supabase.channel('celulares-frota')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'aparelhos' }, () => { clearTimeout(t); t = setTimeout(carregarCelulares, 300) })
          .subscribe()
      }
    }
    return () => { ouvintes.delete(setV) }
  }, [logado])
  return v
}
