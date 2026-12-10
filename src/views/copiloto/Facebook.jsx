// Anúncios › Facebook: a mesma visão do Gerenciador (campanhas, conjuntos, anúncios), com o faturamento da Leona
import { useMemo, useState } from 'react'
import { Button, Card, Empty } from '../../components/ui'
import { fbGroups, norm, periodDates } from '../../lib/copiloto/analise'
import { useCopiloto } from '../../lib/copiloto/store'
import { cx } from '../../lib/utils'
import { brl, Carregando, corLucro, nf, Orcamento, SemAcesso, sortBy, StatusMeta, Th, Topo, xf } from './comum'

const NIVEIS = [['campaign', 'Campanhas'], ['adset', 'Conjuntos'], ['ad', 'Anúncios']]

export default function CopilotoFacebook() {
  const { allowed, view, periodo, contasTela, contas } = useCopiloto()
  const [nivel, setNivel] = useState('campaign')
  const [soAtivas, setSoAtivas] = useState(true)
  const [busca, setBusca] = useState('')
  const [dentro, setDentro] = useState(null) // { camp, campName } ou { set, setName, camp, campName }
  const [sort, setSort] = useState({ key: 'spend', dir: 'desc' })
  const sel = useMemo(() => contasTela || Object.fromEntries(contas.filter((c) => c.usar).map((c) => [c.id, true])), [contasTela, contas])
  const grupos = useMemo(() => (view ? fbGroups(view, periodDates(periodo, view.today), sel) : null), [view, periodo, sel])
  if (!allowed) return <SemAcesso />
  if (!grupos) return <><Topo /><Carregando /></>

  let lista = grupos[nivel]
  if (dentro?.camp && nivel !== 'campaign') lista = lista.filter((r) => r.camp === dentro.camp)
  if (dentro?.set && nivel === 'ad') lista = lista.filter((r) => r.set === dentro.set)
  if (soAtivas) lista = lista.filter((r) => r.status === 'ACTIVE' || r.spend > 0)
  const q = norm(busca)
  if (q) lista = lista.filter((r) => norm(r.name + ' ' + (r.campName || '') + ' ' + (r.setName || '')).includes(q))
  lista = sortBy(lista, sort)
  const tot = lista.reduce((t, r) => ({ spend: t.spend + r.spend, revenue: t.revenue + r.revenue, sales: t.sales + r.sales }), { spend: 0, revenue: 0, sales: 0 })
  const totLucro = tot.spend > 0 || tot.revenue > 0 ? tot.revenue - tot.spend : null

  const abrir = (r) => {
    if (nivel === 'campaign') { setDentro({ camp: r.key, campName: r.name }); setNivel('adset') }
    else if (nivel === 'adset') { setDentro({ camp: r.camp, campName: r.campName, set: r.key, setName: r.name }); setNivel('ad') }
  }
  const trocarNivel = (k) => {
    setNivel(k)
    if (k === 'campaign') setDentro(null)
    else if (k === 'adset' && dentro?.set) setDentro({ camp: dentro.camp, campName: dentro.campName })
  }
  return (
    <div>
      <Topo />
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className="flex rounded-xl bg-white/5 ring-1 ring-white/10 p-0.5" role="tablist">
          {NIVEIS.map(([k, l]) => (
            <button key={k} role="tab" aria-selected={nivel === k} onClick={() => trocarNivel(k)}
              className={cx('rounded-lg px-3 py-1.5 text-sm', nivel === k ? 'bg-white/15 text-white' : 'text-slate-400 hover:text-white')}>{l}</button>
          ))}
        </div>
        <Button size="sm" onClick={() => setSoAtivas((v) => !v)}>{soAtivas ? 'Só Ativas ou com Gasto' : 'Mostrando Todas'}</Button>
        <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar pelo nome…" aria-label="Buscar pelo nome"
          className="flex-1 min-w-[180px] rounded-xl bg-white/5 ring-1 ring-white/10 px-3 py-2 text-sm" />
      </div>
      {dentro && (
        <div className="flex flex-wrap items-center gap-1 text-xs text-slate-400 mb-2">
          <button className="hover:text-white underline" onClick={() => trocarNivel('campaign')}>Todas as Campanhas</button>
          <span>›</span>
          <button className="hover:text-white underline" onClick={() => { setDentro({ camp: dentro.camp, campName: dentro.campName }); setNivel('adset') }}>{dentro.campName}</button>
          {dentro.set && <><span>›</span><span className="text-slate-200">{dentro.setName}</span></>}
        </div>
      )}
      {lista.length === 0 ? <Empty>Nada para mostrar com estes filtros.</Empty> : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-slate-400 border-b border-white/10">
              <tr>
                <Th k="name" label={NIVEIS.find((x) => x[0] === nivel)[1].slice(0, -1)} sort={sort} setSort={setSort} />
                <Th k="stRank" label="Status" sort={sort} setSort={setSort} />
                {nivel !== 'ad' && <Th k="budSort" label="Orçamento" sort={sort} setSort={setSort} />}
                <Th k="spend" label="Gasto" sort={sort} setSort={setSort} num />
                <Th k="revenue" label="Faturamento" sort={sort} setSort={setSort} num />
                <Th k="profit" label="Lucro" sort={sort} setSort={setSort} num />
                <Th k="roas" label="ROAS" sort={sort} setSort={setSort} num />
                <Th k="sales" label="Compras" sort={sort} setSort={setSort} num />
                <Th k="cpa" label="Custo por Compra" sort={sort} setSort={setSort} num />
              </tr>
            </thead>
            <tbody>
              {lista.map((r) => (
                <tr key={r.key} className={cx('border-b border-white/5 align-top', nivel !== 'ad' && 'hover:bg-white/[.04] cursor-pointer')} onClick={() => abrir(r)}>
                  <td className="px-3 py-2 min-w-[200px] max-w-[340px]">
                    <div className="font-medium break-words">{r.name}</div>
                    <div className="text-[11px] text-sky-300 uppercase">{view.acctName(r.acct)}</div>
                    {nivel !== 'campaign' && !dentro && r.campName && <div className="text-[11px] text-slate-500 break-words">{r.campName}{nivel === 'ad' && r.setName ? ' › ' + r.setName : ''}</div>}
                  </td>
                  <td className="px-3 py-2"><StatusMeta s={r.status} /></td>
                  {nivel !== 'ad' && <td className="px-3 py-2 text-xs"><Orcamento model={view} bud={r.bud} /></td>}
                  <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{brl(r.spend)}</td>
                  <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{brl(r.revenue)}</td>
                  <td className={'px-3 py-2 text-right tabular-nums whitespace-nowrap ' + corLucro(r.profit)}>{brl(r.profit)}</td>
                  <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{xf(r.roas)}</td>
                  <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{nf(r.sales)}</td>
                  <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{brl(r.cpa)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="text-sm font-semibold border-t border-white/10">
              <tr>
                <td className="px-3 py-2">Total ({nf(lista.length)})</td>
                <td />
                {nivel !== 'ad' && <td />}
                <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{brl(tot.spend)}</td>
                <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{brl(tot.revenue)}</td>
                <td className={'px-3 py-2 text-right tabular-nums whitespace-nowrap ' + corLucro(totLucro)}>{brl(totLucro)}</td>
                <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{xf(tot.spend > 0 ? tot.revenue / tot.spend : null)}</td>
                <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{nf(tot.sales)}</td>
                <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{brl(tot.spend > 0 && tot.sales > 0 ? tot.spend / tot.sales : null)}</td>
              </tr>
            </tfoot>
          </table>
        </Card>
      )}
      <p className="text-[11px] text-slate-500 mt-2">Gasto convertido para reais pela cotação do dia. Faturamento e compras vêm da Leona, atribuídos ao anúncio pelo clique.</p>
    </div>
  )
}
