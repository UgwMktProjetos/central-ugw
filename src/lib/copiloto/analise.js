/*
 * COPILOTO DE ANÚNCIOS — leitura dos dados e as regras das telas (Diário, Testes, Facebook).
 * Módulo puro: recebe as linhas do banco e devolve o que as telas mostram. Copiado do artefato
 * "Copiloto de Anúncios" (versão de 10/12/2026); os comentários dizem o porquê de cada regra.
 */
import * as E from './engine'

export const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim()
export const ACT_ORDER = { pausar: 0, olho: 1, escalar: 2, testar: 3, observar: 4 }
export const ACT_DESC = {
  pausar: 'Está perdendo dinheiro ou sem resultado',
  olho: 'Custo por compra piorou ou oscila nos últimos 3 dias',
  escalar: 'Bom retorno com volume — pode receber mais verba',
  testar: 'Poucos dados ou algo a corrigir/testar',
  observar: 'Dentro da meta, sem sinais fortes',
}
export const CLS_LABEL = { bom: 'bom', mediano: 'mediano', ruim: 'ruim', sem: 'sem dados' }

/* ------------------------------------------------------------------ período das telas */
export function periodDates(range, today) {
  if (range.key === 'hoje') return [today]
  if (range.key === 'ontem') return [E.addDays(today, -1)]
  if (range.key === 'custom' && range.start && range.end) {
    let s = range.start, e = range.end
    if (s > e) [s, e] = [e, s]
    if (e > today) e = today
    if (s > e) s = e
    return E.dateRange(e, Math.min(90, E.daysBetween(s, e) + 1))
  }
  return E.dateRange(today, 7)
}

/* ------------------------------------------------------------------ oferta pelo nome */
const OFFER_SKIP = /^(cbo|bid|abo|compras?|conversao|conversoes|vendas?|copia|teste|novo|nova|ad|ads|adv|camp|campanha|conjunto|criativo|publico|aberto|frio|quente|lal|lookalike|interesse|retargeting|remarketing|whats|whatsapp|wpp|direto|site|br|us|mx|pt|esp)$/
export function offerOf(name, cfg) {
  const p = E.productFor({ nameKey: norm(name) }, cfg)
  // "Adubo 3258" e "Adubo" são a MESMA oferta com metas diferentes: o número no fim não entra no rótulo
  if (p) return (p.name.replace(/\s+\d{3,}\s*$/, '').trim() || p.name).toUpperCase()
  let best = ''
  norm(name).split(/[-–—|/:]+/).forEach((part) => {
    const w = part.replace(/\bads?\s*\d+(\.\d+)?\b/g, ' ').replace(/\d+([.,]\d+)?/g, ' ').replace(/\s+/g, ' ').trim()
    if (!w) return
    const s = w.split(' ').filter((x) => x.length > 1 && !OFFER_SKIP.test(x)).join(' ')
    if (s.length > best.length) best = s
  })
  return best ? best.toUpperCase() : ''
}

/* ------------------------------------------------------------------ montagem a partir do banco
 * raw = { contas, campanhas, conjuntos, anuncios, gasto, vendas, log, sync }
 * Devolve o "modelo": árvore (contas/campanhas/conjuntos/anúncios), os anúncios com os dias,
 * o resultado do motor por anúncio e por UNIDADE (campanha no CBO, conjunto no ABO). */
