// Faturamento diário: uma linha por dia do mês.
// Gasto com anúncios em US$ e vendas em MX$, cada um convertido para R$ com a cotação do momento, e o lucro do dia.
// Os totais entram sozinhos no faturamento, nos custos, no lucro e no caixa do mês.
// O gasto em US$ chega sozinho da Meta (função "meta-gasto", soma das Contas Dólar). Dia digitado à mão fica como está,
// com o valor da Meta ao lado para usar com um toque.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Card } from '../../components/ui'
import { dayCalc, daysInMonth, fetchRates, n2, parseMoney, useFinance } from '../../lib/finance'
import { gastoMetaPorDia } from '../../lib/roi'
import { useStore } from '../../lib/store'
import { cx } from '../../lib/utils'
import { Loading, money, MonthPicker, NoAccess, PreviewBanner } from './common'
import { SaquesResumo } from './Lancamentos'

const SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const num = (v, d = 2) => (v == null || v === '' || isNaN(v) ? '' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }))
const cot = (v) => (v == null || v === '' || isNaN(v) ? '' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 4, maximumFractionDigits: 4 }))
const usd = (v) => 'US$ ' + num(v || 0)
const mxn = (v) => 'MX$ ' + num(v || 0)
const toNum = (s) => { const v = parseMoney(s); return s === '' || isNaN(v) ? null : v }
/** ROI do dia/mês = faturamento ÷ gasto (em R$) */
const roiDe = (fat, gasto) => (gasto > 0 ? fat / gasto : null)
const fmtRoi = (r) => (r == null ? '—' : r.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + 'x')
const corRoi = (r) => (r == null ? 'text-slate-700' : r >= 1 ? 'text-emerald-300' : 'text-red-300')
const COLS = ['gasto_usd', 'cot_usd', 'fat_mxn', 'cot_mxn', 'fat_brl']

