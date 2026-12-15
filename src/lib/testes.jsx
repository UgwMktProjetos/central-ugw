// Testes de Conexão (Anotações → Testes de Conexão). Tabela public.testes_conexao (supabase/sql/34_testes_conexao.sql).
// O banco preenche sozinho a ficha do chip, a queda, o motivo (webhook do ChipFlow), a restrição e a análise.
// Aqui: lista ao vivo, a prévia da ficha no formulário, o aviso de risco e as contas do resumo.
// Sem a tabela (modo demonstração), guarda neste navegador.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from './backendSupabase'
import { IS_DEMO, useStore } from './store'
import { aplicarMudanca } from './aoVivo'
import { uid } from './utils'

const LOCAL_KEY = 'cc-testes-conexao-v1'
const H = 3_600_000

// ---------------------------------------------------------------- opções dos campos
// o que está sendo feito: parte das variáveis vale para as três etapas
export const ETAPA = [{ value: 'whatsapp', label: 'Logar no WhatsApp' }, { value: 'chipflow', label: 'Conectar no ChipFlow' }, { value: 'leona', label: 'Conectar na Leona' }]
/** problemas que fazem sentido em cada etapa (com o texto certo para cada uma) */
export function problemasDa(etapa) {
  if (etapa === 'whatsapp') return [
    { value: 'nenhum', label: 'Nenhum' }, { value: 'codigo_nao_chegou', label: 'Código SMS não chegou' },
    { value: 'caiu_na_hora', label: 'Logou e deslogou na hora' }, { value: 'nao_funciona', label: 'Logou mas não funciona' },
  ]
  if (etapa === 'leona') return PROBLEMA.map((o) => (o.value === 'qr_nao_carregou' ? { ...o, label: 'QR não carregou na Leona' } : o))
  return PROBLEMA
}
export const REDE = [{ value: '4g', label: '4G' }, { value: 'wifi', label: 'Wi-Fi' }]
export const REDE_USO = [...REDE, { value: 'trocou_wifi', label: 'Trocou sozinho para Wi-Fi' }]
export const METODO = [{ value: 'qr', label: 'QR code' }, { value: 'codigo', label: 'Código de pareamento' }]
export const PROBLEMA = [
  { value: 'nenhum', label: 'Nenhum' },
  { value: 'qr_nao_carregou', label: 'QR não carregou no ChipFlow' },
  { value: 'codigo_nao_chegou', label: 'Código não chegou' },
  { value: 'caiu_na_hora', label: 'Conectou e caiu na hora' },
  { value: 'nao_funciona', label: 'Conectou mas não funciona' },
]
export const SEGUNDO_PLANO = [{ value: 'aberto', label: 'Aberto em segundo plano' }, { value: 'fechado', label: 'Fechado' }]
// lista editável: estas são as sugestões; qualquer texto novo digitado vira opção para os próximos testes
export const VERSOES_APP = ['WhatsApp Business oficial', 'WhatsApp normal', 'WhatsApp clonado']
export const MOTIVO = { disconnected: 'Desconectado', logged_out: 'Deslogado (logged_out)', banned: 'Banido' }

export const labelDe = (lista, v) => lista.find((o) => o.value === v)?.label ?? (v || '—')
export const simNao = (v) => (v === true ? 'Sim' : v === false ? 'Não' : '—')

// ---------------------------------------------------------------- ficha automática (prévia no formulário)
// O banco grava a versão oficial (gatilho testes_conexao_ficha); aqui é só para mostrar antes de salvar.
export function fichaDoChip(chip, events, chips, em = new Date()) {
  if (!chip) return null
  const t = new Date(em).getTime()
  const ev = events.filter((e) => e.chip_id === chip.id && new Date(e.created_at).getTime() < t - 2 * 60_000)
  const quedas = ev.filter((e) => e.type === 'disconnected').sort((a, b) => b.created_at.localeCompare(a.created_at))
  const ultima = quedas[0]?.created_at ?? null
  const porConta = {}
  for (const c of chips) if (c.platform === 'Chip Flow' && c.status === 'estoque') porConta[c.chipflow_account || 'sem conta'] = (porConta[c.chipflow_account || 'sem conta'] ?? 0) + 1
  return {
    etiqueta: chip.nickname || null,
    numero: chip.number,
    conta_chipflow: chip.chipflow_account ?? null,
    celular: chip.celular ?? null,
    dias_aquecimento: chip.warmup_started_at ? Math.max(0, Math.floor((t - new Date(chip.warmup_started_at + 'T12:00:00').getTime()) / (24 * H))) : null,
    quedas_antes: quedas.length,
    ultima_queda_em: ultima,
    horas_parado: ultima ? Math.round((t - new Date(ultima).getTime()) / H * 10) / 10 : null,
    teve_analise: ev.some((e) => e.type === 'analysis_submitted'),
    teve_restricao: ev.some((e) => e.type === 'restricted'),
    teve_perdido: !!chip.lost_at,
    total_chipflow_momento: porConta,
    ...descansoAntes(ev, t),
  }
}