export function buildModel(raw, cfgIn, opts = {}) {
  const cfg = E.mergeCfg(cfgIn)
  const today = opts.today || E.todayISO()
  const accts = {}
  ;(raw.contas || []).forEach((c) => { accts[c.id] = { id: c.id, name: c.nome, currency: c.moeda || 'USD', usar: c.usar } })
  const tree = { ads: {}, adsets: {}, campaigns: {} }
  ;(raw.campanhas || []).forEach((c) => { tree.campaigns[c.id] = { acct: c.conta, name: c.nome, status: c.status || '', daily: num(c.orc_diario), lifetime: num(c.orc_vitalicio) } })
  ;(raw.conjuntos || []).forEach((s) => { tree.adsets[s.id] = { acct: s.conta, camp: s.campanha || '', name: s.nome, daily: num(s.orc_diario), lifetime: num(s.orc_vitalicio) } })
  ;(raw.anuncios || []).forEach((a) => { tree.ads[a.id] = { acct: a.conta, adset: a.conjunto || '', camp: a.campanha || '', name: a.nome } })

  const ads = {}
  const get = (id) => ads[id] || (ads[id] = { id, days: {}, hasSpend: false, products: {}, conns: {} })
  let loadedFrom = null
  ;(raw.vendas || []).forEach((v) => {
    const a = get(v.anuncio), d = String(v.dia).slice(0, 10), r = a.days[d] || (a.days[d] = {})
    if (v.mx) a.opU = (a.opU || 0) + (v.vendas || 0); else a.opV = (a.opV || 0) + (v.vendas || 0)
    r.sales = (r.sales || 0) + (v.vendas || 0); r.revenue = (r.revenue || 0) + Number(v.faturamento || 0)
    Object.entries(v.produtos || {}).forEach(([k, n]) => { a.products[k] = (a.products[k] || 0) + n })
    Object.entries(v.conexoes || {}).forEach(([k, n]) => { a.conns[k] = (a.conns[k] || 0) + n })
    if (!loadedFrom || d < loadedFrom) loadedFrom = d
  })
  ;(raw.gasto || []).forEach((g) => {
    const a = get(g.anuncio), d = String(g.dia).slice(0, 10), r = a.days[d] || (a.days[d] = {})
    r.spend = (r.spend || 0) + Number(g.gasto_brl || 0)
    a.hasSpend = true
    if (!loadedFrom || d < loadedFrom) loadedFrom = d
  })
  // dias em que o gasto é conhecido: de onde a leitura da Meta cobre até hoje, mais qualquer dia com gasto
  const det = (raw.sync && raw.sync.detalhes) || {}
  const spendDays = new Set()
  if (det.coberturaDe) for (let d = det.coberturaDe; d <= today; d = E.addDays(d, 1)) spendDays.add(d)
  Object.values(ads).forEach((a) => Object.keys(a.days).forEach((d) => { if (a.days[d].spend != null) spendDays.add(d) }))
  // com a leitura automática cobrindo os dias, anúncio sem linha de gasto = gasto zero (não "desconhecido")
  if (det.coberturaDe) Object.values(ads).forEach((a) => { a.hasSpend = true })
  const fx = Number(det.fx) || Number(cfg.fxUsdBrl) || 5.14
  const ctx = { today, loadedFrom, spendDays, fx }

  const acctCur = (id) => (accts[id] && accts[id].currency) || 'USD'
  const acctName = (id) => (accts[id] && accts[id].name) || ''
  const adCtx = (id) => {
    const t = tree.ads[id] || {}, c = tree.campaigns[t.camp], s = tree.adsets[t.adset]
    return { campaign: c ? c.name : '', adset: s ? s.name : '', acct: t.acct || '' }
  }
  const adName = (a) => (tree.ads[a.id] && tree.ads[a.id].name) || 'Anúncio …' + a.id.slice(-6)
  const campOff = (adId) => { const t = tree.ads[adId], c = t && tree.campaigns[t.camp]; return !!(c && c.status && c.status !== 'ACTIVE') }

  const allAds = Object.values(ads)
  allAds.forEach((a) => {
    const cx = adCtx(a.id)
    a.name = adName(a); a.acct = cx.acct; a.campName = cx.campaign; a.adsetName = cx.adset
    a.nameKey = norm(cx.campaign + ' ' + cx.adset + ' ' + a.name); a.currency = acctCur(cx.acct)
  })
  // OPERAÇÃO de cada anúncio: de qual Leona vêm as vendas dele (Leona 1 = Vini, Leona 2 = UGW).
  // Anúncio ainda sem venda herda a operação da conta de anúncio (a que mais vende nela).
  const opConta = {}
  allAds.forEach((a) => { const o = opConta[a.acct] || (opConta[a.acct] = { v: 0, u: 0 }); o.v += a.opV || 0; o.u += a.opU || 0 })
  const opDe = (v, u, acct) => (u > v ? 'ugw' : v > 0 ? 'vini' : acct && opConta[acct] && opConta[acct].v + opConta[acct].u > 0 ? (opConta[acct].u > opConta[acct].v ? 'ugw' : 'vini') : acct && /\bugw\b/i.test(acctName(acct)) ? 'ugw' : '')
  allAds.forEach((a) => { a.op = opDe(a.opV || 0, a.opU || 0, a.acct) })
  Object.values(accts).forEach((c) => { c.op = opDe(0, 0, c.id) })
  const byId = {}
  const results = allAds.map((a) => {
    const r = E.evaluateAd(a, cfg, ctx)
    if (campOff(a.id)) { r.inactive = true; r.offCampaign = true }
    byId[a.id] = r
    return r
  })

  // unidades de decisão: campanha (CBO/BID) ou conjunto (ABO); TODA recomendação sai daqui
  const units = {}
  allAds.forEach((a) => {
    const t = tree.ads[a.id]; if (!t) return
    const c = tree.campaigns[t.camp], s = tree.adsets[t.adset]
    if (c && c.status && c.status !== 'ACTIVE') return                    // campanha desativada: sem classificação
    const campBud = !!(c && (c.daily != null || c.lifetime != null))
    const abo = !campBud && !!(s && (s.daily != null || s.lifetime != null))
    const key = abo ? 'S' + t.adset : 'C' + (t.camp || 'a' + a.id)
    const u = units[key] || (units[key] = {
      id: key, abo, campId: t.camp || '', camp: (c && c.name) || a.campName || '(sem campanha)',
      adsetId: abo ? t.adset : '', adset: abo && s ? s.name : '', acct: t.acct, acctName: acctName(t.acct) || 'Sem conta',
      days: {}, hasSpend: true, ads: 0, opV: 0, opU: 0,
    })
    u.ads++; u.opV += a.opV || 0; u.opU += a.opU || 0
    Object.entries(a.days).forEach(([d, x]) => {
      const y = u.days[d] || (u.days[d] = { spend: 0, sales: 0, revenue: 0 })
      y.spend += x.spend || 0; y.sales += x.sales || 0; y.revenue += x.revenue || 0
    })
  })
  const unitList = Object.values(units).map((u) => {
    u.nameKey = norm(u.camp + ' ' + u.adset)
    u.currency = acctCur(u.acct)
    u.offer = offerOf(u.camp + ' ' + u.adset, cfg)
    u.op = opDe(u.opV, u.opU, u.acct)
    u.res = E.evaluateAd(u, cfg, ctx)
    u.seq = u.res.seq; u.targets = u.res.targets
    u.m = E.summarize(u, E.dateRange(today, 3), ctx)
    u.name = u.camp + (u.abo ? ' · ' + u.adset : '')
    return u
  })
  const unitById = Object.fromEntries(unitList.map((u) => [u.id, u]))

  // mudanças de orçamento (histórico da Meta), no formato que as regras de espera usam
  const eventos = (raw.log || []).filter((x) => x.diario !== false).map((x) => ({
    id: x.entidade, level: x.nivel, status: 'aplicado', at: x.em, doneAt: x.em, from: Number(x.de), to: Number(x.para), cur: x.moeda, via: x.app, name: x.nome,
  }))

  return { cfg, today, ctx, accts, tree, ads: allAds, adById: Object.fromEntries(allAds.map((a) => [a.id, a])), byId, results, units: unitList, unitById, eventos, acctCur, acctName, det }
}
function num(v) { return v == null || v === '' ? null : Number(v) }

