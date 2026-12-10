// Copiloto de Anúncios na Central: lê as tabelas cop_* (gravadas pela função copiloto-sync), roda o motor
// e entrega o "modelo" às telas da área Anúncios. Só quem vê o financeiro carrega estes dados.
// Sem as tabelas no Supabase (prévia) ou no modo demonstração, usa dados de exemplo.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { supabase } from '../backendSupabase'
import { financeAccess } from '../finance'
import { IS_DEMO, useStore } from '../store'
import { addDays, mergeCfg, todayISO } from './engine'
import { buildModel, filterByAccounts } from './analise'
import { makeDemo } from './demo'

const Ctx = createContext(null)
export const useCopiloto = () => useContext(Ctx)
const DIAS = 35 // o motor olha até 30 dias (estagnação = 2 × 7, janelas de 30)
const isMissingTable = (e) => /does not exist|schema cache|PGRST205|42P01/i.test(String(e?.message ?? e))
const LOCAL_CFG = 'ugw-copiloto-cfg-v1'

/** lê uma tabela inteira em páginas de 1000 (limite do Supabase por pedido) */
async function todas(build) {
  const out = []
  for (let i = 0; i < 200; i++) {
    const { data, error } = await build().range(i * 1000, i * 1000 + 999)
    if (error) throw error
    out.push(...data)
    if (data.length < 1000) break
  }
  return out
}
async function loadRemote() {
  const de = addDays(todayISO(), -(DIAS - 1))
  const [contas, campanhas, conjuntos, anuncios, gasto, vendas, log, sync, cfg] = await Promise.all([
    todas(() => supabase.from('cop_contas').select('*').order('nome')),
    todas(() => supabase.from('cop_campanhas').select('*').order('id')),
    todas(() => supabase.from('cop_conjuntos').select('*').order('id')),
    todas(() => supabase.from('cop_anuncios').select('*').order('id')),
    todas(() => supabase.from('cop_gasto').select('anuncio, dia, conta, gasto, gasto_brl').gte('dia', de).order('dia').order('anuncio')),
    todas(() => supabase.from('cop_vendas').select('*').gte('dia', de).order('dia').order('anuncio')),
    todas(() => supabase.from('cop_orcamentos_log').select('*').order('em', { ascending: false })),
    supabase.from('cop_sync').select('*').eq('id', 1).maybeSingle().then((r) => { if (r.error) throw r.error; return r.data }),
    supabase.from('cop_config').select('*').eq('id', 1).maybeSingle().then((r) => { if (r.error) throw r.error; return r.data }),
  ])
  return { raw: { contas, campanhas, conjuntos, anuncios, gasto, vendas, log, sync }, cfg: cfg?.valores ?? {} }
}

