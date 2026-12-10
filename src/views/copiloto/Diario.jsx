// Anúncios › Diário: só o resultado de HOJE, por campanha — "posso aumentar o orçamento agora?"
import { useMemo, useState } from 'react'
import { Card, Empty } from '../../components/ui'
import * as E from '../../lib/copiloto/engine'
import { DIO_CARDS, diarioRows, faltaTxt, seqVis } from '../../lib/copiloto/analise'
import { useCopiloto } from '../../lib/copiloto/store'
import { brl, Carregando, Contador, corLucro, cpaUsd, Mexido, nf, Orcamento, SemAcesso, SeqChips, sortBy, Th, Topo, UnitModal, xf } from './comum'

const CARD = Object.fromEntries(DIO_CARDS.map((c) => [c[0], c]))

export default function CopilotoDiario() {
  const { allowed, view } = useCopiloto()
  const [aberto, setAberto] = useState(null)
  const [filtro, setFiltro] = useState(null)
  const [sort, setSort] = useState({ key: 'rank', dir: 'asc' })
  const rows = useMemo(() => (view ? diarioRows(view, view.units) : null), [view])
  if (!allowed) return <SemAcesso />
  if (!rows) return <><Topo periodo={false} /><Carregando /></>
  const cont = {}
  rows.forEach((r) => { cont[r.bucket] = (cont[r.bucket] || 0) + 1 })
  const lista = sortBy(filtro ? rows.filter((r) => r.bucket === filtro) : rows, sort, (r, k) => (k === 'nome' ? r.u.name : k === 'gasto' ? r.m.spend : k === 'vendas' ? r.m.sales : r[k]))
  const tot = rows.reduce((t, r) => ({ spend: t.spend + r.m.spend, revenue: t.revenue + r.m.revenue, sales: t.sales + r.m.sales }), { spend: 0, revenue: 0, sales: 0 })
  return (
    <div>
      <Topo periodo={false} />
      <p className="text-sm text-slate-400 mb-3">
        Resultado de <b>hoje</b> de cada campanha (no ABO, de cada conjunto). Campanha de teste com 2 dias ou mais no ar é julgada por ontem + hoje.
        Hoje até agora: {brl(tot.spend)} gastos, {brl(tot.revenue)} de faturamento, {nf(tot.sales)} compras.
      </p>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-4">
        {DIO_CARDS.map(([k, emo, tit, tom, desc]) => (
          <Contador key={k} tom={tom} titulo={emo + ' ' + tit} n={cont[k] || 0} desc={desc} on={filtro === k} onClick={() => setFiltro(filtro === k ? null : k)} />
        ))}
      </div>
      {lista.length === 0 ? <Empty>Nenhuma campanha ativa nesta lista.</Empty> : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-slate-400 border-b border-white/10">
              <tr>
                <Th k="nome" label="Campanha" sort={sort} setSort={setSort} />
                <Th k="rank" label="Situação" sort={sort} setSort={setSort} />
                <th className="px-3 py-2 text-left font-medium">Anteontem → Hoje</th>
                <Th k="gasto" label="Gasto" sort={sort} setSort={setSort} num />
                <Th k="vendas" label="Compras" sort={sort} setSort={setSort} num />
                <Th k="cpa" label="Custo por Compra" sort={sort} setSort={setSort} num />
                <Th k="roas" label="ROAS" sort={sort} setSort={setSort} num />
                <Th k="profit" label="Lucro" sort={sort} setSort={setSort} num />
                <th className="px-3 py-2 text-left font-medium">Orçamento</th>
                <th className="px-3 py-2 text-left font-medium">Mexido Hoje</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((r) => {
                const c = CARD[r.bucket], usd = cpaUsd(view, r.cpa, r.u.acct)
                return (
                  <tr key={r.u.id} className="border-b border-white/5 hover:bg-white/[.04] cursor-pointer align-top" onClick={() => setAberto(r.u.id)}>
                    <td className="px-3 py-2 min-w-[200px] max-w-[300px]">
                      <div className="font-medium break-words">{r.u.name}</div>
                      <div className="text-[11px] text-sky-300 uppercase">{r.u.acctName}{r.u.offer ? ' · ' + r.u.offer : ''}{r.u.op ? ' · ' + (r.u.op === 'ugw' ? 'UGW' : 'VINI') : ''}{r.t30 ? ' · teste (ontem + hoje)' : ''}</div>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <div>{c[1]} {c[2]}</div>
                      {r.esfr && <div className="text-[11px] text-slate-500">pode mexer em {faltaTxt(r.esfr.faltaMs)}</div>}
                      {r.baixar && <div className="text-[11px] text-red-300">{r.baixar.motivo === 'dobrou' ? 'custo dobrou desde o aumento' : 'custo acima da meta'} · ROAS {xf(r.baixar.roas)}</div>}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap"><SeqChips seq={seqVis(view, r.u, r.tg)} /></td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{brl(r.m.spend)}</td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{nf(r.m.sales)}</td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                      <div>{r.cpa != null ? brl(r.cpa) : '—'}</div>
                      {usd && <div className="text-[11px] text-slate-500">{usd}</div>}
                      <div className="text-[11px] text-slate-500">meta {E.fmCpa(r.tg, r.tg.target)}</div>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{r.roas != null ? xf(r.roas) : '—'}</td>
                    <td className={'px-3 py-2 text-right tabular-nums whitespace-nowrap ' + corLucro(r.profit)}>{brl(r.profit)}</td>
                    <td className="px-3 py-2 text-xs"><Orcamento model={view} bud={r.bud} /></td>
                    <td className="px-3 py-2"><Mexido model={view} bud={r.bud} /></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </Card>
      )}
      <UnitModal unitId={aberto} onClose={() => setAberto(null)} />
    </div>
  )
}