/* ------------------------------------------------------------------ filtro de contas da tela */
export const OPERACOES = [['todas', 'Todas as Operações'], ['vini', 'Operação Vini'], ['ugw', 'Operação UGW']]
export const OP_NOME = { vini: 'Vini', ugw: 'UGW' }
export function filterByAccounts(model, sel, op) {
  if (op === 'todas') op = null
  if (!sel && !op) return model
  const ok = (x) => !!x && (!sel || sel[x.acct]) && (!op || x.op === op)
  return {
    ...model, opFiltro: op || null,
    ads: model.ads.filter(ok),
    results: model.results.filter((r) => ok(model.adById[r.id])),
    units: model.units.filter(ok),
  }
}

/* ------------------------------------------------------------------ orçamento de uma unidade */
export function unitBud(model, u) {
  const lv = u.abo ? 'adset' : 'campaign', id = u.abo ? u.adsetId : u.campId
  const x = id ? (lv === 'campaign' ? model.tree.campaigns[id] : model.tree.adsets[id]) : null
  if (!x) return { known: false }
  return { known: true, daily: x.daily, lifetime: x.lifetime, acct: u.acct, level: lv, id }
}
export const budBRL = (model, v, acct) => (model.acctCur(acct) === 'BRL' ? v : v * model.ctx.fx)
export const curSym = (model, acct) => (model.acctCur(acct) === 'BRL' ? 'R$' : 'US$')