// Descanso = desde a última conexão (Leona ou ChipFlow), tempo sem conexão nenhuma com o WhatsApp em pé
// (Desconectado / Estoque fora do ChipFlow / Reserva), mais o tempo na Leona esperando o "Usar" (leona_descanso).
// Restrição e Em Análise vão para "bloqueado".
// Mesma conta do banco (supabase/sql/36_testes_descanso.sql): a situação de cada trecho vem do
// "de onde saiu" do evento seguinte; o último trecho usa o "para onde foi".
const conectado = (s, p) => s === 'ativo' || (s === 'estoque' && p === 'Chip Flow')
export const emDescanso = (s, p) => ['desconectado', 'reserva', 'recuperado', 'leona_descanso'].includes(s) || (s === 'estoque' && p !== 'Chip Flow')
function descansoAntes(ev, t) {
  const st = ev.filter((e) => e.to_status).sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id)
  if (!st.length) return { descanso_min: null, bloqueado_min: null }
  const trechos = st.map((e, i) => {
    const prox = st[i + 1]
    return { s: prox?.from_status ?? e.to_status, p: prox?.platform ?? e.platform, a: new Date(e.created_at).getTime(), b: prox ? new Date(prox.created_at).getTime() : t }
  })
  const desde = Math.max(-Infinity, ...trechos.filter((x) => conectado(x.s, x.p)).map((x) => x.a))
  let descanso = 0, bloqueado = 0
  for (const x of trechos) {
    if (x.a < desde) continue
    if (emDescanso(x.s, x.p)) descanso += x.b - x.a
    else if (['restricao', 'em_analise'].includes(x.s)) bloqueado += x.b - x.a
  }
  return { descanso_min: Math.floor(descanso / 60_000), bloqueado_min: Math.floor(bloqueado / 60_000) }
}

/** faixa de descanso para o resumo */
export function faixaDescanso(min) {
  if (min == null) return '—'
  if (min < 60) return 'Menos de 1h'
  if (min < 24 * 60) return '1h a 24h'
  if (min < 72 * 60) return '1 a 3 dias'
  return '3 dias ou mais'
}

/** Aviso de risco: caiu há menos de 24h, ou já caiu 3 vezes ou mais */
export function riscoDe(ficha) {
  if (!ficha) return null
  const motivos = []
  if (ficha.horas_parado != null && ficha.horas_parado < 24) motivos.push(`caiu há ${ficha.horas_parado < 1 ? 'menos de 1h' : Math.floor(ficha.horas_parado) + 'h'}`)
  if (ficha.quedas_antes >= 3) motivos.push(`já caiu ${ficha.quedas_antes} vezes`)
  return motivos.length ? motivos : null
}

// ---------------------------------------------------------------- resultado
export function resultadoDe(t) {
  if (t.pegou_restricao) return { key: 'restricao', label: 'Restrição', tone: 'orange' }
  if (t.caiu_em) return { key: 'caiu', label: `Caiu em ${fmtMin(t.minutos_ate_cair ?? minutos(t))}`, tone: 'red' }
  if (t.conectado_sem_funcionar) return { key: 'nao_funciona', label: 'Conectado sem funcionar', tone: 'yellow' }
  return { key: 'conectado', label: `Conectado há ${fmtMin((Date.now() - new Date(t.conectado_em).getTime()) / 60_000)}`, tone: 'green' }
}
const minutos = (t) => (t.caiu_em ? Math.floor((new Date(t.caiu_em) - new Date(t.conectado_em)) / 60_000) : null)
export function fmtMin(m) {
  if (m == null) return '—'
  m = Math.max(0, Math.floor(m))
  if (m < 60) return `${m} min`
  if (m < 48 * 60) { const h = Math.floor(m / 60), r = m % 60; return r ? `${h}h${String(r).padStart(2, '0')}` : `${h}h` }
  return `${Math.floor(m / 1440)} dias`
}

/** % que caiu em até X horas. Só entra na conta quem já tem resposta: caiu, ou está conectado há mais de X horas. */
export function taxaQueda(lista, horas) {
  let caiu = 0, n = 0, aguardando = 0
  const lim = horas * 60
  for (const t of lista) {
    const m = t.caiu_em ? (t.minutos_ate_cair ?? minutos(t)) : null
    if (m != null && m <= lim) { caiu++; n++ } else if (m != null || (Date.now() - new Date(t.conectado_em).getTime()) / 60_000 >= lim) n++
    else aguardando++
  }
  return { caiu, n, aguardando, pct: n ? Math.round((caiu / n) * 100) : null }
}

/** Grupos do resumo: cada um separa os testes por uma variável */
export const GRUPOS = [
  { key: 'etapa', label: 'Etapa', get: (t) => labelDe(ETAPA, t.etapa) },
  { key: 'rede', label: 'Rede na conexão', get: (t) => labelDe(REDE, t.rede_conexao) },
  { key: 'app', label: 'Versão do app', get: (t) => t.versao_app || '—' },
  { key: 'aparelho', label: 'Aparelho', get: (t) => t.aparelho_modelo || '—' },
  { key: 'metodo', label: 'Método', get: (t) => labelDe(METODO, t.metodo) },
  { key: 'plano', label: 'App em segundo plano', get: (t) => labelDe(SEGUNDO_PLANO, t.app_segundo_plano) },
  { key: 'conta', label: 'Conta do ChipFlow', get: (t) => t.conta_chipflow || '—' },
  { key: 'descanso', label: 'Descanso antes de conectar', get: (t) => faixaDescanso(t.descanso_min), ordem: ['Menos de 1h', '1h a 24h', '1 a 3 dias', '3 dias ou mais'] },
]

