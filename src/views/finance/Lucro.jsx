// Distribuição de lucro: quanto cada sócio deve receber do mês, quanto já foi pago e o histórico
import { useMemo, useState } from 'react'
import { Button, Card, Field, Input, Modal, SectionTitle } from '../../components/ui'
import { addMonths, fmtMonth, monthDistribution, monthTotals, n2, parseMoney, thisMonth, useFinance } from '../../lib/finance'
import { cx } from '../../lib/utils'
import { Bar, fmtDia, Loading, money, MoneyInput, moneyStr, MonthPicker, NoAccess, PreviewBanner } from './common'

export default function Lucro() {
  const { allowed, fin, mes, setMes, act } = useFinance()
  const d = useMemo(() => fin && monthDistribution(fin, mes), [fin, mes])
  const t = useMemo(() => fin && monthTotals(fin, mes), [fin, mes])
  const [pagar, setPagar] = useState(null)
  const [socios, setSocios] = useState(false)

  // últimos 12 meses com movimento
  const hist = useMemo(() => {
    if (!fin) return []
    const out = []
    for (let i = 0; i < 12; i++) {
      const m = addMonths(thisMonth(), -i)
      const x = monthDistribution(fin, m)
      const tt = monthTotals(fin, m)
      if (tt.lanc.length || x.pagos.length) out.push({ mes: m, ...x, entradas: tt.entradas })
    }
    return out
  }, [fin])

  if (!allowed) return <NoAccess />
  if (!fin) return <Loading />

  return (
    <div className="space-y-4">
      <PreviewBanner />
      <MonthPicker />
      <div className="flex justify-end">
        <Button onClick={() => setSocios(true)}>Sócios e %</Button>
      </div>

      <div className="grid gap-2 grid-cols-2 lg:grid-cols-4">
        {[['Faturamento', t.entradas, 'text-emerald-300'], ['Custos', t.saidas, 'text-red-300'], ['Lucro do Mês', d.lucro, d.lucro >= 0 ? 'text-white' : 'text-red-300'],
          [`Fica no Caixa (${d.reservaPct}%)`, d.reserva, 'text-amber-200']].map(([l, v, c]) => (
          <Card key={l} className="p-3"><div className="text-xs text-slate-400">{l}</div><div className={cx('text-lg sm:text-xl font-bold tabular-nums', c)}>{money(v)}</div></Card>
        ))}
      </div>

      <Card className="p-4">
        <SectionTitle right={<span className="text-sm text-slate-300">A distribuir: <b className="tabular-nums text-white">{money(d.aDistribuir)}</b></span>}>Divisão entre os Sócios</SectionTitle>
        {d.lucro <= 0 && <p className="text-sm text-slate-500 mb-3">{d.lucro < 0 ? 'O mês fechou no prejuízo — nada a distribuir.' : 'Ainda sem lucro neste mês.'}</p>}
        <div className="grid gap-3 sm:grid-cols-3">
          {d.socios.map((s) => (
            <div key={s.nome} className="rounded-xl bg-white/[.03] ring-1 ring-white/10 p-3 space-y-2">
              <div className="flex items-baseline justify-between"><b>{s.nome}</b><span className="text-xs text-slate-400">{s.pct}%</span></div>
              <div className="text-2xl font-bold tabular-nums">{money(s.devido)}</div>
              <Bar value={s.pago} max={s.devido || 1} tone="bg-emerald-500" over="bg-emerald-500" />
              <div className="flex justify-between text-xs text-slate-400 tabular-nums"><span>Pago {money(s.pago)}</span>
                <span className={s.falta > 0 ? 'text-amber-300' : 'text-emerald-300'}>{s.falta > 0 ? `Falta ${money(s.falta)}` : s.devido > 0 ? '✓ Pago' : ''}</span></div>
              <Button size="sm" className="w-full" variant={s.falta > 0 ? 'ok' : 'ghost'} onClick={() => setPagar({ socio: s.nome, valor: s.falta })}>Registrar Pagamento</Button>
            </div>
          ))}
        </div>
        {d.pagos.length > 0 && (
          <div className="mt-4">
            <div className="text-xs text-slate-400 mb-1">Pagamentos do lucro de {fmtMonth(mes)}</div>
            <ul className="divide-y divide-white/5 text-sm">
              {d.pagos.map((p) => (
                <li key={p.id} className="py-2 flex items-center gap-3">
                  <span className="tabular-nums text-slate-400 w-20">{fmtDia(p.pago_em)}</span>
                  <span className="flex-1">{p.socio}{p.obs && <span className="text-slate-500"> · {p.obs}</span>}</span>
                  <span className="tabular-nums">{money(p.valor)}</span>
                  {p.banco ? <a href="#/banco" className="text-xs text-violet-300 hover:underline">Ver no banco</a> : <button className="text-xs text-slate-500 hover:text-red-300" onClick={() => confirm('Excluir este pagamento?') && act.remove('fin_distribuicoes', p.id, 'Pagamento excluído')}>Excluir</button>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      <Card className="overflow-x-auto">
        <div className="px-4 pt-4"><SectionTitle>Histórico</SectionTitle></div>
        <table className="w-full text-sm">
          <thead className="text-xs text-slate-400 border-b border-white/10">
            <tr><th className="text-left font-medium px-4 py-2">Mês</th><th className="text-right font-medium px-3 py-2">Faturamento</th><th className="text-right font-medium px-3 py-2">Lucro</th>
              {fin.config.socios.map((s) => <th key={s.nome} className="text-right font-medium px-3 py-2">{s.nome}</th>)}<th className="text-right font-medium px-4 py-2">Status</th></tr>
          </thead>
          <tbody>
            {hist.map((h) => {
              const falta = h.socios.reduce((a, s) => a + s.falta, 0)
              return (
                <tr key={h.mes} className={cx('border-b border-white/5 hover:bg-white/[.03] cursor-pointer', h.mes === mes && 'bg-white/[.04]')} onClick={() => setMes(h.mes)}>
                  <td className="px-4 py-2">{fmtMonth(h.mes)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-slate-300">{money(h.entradas)}</td>
                  <td className={cx('px-3 py-2 text-right tabular-nums', h.lucro < 0 && 'text-red-300')}>{money(h.lucro)}</td>
                  {h.socios.map((s) => <td key={s.nome} className="px-3 py-2 text-right tabular-nums text-slate-300">{money(s.pago)}</td>)}
                  <td className={cx('px-4 py-2 text-right text-xs', falta > 0 ? 'text-amber-300' : 'text-emerald-300')}>{h.aDistribuir <= 0 ? '—' : falta > 0 ? `Falta ${money(falta)}` : '✓ Pago'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!hist.length && <p className="text-sm text-slate-500 px-4 pb-4">Sem meses com lançamentos ainda.</p>}
      </Card>

      {pagar && <PagarModal init={pagar} onClose={() => setPagar(null)} />}
      {socios && <SociosModal onClose={() => setSocios(false)} />}
    </div>
  )
}

function PagarModal({ init, onClose }) {
  const { act, mes } = useFinance()
  const [valor, setValor] = useState(moneyStr(init.valor || ''))
  const [data, setData] = useState(new Date().toLocaleDateString('en-CA'))
  const [obs, setObs] = useState('')
  const v = n2(parseMoney(valor))
  const save = async () => { await act.add('fin_distribuicoes', [{ mes, socio: init.socio, valor: v, pago_em: data, obs: obs.trim() }], `Pagamento a ${init.socio} registrado`); onClose() }
  return (
    <Modal open onClose={onClose} title={`Pagar Lucro — ${init.socio}`}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" disabled={!(v > 0)} onClick={save}>Registrar</Button></>}>
      <p className="text-xs text-slate-400 mb-3">Lucro de {fmtMonth(mes)}. O valor sai do caixa na data do pagamento.</p>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Valor (R$)"><MoneyInput autoFocus value={valor} onChange={setValor} /></Field>
        <Field label="Pago em"><Input type="date" value={data} onChange={(e) => setData(e.target.value)} className="[color-scheme:dark]" /></Field>
        <Field label="Observação" className="sm:col-span-2"><Input value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Ex.: Pix" /></Field>
      </div>
    </Modal>
  )
}

function SociosModal({ onClose }) {
  const { fin, act } = useFinance()
  const [list, setList] = useState(() => fin.config.socios.map((s) => ({ ...s, pct: String(s.pct) })))
  const total = list.reduce((a, s) => a + (Number(String(s.pct).replace(',', '.')) || 0), 0)
  const ok = Math.abs(total - 100) < 0.01 && list.every((s) => s.nome.trim())
  const save = async () => {
    await act.saveConfig({ socios: list.map((s) => ({ nome: s.nome.trim(), pct: Number(String(s.pct).replace(',', '.')) })) }, 'Sócios salvos')
    onClose()
  }
  const set = (i, k, v) => setList((l) => l.map((s, j) => (j === i ? { ...s, [k]: v } : s)))
  return (
    <Modal open onClose={onClose} title="Sócios e Porcentagem do Lucro"
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" disabled={!ok} onClick={save}>Salvar</Button></>}>
      <div className="space-y-2">
        {list.map((s, i) => (
          <div key={i} className="flex gap-2">
            <Input value={s.nome} onChange={(e) => set(i, 'nome', e.target.value)} placeholder="Nome" />
            <Input className="!w-24 text-right" inputMode="decimal" value={s.pct} onChange={(e) => set(i, 'pct', e.target.value)} />
            <span className="self-center text-slate-400">%</span>
            <button className="px-2 text-slate-500 hover:text-red-300" onClick={() => setList((l) => l.filter((_, j) => j !== i))} aria-label="Remover">×</button>
          </div>
        ))}
      </div>
      <div className="flex justify-between items-center mt-3">
        <Button size="sm" onClick={() => setList((l) => [...l, { nome: '', pct: '0' }])}>+ Sócio</Button>
        <span className={cx('text-sm tabular-nums', ok ? 'text-emerald-300' : 'text-amber-300')}>Total: {total.toLocaleString('pt-BR')}%{!ok && ' (precisa dar 100%)'}</span>
      </div>
      <p className="text-[11px] text-slate-500 mt-3">Pagamentos já registrados ficam com o nome que tinham. Se mudar um nome, os pagamentos antigos não somam no novo.</p>
    </Modal>
  )
}