export function CopilotoProvider({ children }) {
  const { derived, toast } = useStore()
  const allowed = financeAccess(derived?.me)
  const [previa, setPrevia] = useState(IS_DEMO || !supabase)
  const [raw, setRaw] = useState(null)
  const [cfgSaved, setCfgSaved] = useState(null)
  const [erro, setErro] = useState(null)
  const [atualizando, setAtualizando] = useState(false)
  const [tick, setTick] = useState(0) // relógio: "hoje" e as esperas em horas mudam com o tempo

  const reload = useCallback(async () => {
    if (previa) {
      setRaw(makeDemo())
      try { setCfgSaved(JSON.parse(localStorage.getItem(LOCAL_CFG) || '{}')) } catch { setCfgSaved({}) }
      return
    }
    try {
      const r = await loadRemote()
      setRaw(r.raw); setCfgSaved(r.cfg); setErro(null)
    } catch (e) {
      if (isMissingTable(e)) setPrevia(true)
      else setErro(e.message || String(e))
    }
  }, [previa])

  useEffect(() => {
    if (!allowed) return
    reload()
    if (previa) return
    // a função grava cop_sync no fim de cada leitura: é o sinal para recarregar
    const ch = supabase.channel('copiloto')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cop_sync' }, () => reload())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cop_config' }, () => reload())
      .subscribe()
    const t = setInterval(reload, 15 * 60000) // rede de segurança se o tempo real cair
    return () => { supabase.removeChannel(ch); clearInterval(t) }
  }, [allowed, previa, reload])
  useEffect(() => { const t = setInterval(() => setTick((x) => x + 1), 60000); return () => clearInterval(t) }, [])

  const cfg = useMemo(() => mergeCfg(cfgSaved || {}), [cfgSaved])
  const model = useMemo(() => (raw && cfgSaved ? buildModel(raw, cfgSaved) : null), [raw, cfgSaved, tick]) // eslint-disable-line react-hooks/exhaustive-deps

  // filtro de contas da tela (não muda a leitura: a função sempre lê todas as contas marcadas)
  const [contasTela, setContasTela] = useState(null) // null = todas
  // período das telas (Hoje, Ontem, Últimos 7 Dias, Personalizado); a recomendação usa sempre a janela das Regras
  const [periodo, setPeriodoSt] = useState(() => { try { return JSON.parse(localStorage.getItem('ugw-copiloto-periodo') || 'null') || { key: '7d' } } catch { return { key: '7d' } } })
  const setPeriodo = useCallback((p) => { setPeriodoSt(p); try { localStorage.setItem('ugw-copiloto-periodo', JSON.stringify(p)) } catch { /* ok */ } }, [])
  // operação: Vini (vendas na Leona 1) ou UGW (vendas na Leona 2)
  const [operacao, setOperacaoSt] = useState(() => { try { return localStorage.getItem('ugw-copiloto-operacao') || 'todas' } catch { return 'todas' } })
  const setOperacao = useCallback((o) => { setOperacaoSt(o); try { localStorage.setItem('ugw-copiloto-operacao', o) } catch { /* ok */ } }, [])
  const view = useMemo(() => (model ? filterByAccounts(model, contasTela, operacao) : null), [model, contasTela, operacao])

  const salvarRegras = useCallback(async (valores) => {
    if (previa) {
      localStorage.setItem(LOCAL_CFG, JSON.stringify(valores)); setCfgSaved(valores); toast?.('Regras salvas neste navegador (prévia)')
      return
    }
    const { error } = await supabase.from('cop_config').update({ valores, updated_at: new Date().toISOString() }).eq('id', 1)
    if (error) { toast?.(error.message, 'err', 6000); throw error }
    setCfgSaved(valores); toast?.('Regras salvas')
  }, [previa, toast])

  const usarConta = useCallback(async (id, usar) => {
    if (previa) { toast?.('Na prévia as contas são de exemplo'); return }
    const { error } = await supabase.from('cop_contas').update({ usar }).eq('id', id)
    if (error) { toast?.(error.message, 'err', 6000); return }
    setRaw((r) => ({ ...r, contas: r.contas.map((c) => (c.id === id ? { ...c, usar } : c)) }))
    toast?.(usar ? 'A conta entra na próxima leitura' : 'A conta sai da próxima leitura')
  }, [previa, toast])

  /** "Atualizar Agora": pede uma leitura nova à função copiloto-sync, com o seu login */
  const atualizar = useCallback(async (dias) => {
    if (previa) { toast?.('Na prévia os dados são de exemplo'); return }
    setAtualizando(true)
    try {
      const { data, error } = await supabase.functions.invoke('copiloto-sync' + (dias ? '?dias=' + dias : ''), { body: {} })
      if (error) throw error
      if (data && data.ok === false) throw new Error(data.error || 'a leitura falhou')
      await reload()
      toast?.('Dados atualizados' + (data?.segundos ? ' em ' + data.segundos + 's' : ''))
    } catch (e) {
      toast?.('Não consegui atualizar: ' + (e.message || e), 'err', 7000)
    } finally { setAtualizando(false) }
  }, [previa, reload, toast])

  const value = useMemo(() => ({
    allowed, previa, erro, model, view, cfg, cfgSaved, salvarRegras, usarConta, atualizar, atualizando, reload,
    contasTela, setContasTela, operacao, setOperacao, periodo, setPeriodo, sync: raw?.sync ?? null, contas: raw?.contas ?? [],
  }), [allowed, previa, erro, model, view, cfg, cfgSaved, salvarRegras, usarConta, atualizar, atualizando, reload, contasTela, operacao, setOperacao, periodo, setPeriodo, raw])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
