// Área Financeira da Central UGW: faturamento, custos, caixa, metas e distribuição de lucro.
// Só quem tem acesso (dono, ou membro liberado em Ajustes) carrega estes dados; o banco também bloqueia os outros.
// Enquanto as tabelas não existem no Supabase (prévia), tudo fica salvo só neste navegador.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { supabase } from './backendSupabase'
import { IS_DEMO, useStore } from './store'
import { uid } from './utils'

export const FIN_TABLES = ['fin_config', 'fin_lancamentos', 'fin_meses', 'fin_metas', 'fin_distribuicoes', 'fin_dias', 'fin_banco', 'fin_regras']
const LOCAL_KEY = 'ugw-fin-local-v1'

export const DEFAULT_FIN_CONFIG = {
  id: 1,
  caixa_inicial: 0,
  caixa_desde: monthOf(new Date().toLocaleDateString('en-CA')),
  socios: [{ nome: 'Vinícius', pct: 50 }, { nome: 'João', pct: 25 }, { nome: 'Luís', pct: 25 }],
  cat_entrada: ['Saque XPAG', 'Vendas', 'Rendimentos', 'Comissão', 'Outras Entradas'],
  cat_saida: ['Tráfego / Anúncios', 'Chips e Contingência', 'Ferramentas', 'Equipe', 'Impostos', 'Taxas', 'Outros Custos'],
}

// ------------------------------------------------------------------ datas e valores
/** 'yyyy-mm-dd' → 'yyyy-mm-01' */
export function monthOf(iso) { return String(iso).slice(0, 7) + '-01' }
export function addMonths(mes, n) {
  const [y, m] = mes.split('-').map(Number)
  const d = new Date(y, m - 1 + n, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
}
export const thisMonth = () => monthOf(new Date().toLocaleDateString('en-CA'))
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
export function fmtMonth(mes, short = false) {
  const [y, m] = mes.split('-').map(Number)
  return short ? `${MESES[m - 1].slice(0, 3)}/${String(y).slice(2)}` : `${MESES[m - 1]} ${y}`
}
export function addDays(iso, n) { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA') }
export function daysInMonth(mes) { const [y, m] = mes.split('-').map(Number); return new Date(y, m, 0).getDate() }

/** "1.234,56" · "1234.56" · "R$ 1.234" · "-50" → número (ou NaN) */
export function parseMoney(v) {
  if (typeof v === 'number') return v
  let s = String(v ?? '').replace(/[R$\s]/g, '').replace(/[^\d.,-]/g, '')
  if (!s) return NaN
  const lastComma = s.lastIndexOf(','), lastDot = s.lastIndexOf('.')
  if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.')        // 1.234,56
  else if (lastDot > lastComma && lastComma >= 0) s = s.replace(/,/g, '')    // 1,234.56
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '') // 1.234 (milhar com ponto)
  return Number(s)
}
export const n2 = (v) => Math.round((Number(v) || 0) * 100) / 100

// ------------------------------------------------------------------ faturamento diário (anúncios em US$, vendas em MX$)
export const CAT_SAQUE = 'Saque XPAG'
export const CAT_DIA_SAIDA = 'Tráfego / Anúncios'
export const CAT_DIA_ENTRADA = 'Faturamento XPAG'
/** lucro do mês = faturamento líquido diário da XPAG − tráfego diário − custos. O saque é só dinheiro mudando de lugar: conta no caixa, não no lucro. */
export const contaNoLucro = (l) => l.categoria !== CAT_SAQUE
/** caixa = dinheiro de verdade: o faturamento diário ainda está na XPAG até ser sacado */
export const contaNoCaixa = (l) => !l.fat && !l.taxa
export const CAT_TAXA_SAQUE = 'Taxas de Saque XPAG'
/** cada saque com o valor em MX$ informado gera um custo: MX$ × cotação do mercado no dia − o que caiu na conta.
 *  Não mexe no caixa (o saque já caiu líquido), só no lucro. */
function taxaDoSaque(l) {
  if (l.categoria !== CAT_SAQUE || !l.orig_valor || !l.cotacao) return []
  const taxa = n2(l.orig_valor * l.cotacao - l.valor)
  if (taxa <= 0) return []
  return [{ id: 'taxa-' + l.id, data: l.data, tipo: 'saida', categoria: CAT_TAXA_SAQUE, descricao: 'Spread + taxa do saque de MX$ ' + l.orig_valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 }), valor: taxa, taxa: true, saque: l, created_at: l.created_at }]
}
/** valores em R$ de um dia */
export function dayCalc(d) {
  const gastoBrl = n2((Number(d?.gasto_usd) || 0) * (Number(d?.cot_usd) || 0))
  const fatXpag = n2((Number(d?.fat_mxn) || 0) * (Number(d?.cot_mxn) || 0)) // líquido XPAG convertido
  const fatBr = n2(Number(d?.fat_brl) || 0) // operação do Brasil, já em reais
  const fatBrl = n2(fatXpag + fatBr)
  return { gastoBrl, fatXpag, fatBr, fatBrl, lucro: n2(fatBrl - gastoBrl) }
}
/** cada dia vira uma entrada (líquido XPAG) e uma saída (anúncios) */
function dayToLancamentos(d) {
  const c = dayCalc(d), out = []
  if (c.fatXpag > 0) out.push({ id: 'dia-e-' + d.dia, data: d.dia, tipo: 'entrada', categoria: CAT_DIA_ENTRADA, descricao: 'Líquido XPAG do dia (MX$)', valor: c.fatXpag, diario: true, fat: true, created_at: d.created_at })
  if (c.fatBr > 0) out.push({ id: 'dia-b-' + d.dia, data: d.dia, tipo: 'entrada', categoria: CAT_DIA_ENTRADA, descricao: 'Líquido operação Brasil do dia (R$)', valor: c.fatBr, diario: true, fat: true, created_at: d.created_at })
  if (c.gastoBrl > 0) out.push({ id: 'dia-s-' + d.dia, data: d.dia, tipo: 'saida', categoria: CAT_DIA_SAIDA, descricao: 'Anúncios do dia (US$)', valor: c.gastoBrl, diario: true, created_at: d.created_at })
  return out
}

