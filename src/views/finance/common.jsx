// Peças compartilhadas da área Financeira
import { useMemo, useState } from 'react'
import { Button, Card, Field, Input, Modal, Select } from '../../components/ui'
import { fmtMonth, monthOf, monthTotals, n2, parseMoney, thisMonth, useFinance } from '../../lib/finance'
import { cx, fmtMoney } from '../../lib/utils'

export const money = (v) => fmtMoney(v)
export const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : null)
export const fmtDia = (iso) => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(2, 4) : '—'

const MES_CURTO = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']

/** Abas dos meses: uma aba por mês, agrupadas por ano. Cada mês guarda o seu faturamento, metas e distribuição. */
export function MonthPicker({ className }) {
  const { mes, setMes, fin } = useFinance()
  const ano = Number(mes.slice(0, 4))
  const hoje = thisMonth()
  // meses que já têm algo salvo (lançamento, meta ou pagamento de lucro)
  const comDados = useMemo(() => {
    const set = new Set()
    if (!fin) return set
    fin.lancamentos.forEach((l) => set.add(monthOf(l.data)))
    fin.meses.forEach((m) => set.add(m.mes))
    fin.metas.forEach((m) => set.add(m.mes))
    fin.distribuicoes.forEach((d) => set.add(d.mes))
    return set
  }, [fin])
  const lucroDo = (m) => (fin && comDados.has(m) ? monthTotals(fin, m).lucro : null)
  const go = (y, i) => setMes(`${y}-${String(i + 1).padStart(2, '0')}-01`)
  return (
    <div className={cx('rounded-xl bg-white/[.03] ring-1 ring-white/10 p-1.5', className)}>
      <div className="flex items-center gap-1 mb-1.5 px-1">
        <button className="h-7 w-7 rounded-lg hover:bg-white/10 text-slate-300" onClick={() => go(ano - 1, Number(mes.slice(5, 7)) - 1)} aria-label="Ano anterior">‹</button>
        <span className="text-sm font-semibold tabular-nums">{ano}</span>
        <button className="h-7 w-7 rounded-lg hover:bg-white/10 text-slate-300" onClick={() => go(ano + 1, Number(mes.slice(5, 7)) - 1)} aria-label="Próximo ano">›</button>
        <span className="flex-1 text-right text-xs text-slate-400 truncate">{fmtMonth(mes)}</span>
        {mes !== hoje && <button className="px-2 h-7 rounded-lg hover:bg-white/10 text-xs text-slate-400" onClick={() => setMes(hoje)}>Mês Atual</button>}
      </div>
      <div className="grid grid-cols-6 sm:grid-cols-12 gap-1">
        {MES_CURTO.map((nome, i) => {
          const m = `${ano}-${String(i + 1).padStart(2, '0')}-01`
          const on = m === mes
          const lucro = lucroDo(m)
          return (
            <button key={m} onClick={() => go(ano, i)} title={fmtMonth(m) + (lucro != null ? ' · lucro ' + money(lucro) : '')}
              className={cx('relative rounded-lg py-1.5 text-center transition',
                on ? 'bg-white text-black' : 'hover:bg-white/10',
                !on && (m > hoje ? 'text-slate-600' : 'text-slate-300'))}>
              <div className={cx('text-xs', on || m === hoje ? 'font-bold' : 'font-medium')}>{nome}</div>
              <div className={cx('text-[9px] tabular-nums leading-tight h-3', on ? 'text-black/60' : lucro == null ? '' : lucro >= 0 ? 'text-emerald-400' : 'text-red-400')}>
                {lucro == null ? '' : compacto(lucro)}
              </div>
              {m === hoje && !on && <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-sky-400" />}
            </button>
          )
        })}
      </div>
    </div>
  )
}
const compacto = (v) => {
  const a = Math.abs(v), s = v < 0 ? '−' : ''
  return a >= 1e6 ? s + (a / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + 'M' : a >= 1e3 ? s + Math.round(a / 1e3) + 'k' : s + Math.round(a)
}

/** aviso da prévia (tabelas ainda não criadas no banco) */
export function PreviewBanner() {
  const { local, act, fin } = useFinance()
  if (!local) return null
  const empty = fin && !fin.lancamentos.length
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-yellow-200">
      <span className="rounded-md bg-yellow-400/10 ring-1 ring-yellow-400/30 px-2 py-1">Prévia do financeiro: fica só neste computador.</span>
      {empty
        ? <Button size="sm" variant="warn" onClick={act.fillExample}>Preencher com Exemplo</Button>
        : <button className="text-slate-400 hover:text-white" onClick={() => confirm('Apagar todos os dados da prévia neste computador?') && act.clearAll()}>↺ Zerar prévia</button>}
    </div>
  )
}

export function Bar({ value, max, tone = 'bg-emerald-500', over = 'bg-red-500' }) {
  const p = max > 0 ? Math.min(100, (value / max) * 100) : 0
  return (
    <div className="h-2 rounded-full bg-white/10 overflow-hidden">
      <div className={cx('h-full rounded-full transition-all', value > max && max > 0 ? over : tone)} style={{ width: `${p}%` }} />
    </div>
  )
}

/** bloco de número grande com meta opcional */
export function Kpi({ label, value, meta, metaLabel = 'Meta', invert, hint, tone = 'text-white', bar = 'bg-emerald-500', onClick }) {
  const p = meta ? pct(value, meta) : null
  const good = p == null ? null : invert ? value <= meta : value >= meta
  return (
    <Card className={cx('p-4 flex flex-col gap-2', onClick && 'cursor-pointer hover:bg-white/[.05]')} onClick={onClick}>
      <div className="text-xs text-slate-400">{label}</div>
      <div className={cx('text-2xl font-bold tabular-nums tracking-tight', tone)}>{money(value)}</div>
      {meta ? (
        <>
          <Bar value={value} max={meta} tone={invert ? 'bg-sky-500' : bar} over={invert ? 'bg-red-500' : bar} />
          <div className="flex justify-between text-[11px] text-slate-400 tabular-nums">
            <span>{metaLabel}: {money(meta)}</span>
            <span className={good ? 'text-emerald-300' : invert ? 'text-red-300' : 'text-slate-300'}>{p < 0 ? '—' : p + '%'}</span>
          </div>
        </>
      ) : hint ? <div className="text-[11px] text-slate-500">{hint}</div> : null}
    </Card>
  )
}

export function MoneyInput({ value, onChange, ...p }) {
  return <Input inputMode="decimal" placeholder="0,00" value={value} onChange={(e) => onChange(e.target.value)} {...p} />
}
export const moneyStr = (v) => (v == null || v === '' ? '' : n2(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))

/** criar / editar uma entrada ou saída */
export function LancamentoModal({ open, onClose, initial }) {
  const { fin, act, mes } = useFinance()
  const today = new Date().toLocaleDateString('en-CA')
  const [f, setF] = useState(() => ({
    tipo: initial?.tipo ?? 'entrada',
    data: initial?.data ?? (today.slice(0, 7) + '-01' === mes ? today : mes),
    categoria: initial?.categoria ?? '',
    descricao: initial?.descricao ?? '',
    valor: initial?.valor != null ? moneyStr(initial.valor) : '',
  }))
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v?.target ? v.target.value : v }))
  const cats = f.tipo === 'entrada' ? fin.config.cat_entrada : fin.config.cat_saida
  const valor = parseMoney(f.valor)
  const ok = valor > 0 && f.data
  const save = async () => {
    const row = { tipo: f.tipo, data: f.data, categoria: f.categoria || cats[0] || '', descricao: f.descricao.trim(), valor: n2(valor) }
    if (initial?.id) await act.update('fin_lancamentos', initial.id, row, 'Lançamento atualizado')
    else await act.add('fin_lancamentos', [row], f.tipo === 'entrada' ? 'Entrada lançada' : 'Saída lançada')
    onClose()
  }
  return (
    <Modal open={open} onClose={onClose} title={initial?.id ? 'Editar Lançamento' : 'Novo Lançamento'}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" disabled={!ok} onClick={save}>Salvar</Button></>}>
      <div className="grid grid-cols-2 gap-2 mb-3">
        {[['entrada', '↑ Entrada', 'bg-emerald-600 text-white'], ['saida', '↓ Saída', 'bg-red-600 text-white']].map(([k, l, on]) => (
          <button key={k} onClick={() => setF((x) => ({ ...x, tipo: k, categoria: '' }))}
            className={cx('rounded-xl py-2.5 text-sm font-semibold ring-1 ring-white/10', f.tipo === k ? on : 'bg-white/5 text-slate-400')}>{l}</button>
        ))}
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Valor (R$)"><MoneyInput autoFocus value={f.valor} onChange={set('valor')} onKeyDown={(e) => e.key === 'Enter' && ok && save()} /></Field>
        <Field label="Data"><Input type="date" value={f.data} onChange={set('data')} className="[color-scheme:dark]" /></Field>
        <Field label="Categoria"><Select value={f.categoria || cats[0]} onChange={set('categoria')} options={cats.includes(f.categoria) || !f.categoria ? cats : [f.categoria, ...cats]} /></Field>
        <Field label="Descrição"><Input value={f.descricao} onChange={set('descricao')} placeholder={f.tipo === 'entrada' ? 'Ex.: vendas do dia' : 'Ex.: Meta Ads'} /></Field>
      </div>
    </Modal>
  )
}

