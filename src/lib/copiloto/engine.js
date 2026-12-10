/*
 * COPILOTO DE ANÚNCIOS — MOTOR DE DECISÃO (copiado do artefato "Copiloto de Anúncios" do claude.ai,
 * versão 1796921922-1c24, de 10/12/2026). Módulo puro: sem tela, sem rede, sem banco.
 *
 * Recebe o gasto da Meta e as vendas da Leona de um anúncio, por dia, e as regras configuradas, e
 * devolve PAUSAR / FICAR DE OLHO / ESCALAR / TESTAR / OBSERVAR, com o porquê em português e a lista
 * de regras avaliadas. Roda no navegador (Central) e no Deno (funções do Supabase).
 *
 * Mantenha a lógica igual à do artefato: se uma regra mudar lá, mude aqui também.
 */

/* ------------------------------------------------------------------ *
 * Ações
 * ------------------------------------------------------------------ */
export const ACTIONS = {
  pausar: { key: 'pausar', emoji: '🔴', label: 'Pausar' },
  olho: { key: 'olho', emoji: '👀', label: 'Ficar de Olho' },
  escalar: { key: 'escalar', emoji: '🟢', label: 'Escalar' },
  testar: { key: 'testar', emoji: '🟡', label: 'Testar' },
  observar: { key: 'observar', emoji: '⚪', label: 'Observar' },
}

/* ------------------------------------------------------------------ *
 * Configuração padrão (mesmos valores do artefato)
 * ------------------------------------------------------------------ */
export const DEFAULTS = {
  windowDays: 7,
  minSpend: 25,
  minDaysRunning: 3,
  targetCPA: 6,
  cpaTolerancePct: 30,
  badDaysToPause: 3,
  minROAS: 1,
  targetROAS: 2,
  goodDaysToScale: 3,
  minSalesToScale: 5,
  // Piso de ROAS para QUALQUER sugestão de aumentar orçamento (custo dentro da meta não garante lucro).
  minRoasToScale: 1.4,
  // Depois de AUMENTAR o orçamento, a campanha sai de "pode aumentar" por este tempo.
  scaleCooldownH: 2,
  // Passado este prazo desde o aumento, a campanha é reavaliada ("baixar o orçamento").
  dropAfterH: 2.5,
  // Quanto o custo por compra pode piorar desde o aumento para contar como "caro" (2 = dobrou).
  dropCpaFactor: 2,
  // Validação de criativo (aba Testes), em DIAS de calendário: 2 ≈ 36 h, 3 ≈ 60 h.
  testeValidaDias: 2,
  testeLimiteDias: 3,
  // Hora a partir da qual o dia de hoje entra na conta da aba Testes.
  testeHoraCorte: 22,
  // "Testar ticket": até quanto o custo pode passar da meta e o problema ainda ser o preço da oferta.
  ticketCpaFator: 1.5,
  trendMaxDropPct: 15,
  trendImprovementPct: 10,
  noSalesSpendFactor: 3,
  stagnationDays: 7,
  countedSources: ['approved_sale', 'ai_receipt', 'manual'],
  displayCurrency: 'BRL',
  alertOn: ['pausar', 'olho', 'escalar', 'testar'],
  alertOnV: 2,
  // Metas de custo por compra por PRODUTO (reconhecido por palavras no nome). Moeda da conta (dólar),
  // a não ser com cur: 'BRL'. bom = até good; mediano = até bad; ruim = acima de bad.
  cpaProducts: [
    // exceção primeiro: as campanhas de adubo numeradas 3258 seguram a meta antiga (US$ 2,00)
    { name: 'Adubo 3258', keys: '3258+adubo', good: 2, bad: 2.5 },
    { name: 'Adubo', keys: 'adubo', good: 2.5, bad: 3 },
    // 08/12/2026: régua em REAIS para as duas ofertas (mesmo ticket): bom até R$ 7,50, empate R$ 15
    { name: 'Orquídea', keys: 'orquidea', good: 7.5, bad: 15, cur: 'BRL' },
    { name: 'Doce de leite', keys: 'doce de leite', good: 7.5, bad: 15, cur: 'BRL' },
    { name: 'Sabonete', keys: 'sabonete', good: 2, bad: 2.5 },
  ],
  // 08/12/2026: ROI a partir do qual o dia com custo acima do bom (até o empate) conta como BOM
  roiBom: 1.7,
  autoRefreshMin: 15,
  fxUsdBrl: 5.14,
  // México: vendas na outra conta da Leona ("Leona2"); a Leona registra 100 MXN, o ticket real é ~125.
  mxServer: 'Leona2',
  mxTicket: 125,
  mxFxBrl: 0.295,
  metaDays: 14,
  metaAccounts: null,
  period: null,
}