/** cotação em R$ do dólar e do peso mexicano: hoje = agora; dia passado = fechamento daquele dia */
export async function fetchRates(dia) {
  const today = new Date().toLocaleDateString('en-CA')
  const base = 'https://economia.awesomeapi.com.br/json'
  if (!dia || dia >= today) {
    const r = await fetch(base + '/last/USD-BRL,MXN-BRL').then((x) => x.json())
    if (!r?.USDBRL?.bid) throw new Error('Não consegui buscar a cotação agora.')
    return { usd: Number(r.USDBRL.bid), mxn: Number(r.MXNBRL.bid), em: new Date().toISOString() }
  }
  const ymd = dia.replace(/-/g, '')
  // fim de semana / feriado não tem cotação: volta até 5 dias
  const start = new Date(dia + 'T12:00:00'); start.setDate(start.getDate() - 5)
  const ini = start.toLocaleDateString('en-CA').replace(/-/g, '')
  const get = (par) => fetch(base + '/daily/' + par + '/10?start_date=' + ini + '&end_date=' + ymd).then((x) => x.json())
  const [u, m] = await Promise.all([get('USD-BRL'), get('MXN-BRL')])
  if (!Array.isArray(u) || !u.length || !Array.isArray(m) || !m.length) throw new Error('Sem cotação para esse dia.')
  return { usd: Number(u[0].bid), mxn: Number(m[0].bid), em: new Date(Number(u[0].timestamp) * 1000).toISOString() }
}

