// Anúncios › Visão Geral: números do período, as 5 recomendações e as listas do que fazer
import { useMemo, useState } from 'react'
import { Card, Empty, SectionTitle } from '../../components/ui'
import * as E from '../../lib/copiloto/engine'
import { ACT_DESC, ACT_ORDER, periodDates, seqVis } from '../../lib/copiloto/analise'
import { useCopiloto } from '../../lib/copiloto/store'
import { Acao, brl, Carregando, Contador, corLucro, Kpi, nf, SemAcesso, SeqChips, Topo, UnitModal, xf } from './comum'

export default function CopilotoGeral() {
  const { allowed, view, periodo } = useCopiloto()
  const [aberto, setAberto] = useState(null)
  const [filtro, setFiltro] = useState(null)
  const dados = useMemo(() => {
    if (!view) return null
    const dates = periodDates(periodo, view.today)
    const tot = E.portfolio(view.ads, dates, view.ctx).totals
    const ativos = view.units.filter((u) => !u.res.inactive)
    const cont = Object.fromEntries(Object.keys(E.ACTIONS).map((k) => [k, 0]))
    ativos.forEach((u) => { cont[u.res.action]++ })
    const lista = ativos.slice().sort((a, b) => (ACT_ORDER[a.res.action] - ACT_ORDER[b.res.action]) || (b.m.spend - a.m.spend))
    return { dates, tot, cont, lista }
  }, [view, periodo])
  if (!allowed) return <SemAcesso />
  if (!dados) return <><Topo /><Carregando /></>
  const { tot, cont, lista, dates } = dados
  const mostra = filtro ? lista.filter((u) => u.res.action === filtro) : lista.filter((u) => ['pausar', 'olho', 'escalar'].includes(u.res.action))
  const titulo = dates.length === 1 ? (dates[0] === view.today ? 'Hoje' : 'Ontem') : dates.length + ' dias'
  return (
    <div>
      <Topo />
      <SectionTitle>Resultado ({titulo})</SectionTitle>
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2 mb-5">
        <Kpi l="Gasto" v={brl(tot.spend)} />
        <Kpi l="Faturamento (Leona)" v={brl(tot.revenue)} />
        <Kpi l="Lucro" v={brl(tot.profit)} className={corLucro(tot.profit)} />
        <Kpi l="ROAS" v={tot.roas != null ? xf(tot.roas) : '—'} s="Faturamento ÷ gasto" />
        <Kpi l="Compras" v={nf(tot.sales)} />
        <Kpi l="Custo por Compra" v={tot.cpa != null ? brl(tot.cpa) : '—'} />
      </div>
      <SectionTitle>O Que Fazer Agora</SectionTitle>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-2 mb-4">
        {Object.keys(E.ACTIONS).map((k) => (
          <Contador key={k} tom={k} titulo={E.ACTIONS[k].emoji + ' ' + E.ACTIONS[k].label} n={cont[k]} desc={ACT_DESC[k]}
            on={filtro === k} onClick={() => setFiltro(filtro === k ? null : k)} />
        ))}
      </div>
      <p className="text-xs text-slate-500 mb-2">
        {filtro ? 'Mostrando só "' + E.ACTIONS[filtro].label + '". Clique de novo no cartão para voltar.' : 'Mostrando o que pede ação (Pausar, Ficar de Olho e Pode Escalar). Clique num cartão para ver outra lista.'}
        {' '}A recomendação olha os últimos {view.cfg.windowDays} dias, não o período escolhido acima.
      </p>
      {mostra.length === 0 ? <Empty>Nada nesta lista agora.</Empty> : (
        <div className="grid gap-2 md:grid-cols-2">
          {mostra.map((u) => (
            <Card key={u.id} className="p-3 cursor-pointer hover:bg-white/[.06]" onClick={() => setAberto(u.id)} role="button" tabIndex={0}
              onKeyDown={(e) => { if (e.key === 'Enter') setAberto(u.id) }}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-sm break-words">{u.name}</div>
                  <div className="text-[11px] text-sky-300 uppercase">{u.acctName}{u.offer ? ' · ' + u.offer : ''}{u.op ? ' · ' + (u.op === 'ugw' ? 'UGW' : 'VINI') : ''}</div>
                </div>
                <Acao a={u.res.action} className="shrink-0" />
              </div>
              <SeqChips seq={seqVis(view, u, u.targets)} />
              <p className="text-xs text-slate-300 mt-1">{u.res.primary}</p>
              <div className="text-[11px] text-slate-500 mt-1 tabular-nums">3 dias: {brl(u.m.spend)} gastos · {nf(u.m.sales)} compras · lucro <span className={corLucro(u.m.profit)}>{brl(u.m.profit)}</span></div>
            </Card>
          ))}
        </div>
      )}
      <UnitModal unitId={aberto} onClose={() => setAberto(null)} />
    </div>
  )
}