// ---------------------------------------------------------------- dados
const isMissingTable = (e) => /does not exist|schema cache|PGRST205|42P01/i.test(String(e?.message ?? e))
async function q(p) { const { data, error } = await p; if (error) throw new Error(error.message); return data }

function makeRemote() {
  return {
    local: false,
    load: () => q(supabase.from('testes_conexao').select('*').order('conectado_em', { ascending: false }).limit(2000)),
    subscribe(fn) {
      const ch = supabase.channel('testes-conexao-realtime').on('postgres_changes', { event: '*', schema: 'public', table: 'testes_conexao' }, fn)
      ch.subscribe()
      return () => supabase.removeChannel(ch)
    },
    insert: (rows) => q(supabase.from('testes_conexao').insert(rows).select()),
    update: (id, patch) => q(supabase.from('testes_conexao').update(patch).eq('id', id)),
    remove: (id) => q(supabase.from('testes_conexao').delete().eq('id', id)),
  }
}
function makeLocal(getCtx) {
  const listeners = new Set()
  const load = () => { try { return JSON.parse(localStorage.getItem(LOCAL_KEY)) ?? [] } catch { return [] } }
  const save = (d) => { try { localStorage.setItem(LOCAL_KEY, JSON.stringify(d)) } catch { /* sem storage */ } }
  const fire = () => listeners.forEach((fn) => fn())
  return {
    local: true,
    async load() { return load() },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    async insert(rows) {
      const { data } = getCtx()
      const novos = rows.map((r) => {
        const chip = data.chips.find((c) => c.id === r.chip_id)
        const { horas_parado, ...ficha } = fichaDoChip(chip, data.events, data.chips, r.conectado_em) ?? {}
        return { id: uid(), created_at: new Date().toISOString(), pegou_restricao: false, pediu_analise: false, conectado_sem_funcionar: false, ...ficha, horas_parado, ...r }
      })
      save([...novos, ...load()]); fire(); return novos
    },
    async update(id, patch) { save(load().map((t) => (t.id === id ? { ...t, ...patch } : t))); fire() },
    async remove(id) { save(load().filter((t) => t.id !== id)); fire() },
  }
}

const Ctx = createContext(null)
export const useTestes = () => useContext(Ctx)

export function TestesProvider({ children }) {
  const ctx = useStore()
  const ctxRef = useRef(ctx)
  ctxRef.current = ctx
  const { derived, toast } = ctx
  const logado = !!derived?.me
  const [store, setStore] = useState(() => (IS_DEMO || !supabase ? makeLocal(() => ctxRef.current) : makeRemote()))
  const [lista, setLista] = useState(null)

  const reload = useCallback(async () => {
    try { setLista(await store.load()) } catch (e) {
      if (!store.local && isMissingTable(e)) setStore(makeLocal(() => ctxRef.current))
      else toast?.(e.message || String(e), 'err', 6000)
    }
  }, [store, toast])

  useEffect(() => {
    if (!logado) return
    reload()
    let t
    const recarregar = () => { clearTimeout(t); t = setTimeout(reload, 150) }
    // tempo real: aplica só o teste que mudou (gasta menos do Supabase); se não der, relê a lista
    return store.subscribe((payload) => {
      if (!payload?.eventType) return recarregar()
      setLista((l) => {
        const nova = aplicarMudanca(l, payload)
        if (!nova) { queueMicrotask(recarregar); return l }
        return nova
      })
    })
  }, [logado, store, reload])

  const run = useCallback(async (fn, ok) => {
    try { const r = await fn(); if (ok) toast(ok); return r } catch (e) { toast(e.message || String(e), 'err', 6000); throw e }
  }, [toast])

  const act = useMemo(() => ({
    criar: (rows) => run(() => store.insert(rows).then((r) => { reload(); return r }), rows.length > 1 ? `${rows.length} testes salvos` : 'Teste salvo'),
    atualizar: (id, patch) => run(() => store.update(id, patch).then(reload), 'Teste atualizado'),
    excluir: (id) => run(() => store.remove(id).then(reload), 'Teste apagado'),
  }), [run, store, reload])

  // versões do app já usadas (a lista "editável": o que alguém digitar entra aqui)
  const versoes = useMemo(() => [...new Set([...VERSOES_APP, ...(lista ?? []).map((t) => t.versao_app).filter(Boolean)])], [lista])
  const aparelhos = useMemo(() => [...new Set((lista ?? []).map((t) => t.aparelho_modelo).filter(Boolean))], [lista])

  const value = useMemo(() => ({ lista, act, local: store.local, versoes, aparelhos }), [lista, act, store.local, versoes, aparelhos])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