/* Campos da tela de Regras (rótulo, unidade, limites e a explicação de cada um) */
export const FIELDS = [
  { group: 'Geral', key: 'windowDays', label: 'Janela de Análise', unit: 'dias', min: 3, max: 30, step: 1,
    help: 'Quantos dias recentes o motor olha para decidir. 7 é um bom equilíbrio entre rapidez e estabilidade.' },
  { group: 'Geral', key: 'minSpend', label: 'Gasto Mínimo antes de Decidir', unit: 'R$', min: 0, max: 100000, step: 1,
    help: 'Abaixo desse gasto na janela, o motor não recomenda pausar nem escalar — ainda é cedo. Sugestão: 4× a sua meta de CPA.' },
  { group: 'Geral', key: 'minDaysRunning', label: 'Dias Mínimos Rodando', unit: 'dias', min: 1, max: 30, step: 1,
    help: 'Anúncio com menos dias que isso é marcado como "Testar / aguardar dados" — sem significância para decidir.' },

  { group: 'Pausar', key: 'targetCPA', label: 'CPA-Alvo Padrão (Produtos sem Meta Própria)', unit: 'R$', min: 0.01, max: 100000, step: 0.5,
    help: 'Quanto você aceita pagar por venda. Custo por compra = gasto ÷ vendas atribuídas pela Leona. Regra prática: metade do ticket médio (ROAS 2).' },
  { group: 'Pausar', key: 'cpaTolerancePct', label: 'Tolerância acima do CPA-Alvo', unit: '%', min: 0, max: 500, step: 5,
    help: 'Classifica cada dia: BOM = custo por compra até a meta; MEDIANO = acima da meta, até a meta mais essa margem; RUIM = acima disso (ou gastou a meta inteira sem vender).' },
  { group: 'Pausar', key: 'badDaysToPause', label: 'Dias Seguidos com CPA Ruim', unit: 'dias', min: 1, max: 14, step: 1,
    help: 'Pausar quando os últimos N dias com gasto estiverem todos acima do limite de CPA. Vendas no WhatsApp costumam sair no dia seguinte, então use 3 ou mais.' },
  { group: 'Pausar', key: 'minROAS', label: 'ROAS Mínimo Aceitável', unit: 'x', min: 0, max: 50, step: 0.1,
    help: 'ROAS = faturamento da Leona ÷ gasto. Abaixo disso o anúncio dá prejuízo. 1,0 = empate (volta o que gastou).' },
  { group: 'Pausar', key: 'noSalesSpendFactor', label: 'Gasto sem Nenhuma Venda', unit: '× CPA-alvo', min: 1, max: 50, step: 0.5,
    help: 'Se gastar mais que N× o CPA-alvo sem uma única venda atribuída, o motor manda pausar (respeitando o gasto mínimo).' },

  { group: 'Escalar', key: 'targetROAS', label: 'ROAS-Alvo para Escalar', unit: 'x', min: 0.1, max: 50, step: 0.1,
    help: 'ROAS a partir do qual o anúncio é considerado bom o bastante para receber mais verba.' },
  { group: 'Escalar', key: 'goodDaysToScale', label: 'Dias Seguidos acima da Meta', unit: 'dias', min: 1, max: 14, step: 1,
    help: 'Para escalar, os últimos N dias com gasto precisam ter ROAS igual ou acima do alvo (consistência, não sorte de um dia).' },
  { group: 'Escalar', key: 'minRoasToScale', label: 'ROAS Mínimo para Sugerir Aumentar Orçamento', unit: 'x', min: 0.1, max: 50, step: 0.1,
    help: 'Nenhuma campanha é marcada como "pode aumentar" com ROAS de hoje abaixo disso, mesmo que o custo por compra esteja dentro da meta.' },
  { group: 'Escalar', key: 'scaleCooldownH', label: 'Espera depois de Aumentar o Orçamento', unit: 'horas', min: 0, max: 48, step: 0.5,
    help: 'Depois de um aumento, a campanha sai da lista "pode aumentar" por este tempo, para a Meta reaprender a entrega. Use 0 para desligar.' },
  { group: 'Escalar', key: 'dropAfterH', label: 'Quando Reavaliar depois de Aumentar', unit: 'horas', min: 0, max: 48, step: 0.5,
    help: 'Passado este tempo desde o aumento, a campanha é reavaliada e pode cair em "Baixar o orçamento". Use 0 para desligar.' },
  { group: 'Escalar', key: 'dropCpaFactor', label: 'Quanto o Custo por Compra Pode Piorar', unit: 'x', min: 1.1, max: 10, step: 0.1,
    help: 'Ficar este tanto de vezes mais caro do que era na hora do aumento conta como "custo caro". Sozinho não manda baixar: quem decide é o ROAS.' },
  { group: 'Escalar', key: 'minSalesToScale', label: 'Vendas Mínimas para Escalar', unit: 'vendas', min: 1, max: 1000, step: 1,
    help: 'Com poucas vendas o ROAS pode ser acaso. Abaixo disso o anúncio fica em Observar.' },
  { group: 'Escalar', key: 'trendMaxDropPct', label: 'Queda Máxima na Tendência de 72h', unit: '%', min: 0, max: 100, step: 5,
    help: 'Não escala se o ROAS das últimas 72h caiu mais que isso em relação às 72h anteriores.' },

  { group: 'Testar', key: 'testeValidaDias', label: 'Quando Julgar um Criativo Novo', unit: 'dias no ar', min: 1, max: 10, step: 1,
    help: 'A partir daqui o criativo é julgado. 2 dias no ar equivale a mais ou menos 36 horas (ontem + hoje).' },
  { group: 'Testar', key: 'testeLimiteDias', label: 'Prazo Final do Criativo que Vendeu', unit: 'dias no ar', min: 1, max: 15, step: 1,
    help: 'Criativo que vendeu mas segue com custo alto ou ROAS baixo fica "ainda no prazo" até aqui. 3 dias equivale a mais ou menos 60 horas.' },
  { group: 'Testar', key: 'testeHoraCorte', label: 'Hora em que o Dia de Hoje Entra na Conta', unit: 'h', min: 0, max: 23, step: 1,
    help: 'Na aba Testes o dia de hoje só entra depois desta hora, para um dia pela metade não reprovar criativo bom.' },
  { group: 'Testar', key: 'ticketCpaFator', label: 'Até Quanto o Custo Pode Passar da Meta e Ainda Ser "Testar Ticket"', unit: '×', min: 1, max: 5, step: 0.1,
    help: 'Se o criativo converte a um custo até este tanto acima da meta e mesmo assim o ROAS não fecha, o culpado é o preço da oferta.' },
  { group: 'Testar', key: 'stagnationDays', label: 'Dias de Estagnação', unit: 'dias', min: 3, max: 30, step: 1,
    help: 'ROAS entre o mínimo e o alvo, sem melhorar há N dias, sugere trocar o criativo.' },
]