/* 10/12/2026 (dono): "me mostrar sempre hoje, ontem e anteontem" — a tela mostra os 3 dias fixos */
export function seqVis(model, x, tg) {
  const t = model.today, dates = [E.addDays(t, -2), E.addDays(t, -1), t]
  const sd = model.ctx.spendDays && model.ctx.spendDays.size ? model.ctx.spendDays : null
  const out = { dates, classes: [], cpas: [], spends: [], sales: [] }
  dates.forEach((d) => {
    const r = (x && x.days && x.days[d]) || {}
    out.classes.push(tg ? E.classifyDay(x && x.days ? x.days[d] : null, tg, sd ? sd.has(d) : true) : 'sem')
    out.spends.push(r.spend || 0); out.sales.push(r.sales || 0)
    out.cpas.push((r.spend || 0) > 0 && (r.sales || 0) > 0 ? r.spend / r.sales : null)
  })
  return out
}

/* ------------------------------------------------------------------ regras de orçamento
 * CRITÉRIO ÚNICO de "pode aumentar o orçamento" (Diário e Testes): dentro da meta hoje,
 * gasto mínimo das Regras E ROAS acima do piso. Custo dentro da meta não garante lucro. */
export function podeAumentar(cfg, cls, m, roas) {
  return cls === 'bom' && m.spend >= cfg.minSpend && roas != null && roas >= cfg.minRoasToScale
}
/* ESPERA depois de mexer: campanha com orçamento alterado (aumento ou redução) há menos de
 * cfg.scaleCooldownH horas vai para "Mexido Há Pouco" — a Meta ainda está reaprendendo a entrega. */
export function esfriamentoFor(b, cfg, eventos, agora = Date.now()) {
  const ms = (parseFloat(cfg.scaleCooldownH) || 0) * 3600000
  if (!(ms > 0) || !b || !b.known || !b.id) return null
  let ult = null
  eventos.forEach((r) => {
    if (r.id !== b.id || r.level !== b.level || r.status !== 'aplicado' || r.to === r.from) return
    if (!ult || (r.doneAt || r.at) > (ult.doneAt || ult.at)) ult = r
  })
  if (!ult) return null
  const falta = ms - (agora - new Date(ult.doneAt || ult.at).getTime())
  return falta > 0 ? { req: ult, faltaMs: falta, desceu: ult.to < ult.from } : null
}
/* BAIXAR O ORÇAMENTO: passadas cfg.dropAfterH horas de um AUMENTO, reavalia. Quem manda é o ROAS:
 * só baixa com ROAS abaixo do piso E custo por compra caro (acima da meta, ou dropCpaFactor× pior). */
export function baixarFor(b, cfg, m, roas, cls, eventos, agora = Date.now()) {
  const horas = parseFloat(cfg.dropAfterH) || 0
  if (!(horas > 0) || !b || !b.known || !b.id) return null
  let ult = null
  eventos.forEach((r) => {
    if (r.id !== b.id || r.level !== b.level || r.status !== 'aplicado' || !(r.to > r.from)) return
    if (!ult || (r.doneAt || r.at) > (ult.doneAt || ult.at)) ult = r
  })
  if (!ult) return null
  const quando = new Date(ult.doneAt || ult.at).getTime(), passou = agora - quando
  if (passou < horas * 3600000) return null
  // já baixou depois do aumento: sai daqui pela espera e só volta se, passado o prazo, ainda estiver fora da régua
  let reducao = null
  eventos.forEach((r) => {
    if (r.id !== b.id || r.level !== b.level || r.status !== 'aplicado' || !(r.to < r.from)) return
    const t = r.doneAt || r.at
    if (t > (ult.doneAt || ult.at) && (!reducao || t > (reducao.doneAt || reducao.at))) reducao = r
  })
  if (reducao && agora - new Date(reducao.doneAt || reducao.at).getTime() < (parseFloat(cfg.scaleCooldownH) || 2) * 3600000) return null
  if (!(roas != null && roas < cfg.minRoasToScale)) return null
  const antes = typeof ult.cpaAntes === 'number' && ult.cpaAntes > 0 ? ult.cpaAntes : null
  const agoraCpa = m && m.spend > 0 && m.sales > 0 ? m.spend / m.sales : null
  const cpaDobrou = antes != null && agoraCpa != null && agoraCpa >= antes * (parseFloat(cfg.dropCpaFactor) || 2)
  if (!(cls === 'mediano' || cls === 'ruim') && !cpaDobrou) return null
  return { req: ult, horas: Math.round(passou / 360000) / 10, motivo: cpaDobrou ? 'dobrou' : 'meta', cpaAntes: antes, cpaAgora: agoraCpa, roas }
}
/* o que aconteceu com o orçamento desta unidade: hoje e a última vez */
export function budMovedFor(b, eventos, today) {
  if (!b || !b.known || !b.id) return { aplicado: null, ultima: null }
  let ap = null, ult = null
  const quando = (r) => r.doneAt || r.at
  eventos.forEach((r) => {
    if (r.id !== b.id || r.level !== b.level) return
    if (!ult || quando(r) > quando(ult)) ult = r
    if (diaLocal(quando(r)) === today && (!ap || quando(r) > quando(ap))) ap = r
  })
  return { aplicado: ap, ultima: ult }
}
export function diaLocal(iso) {
  try { return new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }) } catch { return String(iso).slice(0, 10) }
}
export function horaLocal(iso) {
  try { return new Date(iso).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }) } catch { return '' }
}
export function faltaTxt(ms) {
  const min = Math.max(1, Math.round(ms / 60000))
  return min < 60 ? min + ' min' : Math.floor(min / 60) + 'h' + (min % 60 ? String(min % 60).padStart(2, '0') : '')
}