export default function Faturamento() {
  const { allowed, fin, mes, act } = useFinance()
  const { toast } = useStore()
  const [agora, setAgora] = useState(null) // cotação de agora
  const [buscando, setBuscando] = useState(false)

  const atualizar = useCallback(async () => {
    setBuscando(true)
    try { setAgora(await fetchRates()) } catch (e) { toast?.(e.message, 'err') } finally { setBuscando(false) }
  }, [toast])
  useEffect(() => { atualizar() }, [atualizar])

  // gasto da Meta por dia (null enquanto o SQL 48 não foi rodado)
  const [metaDia, setMetaDia] = useState(null)
  useEffect(() => {
    let vivo = true
    gastoMetaPorDia(mes, mes.slice(0, 8) + String(daysInMonth(mes)).padStart(2, '0')).then((m) => { if (vivo) setMetaDia(m) })
    return () => { vivo = false }
  }, [mes, fin?.dias])

  const hoje = new Date().toLocaleDateString('en-CA')
  const dias = useMemo(() => {
    if (!fin) return []
    const byDia = Object.fromEntries(fin.dias.map((d) => [d.dia, d]))
    return Array.from({ length: daysInMonth(mes) }, (_, i) => {
      const dia = mes.slice(0, 8) + String(i + 1).padStart(2, '0')
      return { dia, row: byDia[dia] ?? null }
    })
  }, [fin, mes])

  const tot = useMemo(() => dias.reduce((a, { row }) => {
    if (!row) return a
    const c = dayCalc(row)
    return { usd: a.usd + (Number(row.gasto_usd) || 0), mxn: a.mxn + (Number(row.fat_mxn) || 0), br: a.br + c.fatBr, gasto: a.gasto + c.gastoBrl, fat: a.fat + c.fatBrl, lucro: a.lucro + c.lucro, n: a.n + (c.gastoBrl || c.fatBrl ? 1 : 0) }
  }, { usd: 0, mxn: 0, br: 0, gasto: 0, fat: 0, lucro: 0, n: 0 }), [dias])

  if (!allowed) return <NoAccess />
  if (!fin) return <Loading />

  /** salva um dia; se tem valor e ainda não tem cotação, pega a cotação do momento (ou do fechamento daquele dia) */
  const salvar = async (dia, vals) => {
    const row = { dia, ...vals }
    const precisaUsd = row.gasto_usd != null && row.cot_usd == null
    const precisaMxn = row.fat_mxn != null && row.cot_mxn == null
    if (precisaUsd || precisaMxn) {
      try {
        const r = dia >= hoje && agora ? agora : await fetchRates(dia)
        if (precisaUsd) row.cot_usd = r.usd
        if (precisaMxn) row.cot_mxn = r.mxn
        row.cot_em = r.em
      } catch (e) { toast?.(e.message + ' Digite a cotação à mão.', 'err', 6000) }
    }
    await act.saveDay(row)
  }

  const roas = tot.gasto > 0 ? tot.fat / tot.gasto : null

  return (
    <div className="space-y-4">
      <PreviewBanner />
      <MonthPicker />

      <div className="grid gap-2 grid-cols-2 lg:grid-cols-4">
        <Card className="p-3"><div className="text-xs text-slate-400">Gasto em Anúncios</div>
          <div className="text-lg sm:text-xl font-bold tabular-nums text-red-300">{money(tot.gasto)}</div>
          <div className="text-[11px] text-slate-500 tabular-nums">{usd(tot.usd)}</div></Card>
        <Card className="p-3"><div className="text-xs text-slate-400">Faturamento Líquido (XPAG + Brasil)</div>
          <div className="text-lg sm:text-xl font-bold tabular-nums text-emerald-300">{money(tot.fat)}</div>
          <div className="text-[11px] text-slate-500 tabular-nums">{mxn(tot.mxn)}{tot.br ? ' · Brasil ' + money(tot.br) : ''}</div></Card>
        <Card className="p-3"><div className="text-xs text-slate-400">Lucro dos Anúncios</div>
          <div className={cx('text-lg sm:text-xl font-bold tabular-nums', tot.lucro < 0 ? 'text-red-300' : 'text-white')}>{money(tot.lucro)}</div>
          <div className="text-[11px] text-slate-500">{tot.n ? `${tot.n} dia(s) lançados · média ${money(tot.lucro / tot.n)}/dia` : 'Nenhum dia lançado'}</div></Card>
        <Card className="p-3"><div className="text-xs text-slate-400">ROI do Mês</div>
          <div className={cx('text-lg sm:text-xl font-bold tabular-nums', roas == null ? 'text-slate-500' : roas >= 1 ? 'text-emerald-300' : 'text-red-300')}>{roas == null ? '—' : roas.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + 'x'}</div>
          <div className="text-[11px] text-slate-500">Faturamento ÷ gasto, em R$</div></Card>
      </div>

      <SaquesResumo />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
        <span>Cotação agora:</span>
        <span className="tabular-nums">US$ 1 = <b className="text-slate-200">R$ {agora ? cot(agora.usd) : '…'}</b></span>
        <span className="tabular-nums">MX$ 1 = <b className="text-slate-200">R$ {agora ? cot(agora.mxn) : '…'}</b></span>
        <button className="rounded-lg px-2 py-1 ring-1 ring-white/10 hover:bg-white/10 disabled:opacity-50" disabled={buscando} onClick={atualizar}>{buscando ? 'Buscando…' : '↻ Atualizar'}</button>
      </div>

      <Card className="overflow-x-auto">
        <table className="w-full text-sm min-w-[1040px]">
          <thead className="text-[11px] text-slate-400 border-b border-white/10">
            <tr>
              <th className="sticky left-0 bg-[#080808] text-left font-medium px-3 py-2">Dia</th>
              <th className="text-right font-medium px-2 py-2">Gasto US$</th>
              <th className="text-right font-medium px-2 py-2">Cotação US$</th>
              <th className="text-right font-medium px-2 py-2 text-red-300/80">Gasto R$</th>
              <th className="text-right font-medium px-2 py-2 border-l border-white/10">Líquido XPAG MX$</th>
              <th className="text-right font-medium px-2 py-2">Cotação MX$</th>
              <th className="text-right font-medium px-2 py-2 border-l border-white/10">Líquido BRL R$</th>
              <th className="text-right font-medium px-2 py-2 text-emerald-300/80">Faturamento R$</th>
              <th className="text-right font-medium px-3 py-2 border-l border-white/10">Lucro do Dia</th>
              <th className="text-right font-medium px-3 py-2" title="Faturamento ÷ gasto">ROI</th>
            </tr>
          </thead>
          <tbody>
            {dias.map(({ dia, row }, i) => <DayRow key={dia} i={i} dia={dia} row={row} hoje={hoje} onSave={salvar} metaOk={!!metaDia} meta={metaDia?.[dia]} />)}
          </tbody>
          <tfoot>
            <tr className="border-t border-white/15 font-semibold tabular-nums">
              <td className="sticky left-0 bg-[#080808] px-3 py-2.5">Total</td>
              <td className="px-2 py-2.5 text-right">{usd(tot.usd)}</td>
              <td className="px-2 py-2.5 text-right text-xs text-slate-500 font-normal">{tot.usd ? 'média ' + cot(tot.gasto / tot.usd) : ''}</td>
              <td className="px-2 py-2.5 text-right text-red-300">{money(tot.gasto)}</td>
              <td className="px-2 py-2.5 text-right border-l border-white/10">{mxn(tot.mxn)}</td>
              <td className="px-2 py-2.5 text-right text-xs text-slate-500 font-normal">{tot.mxn ? 'média ' + cot((tot.fat - tot.br) / tot.mxn) : ''}</td>
              <td className="px-2 py-2.5 text-right border-l border-white/10">{money(tot.br)}</td>
              <td className="px-2 py-2.5 text-right text-emerald-300">{money(tot.fat)}</td>
              <td className={cx('px-3 py-2.5 text-right border-l border-white/10', tot.lucro < 0 ? 'text-red-300' : 'text-white')}>{money(tot.lucro)}</td>
              <td className={cx('px-3 py-2.5 text-right', corRoi(roiDe(tot.fat, tot.gasto)))}>{fmtRoi(roiDe(tot.fat, tot.gasto))}</td>
            </tr>
          </tfoot>
        </table>
      </Card>
      <p className="text-xs text-slate-500">
        O gasto em dólar chega sozinho da Meta a cada 30 minutos (soma das Contas Dólar; a etiqueta Meta mostra isso) e o dia fecha às 00h05. Se você digitar o gasto de um dia, vale o que você digitou, e o valor da Meta aparece embaixo para usar com um toque. Apagar o gasto devolve o dia para a Meta.
        Digite o líquido que entrou na XPAG em pesos e o líquido da operação do Brasil em reais (Líquido BRL). O Faturamento R$ do dia é a XPAG convertida mais o Brasil. A cotação é preenchida sozinha: no dia de hoje, com a cotação do momento; em dias passados, com a do fechamento daquele dia. Você pode mudar a cotação na mão.
        Enter pula para o dia seguinte. O líquido de cada dia é o faturamento do mês e o gasto de cada dia entra nos custos: lucro do mês = faturamento − tráfego − custos − taxas de saque. O saque em si só muda o caixa (é o dinheiro saindo da XPAG para a conta); a taxa que a XPAG cobra nele (spread + saque) desconta do lucro.
      </p>
    </div>
  )
}

