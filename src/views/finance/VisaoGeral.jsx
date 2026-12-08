// Início da Central UGW: avisos, o dia de cada pessoa, o mês da empresa e o resumo da Contingência
import { useMemo, useState } from 'react'
import { Button, Card, SectionTitle } from '../../components/ui'
import { cashFlow, contaNoLucro, daysInMonth, fmtMonth, monthDistribution, monthTotals, thisMonth, useFinance } from '../../lib/finance'
import { useStore } from '../../lib/store'
import { cx } from '../../lib/utils'
import { Avisos, TimeHoje } from '../HojeDoTime'
import { Bar, DailyBars, Kpi, LancamentoModal, Loading, money, MonthPicker, pct, PreviewBanner } from './common'

export default function VisaoGeral({ nav, goStatus }) {
  const { allowed, fin, mes } = useFinance()
  const { derived } = useStore()
  const [novo, setNovo] = useState(null)

  const t = useMemo(() => fin && monthTotals(fin, mes), [fin, mes])
  const dist = useMemo(() => fin && monthDistribution(fin, mes), [fin, mes])
  const caixa = useMemo(() => fin && cashFlow(fin), [fin])
  const meta = fin?.meses.find((m) => m.mes === mes)
  const metas = fin?.metas.filter((m) => m.mes === mes) ?? []

  const days = useMemo(() => {
    if (!t) return []
    const n = daysInMonth(mes)
    return Array.from({ length: n }, (_, i) => {
      const d = mes.slice(0, 8) + String(i + 1).padStart(2, '0')
      return { dia: i + 1, v: t.lanc.filter((l) => l.tipo === 'entrada' && contaNoLucro(l) && l.data === d).reduce((a, l) => a + l.valor, 0) }
    })
  }, [t, mes])

  // ritmo: projeção do faturamento no fim do mês, pelo que entrou até hoje
  const isCur = mes === thisMonth()
  const hoje = Number(new Date().toLocaleDateString('en-CA').slice(8, 10))
  const projecao = isCur && hoje > 0 ? Math.round((t?.entradas ?? 0) / hoje * daysInMonth(mes)) : null

  const cont = [
    ['Leona', derived.byStatus.ativo?.length ?? 0, 'bg-purple-500', () => goStatus('ativo')],
    ['ChipFlow', derived.warming.length, 'bg-green-500', () => nav('aquecimento')],
    ['Restrição', derived.byStatus.restricao?.length ?? 0, 'bg-yellow-400', () => goStatus('restricao')],
    ['Em Análise', derived.byStatus.em_analise?.length ?? 0, 'bg-orange-500', () => goStatus('em_analise')],
    ['Desconectados', derived.byStatus.desconectado?.length ?? 0, 'bg-red-500', () => goStatus('desconectado')],
  ]

  return (
    <div className="space-y-5">
      <Avisos nav={nav} goStatus={goStatus} />
      <TimeHoje nav={nav} />
      {allowed && <PreviewBanner />}
      {allowed && (
        <div className="space-y-3">
          <MonthPicker />
          <div className="flex gap-2 justify-end">
            <Button variant="ok" onClick={() => setNovo({ tipo: 'entrada' })}>↑ Entrada</Button>
            <Button variant="danger" onClick={() => setNovo({ tipo: 'saida' })}>↓ Saída</Button>
          </div>
        </div>
      )}

      {!allowed ? null : !fin ? <Loading /> : (
        <>
          <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi label="Faturamento do Mês" value={t.entradas} meta={meta?.meta_faturamento} tone="text-green-300" onClick={() => nav('lancamentos')}
              hint={meta ? null : 'Sem meta para este mês'} />
            <Kpi label="Custos do Mês" value={t.saidas} meta={meta?.teto_custos} metaLabel="Teto" invert tone="text-red-300" onClick={() => nav('lancamentos')}
              hint={meta?.teto_custos ? null : 'Sem teto de custos'} />
            <Kpi label="Lucro do Mês" value={t.lucro} meta={meta?.meta_lucro} tone={t.lucro >= 0 ? 'text-white' : 'text-red-300'} bar="bg-sky-500" onClick={() => nav('lucro')}
              hint={t.entradas ? `Margem de ${pct(t.lucro, t.entradas)}%` : null} />
            <Kpi label="Caixa Hoje" value={caixa.saldo} tone={caixa.saldo >= 0 ? 'text-amber-200' : 'text-red-300'} onClick={() => nav('caixa')}
              hint="Entradas − saídas − lucros pagos" />
          </div>

          <div className="grid gap-3 lg:grid-cols-3">
            <Card className="p-4 lg:col-span-2">
              <SectionTitle right={projecao != null && t.entradas > 0 && (
                <span className="text-xs text-slate-400">Ritmo atual → <b className="text-slate-200 tabular-nums">{money(projecao)}</b> no fim do mês
                  {meta?.meta_faturamento ? <span className={projecao >= meta.meta_faturamento ? ' text-emerald-300' : ' text-amber-300'}> ({pct(projecao, meta.meta_faturamento)}% da meta)</span> : null}</span>
              )}>Faturamento por Dia</SectionTitle>
              {t.entradas ? <DailyBars days={days} /> : <div className="text-sm text-slate-500 py-10 text-center">Nenhuma entrada lançada em {fmtMonth(mes)}.</div>}
            </Card>

            <Card className="p-4">
              <SectionTitle right={<button className="text-xs text-slate-400 hover:text-white" onClick={() => nav('lucro')}>Ver →</button>}>Distribuição de Lucro</SectionTitle>
              {dist.lucro <= 0 ? <p className="text-sm text-slate-500">Sem lucro a distribuir neste mês.</p> : (
                <div className="space-y-3">
                  <div className="text-xs text-slate-400">A distribuir: <b className="text-slate-200 tabular-nums">{money(dist.aDistribuir)}</b>
                    {dist.reserva > 0 && <> · Caixa guarda {money(dist.reserva)} ({dist.reservaPct}%)</>}</div>
                  {dist.socios.map((s) => (
                    <div key={s.nome}>
                      <div className="flex justify-between text-sm"><span>{s.nome} <span className="text-slate-500 text-xs">{s.pct}%</span></span><span className="tabular-nums font-medium">{money(s.devido)}</span></div>
                      <Bar value={s.pago} max={s.devido} tone="bg-emerald-500" over="bg-emerald-500" />
                      <div className="text-[11px] text-slate-500 mt-0.5">{s.falta > 0 ? `Falta pagar ${money(s.falta)}` : '✓ Pago'}</div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <Card className="p-4">
              <SectionTitle right={<button className="text-xs text-slate-400 hover:text-white" onClick={() => nav('metas')}>Editar →</button>}>Metas do Mês</SectionTitle>
              {!metas.length ? <p className="text-sm text-slate-500">Nenhuma meta extra cadastrada. Toque em Editar para criar.</p> : (
                <ul className="space-y-2">
                  {metas.map((m) => (
                    <li key={m.id} className="flex items-center gap-2 text-sm">
                      <span className={cx('h-5 w-5 shrink-0 rounded-md grid place-items-center text-xs', m.concluida ? 'bg-emerald-500 text-black' : 'ring-1 ring-white/20')}>{m.concluida ? '✓' : ''}</span>
                      <span className={cx('flex-1', m.concluida && 'line-through text-slate-500')}>{m.titulo}</span>
                      {m.alvo != null && <span className="text-xs text-slate-400 tabular-nums">{Number(m.atual ?? 0).toLocaleString('pt-BR')} / {Number(m.alvo).toLocaleString('pt-BR')}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card className="p-4">
              <SectionTitle>Maiores Custos do Mês</SectionTitle>
              {!t.catSaida.length ? <p className="text-sm text-slate-500">Nenhuma saída lançada.</p> : (
                <div className="space-y-2">
                  {t.catSaida.slice(0, 6).map(([c, v]) => (
                    <div key={c}>
                      <div className="flex justify-between text-sm"><span className="truncate">{c}</span><span className="tabular-nums text-slate-300">{money(v)} <span className="text-slate-500 text-xs">{pct(v, t.saidas)}%</span></span></div>
                      <Bar value={v} max={t.catSaida[0][1]} tone="bg-red-400/80" over="bg-red-400/80" />
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </>
      )}

      <section>
        <SectionTitle right={<button className="text-xs text-slate-400 hover:text-white" onClick={() => nav('painel')}>Abrir Contingência →</button>}>Contingência Agora</SectionTitle>
        <div className="grid gap-2 grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
          {cont.map(([l, n, dot, go]) => (
            <Card key={l} className="p-3 cursor-pointer hover:bg-white/[.05]" onClick={go}>
              <div className="flex items-center gap-1.5 text-xs text-slate-400"><span className={cx('h-2 w-2 rounded-full', dot)} />{l}</div>
              <div className="text-xl font-bold tabular-nums mt-1">{n}</div>
            </Card>
          ))}
        </div>
      </section>

      {novo && <LancamentoModal open initial={novo} onClose={() => setNovo(null)} />}
    </div>
  )
}
