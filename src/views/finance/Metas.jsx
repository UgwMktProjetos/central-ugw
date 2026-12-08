// Metas do mês: faturamento, lucro, teto de custos, % guardada no caixa + metas livres
import { useEffect, useMemo, useState } from 'react'
import { Button, Card, Field, Input, SectionTitle } from '../../components/ui'
import { addMonths, fmtMonth, monthTotals, n2, parseMoney, useFinance } from '../../lib/finance'
import { cx } from '../../lib/utils'
import { Bar, Loading, money, MoneyInput, moneyStr, MonthPicker, NoAccess, pct, PreviewBanner } from './common'

export default function Metas() {
  const { allowed, fin, mes, act } = useFinance()
  const meta = fin?.meses.find((m) => m.mes === mes)
  const t = useMemo(() => fin && monthTotals(fin, mes), [fin, mes])
  const [f, setF] = useState({})
  useEffect(() => {
    setF({ meta_faturamento: moneyStr(meta?.meta_faturamento), meta_lucro: moneyStr(meta?.meta_lucro), teto_custos: moneyStr(meta?.teto_custos), reserva_pct: meta?.reserva_pct != null ? String(meta.reserva_pct).replace('.', ',') : '' })
  }, [meta?.id, meta?.meta_faturamento, meta?.meta_lucro, meta?.teto_custos, meta?.reserva_pct, mes])
  const [novo, setNovo] = useState({ titulo: '', alvo: '' })

  if (!allowed) return <NoAccess />
  if (!fin) return <Loading />

  const num = (v) => { const x = parseMoney(v); return x > 0 ? n2(x) : null }
  const save = () => act.saveMonth({
    mes, meta_faturamento: num(f.meta_faturamento), meta_lucro: num(f.meta_lucro), teto_custos: num(f.teto_custos),
    reserva_pct: Math.min(100, Math.max(0, Number(String(f.reserva_pct ?? '').replace(',', '.')) || 0)),
  })
  const anterior = fin.meses.find((m) => m.mes === addMonths(mes, -1))
  const copiar = () => act.saveMonth({ mes, meta_faturamento: anterior.meta_faturamento, meta_lucro: anterior.meta_lucro, teto_custos: anterior.teto_custos, reserva_pct: anterior.reserva_pct }, 'Metas copiadas do mês anterior')
  const metas = fin.metas.filter((m) => m.mes === mes)
  const addMeta = async () => {
    if (!novo.titulo.trim()) return
    await act.add('fin_metas', [{ mes, titulo: novo.titulo.trim(), alvo: novo.alvo ? n2(parseMoney(novo.alvo)) || null : null, atual: novo.alvo ? 0 : null, concluida: false }], 'Meta criada')
    setNovo({ titulo: '', alvo: '' })
  }
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v?.target ? v.target.value : v }))

  const linhas = [
    ['Faturamento', t.entradas, meta?.meta_faturamento, false],
    ['Lucro', t.lucro, meta?.meta_lucro, false],
    ['Custos (teto)', t.saidas, meta?.teto_custos, true],
  ]

  return (
    <div className="space-y-4 max-w-4xl">
      <PreviewBanner />
      <MonthPicker />

      <Card className="p-4">
        <SectionTitle right={!meta && anterior && <Button size="sm" onClick={copiar}>Copiar de {fmtMonth(anterior.mes)}</Button>}>Metas de {fmtMonth(mes)}</SectionTitle>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Field label="Meta de Faturamento (R$)"><MoneyInput value={f.meta_faturamento ?? ''} onChange={set('meta_faturamento')} /></Field>
          <Field label="Meta de Lucro (R$)"><MoneyInput value={f.meta_lucro ?? ''} onChange={set('meta_lucro')} /></Field>
          <Field label="Teto de Custos (R$)"><MoneyInput value={f.teto_custos ?? ''} onChange={set('teto_custos')} /></Field>
          <Field label="% do Lucro que Fica no Caixa" hint="Guardado antes de dividir entre os sócios"><Input inputMode="decimal" placeholder="0" value={f.reserva_pct ?? ''} onChange={set('reserva_pct')} /></Field>
        </div>
        <div className="flex justify-end mt-3"><Button variant="primary" onClick={save}>Salvar Metas</Button></div>
      </Card>

      {meta && (
        <Card className="p-4 space-y-4">
          <SectionTitle>Como Está o Mês</SectionTitle>
          {linhas.filter(([, , m]) => m).map(([l, v, m, inv]) => (
            <div key={l}>
              <div className="flex justify-between text-sm mb-1"><span>{l}</span>
                <span className="tabular-nums"><b>{money(v)}</b> <span className="text-slate-500">de {money(m)}</span>
                  <span className={cx('ml-2 text-xs', (inv ? v <= m : v >= m) ? 'text-emerald-300' : inv ? 'text-red-300' : 'text-slate-400')}>{pct(v, m)}%</span></span></div>
              <Bar value={v} max={m} tone={inv ? 'bg-sky-500' : 'bg-emerald-500'} over={inv ? 'bg-red-500' : 'bg-emerald-500'} />
            </div>
          ))}
        </Card>
      )}

      <Card className="p-4">
        <SectionTitle>Outras Metas do Mês</SectionTitle>
        <div className="flex flex-wrap gap-2 mb-3">
          <Input className="flex-1 min-w-[220px]" placeholder="Ex.: Bater 100 vendas por dia" value={novo.titulo} onChange={(e) => setNovo((x) => ({ ...x, titulo: e.target.value }))} onKeyDown={(e) => e.key === 'Enter' && addMeta()} />
          <Input className="!w-32" inputMode="decimal" placeholder="Alvo (opcional)" value={novo.alvo} onChange={(e) => setNovo((x) => ({ ...x, alvo: e.target.value }))} onKeyDown={(e) => e.key === 'Enter' && addMeta()} />
          <Button variant="primary" disabled={!novo.titulo.trim()} onClick={addMeta}>+ Adicionar</Button>
        </div>
        {!metas.length ? <p className="text-sm text-slate-500">Nenhuma meta extra neste mês.</p> : (
          <ul className="divide-y divide-white/5">
            {metas.map((m) => <MetaRow key={m.id} m={m} />)}
          </ul>
        )}
      </Card>
    </div>
  )
}

