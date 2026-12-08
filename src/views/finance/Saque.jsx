// Saque da XPAG: o que caiu na conta em R$ entra no caixa; a taxa (spread + saque) desconta do lucro.
// As taxas (spread + saque) = valor sacado em MX$ × cotação do mercado no dia − o que caiu na conta.
import { useEffect, useState } from 'react'
import { Button, Field, Input, Modal } from '../../components/ui'
import { CAT_SAQUE, fetchRates, n2, parseMoney, useFinance } from '../../lib/finance'
import { cx } from '../../lib/utils'
import { money, MoneyInput, moneyStr } from './common'

const cot4 = (v) => (v ? Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 4, maximumFractionDigits: 4 }) : '')

/** conta das taxas de um saque (MX$ sacado, cotação do mercado, R$ recebido) */
export function saqueCalc(mxn, cot, recebido) {
  const mercado = n2((Number(mxn) || 0) * (Number(cot) || 0))
  const taxas = n2(mercado - (Number(recebido) || 0))
  return { mercado, taxas, pct: mercado > 0 ? (taxas / mercado) * 100 : null }
}

export function SaqueModal({ initial, onClose }) {
  const { act, mes } = useFinance()
  const today = new Date().toLocaleDateString('en-CA')
  const [data, setData] = useState(initial?.data ?? (today.slice(0, 7) + '-01' === mes ? today : mes))
  const [mxn, setMxn] = useState(initial?.orig_valor != null ? moneyStr(initial.orig_valor) : '')
  const [recebido, setRecebido] = useState(initial?.valor != null ? moneyStr(initial.valor) : '')
  const [cot, setCot] = useState(initial?.cotacao ? cot4(initial.cotacao) : '')
  const [buscando, setBuscando] = useState(false)
  const [erro, setErro] = useState('')

  // cotação do mercado no dia do saque (hoje = agora; dia passado = fechamento)
  useEffect(() => {
    if (initial?.cotacao && data === initial.data) return
    let vivo = true
    setBuscando(true); setErro('')
    fetchRates(data).then((r) => vivo && setCot(cot4(r.mxn))).catch((e) => vivo && setErro(e.message)).finally(() => vivo && setBuscando(false))
    return () => { vivo = false }
  }, [data]) // eslint-disable-line react-hooks/exhaustive-deps

  const vMxn = parseMoney(mxn), vRec = parseMoney(recebido), vCot = parseMoney(cot)
  const c = saqueCalc(vMxn, vCot, vRec)
  const ok = vRec > 0 && data

  const save = async () => {
    const temMxn = vMxn > 0
    const row = {
      tipo: 'entrada', data, categoria: CAT_SAQUE, valor: n2(vRec),
      orig_valor: temMxn ? n2(vMxn) : null, orig_moeda: temMxn ? 'MXN' : null, cotacao: temMxn && vCot > 0 ? vCot : null,
      descricao: temMxn && vCot > 0
        ? `Saque de MX$ ${moneyStr(vMxn)} · taxas ${money(c.taxas)} (${c.pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%)`
        : 'Saque XPAG',
    }
    if (initial?.id) await act.update('fin_lancamentos', initial.id, row, 'Saque atualizado')
    else await act.add('fin_lancamentos', [row], 'Saque lançado')
    onClose()
  }

  return (
    <Modal open onClose={onClose} title={initial?.id ? 'Editar Saque da XPAG' : 'Saque da XPAG'}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" disabled={!ok} onClick={save}>Salvar</Button></>}>
      <p className="text-xs text-slate-400 mb-3">O que caiu na conta entra no <b>caixa</b>. A taxa da XPAG (spread + saque), comparando com a cotação do mercado no dia, <b>desconta do lucro</b> do mês.</p>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Data do Saque"><Input type="date" value={data} onChange={(e) => setData(e.target.value)} className="[color-scheme:dark]" /></Field>
        <Field label="Valor Sacado (MX$)"><MoneyInput autoFocus value={mxn} onChange={setMxn} /></Field>
        <Field label="Caiu na Conta (R$)"><MoneyInput value={recebido} onChange={setRecebido} onKeyDown={(e) => e.key === 'Enter' && ok && save()} /></Field>
        <Field label={buscando ? 'Cotação do Mercado (buscando…)' : 'Cotação do Mercado (MX$ 1 = R$)'}>
          <Input inputMode="decimal" value={cot} onChange={(e) => setCot(e.target.value)} placeholder="0,0000" />
        </Field>
      </div>
      {erro && <p className="text-xs text-amber-300 mt-2">{erro} Digite a cotação à mão.</p>}
      {vMxn > 0 && vCot > 0 && vRec > 0 && (
        <div className="mt-4 rounded-xl bg-white/[.03] ring-1 ring-white/10 p-3 text-sm space-y-1 tabular-nums">
          <div className="flex justify-between"><span className="text-slate-400">MX$ {moneyStr(vMxn)} na cotação do mercado</span><span>{money(c.mercado)}</span></div>
          <div className="flex justify-between"><span className="text-slate-400">Caiu na conta</span><span className="text-emerald-300">{money(vRec)}</span></div>
          <div className="flex justify-between border-t border-white/10 pt-1 font-semibold">
            <span>Taxas da XPAG (spread + saque)</span>
            <span className={cx(c.taxas > 0 ? 'text-red-300' : 'text-slate-300')}>{money(c.taxas)} · {c.pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%</span>
          </div>
          <div className="text-[11px] text-slate-500">Cotação efetiva que você recebeu: MX$ 1 = R$ {cot4(vRec / vMxn)}</div>
        </div>
      )}
    </Modal>
  )
}