export function mergeCfg(c) {
  const out = {}
  for (const k in DEFAULTS) out[k] = DEFAULTS[k]
  if (c) for (const k in c) if (c[k] !== undefined && c[k] !== null) out[k] = c[k]
  out.cpaProducts = JSON.parse(JSON.stringify(out.cpaProducts || []))
  // configurações salvas antes do "Ficar de olho" existir: liga o alerta novo uma única vez
  if (!c || c.alertOnV !== 2) { out.alertOnV = 2; if (out.alertOn.indexOf('olho') === -1) out.alertOn = out.alertOn.concat(['olho']) }
  return out
}

/* ------------------------------------------------------------------ *
 * Datas (texto AAAA-MM-DD, sem fuso)
 * ------------------------------------------------------------------ */
function parseISO(s) { const p = s.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]) }
function toISO(ms) {
  const d = new Date(ms)
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0')
}
export function addDays(iso, n) { return toISO(parseISO(iso) + n * 86400000) }
export function daysBetween(a, b) { return Math.round((parseISO(b) - parseISO(a)) / 86400000) }
export function dateRange(endIso, n) { const out = []; for (let i = n - 1; i >= 0; i--) out.push(addDays(endIso, -i)); return out }
export function todayISO(tz) {
  try { return new Date().toLocaleDateString('en-CA', { timeZone: tz || 'America/Sao_Paulo' }) } catch { return toISO(Date.now()) }
}

/* ------------------------------------------------------------------ *
 * Formatação (pt-BR)
 * ------------------------------------------------------------------ */
function nf(n, d) { return Number(n).toLocaleString('pt-BR', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }) }
function brl(n) { return n == null || !isFinite(n) ? '—' : 'R$ ' + nf(n, 2) }
function pct(x, d) { return x == null || !isFinite(x) ? '—' : nf(x * 100, d == null ? 1 : d) + '%' }
function xf(x) { return x == null || !isFinite(x) ? '—' : nf(x, 2) + 'x' }
export const fmt = { nf, brl, pct, xf }

/* ------------------------------------------------------------------ *
 * Somas por período
 *   ad.days[data] = { spend, sales, revenue, est }  (spend da Meta; sales/revenue da Leona)
 *   ctx.spendDays = Set dos dias em que o gasto é conhecido
 * ------------------------------------------------------------------ */