// ------------------------------------------------------------------ Conta Simples (banco principal)
export const NATUREZAS = {
  saque_xpag: { label: 'Saque da XPAG', tone: 'text-emerald-300 bg-emerald-500/10 ring-emerald-500/30', sentido: 'entrada' },
  entrada: { label: 'Entrada', tone: 'text-emerald-300 bg-emerald-500/10 ring-emerald-500/30', sentido: 'entrada' },
  anuncios: { label: 'Anúncios (já contado)', tone: 'text-slate-300 bg-white/5 ring-white/15', sentido: 'saida' },
  distribuicao: { label: 'Distribuição de Lucro', tone: 'text-sky-300 bg-sky-500/10 ring-sky-500/30', sentido: 'saida' },
  saida: { label: 'Custo', tone: 'text-red-300 bg-red-500/10 ring-red-500/30', sentido: 'saida' },
  transferencia: { label: 'Entre contas (não conta)', tone: 'text-slate-400 bg-white/5 ring-white/10', sentido: null },
}
export const chaveDe = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim()
export const sentidoDe = (b) => (Number(b.valor) >= 0 ? 'entrada' : 'saida')
/** a regra que vale para um movimento (se houver) */
export function regraDe(regras, b) {
  const chave = chaveDe(b.contraparte || b.tipo)
  return regras.find((r) => r.chave === chave && r.sentido === sentidoDe(b)) ?? null
}
/** movimentos classificados viram lançamentos e pagamentos de lucro (somam no mês, no lucro e no caixa) */
function bancoToFin(banco, manualLanc, manualDist) {
  const lanc = [], dist = []
  for (const b of banco) {
    const v = n2(Math.abs(Number(b.valor))), base = { banco: true, created_at: b.created_at }
    if (b.natureza === 'saque_xpag') {
      // se o saque já foi lançado à mão (mesmo dia e valor), não conta de novo
      if (manualLanc.some((l) => l.categoria === CAT_SAQUE && l.data === b.data && Math.abs(l.valor - v) < 0.01)) continue
      lanc.push({ ...base, id: b.id, data: b.data, tipo: 'entrada', categoria: CAT_SAQUE, descricao: 'Saque XPAG · ' + (b.contraparte || 'Conta Simples'), valor: v })
    } else if (b.natureza === 'entrada' || b.natureza === 'saida') {
      lanc.push({ ...base, id: b.id, data: b.data, tipo: b.natureza, categoria: b.categoria || (b.natureza === 'entrada' ? 'Outras Entradas' : 'Outros Custos'), descricao: [b.contraparte, b.obs].filter(Boolean).join(' · ') || b.tipo, valor: v })
    } else if (b.natureza === 'distribuicao' && b.socio) {
      if (manualDist.some((d) => d.socio === b.socio && d.pago_em === b.data && Math.abs(d.valor - v) < 0.01)) continue
      dist.push({ ...base, id: b.id, mes: b.mes_ref || addMonths(monthOf(b.data), -1), socio: b.socio, valor: v, pago_em: b.data, obs: 'Conta Simples' })
    }
  }
  return { lanc, dist }
}

// ------------------------------------------------------------------ contas
export function sumBy(list, f = (x) => x.valor) { return n2(list.reduce((a, x) => a + (Number(f(x)) || 0), 0)) }

/** saques da XPAG de um mês: MX$ sacado, R$ recebido e quanto foi de taxa (spread + saque) */
export function monthSaques(fin, mes) {
  const list = fin.lancamentos.filter((l) => l.categoria === CAT_SAQUE && monthOf(l.data) === mes)
  const comCot = list.filter((l) => l.orig_valor && l.cotacao)
  const mercado = n2(comCot.reduce((a, l) => a + l.orig_valor * l.cotacao, 0))
  const recebidoComCot = sumBy(comCot)
  const taxas = n2(mercado - recebidoComCot)
  return { list, n: list.length, mxn: sumBy(list, (l) => l.orig_valor), recebido: sumBy(list), taxas, pct: mercado > 0 ? (taxas / mercado) * 100 : null }
}

/** totais de um mês */
export function monthTotals(fin, mes) {
  const doMes = fin.lancamentos.filter((l) => monthOf(l.data) === mes)
  const ent = doMes.filter((l) => l.tipo === 'entrada' && contaNoLucro(l)), sai = doMes.filter((l) => l.tipo === 'saida')
  const entradas = sumBy(ent), saidas = sumBy(sai)
  const cat = (list) => Object.entries(list.reduce((a, l) => ({ ...a, [l.categoria || 'Sem Categoria']: (a[l.categoria || 'Sem Categoria'] ?? 0) + Number(l.valor) }), {}))
    .map(([k, v]) => [k, n2(v)]).sort((a, b) => b[1] - a[1])
  return { lanc: doMes, entradas, saidas, lucro: n2(entradas - saidas), catEntrada: cat(ent), catSaida: cat(sai) }
}