/* ------------------------------------------------------------------ aba Diário
 * Só o resultado de HOJE, por campanha: "posso aumentar o orçamento agora?" */
export const DIO_CARDS = [
  ['baixar', '🔻', 'Baixar o Orçamento', 'pausar', 'Subiu de orçamento e, depois da reavaliação, está com ROAS abaixo do piso e custo por compra caro'],
  ['up', '🟢', 'Pode Aumentar', 'escalar', 'Dentro da meta, com gasto suficiente e ROAS acima do piso'],
  ['espera', '⏳', 'Mexido Há Pouco', 'testar', 'Orçamento aumentado ou reduzido há pouco: espere antes de mexer de novo'],
  ['low', '🟡', 'Bom, Pouco Gasto', 'testar', 'Dentro da meta, mas ainda é cedo para confiar'],
  ['roas', '🟠', 'ROAS Baixo', 'olho', 'Custo por compra dentro da meta, mas o retorno não compensa'],
  ['mediano', '🟡', 'Ainda Não', 'olho', 'Custo por compra passou da meta, dentro do limite'],
  ['ruim', '🔴', 'Não Aumentar', 'pausar', 'Custo por compra passou do limite hoje'],
  ['sem', '⚪', 'Sem Dado Hoje', 'observar', 'Ainda sem gasto ou venda hoje'],
]
export function diarioRows(model, units) {
  const cfg = model.cfg, today = model.today, sd = model.ctx.spendDays.size ? model.ctx.spendDays : null
  const known = !sd || sd.has(today)
  return units.filter((u) => !u.res.inactive).map((u) => {
    // TESTE de criativo é julgado por ~32 h (ontem + hoje), não só por hoje, depois de completar 2 dias no ar
    const teste = E.isTestName(u.nameKey || u.name)
    const t30 = teste && (u.res.daysRunning || 0) >= 2
    const m = E.summarize(u, t30 ? [E.addDays(today, -1), today] : [today], model.ctx), tg = u.targets
    const cls = t30 ? E.classifyDay({ spend: m.spend, sales: m.sales, revenue: m.revenue }, tg, known) : E.classifyDay(u.days[today], tg, known)
    const cpa = m.spend > 0 && m.sales > 0 ? m.spend / m.sales : null
    const roas = m.spend > 0 ? m.revenue / m.spend : null
    const roasOk = roas != null && roas >= cfg.minRoasToScale
    const enough = m.spend >= cfg.minSpend
    const bud = unitBud(model, u)
    const bom = podeAumentar(cfg, cls, m, roas)
    const esfr = esfriamentoFor(bud, cfg, model.eventos)
    const baixar = baixarFor(bud, cfg, m, roas, cls, model.eventos)
    const canScale = bom && !esfr && !baixar
    const lowSignal = cls === 'bom' && !enough
    const roasLow = cls === 'bom' && enough && !roasOk
    const rank = baixar ? -1 : canScale ? 0 : esfr ? 1 : lowSignal ? 2 : roasLow ? 3 : cls === 'mediano' ? 4 : cls === 'ruim' ? 5 : 6
    const bucket = baixar ? 'baixar' : canScale ? 'up' : esfr ? 'espera' : lowSignal ? 'low' : roasLow ? 'roas' : cls === 'mediano' ? 'mediano' : cls === 'ruim' ? 'ruim' : 'sem'
    return { u, m, tg, cls, cpa, roas, profit: m.profit, teste, t30, bud, canScale, esfr, baixar, lowSignal, roasLow, rank, bucket }
  })
}

