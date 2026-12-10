// Anúncios › Testes: campanhas com "teste" no nome — o criativo validou, ainda está no prazo ou não validou?
import { useMemo, useState } from 'react'
import { Card, Empty } from '../../components/ui'
import * as E from '../../lib/copiloto/engine'
import { faltaTxt, TESTE_ST, testeRows } from '../../lib/copiloto/analise'
import { useCopiloto } from '../../lib/copiloto/store'
import { brl, Carregando, Contador, corLucro, nf, Orcamento, SemAcesso, sortBy, Th, Topo, UnitModal, xf } from './comum'

const TOM = { bad: 'pausar', warn: 'olho', unk: 'observar', ok: 'escalar' }

/** a frase que explica o veredito, como no Copiloto */
function porque(r, cfg) {
  const tg = r.u.targets, dias = r.dias + (r.dias === 1 ? ' dia' : ' dias') + ' no ar'
  const ult = 'últimos ' + r.dias3 + ' dia(s)' + (r.hojeEntra ? '' : ', sem hoje')
  switch (r.st) {
    case 'parado': return 'Sem gasto ontem nem hoje.'
    case 'cedo': return r.falta > 0 ? `Gastou ${brl(r.mVida.spend)} na vida; faltam ${brl(r.falta)} para o gasto mínimo das Regras (${dias}).` : `Ainda é cedo: ${dias}, o julgamento começa com ${cfg.testeValidaDias} dias.`
    case 'validado': return `Deu lucro de ${brl(r.lucroVida)} na vida e, nos ${ult}, custo de ${E.fmCpa(tg, r.cpa3)} por compra (meta ${E.fmCpa(tg, tg.target)}) com ROAS ${xf(r.roas3)}.`
    case 'naoValidado': return r.mVida.sales <= 0 ? `Gastou ${brl(r.mVida.spend)} e não vendeu nada (${dias}).` : `Passou do prazo (${dias}) sem fechar a conta: lucro na vida de ${brl(r.lucroVida)}, ROAS ${xf(r.roas3)} nos ${ult}.`
    case 'testarTicket': return `Converte a um custo aceitável (${E.fmCpa(tg, r.cpa3)} por compra), mas o ROAS de ${xf(r.roas3)} não fecha: o problema parece ser o preço da oferta, não o criativo.`
    case 'prazo': return `Ainda no prazo (${dias} de ${cfg.testeLimiteDias}): custo de ${E.fmCpa(tg, r.cpa3)} por compra, ROAS ${xf(r.roas3)} nos ${ult}.`
    default: return ''
  }
}

export default function CopilotoTestes() {
  const { allowed, view } = useCopiloto()
  const [aberto, setAberto] = useState(null)
  const [filtro, setFiltro] = useState(null)
  const [sort, setSort] = useState({ key: 'rank', dir: 'asc' })
  const rows = useMemo(() => (view ? testeRows(view, view.units) : null), [view])
  if (!allowed) return <SemAcesso />
  if (!rows) return <><Topo periodo={false} /><Carregando /></>
  const cont = {}
  rows.forEach((r) => { cont[r.st] = (cont[r.st] || 0) + 1 })
  const sobem = rows.filter((r) => r.sobe).length
  const lista = sortBy(filtro === 'sobe' ? rows.filter((r) => r.sobe) : filtro ? rows.filter((r) => r.st === filtro) : rows, sort,
    (r, k) => (k === 'nome' ? r.u.name : k === 'gasto' ? r.mVida.spend : k === 'vendas' ? r.mVida.sales : r[k]))
  return (
    <div>
      <Topo periodo={false} />
      <p className="text-sm text-slate-400 mb-3">
        Toda campanha com a palavra <b>teste</b> no nome. O veredito olha a vida inteira do criativo e os últimos {view.cfg.testeLimiteDias} dias com gasto
        (o dia de hoje só entra depois das {view.cfg.testeHoraCorte}h).
      </p>
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-2 mb-4">
        <Contador tom="escalar" titulo="🟢 Pode Aumentar" n={sobem} desc="Validado e dentro da meta hoje" on={filtro === 'sobe'} onClick={() => setFiltro(filtro === 'sobe' ? null : 'sobe')} />
        {Object.entries(TESTE_ST).map(([k, [emo, tit, tone]]) => (
          <Contador key={k} tom={TOM[tone]} titulo={emo + ' ' + tit} n={cont[k] || 0} on={filtro === k} onClick={() => setFiltro(filtro === k ? null : k)} />
        ))}
      </div>
      {lista.length === 0 ? <Empty>{rows.length ? 'Nenhum teste nesta lista.' : 'Nenhuma campanha ativa com "teste" no nome.'}</Empty> : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-slate-400 border-b border-white/10">
              <tr>
                <Th k="nome" label="Campanha" sort={sort} setSort={setSort} />
                <Th k="rank" label="Veredito" sort={sort} setSort={setSort} />
                <Th k="dias" label="Dias no Ar" sort={sort} setSort={setSort} num />
                <Th k="gasto" label="Gasto na Vida" sort={sort} setSort={setSort} num />
                <Th k="vendas" label="Compras" sort={sort} setSort={setSort} num />
                <Th k="lucroVida" label="Lucro na Vida" sort={sort} setSort={setSort} num />
                <Th k="cpa3" label="Custo por Compra" sort={sort} setSort={setSort} num />
                <Th k="roas3" label="ROAS" sort={sort} setSort={setSort} num />
                <th className="px-3 py-2 text-left font-medium">Orçamento</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((r) => {
                const [emo, tit] = TESTE_ST[r.st]
                return (
                  <tr key={r.u.id} className="border-b border-white/5 hover:bg-white/[.04] cursor-pointer align-top" onClick={() => setAberto(r.u.id)}>
                    <td className="px-3 py-2 min-w-[240px] max-w-[340px]">
                      <div className="font-medium break-words">{r.u.name}</div>
                      <div className="text-[11px] text-sky-300 uppercase">{r.u.acctName}{r.u.offer ? ' · ' + r.u.offer : ''}{r.u.op ? ' · ' + (r.u.op === 'ugw' ? 'UGW' : 'VINI') : ''}</div>
                      <div className="text-xs text-slate-400 mt-1 whitespace-normal">{porque(r, view.cfg)}</div>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <div>{emo} {tit}</div>
                      {r.sobe && <div className="text-[11px] text-emerald-300">🟢 pode aumentar o orçamento</div>}
                      {r.esfr && <div className="text-[11px] text-slate-500">mexido há pouco · espere {faltaTxt(r.esfr.faltaMs)}</div>}
                      <div className="text-[11px] text-slate-500">{r.diasOk} de {r.diasCont} dia(s) com ROAS no piso</div>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{r.dias}</td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{brl(r.mVida.spend)}</td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{nf(r.mVida.sales)}</td>
                    <td className={'px-3 py-2 text-right tabular-nums whitespace-nowrap ' + corLucro(r.lucroVida)}>{brl(r.lucroVida)}</td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                      <div>{E.fmCpa(r.u.targets, r.cpa3)}</div>
                      <div className="text-[11px] text-slate-500">meta {E.fmCpa(r.u.targets, r.u.targets.target)}</div>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{xf(r.roas3)}</td>
                    <td className="px-3 py-2 text-xs"><Orcamento model={view} bud={r.bud} /></td>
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