/** distribuição do lucro de um mês entre os sócios */
export function monthDistribution(fin, mes) {
  const { lucro } = monthTotals(fin, mes)
  const meta = fin.meses.find((m) => m.mes === mes)
  const reservaPct = Number(meta?.reserva_pct) || 0
  const reserva = lucro > 0 ? n2(lucro * reservaPct / 100) : 0
  const aDistribuir = lucro > 0 ? n2(lucro - reserva) : 0
  const pagos = fin.distribuicoes.filter((d) => d.mes === mes)
  const socios = (fin.config.socios ?? []).map((s) => {
    const devido = n2(aDistribuir * (Number(s.pct) || 0) / 100)
    const pago = sumBy(pagos.filter((d) => d.socio === s.nome))
    return { ...s, devido, pago, falta: n2(Math.max(0, devido - pago)) }
  })
  return { lucro, reservaPct, reserva, aDistribuir, socios, pagos, totalPago: sumBy(pagos) }
}

/** saldo do caixa: caixa inicial + entradas − saídas − lucros pagos (tudo a partir da data do caixa inicial) */
export function cashFlow(fin) {
  const desde = fin.config.caixa_desde ?? '0000-01-01'
  const lanc = fin.lancamentos.filter((l) => l.data >= desde && contaNoCaixa(l))
  const dist = fin.distribuicoes.filter((d) => d.pago_em >= desde)
  const meses = new Set([...lanc.map((l) => monthOf(l.data)), ...dist.map((d) => monthOf(d.pago_em)), monthOf(desde), thisMonth()])
  let saldo = n2(fin.config.caixa_inicial)
  const rows = [...meses].filter((m) => m >= monthOf(desde)).sort().map((mes) => {
    const l = lanc.filter((x) => monthOf(x.data) === mes)
    const entradas = sumBy(l.filter((x) => x.tipo === 'entrada'))
    const saidas = sumBy(l.filter((x) => x.tipo === 'saida'))
    const lucros = sumBy(dist.filter((d) => monthOf(d.pago_em) === mes))
    const inicio = saldo
    saldo = n2(saldo + entradas - saidas - lucros)
    return { mes, inicio, entradas, saidas, lucros, fim: saldo }
  })
  return { saldo, rows }
}

// ------------------------------------------------------------------ armazenamento
function localLoad() {
  let db = null
  try { db = JSON.parse(localStorage.getItem(LOCAL_KEY)) } catch { /* nada */ }
  return { fin_dias: [], fin_banco: [], fin_regras: [], ...(db ?? { fin_config: [DEFAULT_FIN_CONFIG], fin_lancamentos: [], fin_meses: [], fin_metas: [], fin_distribuicoes: [] }) }
}
function localSave(db) { try { localStorage.setItem(LOCAL_KEY, JSON.stringify(db)) } catch { /* sem storage */ } }

const isMissingTable = (e) => /does not exist|schema cache|PGRST205|42P01|column .*financeiro/i.test(String(e?.message ?? e))

async function q(p) { const { data, error } = await p; if (error) throw error; return data }

function makeRemote() {
  return {
    local: false,
    async load(t) {
      if (t === 'fin_config') return q(supabase.from(t).select('*'))
      if (t === 'fin_lancamentos') return q(supabase.from(t).select('*').order('data', { ascending: false }).order('created_at', { ascending: false }).limit(20000))
      return q(supabase.from(t).select('*').order('created_at'))
    },
    subscribe(fn) {
      const ch = supabase.channel('fin-realtime')
      FIN_TABLES.forEach((t) => ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, () => fn(t)))
      ch.subscribe()
      return () => supabase.removeChannel(ch)
    },
    insert: (t, rows) => q(supabase.from(t).insert(rows).select()),
    update: (t, id, patch) => q(supabase.from(t).update(patch).eq('id', id).select()),
    upsertMonth: (row) => q(supabase.from('fin_meses').upsert(row, { onConflict: 'mes' }).select()),
    upsertRule: (row) => q(supabase.from('fin_regras').upsert(row, { onConflict: 'chave,sentido' }).select()),
    upsertDay: (row) => q(supabase.from('fin_dias').upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: 'dia' }).select()),
    remove: (t, id) => q(supabase.from(t).delete().eq('id', id)),
    setAccess: (target, allow) => q(supabase.rpc('set_finance_access', { target, allow })),
  }
}

