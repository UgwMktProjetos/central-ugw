// Caixa: saldo de hoje e o movimento mês a mês (entradas − saídas − lucros pagos)
import { useMemo, useState } from 'react'
import { Button, Card, Field, Input, Modal, SectionTitle } from '../../components/ui'
import { cashFlow, fmtMonth, n2, parseMoney, useFinance } from '../../lib/finance'
import { cx } from '../../lib/utils'
import { fmtDia, Loading, money, MoneyInput, moneyStr, NoAccess, PreviewBanner } from './common'

export default function Caixa() {
  const { allowed, fin, setMes } = useFinance()
  const cf = useMemo(() => fin && cashFlow(fin), [fin])
  const [edit, setEdit] = useState(false)
  if (!allowed) return <NoAccess />
  if (!fin) return <Loading />
  const rows = [...cf.rows].reverse()

  return (
    <div className="space-y-4 max-w-5xl">
      <PreviewBanner />
      <Card className="p-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-xs text-slate-400">Caixa Hoje</div>
          <div className={cx('text-4xl font-bold tabular-nums tracking-tight', cf.saldo >= 0 ? 'text-amber-200' : 'text-red-300')}>{money(cf.saldo)}</div>
          <div className="text-xs text-slate-500 mt-1">Começou com {money(fin.config.caixa_inicial)} em {fmtDia(fin.config.caixa_desde)}</div>
        </div>
        <Button onClick={() => setEdit(true)}>Ajustar Caixa Inicial</Button>
      </Card>

      <Card className="overflow-x-auto">
        <div className="px-4 pt-4"><SectionTitle>Movimento por Mês</SectionTitle></div>
        <table className="w-full text-sm">
          <thead className="text-xs text-slate-400 border-b border-white/10">
            <tr><th className="text-left font-medium px-4 py-2">Mês</th><th className="text-right font-medium px-3 py-2">Começou</th><th className="text-right font-medium px-3 py-2">Entradas</th>
              <th className="text-right font-medium px-3 py-2">Saídas</th><th className="text-right font-medium px-3 py-2">Lucros Pagos</th><th className="text-right font-medium px-4 py-2">Terminou</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.mes} className="border-b border-white/5 hover:bg-white/[.03] cursor-pointer" onClick={() => setMes(r.mes)}>
                <td className="px-4 py-2">{fmtMonth(r.mes)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-slate-400">{money(r.inicio)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-emerald-300">+ {money(r.entradas)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-red-300">− {money(r.saidas)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-sky-300">− {money(r.lucros)}</td>
                <td className={cx('px-4 py-2 text-right tabular-nums font-semibold', r.fim < 0 && 'text-red-300')}>{money(r.fim)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <p className="text-xs text-slate-500">O caixa soma tudo o que foi lançado a partir do caixa inicial. Lucro pago aos sócios sai do caixa no dia do pagamento.</p>

      {edit && <CaixaModal onClose={() => setEdit(false)} />}
    </div>
  )
}

function CaixaModal({ onClose }) {
  const { fin, act } = useFinance()
  const [valor, setValor] = useState(moneyStr(fin.config.caixa_inicial))
  const [desde, setDesde] = useState(fin.config.caixa_desde)
  const v = parseMoney(valor)
  const save = async () => { await act.saveConfig({ caixa_inicial: n2(v) || 0, caixa_desde: desde }, 'Caixa inicial salvo'); onClose() }
  return (
    <Modal open onClose={onClose} title="Caixa Inicial"
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" disabled={!desde || isNaN(v)} onClick={save}>Salvar</Button></>}>
      <p className="text-xs text-slate-400 mb-3">Quanto tinha em caixa no começo do dia escolhido. Daí para frente o app soma as entradas e tira as saídas e os lucros pagos.</p>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Valor (R$)"><MoneyInput autoFocus value={valor} onChange={setValor} /></Field>
        <Field label="A Partir de"><Input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className="[color-scheme:dark]" /></Field>
      </div>
    </Modal>
  )
}