export function summarize(ad, dates, ctx) {
  const m = { spend: 0, sales: 0, revenue: 0, days: dates.length, daysUsed: 0, estDays: 0 }
  // dias sem gasto conhecido ficam de fora de TUDO (senão a receita de 7 dias contra gasto de 2 infla o ROAS)
  const sd = ctx && ctx.spendDays && ctx.spendDays.size ? ctx.spendDays : null
  for (const d of dates) {
    const r = ad.days[d]
    if (sd && !sd.has(d)) continue
    m.daysUsed++
    if (r && r.est) m.estDays++
    if (!r) continue
    m.spend += r.spend || 0
    m.sales += r.sales || 0
    m.revenue += r.revenue || 0
  }
  m.roas = m.spend > 0 ? m.revenue / m.spend : null
  m.cpa = m.spend > 0 && m.sales > 0 ? m.spend / m.sales : null
  m.profit = m.spend > 0 || m.revenue > 0 ? m.revenue - m.spend : null
  m.ticket = m.sales > 0 ? m.revenue / m.sales : null
  return m
}

function dayHasActivity(r) { return r && ((r.spend || 0) > 0 || (r.sales || 0) > 0) }

/* ------------------------------------------------------------------ *
 * Metas por produto e classificação de cada dia
 * ------------------------------------------------------------------ */
function normKey(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim() }
/* Campanha de TESTE de criativo: a palavra "teste" no nome (mesma definição para a aba Testes e a regra das ~32 h). */
export function isTestName(nameKey) { return /\bteste?s?\b/.test(normKey(nameKey)) }
/* Produto do anúncio: PRIMEIRA meta cujas palavras aparecem no nome. Vírgula = "ou"; mais (+) = "e". */
export function productFor(ad, cfg) {
  const list = cfg.cpaProducts || [], key = normKey(ad.nameKey)
  if (!key) return null
  const has = (k) => key.indexOf(k) > -1
  for (const p of list) {
    for (const k of String(p.keys || '').split(',')) {
      const ands = k.split('+').map(normKey).filter(Boolean)
      if (ands.length && ands.every(has)) return p
    }
  }
  return null
}
/* Metas deste anúncio EM REAIS: produto reconhecido → metas dele × câmbio (ou em reais, com cur 'BRL'); senão a padrão */
export function adTargets(ad, cfg, ctx) {
  const p = productFor(ad, cfg), fx = parseFloat(ctx && ctx.fx) || parseFloat(cfg.fxUsdBrl) || 5.14
  if (p && p.good > 0 && p.bad >= p.good) {
    const isBrl = ad.currency === 'BRL' || p.cur === 'BRL', rate = isBrl ? 1 : fx
    return { custom: true, product: p.name, target: p.good * rate, limit: p.bad * rate, rate, unit: isBrl ? 'BRL' : 'USD', roiBom: parseFloat(cfg.roiBom) || 0 }
  }
  return { custom: false, product: null, target: cfg.targetCPA, limit: cfg.targetCPA * (1 + cfg.cpaTolerancePct / 100), rate: 1, unit: 'BRL', roiBom: parseFloat(cfg.roiBom) || 0 }
}
export function fmCpa(tg, v) { return v == null || !isFinite(v) ? '—' : tg.unit === 'USD' ? 'US$ ' + nf(v / tg.rate, 2) : brl(v) }

export function classifyDay(r, tg, known) {
  if (known === false || !r || r.est) return 'sem'
  const spend = r.spend || 0, sales = r.sales || 0
  if (spend <= 0) return 'sem'
  if (sales > 0) {
    const cpa = spend / sales
    if (cpa <= tg.target + 1e-9) return 'bom'
    if (cpa <= tg.limit + 1e-9) {
      // REGRA DO DONO (08/12/2026): prioridade é o ROI. Custo até o empate com ROI ≥ roiBom conta como dia BOM.
      const roi = r.revenue != null ? r.revenue / spend : null
      return tg.roiBom > 0 && roi != null && roi >= tg.roiBom - 1e-9 ? 'bom' : 'mediano'
    }
    return 'ruim'
  }
  return spend >= tg.target ? 'ruim' : 'sem' // gastou a meta inteira sem vender: dia ruim
}

/* Sequência dos 3 últimos dias (do mais antigo até hoje) -> nível do alerta:
     hoje RUIM e ontem RUIM: anteontem ruim ou mediano -> PAUSAR ; anteontem bom -> FICAR DE OLHO
     hoje RUIM e ontem bom/mediano                     -> FICAR DE OLHO
     hoje bom/mediano e ontem RUIM                     -> FICAR DE OLHO
   Se hoje ainda não tem dado suficiente, o "dia atual" passa a ser ontem. */