function makeLocal() {
  const listeners = new Set()
  const fire = (t) => listeners.forEach((fn) => fn(t))
  const now = () => new Date().toISOString()
  return {
    local: true,
    async load(t) { return structuredClone(localLoad()[t] ?? []) },
    subscribe(fn) {
      listeners.add(fn)
      const onStorage = (e) => { if (e.key === LOCAL_KEY) fire('*') }
      window.addEventListener('storage', onStorage)
      return () => { listeners.delete(fn); window.removeEventListener('storage', onStorage) }
    },
    async insert(t, rows) {
      const db = localLoad()
      const out = [].concat(rows).map((r) => ({ id: uid(), created_at: now(), ...r }))
      db[t] = [...(db[t] ?? []), ...out]; localSave(db); fire(t); return out
    },
    async update(t, id, patch) {
      const db = localLoad()
      db[t] = db[t].map((r) => (r.id === id ? { ...r, ...patch } : r)); localSave(db); fire(t)
    },
    async upsertMonth(row) {
      const db = localLoad()
      const i = db.fin_meses.findIndex((m) => m.mes === row.mes)
      if (i >= 0) db.fin_meses[i] = { ...db.fin_meses[i], ...row }
      else db.fin_meses.push({ id: uid(), created_at: now(), reserva_pct: 0, obs: '', ...row })
      localSave(db); fire('fin_meses')
    },
    async upsertRule(row) {
      const db = localLoad()
      const i = db.fin_regras.findIndex((r) => r.chave === row.chave && r.sentido === row.sentido)
      if (i >= 0) db.fin_regras[i] = { ...db.fin_regras[i], ...row }
      else db.fin_regras.push({ id: uid(), created_at: now(), ...row })
      localSave(db); fire('fin_regras')
    },
    async upsertDay(row) {
      const db = localLoad()
      const i = db.fin_dias.findIndex((d) => d.dia === row.dia)
      if (i >= 0) db.fin_dias[i] = { ...db.fin_dias[i], ...row, updated_at: now() }
      else db.fin_dias.push({ id: uid(), created_at: now(), ...row })
      localSave(db); fire('fin_dias')
    },
    async remove(t, id) { const db = localLoad(); db[t] = db[t].filter((r) => r.id !== id); localSave(db); fire(t) },
    async setAccess() { throw new Error('Na prévia o acesso ao financeiro ainda não é salvo no banco.') },
    async fillExample() { localSave(exampleData()); fire('*') },
    async clearAll() { localStorage.removeItem(LOCAL_KEY); fire('*') },
  }
}

// ------------------------------------------------------------------ contexto
const Ctx = createContext(null)
export const useFinance = () => useContext(Ctx)

/** quem pode ver o financeiro (o banco confere de novo com is_finance()) */
export function financeAccess(me) {
  if (IS_DEMO || !supabase) return true
  if (!me) return false
  if (me.financeiro === undefined) return true // tabelas ainda não criadas (prévia): testa e cai no modo local
  return me.role === 'dono' || me.financeiro === true
}