/** gráfico de barras simples: um valor por dia do mês */
export function DailyBars({ days, color = '#10b981', label = 'Faturamento' }) {
  const [hover, setHover] = useState(null)
  const max = Math.max(1, ...days.map((d) => d.v))
  const W = 100 / days.length
  return (
    <div className="relative">
      <div className="h-36 flex items-end gap-[2px]" onMouseLeave={() => setHover(null)}>
        {days.map((d, i) => (
          <div key={d.dia} className="h-full flex-1 flex items-end cursor-default" onMouseEnter={() => setHover(i)} onClick={() => setHover(i)}>
            <div className="w-full rounded-t-[4px] transition-opacity" style={{ height: `${Math.max(d.v ? 2 : 0, (d.v / max) * 100)}%`, background: color, opacity: hover == null || hover === i ? 1 : 0.45 }} />
          </div>
        ))}
      </div>
      <div className="flex justify-between text-[10px] text-slate-500 mt-1 tabular-nums">
        <span>1</span><span>{Math.ceil(days.length / 2)}</span><span>{days.length}</span>
      </div>
      {hover != null && (
        <div className="absolute -top-2 pointer-events-none rounded-lg bg-[#1f1f1f] ring-1 ring-white/15 px-2 py-1 text-xs shadow-xl whitespace-nowrap"
          style={{ left: `clamp(0px, calc(${(hover + 0.5) * W}% - 60px), calc(100% - 130px))` }}>
          <div className="text-slate-400">Dia {days[hover].dia}</div>
          <div className="font-semibold tabular-nums">{label}: {money(days[hover].v)}</div>
        </div>
      )}
    </div>
  )
}

export function NoAccess() {
  return <Card className="p-6 text-center text-sm text-slate-400">🔒 Você não tem acesso ao Financeiro. Peça ao dono para liberar em Ajustes.</Card>
}
export function Loading() { return <div className="text-sm text-slate-500 py-10 text-center">Carregando…</div> }