function MetaRow({ m }) {
  const { act } = useFinance()
  const [atual, setAtual] = useState(m.atual != null ? String(m.atual).replace('.', ',') : '')
  useEffect(() => setAtual(m.atual != null ? String(m.atual).replace('.', ',') : ''), [m.atual])
  const saveAtual = () => { const v = n2(parseMoney(atual)) || 0; if (v !== Number(m.atual ?? 0)) act.update('fin_metas', m.id, { atual: v }, 'Progresso salvo') }
  return (
    <li className="py-2.5 flex flex-wrap items-center gap-2">
      <button onClick={() => act.update('fin_metas', m.id, { concluida: !m.concluida }, m.concluida ? 'Meta reaberta' : 'Meta concluída ✓')}
        className={cx('h-6 w-6 shrink-0 rounded-md grid place-items-center text-sm', m.concluida ? 'bg-emerald-500 text-black' : 'ring-1 ring-white/25 hover:bg-white/10')}>{m.concluida ? '✓' : ''}</button>
      <span className={cx('flex-1 min-w-[160px] text-sm', m.concluida && 'line-through text-slate-500')}>{m.titulo}</span>
      {m.alvo != null && (
        <span className="flex items-center gap-1.5 text-xs text-slate-400">
          <input className="w-20 rounded-lg bg-white/5 ring-1 ring-white/10 px-2 py-1 text-right tabular-nums text-slate-200" value={atual}
            onChange={(e) => setAtual(e.target.value)} onBlur={saveAtual} onKeyDown={(e) => e.key === 'Enter' && e.target.blur()} />
          / {Number(m.alvo).toLocaleString('pt-BR')} <span className="w-10 text-right">{pct(Number(m.atual ?? 0), Number(m.alvo))}%</span>
        </span>
      )}
      <button className="text-xs text-slate-500 hover:text-red-300 px-1" onClick={() => confirm('Excluir esta meta?') && act.remove('fin_metas', m.id, 'Meta excluída')}>Excluir</button>
    </li>
  )
}