function DayRow({ i, dia, row, hoje, onSave, metaOk, meta }) {
  const saved = useMemo(() => ({
    gasto_usd: num(row?.gasto_usd), cot_usd: cot(row?.cot_usd), fat_mxn: num(row?.fat_mxn), cot_mxn: cot(row?.cot_mxn), fat_brl: num(row?.fat_brl),
  }), [row])
  const [v, setV] = useState(saved)
  const [editing, setEditing] = useState(false)
  useEffect(() => { if (!editing) setV(saved) }, [saved, editing])

  const c = dayCalc(row)
  const wd = new Date(dia + 'T12:00:00').getDay()
  const futuro = dia > hoje
  const vazio = !row || (!c.gastoBrl && !c.fatBrl && row.gasto_usd == null && row.fat_mxn == null && row.fat_brl == null)

  const commit = async () => {
    setEditing(false)
    if (COLS.every((k) => v[k] === saved[k])) return
    const vals = Object.fromEntries(COLS.map((k) => [k, toNum(v[k])]))
    // se o valor foi apagado, a cotação daquele lado também sai
    if (vals.gasto_usd == null && v.cot_usd === saved.cot_usd) vals.cot_usd = null
    if (vals.fat_mxn == null && v.cot_mxn === saved.cot_mxn) vals.cot_mxn = null
    COLS.forEach((k) => { if (vals[k] != null) vals[k] = k.startsWith('cot') ? Math.round(vals[k] * 1e6) / 1e6 : n2(vals[k]) })
    // gasto digitado vale mais que o da Meta; gasto apagado volta a ser preenchido pela Meta
    if (metaOk && v.gasto_usd !== saved.gasto_usd) vals.gasto_fonte = vals.gasto_usd == null ? null : 'manual'
    await onSave(dia, vals)
  }
  const onKey = (e, k) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const next = document.querySelector(`[data-cell="${k}-${i + (e.key === 'ArrowUp' ? -1 : 1)}"]`)
      if (next) next.focus(); else e.target.blur()
    } else if (e.key === 'Escape') { setV(saved); setEditing(false); setTimeout(() => e.target.blur()) }
  }
  const inp = (k, ph) => (
    <input data-cell={`${k}-${i}`} inputMode="decimal" value={v[k]} placeholder={ph}
      onFocus={(e) => { setEditing(true); e.target.select() }} onBlur={commit} onKeyDown={(e) => onKey(e, k)}
      onChange={(e) => setV((x) => ({ ...x, [k]: e.target.value }))}
      className={cx('w-full min-w-[84px] bg-transparent text-right tabular-nums rounded-md px-2 py-1 outline-none ring-1 ring-transparent hover:ring-white/10 focus:ring-sky-500 focus:bg-white/5 placeholder:text-slate-700',
        k.startsWith('cot') ? 'text-xs text-slate-400' : 'text-slate-100')} />
  )

  return (
    <tr className={cx('border-b border-white/5', dia === hoje ? 'bg-sky-500/[.07]' : 'hover:bg-white/[.02]', futuro && vazio && 'opacity-50', (wd === 0 || wd === 6) && dia !== hoje && 'bg-white/[.015]')}>
      <td className={cx('sticky left-0 px-3 py-1 whitespace-nowrap tabular-nums', dia === hoje ? 'bg-[#0b1720]' : 'bg-[#080808]')}>
        <b className={dia === hoje ? 'text-sky-300' : ''}>{dia.slice(8)}</b>
        <span className="ml-1.5 text-[11px] text-slate-500">{SEMANA[wd]}</span>
        {dia === hoje && <span className="ml-1.5 text-[10px] text-sky-300">hoje</span>}
      </td>
      <td className="px-1 py-1">
        {inp('gasto_usd', '0,00')}
        {row?.gasto_fonte === 'meta'
          ? <div className="text-right text-[10px] text-sky-300/80 px-2 -mt-0.5" title={row.gasto_meta_em ? 'Lido da Meta ' + new Date(row.gasto_meta_em).toLocaleString('pt-BR') : 'Lido da Meta'}>Meta</div>
          : meta != null && Math.abs(meta - (Number(row?.gasto_usd) || 0)) >= 0.01 && (
            <button className="block ml-auto text-[10px] text-sky-300/80 hover:text-sky-200 px-2 -mt-0.5 whitespace-nowrap"
              onClick={() => onSave(dia, { gasto_usd: meta, gasto_fonte: 'meta', cot_usd: row?.cot_usd ?? null })}>Meta: {usd(meta)} · Usar</button>
          )}
      </td>
      <td className="px-1 py-1">{inp('cot_usd', '—')}</td>
      <td className="px-2 py-1 text-right tabular-nums text-red-300/90 whitespace-nowrap">{c.gastoBrl ? money(c.gastoBrl) : <span className="text-slate-700">—</span>}</td>
      <td className="px-1 py-1 border-l border-white/10">{inp('fat_mxn', '0,00')}</td>
      <td className="px-1 py-1">{inp('cot_mxn', '—')}</td>
      <td className="px-1 py-1 border-l border-white/10">{inp('fat_brl', '0,00')}</td>
      <td className="px-2 py-1 text-right tabular-nums text-emerald-300/90 whitespace-nowrap">{c.fatBrl ? money(c.fatBrl) : <span className="text-slate-700">—</span>}</td>
      <td className={cx('px-3 py-1 text-right tabular-nums font-semibold whitespace-nowrap border-l border-white/10', c.lucro < 0 ? 'text-red-300' : c.lucro > 0 ? 'text-white' : 'text-slate-700')}>
        {c.gastoBrl || c.fatBrl ? money(c.lucro) : '—'}
      </td>
      <td className={cx('px-3 py-1 text-right tabular-nums whitespace-nowrap', corRoi(roiDe(c.fatBrl, c.gastoBrl)))}>{fmtRoi(roiDe(c.fatBrl, c.gastoBrl))}</td>
    </tr>
  )
}