/* ------------------------------------------------------------------ aba Testes
 * Campanhas com "teste" no nome: o criativo já validou, ainda está no prazo ou não validou? */
export const TESTE_ST = {
  naoValidado: ['🔴', 'Criativo Não Validado', 'bad'],
  testarTicket: ['🏷️', 'Testar Ticket', 'warn'],
  prazo: ['⏳', 'Ainda no Prazo', 'warn'],
  cedo: ['🕗', 'Cedo para Julgar', 'unk'],
  validado: ['✅', 'Criativo Validado', 'ok'],
  parado: ['⚪', 'Sem Gasto', 'unk'],
}
export function testeRows(model, units, hora = new Date().getHours()) {
  const cfg = model.cfg, today = model.today, ontem = E.addDays(today, -1)
  const sd = model.ctx.spendDays.size ? model.ctx.spendDays : null
  const known = !sd || sd.has(today)
  return units.filter((u) => E.isTestName(u.nameKey || u.name)).map((u) => {
    const m = E.summarize(u, [ontem, today], model.ctx)
    const cpa = m.sales > 0 && m.spend > 0 ? m.spend / m.sales : null
    const roas = m.spend > 0 ? m.revenue / m.spend : null
    const dias = u.res.daysRunning || 0
    const cls32 = E.classifyDay({ spend: m.spend, sales: m.sales, revenue: m.revenue }, u.targets, known)
    const julgavel = dias >= (parseFloat(cfg.testeValidaDias) || 2)
    const estourou = dias >= (parseFloat(cfg.testeLimiteDias) || 3)
    // o veredito olha a VIDA INTEIRA do criativo (um dia ruim isolado reprovava criativo bom, 29/09)
    const diasDoCriativo = Object.keys(u.days || {}).filter((d) => d <= today).sort()
    const mVida = diasDoCriativo.length ? E.summarize(u, diasDoCriativo, model.ctx) : m
    const lucroVida = mVida.revenue - mVida.spend
    // últimos N dias com gasto; o dia de hoje só entra depois de testeHoraCorte (dia pela metade puxa as médias para baixo)
    let corte = parseFloat(cfg.testeHoraCorte); if (!isFinite(corte)) corte = 22
    const hojeEntra = hora >= corte
    const candidatos = diasDoCriativo.filter((d) => (hojeEntra || d !== today) && u.days[d] && u.days[d].spend > 0)
    const ultimos = (candidatos.length ? candidatos : diasDoCriativo).slice(-(parseFloat(cfg.testeLimiteDias) || 3))
    const m3 = ultimos.length ? E.summarize(u, ultimos, model.ctx) : mVida
    const cpa3 = m3.sales > 0 && m3.spend > 0 ? m3.spend / m3.sales : null
    const roas3 = m3.spend > 0 ? m3.revenue / m3.spend : null
    const metricaBoa = cpa3 != null && u.targets && cpa3 <= u.targets.target && roas3 != null && roas3 >= cfg.minRoasToScale
    const lucrativo = lucroVida > 0
    const gastoSuficiente = mVida.spend >= cfg.minSpend
    // TESTAR TICKET: converte a custo aceitável mas o ROAS não fecha → o problema é o preço, não o criativo
    let fatorTicket = parseFloat(cfg.ticketCpaFator); if (!isFinite(fatorTicket)) fatorTicket = 1.5
    const custoAceitavel = cpa3 != null && u.targets && cpa3 <= u.targets.target * fatorTicket
    const ehTicket = mVida.sales > 0 && roas3 != null && roas3 < cfg.minRoasToScale && custoAceitavel
    const st = m.spend <= 0 ? 'parado'
      : !julgavel || !gastoSuficiente ? 'cedo'
        : lucrativo && metricaBoa ? 'validado'
          : mVida.sales <= 0 ? 'naoValidado'
            : ehTicket ? 'testarTicket'
              : lucrativo ? 'prazo'
                : estourou ? 'naoValidado'
                  : 'prazo'
    const bud = unitBud(model, u)
    const bom = julgavel && podeAumentar(cfg, cls32, m, roas)
    const esfr = bom ? esfriamentoFor(bud, cfg, model.eventos) : null
    const sobe = bom && !esfr
    // placar: quantos dias bateram o piso de ROAS (o selo do dia é só sobre o CPA)
    let diasOk = 0, diasCont = 0
    Object.values(u.days || {}).forEach((v) => { if (v && v.spend > 0) { diasCont++; if (v.revenue / v.spend >= cfg.minRoasToScale) diasOk++ } })
    const rank = { naoValidado: 0, testarTicket: 1, prazo: 2, cedo: 3, validado: 4, parado: 5 }[st]
    return {
      u, m, st, cpa, roas, cls32, maduro: julgavel, sobe, esfr, bud, mVida, diasVida: diasDoCriativo.length, lucroVida,
      m3, cpa3, roas3, dias3: ultimos.length, hojeEntra, dias, estourou, falta: Math.max(0, cfg.minSpend - mVida.spend),
      diasOk, diasCont, rank: sobe ? -1 : rank,
    }
  }).sort((a, b) => (a.rank - b.rank) || (b.m.spend - a.m.spend))
}