export function sequence3(ad, cfg, ctx, today, tg) {
  const sd = ctx && ctx.spendDays && ctx.spendDays.size ? ctx.spendDays : null
  const cls = (d) => classifyDay(ad.days[d], tg, sd ? sd.has(d) : true)
  const all = [addDays(today, -3), addDays(today, -2), addDays(today, -1), today]
  const pending = cls(today) === 'sem'
  const dates = pending ? all.slice(0, 3) : all.slice(1)
  const classes = dates.map(cls)
  let spendSum = 0
  const out = { dates, classes, cpas: [], spends: [], sales: [], level: null, todayPending: pending }
  dates.forEach((d) => {
    const r = ad.days[d] || {}
    out.spends.push(r.spend || 0); out.sales.push(r.sales || 0)
    out.cpas.push((r.spend || 0) > 0 && (r.sales || 0) > 0 ? r.spend / r.sales : null)
    spendSum += r.spend || 0
  })
  if (classes.indexOf('sem') > -1 || spendSum < cfg.minSpend) return out
  const [d2, d1, d0] = classes
  if (d0 === 'ruim') out.level = d1 === 'ruim' ? (d2 === 'bom' ? 'olho' : 'pausar') : 'olho'
  else if (d1 === 'ruim') out.level = 'olho'
  return out
}
function dmy(iso) { return iso.slice(8, 10) + '/' + iso.slice(5, 7) }
function seqSummary(seq, tg, today) {
  return seq.classes.join(' → ') + ' (do mais antigo ao mais recente): ' + seq.dates.map((d, i) => {
    const lab = dmy(d) + (d === today ? ' (hoje)' : d === addDays(today, -1) ? ' (ontem)' : '')
    return lab + ' ' + seq.classes[i] + ', ' + (seq.cpas[i] != null ? fmCpa(tg, seq.cpas[i]) + ' por compra' : 'sem vendas e ' + fmCpa(tg, seq.spends[i]) + ' gastos')
  }).join('; ') + '. ' + (tg.custom ? 'Meta do produto ' + tg.product + ': ' : '') + 'bom = custo por compra até ' + fmCpa(tg, tg.target) + '; mediano até ' + fmCpa(tg, tg.limit) + '; ruim acima disso.'
}
function seqPauseText(seq, tg, today) {
  return 'Custo por compra estourou ' + (seq.classes[0] === 'ruim' ? 'por 3 dias seguidos' : 'em 2 dias seguidos, depois de um dia mediano') + ' — ' + seqSummary(seq, tg, today)
}
function seqWatchText(seq, tg, today) {
  const c = seq.classes, cur = seq.todayPending ? 'o último dia avaliado' : 'hoje'
  let why
  if (c[2] === 'ruim' && c[1] === 'ruim') why = '2 dias ruins seguidos depois de um dia bom'
  else if (c[2] === 'ruim') why = cur + ' está ruim, mas o dia anterior foi ' + c[1]
  else why = 'o dia anterior foi ruim e ' + cur + ' está ' + c[2] + ' (oscilando)'
  return 'Ficar de olho: ' + why + ' — ' + seqSummary(seq, tg, today)
}

/* ------------------------------------------------------------------ *
 * Avaliação de um anúncio
 *   ad  = { id, nameKey, currency, hasSpend, days: { 'AAAA-MM-DD': { spend, sales, revenue, est } } }
 *   ctx = { today, fx, spendDays?, loadedFrom? }
 * ------------------------------------------------------------------ */