export function FinanceProvider({ children }) {
  const { derived, toast } = useStore()
  const allowed = financeAccess(derived?.me)
  const [store, setStore] = useState(() => (IS_DEMO || !supabase ? makeLocal() : makeRemote()))
  const [raw, setRaw] = useState(null)
  const [mes, setMes] = useState(thisMonth)

  const reload = useCallback(async (t) => {
    const list = !t || t === '*' ? FIN_TABLES : [t]
    try {
      const res = await Promise.all(list.map((x) => store.load(x)))
      setRaw((d) => ({ ...(d ?? {}), ...Object.fromEntries(list.map((x, i) => [x, res[i]])) }))
    } catch (e) {
      if (!store.local && isMissingTable(e)) setStore(makeLocal()) // banco sem as tabelas ainda → prévia local
      else toast?.(e.message || String(e), 'err', 6000)
    }
  }, [store, toast])

  useEffect(() => {
    if (!allowed) return
    reload()
    const timers = {}
    const unsub = store.subscribe((t) => { clearTimeout(timers[t]); timers[t] = setTimeout(() => reload(t), 150) })
    return unsub
  }, [allowed, store, reload])

  const fin = useMemo(() => {
    if (!raw || FIN_TABLES.some((t) => !raw[t])) return null
    const manualLanc = raw.fin_lancamentos.map((l) => ({ ...l, valor: Number(l.valor) }))
    const manualDist = raw.fin_distribuicoes.map((d) => ({ ...d, valor: Number(d.valor) }))
    const banco = raw.fin_banco.map((b) => ({ ...b, valor: Number(b.valor) })).sort((a, b) => b.data.localeCompare(a.data) || String(b.id).localeCompare(String(a.id)))
    const fromBanco = bancoToFin(banco, manualLanc, manualDist)
    const manualFull = raw.fin_lancamentos.map((l) => ({ ...l, valor: Number(l.valor), orig_valor: l.orig_valor == null ? null : Number(l.orig_valor), cotacao: l.cotacao == null ? null : Number(l.cotacao) }))
    return {
      banco,
      regras: raw.fin_regras,
      config: { ...DEFAULT_FIN_CONFIG, ...(raw.fin_config[0] ?? {}) },
      dias: raw.fin_dias,
      lancamentos: [...manualFull, ...manualFull.flatMap(taxaDoSaque), ...raw.fin_dias.flatMap(dayToLancamentos), ...fromBanco.lanc].sort((a, b) => b.data.localeCompare(a.data) || String(b.created_at).localeCompare(String(a.created_at))),
      meses: raw.fin_meses,
      metas: raw.fin_metas,
      distribuicoes: [...manualDist, ...fromBanco.dist],
    }
  }, [raw])

  const run = useCallback(async (fn, ok) => {
    try { const r = await fn(); if (ok) toast(ok); return r }
    catch (e) { toast(e.message || String(e), 'err', 6000); throw e }
  }, [toast])

  const act = useMemo(() => ({
    add: (t, rows, ok = 'Salvo') => run(() => store.insert(t, rows).then((r) => { reload(t); return r }), ok),
    update: (t, id, patch, ok = 'Salvo') => run(() => store.update(t, id, patch).then(() => reload(t)), ok),
    remove: (t, id, ok = 'Excluído') => run(() => store.remove(t, id).then(() => reload(t)), ok),
    /** classifica movimentos do banco; com regra=true, vale também para os outros (e os futuros) da mesma contraparte */
    classify: (b, patch, regra) => run(async () => {
      await store.update('fin_banco', b.id, { ...patch, updated_at: new Date().toISOString() })
      if (regra) {
        const chave = chaveDe(b.contraparte || b.tipo), sentido = sentidoDe(b)
        await store.upsertRule({ chave, sentido, natureza: patch.natureza, categoria: patch.categoria ?? null, socio: patch.socio ?? null })
        const outros = (raw?.fin_banco ?? []).filter((x) => x.id !== b.id && !x.natureza && chaveDe(x.contraparte || x.tipo) === chave && sentidoDe(x) === sentido)
        for (const x of outros) {
          const extra = patch.natureza === 'distribuicao' ? { mes_ref: addMonths(monthOf(x.data), -1) } : {}
          await store.update('fin_banco', x.id, { natureza: patch.natureza, categoria: patch.categoria ?? null, socio: patch.socio ?? null, ...extra })
        }
        await reload('fin_regras')
      }
      await reload('fin_banco')
    }, 'Classificado'),
    saveDay: (row, ok) => run(() => store.upsertDay(row).then(() => reload('fin_dias')), ok),
    saveMonth: (row, ok = 'Metas salvas') => run(() => store.upsertMonth(row).then(() => reload('fin_meses')), ok),
    saveConfig: (patch, ok = 'Salvo') => run(async () => {
      if (store.local) { const db = localLoad(); db.fin_config = [{ ...DEFAULT_FIN_CONFIG, ...(db.fin_config[0] ?? {}), ...patch }]; localSave(db) }
      else await q(supabase.from('fin_config').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', 1))
      await reload('fin_config')
    }, ok),
    setAccess: (target, allow) => run(() => store.setAccess(target, allow), allow ? 'Financeiro liberado' : 'Acesso ao financeiro retirado'),
    fillExample: () => run(() => store.fillExample().then(() => reload()), 'Exemplo carregado'),
    clearAll: () => run(() => store.clearAll().then(() => reload()), 'Prévia zerada'),
  }), [run, store, reload, raw])

  const value = useMemo(() => ({ allowed, fin, act, mes, setMes, local: store.local }), [allowed, fin, act, mes, store.local])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

// ------------------------------------------------------------------ exemplo (só na prévia)
function exampleData() {
  const cur = thisMonth()
  const meses = [addMonths(cur, -2), addMonths(cur, -1), cur]
  const lanc = [], dias = []
  const today = Number(new Date().toLocaleDateString('en-CA').slice(8, 10))
  let seed = 7
  const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280 }
  meses.forEach((m, mi) => {
    const last = m === cur ? today : daysInMonth(m)
    for (let d = 1; d <= last; d++) {
      const data = m.slice(0, 8) + String(d).padStart(2, '0')
      const cot_usd = Math.round((5.45 + rnd() * 0.2) * 10000) / 10000, cot_mxn = Math.round((0.28 + rnd() * 0.02) * 10000) / 10000
      dias.push({ id: uid(), dia: data, gasto_usd: n2((2600 + rnd() * 1800) / cot_usd), cot_usd, fat_mxn: n2((5500 + rnd() * 4000 + mi * 600) / cot_mxn), cot_mxn, created_at: data })
    }
    const d5 = m.slice(0, 8) + String(m === cur ? Math.min(5, today) : 5).padStart(2, '0')
    lanc.push({ id: uid(), data: d5, tipo: 'saida', categoria: 'Equipe', descricao: 'Salários', valor: 18000, created_at: d5 })
    lanc.push({ id: uid(), data: d5, tipo: 'saida', categoria: 'Ferramentas', descricao: 'Leona, ChipFlow e outras', valor: 2400, created_at: d5 })
    lanc.push({ id: uid(), data: d5, tipo: 'saida', categoria: 'Chips e Contingência', descricao: 'Recargas e chips novos', valor: 1500, created_at: d5 })
    lanc.push({ id: uid(), data: d5, tipo: 'saida', categoria: 'Impostos', descricao: 'DAS', valor: 6200, created_at: d5 })
  })
  dias.filter((d) => Number(d.dia.slice(8)) % 7 === 0).forEach((d) => {
    const semana = dias.filter((x) => x.dia <= d.dia && x.dia > addDays(d.dia, -7))
    const mxn = n2(semana.reduce((a, x) => a + x.fat_mxn, 0)), cot = d.cot_mxn
    const rec = n2(mxn * cot * 0.94)
    lanc.push({ id: uid(), data: d.dia, tipo: 'entrada', categoria: 'Saque XPAG', valor: rec, orig_valor: mxn, orig_moeda: 'MXN', cotacao: cot,
      descricao: 'Saque de MX$ ' + mxn.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) + ' · taxas ~6%', created_at: d.dia })
  })
  const banco = exampleBanco(cur, today)
  return {
    fin_banco: banco.mov,
    fin_regras: banco.regras,
    fin_config: [{ ...DEFAULT_FIN_CONFIG, caixa_inicial: 40000, caixa_desde: meses[0] }],
    fin_lancamentos: lanc,
    fin_dias: dias,
    fin_meses: meses.map((m) => ({ id: uid(), mes: m, meta_faturamento: 260000, meta_lucro: 60000, teto_custos: 190000, reserva_pct: 20, obs: '', created_at: m })),
    fin_metas: [
      { id: uid(), mes: cur, titulo: 'Vendas por dia', alvo: 100, atual: 72, concluida: false, created_at: cur },
      { id: uid(), mes: cur, titulo: 'Subir oferta nova no ar', alvo: null, atual: null, concluida: true, created_at: cur },
      { id: uid(), mes: cur, titulo: 'Zerar chips desconectados até o dia 15', alvo: null, atual: null, concluida: false, created_at: cur },
    ],
    fin_distribuicoes: [meses[0], meses[1]].flatMap((m) => [
      { id: uid(), mes: m, socio: 'Vinícius', valor: 15000, pago_em: addMonths(m, 1), obs: '', created_at: m },
      { id: uid(), mes: m, socio: 'João', valor: 7500, pago_em: addMonths(m, 1), obs: '', created_at: m },
      { id: uid(), mes: m, socio: 'Luís', valor: 7500, pago_em: addMonths(m, 1), obs: '', created_at: m },
    ]),
  }
}