/* ------------------------------------------------------------------ aba Facebook: campanha / conjunto / anúncio */
export function fbGroups(model, dates, sel) {
  const tr = model.tree, camps = {}, sets = {}, ads = []
  const blank = (key, name, acct, extra) => ({ key, name, acct, spend: 0, revenue: 0, sales: 0, ...extra })
  const budOf = (level, id, acct) => {
    const x = id === '_' ? null : level === 'campaign' ? tr.campaigns[id] : tr.adsets[id]
    return x ? { known: true, daily: x.daily, lifetime: x.lifetime, acct, level, id } : { known: false }
  }
  model.ads.forEach((a) => {
    const m = E.summarize(a, dates, model.ctx), t = tr.ads[a.id] || {}
    const ck = t.camp || '_', sk = t.adset || '_', c0 = tr.campaigns[ck], s0 = tr.adsets[sk]
    const status = c0 ? c0.status : ''
    const c = camps[ck] || (camps[ck] = blank(ck, ck === '_' ? 'Sem campanha identificada' : (c0 && c0.name) || 'Campanha …' + ck.slice(-6), (c0 && c0.acct) || t.acct, { status, bud: budOf('campaign', ck, (c0 && c0.acct) || t.acct) }))
    const s = sets[sk] || (sets[sk] = blank(sk, sk === '_' ? 'Sem conjunto identificado' : (s0 && s0.name) || 'Conjunto …' + sk.slice(-6), t.acct, { camp: ck, campName: c0 ? c0.name : '', status, bud: budOf('adset', sk, t.acct) }))
    ;[c, s].forEach((g) => { g.spend += m.spend; g.revenue += m.revenue; g.sales += m.sales })
    ads.push({ key: a.id, name: a.name, acct: t.acct, spend: m.spend, revenue: m.revenue, sales: m.sales, camp: ck, set: sk, campName: c0 ? c0.name : '', setName: s0 ? s0.name : '', status })
  })
  // todas as campanhas das contas escolhidas aparecem, mesmo sem nenhum anúncio com gasto
  Object.entries(tr.campaigns).forEach(([id, x]) => {
    if (camps[id] || (sel && !sel[x.acct])) return
    if (model.opFiltro) return                                            // com operação escolhida, só o que tem anúncio dela
    camps[id] = blank(id, x.name || 'Campanha …' + id.slice(-6), x.acct, { status: x.status, bud: budOf('campaign', id, x.acct) })
  })
  const derive = (r) => {
    r.profit = r.spend > 0 || r.revenue > 0 ? r.revenue - r.spend : null
    r.roas = r.spend > 0 ? r.revenue / r.spend : null
    r.cpa = r.spend > 0 && r.sales > 0 ? r.spend / r.sales : null
    r.stRank = r.status === 'ACTIVE' ? 0 : r.status ? 1 : 2
    r.budSort = r.bud && r.bud.daily != null ? budBRL(model, r.bud.daily, r.bud.acct) : null
    return r
  }
  return { campaign: Object.values(camps).map(derive), adset: Object.values(sets).map(derive), ad: ads.map(derive) }
}