export function evaluateAd(ad, cfgIn, ctx) {
  const cfg = mergeCfg(cfgIn)
  const today = ctx.today
  const win = dateRange(today, cfg.windowDays)
  const m = summarize(ad, win, ctx)
  const windows = {}
  ;[3, 7, 14, 30].forEach((n) => { windows[n] = summarize(ad, dateRange(today, n), ctx) })

  const spendKnown = !!ad.hasSpend
  const inactive = m.spend === 0 && m.sales === 0

  let firstActive = null
  Object.keys(ad.days).forEach((d) => { if (dayHasActivity(ad.days[d]) && (firstActive === null || d < firstActive)) firstActive = d })
  const daysRunning = firstActive ? daysBetween(firstActive, today) + 1 : 0
  const ageCapped = !!(firstActive && ctx.loadedFrom && firstActive <= ctx.loadedFrom)

  const tg = adTargets(ad, cfg, ctx), cpaTarget = tg.target, cpaLimit = tg.limit
  const noSalesLimit = Math.max(cfg.minSpend, cfg.noSalesSpendFactor * cpaTarget)

  // dias com gasto ESTIMADO não servem para regras de "dias seguidos"
  const evalDays = win.filter((d) => ad.days[d] && (ad.days[d].spend || 0) > 0 && !ad.days[d].est)
  const rules = []
  // info: true = aparece na explicação, mas NÃO decide (pausar/ficar de olho saem só da regra dos 3 dias)
  function rule(id, name, action, fired, text, detail, info) {
    rules.push({ id, name, action, fired: !!fired, text: fired ? text : '', detail: detail || '', info: !!info })
    return !!fired
  }

  /* ---- PAUSAR (informativos) ---- */
  const noSales = spendKnown && m.spend >= noSalesLimit && m.sales === 0
  rule('no_sales', 'Gasto relevante sem nenhuma venda (só informativo)', 'pausar', noSales,
    'Gastou ' + brl(m.spend) + ' e não teve nenhuma venda atribuída.',
    'gasto ' + brl(m.spend) + ' · limite ' + brl(noSalesLimit) + ' · vendas ' + m.sales, true)

  const lastBad = evalDays.slice(-cfg.badDaysToPause)
  const dayBad = (r) => (r.sales > 0 ? r.spend / r.sales > cpaLimit : r.spend >= cpaTarget)
  const cpaDays = spendKnown && lastBad.length === cfg.badDaysToPause && m.spend >= cfg.minSpend && lastBad.every((d) => dayBad(ad.days[d]))
  rule('cpa_days', 'CPA acima do limite por dias seguidos (só informativo)', 'pausar', cpaDays,
    'Custo por compra ' + (m.cpa != null ? fmCpa(tg, m.cpa) : 'sem vendas') + ' — acima do limite de ' + fmCpa(tg, cpaLimit) +
    (tg.custom ? ' (meta do produto ' + tg.product + ': bom até ' + fmCpa(tg, cpaTarget) + ')' : ' (meta ' + brl(cpaTarget) + ' + ' + cfg.cpaTolerancePct + '%)') +
    ' nos últimos ' + cfg.badDaysToPause + ' dias com gasto' + (m.cpa != null ? ' (' + pct(m.cpa / cpaTarget - 1, 0) + ' acima da meta)' : '') + '.',
    'últimos ' + lastBad.length + '/' + cfg.badDaysToPause + ' dias com gasto avaliados · limite ' + fmCpa(tg, cpaLimit), true)
  const roasSignif = spendKnown && m.spend >= cfg.minSpend && (m.sales >= 1 || m.spend >= 2 * cpaTarget)
  const roasLow = roasSignif && m.roas != null && m.roas < cfg.minROAS
  rule('roas_low', 'ROAS abaixo do mínimo aceitável (só informativo)', 'pausar', roasLow,
    'ROAS de ' + xf(m.roas) + ' (mínimo ' + xf(cfg.minROAS) + '): cada R$ 1 investido voltou ' + brl(m.roas) + '.',
    'ROAS ' + xf(m.roas) + ' · mínimo ' + xf(cfg.minROAS) + (roasSignif ? '' : ' · gasto ainda insuficiente para concluir'), true)

  /* ---- SEQUÊNCIA DE 3 DIAS: pausar / ficar de olho ---- */
  const seq = sequence3(ad, cfg, ctx, today, tg)
  const semDados = seq.classes.indexOf('sem') > -1 ? ' (sem dados suficientes)' : ''
  rule('seq_pause', 'Últimos 3 dias: custo por compra estourado seguido', 'pausar', spendKnown && seq.level === 'pausar',
    seqPauseText(seq, tg, today), seq.classes.join(' → ') + semDados)
  rule('seq_watch', 'Últimos 3 dias: piorando ou oscilando', 'olho', spendKnown && seq.level === 'olho',
    seqWatchText(seq, tg, today), seq.classes.join(' → ') + semDados)

  /* ---- TESTE DE CRIATIVO SEM VENDA (~32 h = ontem + hoje, só se já existia ontem) ---- */
  const isTest = isTestName(ad.nameKey)
  const test2d = summarize(ad, [addDays(today, -1), today], ctx)
  const testOldEnough = !!(firstActive && firstActive <= addDays(today, -1))
  const testNoSale = isTest && spendKnown && testOldEnough && test2d.spend >= cfg.minSpend && test2d.sales === 0
  rule('test_no_sales', 'Teste de criativo sem venda em ~32 horas', 'pausar', testNoSale,
    'Teste de criativo: gastou ' + brl(test2d.spend) + ' em ontem e hoje e não saiu nenhuma venda. ' +
    'Pelo combinado, teste que passa de ~32 horas sem vender vai para Pausar.',
    'nome contém "teste" · gasto ' + brl(test2d.spend) + ' (mínimo ' + brl(cfg.minSpend) + ') · vendas 0 · no ar desde ' + (firstActive || '—'))

  /* ---- ESCALAR ---- */
  const lastGood = evalDays.slice(-cfg.goodDaysToScale)
  const goodStreak = lastGood.length === cfg.goodDaysToScale && lastGood.every((d) => {
    const r = ad.days[d]; return r.spend > 0 && (r.revenue || 0) / r.spend >= cfg.targetROAS
  })
  const roasOk = spendKnown && m.spend >= cfg.minSpend && m.roas != null && m.roas >= cfg.targetROAS
  const salesOk = m.sales >= cfg.minSalesToScale

  const last3 = summarize(ad, dateRange(today, 3), ctx)
  const prev3 = summarize(ad, dateRange(addDays(today, -3), 3), ctx)
  const trend = last3.roas != null && prev3.roas != null && prev3.roas > 0 && !last3.estDays && !prev3.estDays ? last3.roas / prev3.roas - 1 : null
  const trendOk = trend == null || trend >= -cfg.trendMaxDropPct / 100
  const improving = trend != null && trend >= cfg.trendImprovementPct / 100

  const scale = roasOk && goodStreak && salesOk && trendOk
  rule('scale', 'ROAS consistente acima da meta, com volume', 'escalar', scale,
    'ROAS ' + xf(m.roas) + ' (meta ' + xf(cfg.targetROAS) + ') nos últimos ' + cfg.goodDaysToScale + ' dias seguidos, ' +
    nf(m.sales) + ' vendas e custo por compra de ' + brl(m.cpa) + '.' +
    (improving ? ' Tendência de melhora nas últimas 72h (' + pct(trend, 0) + ').' : trend != null ? ' Tendência estável nas últimas 72h.' : ''),
    'ROAS ' + xf(m.roas) + (roasOk ? ' ✓' : ' ✗') + ' · sequência ' + (goodStreak ? '✓' : '✗') +
    ' · vendas ' + m.sales + '/' + cfg.minSalesToScale + (salesOk ? ' ✓' : ' ✗') +
    ' · tendência 72h ' + (trend == null ? 'sem dados' : pct(trend, 0)) + (trendOk ? ' ✓' : ' ✗'))

  /* ---- TESTAR ---- */
  const young = spendKnown ? daysRunning < cfg.minDaysRunning || m.spend < cfg.minSpend : daysRunning < cfg.minDaysRunning
  rule('young', 'Poucos dados para decidir', 'testar', young && !inactive,
    'Poucos dados para decidir: ' + daysRunning + ' dia(s) rodando' +
    (spendKnown ? ' e ' + brl(m.spend) + ' gastos' : '') + ' (mínimo: ' + cfg.minDaysRunning + ' dias' +
    (spendKnown ? ' e ' + brl(cfg.minSpend) : '') + '). Ainda sem significância.',
    daysRunning + ' dia(s) · ' + brl(m.spend) + ' gasto')

  const prev7 = summarize(ad, dateRange(addDays(today, -cfg.stagnationDays), cfg.stagnationDays), ctx)
  const cur7 = summarize(ad, dateRange(today, cfg.stagnationDays), ctx)
  const stagChange = cur7.roas != null && prev7.roas != null && prev7.roas > 0 ? cur7.roas / prev7.roas - 1 : null
  const stagnant = spendKnown && daysRunning >= cfg.stagnationDays * 2 && cur7.spend >= cfg.minSpend && prev7.spend >= cfg.minSpend &&
    cur7.roas != null && cur7.roas >= cfg.minROAS && cur7.roas < cfg.targetROAS &&
    stagChange != null && Math.abs(stagChange) < cfg.trendImprovementPct / 100
  rule('stagnant', 'Performance estagnada', 'testar', stagnant,
    'ROAS parado em ' + xf(cur7.roas) + ' (meta ' + xf(cfg.targetROAS) + ') há ' + cfg.stagnationDays * 2 +
    ' dias (variação ' + pct(stagChange, 0) + '). Sinal de desgaste — hora de testar um criativo novo.',
    stagChange == null ? 'sem dados suficientes das duas janelas' : 'ROAS ' + xf(cur7.roas) + ' vs ' + xf(prev7.roas) + ' na janela anterior')

  /* ---- Decisão ---- */
  const firedBy = (action, order) => rules
    .filter((r) => r.action === action && r.fired && !r.info)
    .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
  const infoReasons = () => rules.filter((r) => r.fired && r.info).map((r) => r.text)
  const pauseFired = firedBy('pausar', ['seq_pause', 'test_no_sales'])
  const watchFired = firedBy('olho', ['seq_watch'])
  const testFired = firedBy('testar', ['young', 'stagnant'])
  let action, primary, reasons = []

  if (inactive) {
    action = 'observar'
    primary = 'Sem atividade nos últimos ' + cfg.windowDays + ' dias (sem gasto nem vendas).'
  } else if (pauseFired.length) {
    action = 'pausar'
    reasons = pauseFired.map((r) => r.text).concat(infoReasons())
    primary = reasons[0]
  } else if (watchFired.length) {
    action = 'olho'
    reasons = watchFired.map((r) => r.text).concat(infoReasons())
    primary = reasons[0]
  } else if (scale) {
    action = 'escalar'
    reasons = rules.filter((r) => r.id === 'scale').map((r) => r.text)
    primary = reasons[0]
  } else if (testFired.length) {
    action = 'testar'
    reasons = testFired.map((r) => r.text)
    primary = reasons[0]
  } else {
    action = 'observar'
    if (!spendKnown) primary = 'Sem gasto informado para este anúncio — busque o gasto da Meta para calcular ROAS e custo por compra.'
    else if (roasOk && !salesOk) primary = 'Bom resultado (ROAS ' + xf(m.roas) + '), mas só ' + m.sales + ' venda(s) — aguardando ' + cfg.minSalesToScale + ' para escalar com segurança.'
    else if (roasOk && !goodStreak) primary = 'ROAS ' + xf(m.roas) + ' na janela, mas ainda sem ' + cfg.goodDaysToScale + ' dias seguidos acima da meta — observando.'
    else if (roasOk && !trendOk) primary = 'ROAS bom, mas caiu ' + pct(-trend, 0) + ' nas últimas 72h — observando antes de escalar.'
    else primary = 'Dentro da meta' + (m.roas != null ? ': ROAS ' + xf(m.roas) : '') + (m.cpa != null ? ', custo por compra ' + brl(m.cpa) : '') + '. Sem sinais fortes de mudança.'
    reasons = [primary]
  }

  let confidence = 'baixa'
  if (spendKnown && m.spend >= cfg.minSpend * 3 && m.sales >= cfg.minSalesToScale) confidence = 'alta'
  else if (spendKnown && m.spend >= cfg.minSpend && m.sales >= 2) confidence = 'média'

  return {
    id: ad.id, action, emoji: ACTIONS[action].emoji, label: ACTIONS[action].label, primary, reasons, rules,
    metrics: m, windows, inactive, needsSpend: !spendKnown && !inactive, daysRunning, ageCapped, confidence,
    seq, targets: tg, trend72h: trend,
  }
}