function exampleBanco(cur, today) {
  const ant = addMonths(cur, -1)
  const d = (m, dia) => m.slice(0, 8) + String(dia).padStart(2, '0')
  const R = (chave, sentido, natureza, categoria = null, socio = null) => ({ id: uid(), chave, sentido, natureza, categoria, socio, created_at: ant })
  const regras = [
    R('NETWISE INOVACAO E NEGOCIOS LTDA', 'entrada', 'saque_xpag'), R('ZYVAH TECNOLOGIA E NEGOCIOS LTDA', 'entrada', 'saque_xpag'),
    R('BLIND PAY SOCIEDADE PRESTADORA DE SERVICOS DE ATIVOS VIRTUAIS LTDA', 'saida', 'anuncios'),
    R('EVM NEGOCIOS LTDA', 'saida', 'distribuicao', null, 'Vinícius'), R('JOAO VITOR DE MELO', 'saida', 'distribuicao', null, 'João'),
    R('LUIS FELLIPE DE MELO', 'saida', 'distribuicao', null, 'Luís'), R('TIM S A', 'saida', 'saida', 'Chips e Contingência'),
    R('RENTABILIDADE CDI', 'entrada', 'entrada', 'Rendimentos'),
  ]
  let n = 0
  const M = (data, valor, tipo, contraparte) => ({ id: 'cs-ex' + (++n), data, valor, tipo, contraparte, descricao: '', natureza: null, categoria: null, socio: null, mes_ref: null, obs: '', created_at: data })
  const mov = [
    M(d(ant, 27), 4585.49, 'Recebimento via PIX', 'NETWISE INOVACAO E NEGOCIOS LTDA'),
    M(d(ant, 27), 5384.57, 'Recebimento via PIX', 'EVM NEGOCIOS LTDA'),
    M(d(ant, 27), -1124.72, 'PIX Enviado', 'BLIND PAY SOCIEDADE PRESTADORA DE SERVICOS DE ATIVOS VIRTUAIS LTDA'),
    M(d(ant, 28), 0.81, 'Rentabilidade CDI', ''),
    M(d(ant, 30), -15, 'PIX Enviado', 'TIM S A'),
    M(d(ant, 30), -1131.01, 'PIX Enviado', 'BLIND PAY SOCIEDADE PRESTADORA DE SERVICOS DE ATIVOS VIRTUAIS LTDA'),
    M(d(ant, 30), 1898.86, 'Recebimento via PIX', 'ZYVAH TECNOLOGIA E NEGOCIOS LTDA'),
    M(d(ant, 30), -389.9, 'Pagamento de boleto', 'HOSTINGER SERVICOS DE INTERNET'),
    M(d(cur, Math.min(1, today)), 921.44, 'Recebimento via PIX', 'NETWISE INOVACAO E NEGOCIOS LTDA'),
    M(d(cur, Math.min(1, today)), -2354.94, 'PIX Enviado', 'LUIS FELLIPE DE MELO'),
    M(d(cur, Math.min(1, today)), -2278.24, 'PIX Enviado', 'JOAO VITOR DE MELO'),
    M(d(cur, Math.min(1, today)), -7935.12, 'PIX Enviado', 'EVM NEGOCIOS LTDA'),
    M(d(cur, Math.min(1, today)), -15, 'PIX Enviado', 'TIM S A'),
  ]
  // EVM 27/11 (entrada): saque da XPAG que o gateway mandou para a conta do Vinícius e ele repassou
  Object.assign(mov[1], { natureza: 'saque_xpag', obs: 'Saque XPAG repassado pelo Vinícius' })
  // aplica as regras, como a sincronização faz
  for (const b of mov) {
    const r = !b.natureza && regraDe(regras, b)
    if (r) Object.assign(b, { natureza: r.natureza, categoria: r.categoria, socio: r.socio, mes_ref: r.natureza === 'distribuicao' ? addMonths(monthOf(b.data), -1) : null })
  }
  return { mov, regras }
}