/* Séries diárias para gráficos */
export function dailySeries(ad, dates, ctx) {
  const out = { dates, spend: [], revenue: [], roas: [], cpa: [], sales: [] }
  const sd = ctx && ctx.spendDays && ctx.spendDays.size ? ctx.spendDays : null
  dates.forEach((d) => {
    const r = ad.days[d] || {}
    const known = !sd || sd.has(d)
    const spend = r.spend || 0, rev = r.revenue || 0, sales = r.sales || 0
    out.spend.push(known ? spend : null)
    out.revenue.push(rev)
    out.sales.push(sales)
    out.roas.push(known && spend > 0 ? rev / spend : null)
    out.cpa.push(known && spend > 0 && sales > 0 ? spend / sales : null)
  })
  return out
}

/* Resumo da carteira (todos os anúncios) */
export function portfolio(ads, dates, ctx) {
  const t = { spend: 0, revenue: 0, sales: 0 }
  const daily = { dates, spend: dates.map(() => 0), revenue: dates.map(() => 0) }
  const sd = ctx && ctx.spendDays && ctx.spendDays.size ? ctx.spendDays : null
  ads.forEach((ad) => {
    const m = summarize(ad, dates, ctx)
    t.spend += m.spend; t.revenue += m.revenue; t.sales += m.sales
    dates.forEach((d, i) => {
      const r = ad.days[d]
      if (r && (!sd || sd.has(d))) { daily.spend[i] += r.spend || 0; daily.revenue[i] += r.revenue || 0 }
    })
  })
  t.roas = t.spend > 0 ? t.revenue / t.spend : null
  t.cpa = t.spend > 0 && t.sales > 0 ? t.spend / t.sales : null
  t.profit = t.spend > 0 || t.revenue > 0 ? t.revenue - t.spend : null
  t.ticket = t.sales > 0 ? t.revenue / t.sales : null
  return { totals: t, daily }
}

/* Mudança de categoria desde a última checagem (base dos alertas) */
export function detectChanges(prevMap, results, cfgIn) {
  const cfg = mergeCfg(cfgIn)
  if (!prevMap || !Object.keys(prevMap).length) return []
  const changes = []
  results.forEach((r) => {
    if (r.inactive) return
    const prev = prevMap[r.id]
    if (prev === r.action || cfg.alertOn.indexOf(r.action) === -1) return
    changes.push({ id: r.id, from: prev || 'novo', to: r.action, text: r.primary, metrics: r.metrics, confidence: r.confidence })
  })
  return changes
}

export function actionMap(results) {
  const m = {}
  results.forEach((r) => { if (!r.inactive) m[r.id] = r.action })
  return m
}

/* Sugestão de metas a partir dos dados reais da conta */
export function suggestConfig(totals) {
  const out = {}
  if (totals && totals.ticket) {
    out.targetCPA = Math.max(0.5, Math.round(totals.ticket * 0.5 * 2) / 2)
    out.minSpend = Math.max(10, Math.round((out.targetCPA * 4) / 5) * 5)
  }
  out.minROAS = 1
  out.targetROAS = 2
  return out
}
