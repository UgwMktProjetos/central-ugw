// Contingência → Descansando: todo chip que está descansando agora e há quanto tempo.
// Descanso = WhatsApp em pé sem conexão nenhuma (Desconectado / Reserva / Estoque fora do ChipFlow)
// ou na Leona esperando o "Usar" (aba Descanso da Leona). Restrição, Em Análise, ChipFlow e Leona em uso não contam.
// O tempo conta desde que o chip parou de estar conectado/em uso (somando os trechos seguidos de descanso).
import { useMemo, useState } from 'react'
import { useNow } from '../components/ChipTimer'
import { useFlows } from '../components/flows'
import { Badge, Card, Empty, Input } from '../components/ui'
import { celularLabel, inDescanso, STATUS } from '../lib/constants'
import { useStore } from '../lib/store'
import { emDescanso, faixaDescanso, fmtMin } from '../lib/testes'
import { cx, digits, fmtDateTime, fmtPhone } from '../lib/utils'

const FAIXAS = ['Menos de 1h', '1h a 24h', '1 a 3 dias', '3 dias ou mais']
const TIPOS = { fora: { label: 'Sem conexão nenhuma', tone: 'slate' }, leona: { label: 'Na Leona esperando o "Usar"', tone: 'violet' } }

export function descansandoAgora(chips, events) {
  const porChip = new Map()
  for (const e of events) if (e.chip_id && e.to_status) (porChip.get(e.chip_id) ?? porChip.set(e.chip_id, []).get(e.chip_id)).push(e)
  const out = []
  for (const c of chips) {
    const leona = inDescanso(c)
    const fora = !leona && emDescanso(c.status, c.platform)
    if (!leona && !fora) continue
    // mesma regra do banco: a situação de cada trecho vem do "de onde saiu" do evento seguinte
    const evs = (porChip.get(c.id) ?? []).sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
    let desde = null, inicio = null
    for (let i = 0; i < evs.length; i++) {
      const descansando = i === 0 || emDescanso(evs[i - 1].from_status, evs[i - 1].platform)
      if (!descansando) break
      desde = evs[i].created_at; inicio = evs[i]
    }
    desde ??= leona ? c.descanso_desde : c.status_changed_at
    if (!desde) continue
    const saiuDe = inicio?.type === 'created' ? null
      : inicio?.from_status === 'estoque' && inicio?.platform === 'Chip Flow' ? 'ChipFlow'
      : ['ativo', 'leona_descanso'].includes(inicio?.from_status) ? 'Leona' : null
    out.push({ chip: c, tipo: leona ? 'leona' : 'fora', desde, saiuDe, desdeCadastro: inicio?.type === 'created' })
  }
  return out
}

export default function DescansandoView() {
  const { data } = useStore()
  const flows = useFlows()
  const now = useNow()
  const [q, setQ] = useState('')
  const [tipo, setTipo] = useState('')
  const [faixa, setFaixa] = useState('')

  const todos = useMemo(() => descansandoAgora(data.chips, data.events)
    .map((x) => ({ ...x, min: Math.max(0, Math.floor((now - new Date(x.desde).getTime()) / 60_000)) }))
    .map((x) => ({ ...x, faixa: faixaDescanso(x.min) })), [data.chips, data.events, now])
  const lista = useMemo(() => {
    const dq = digits(q), lq = q.toLowerCase()
    return todos.filter((x) => (!tipo || x.tipo === tipo) && (!faixa || x.faixa === faixa)
      && (!q || (dq && digits(x.chip.number).includes(dq)) || (x.chip.nickname ?? '').toLowerCase().includes(lq)))
      .sort((a, b) => b.min - a.min)
  }, [todos, q, tipo, faixa])

  const filtro = (ativo, onClick, label, n) => (
    <button onClick={onClick} className={cx('rounded-lg px-2.5 py-1.5 text-xs ring-1', ativo ? 'bg-white text-black ring-white' : 'ring-white/10 text-slate-400 hover:bg-white/5')}>
      {label} <span className="opacity-60">{n}</span>
    </button>
  )

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-400">
        Chips com o WhatsApp em pé que não estão conectados em lugar nenhum, ou que estão na Leona esperando o "Usar".
        Restrição, análise, ChipFlow e Leona em uso não contam como descanso.
      </p>
      <div className="grid gap-2 grid-cols-2 sm:grid-cols-4">
        <Card className="p-3"><div className="text-xs text-slate-400">Descansando</div><div className="text-xl font-bold tabular-nums text-indigo-300">{todos.length}</div></Card>
        <Card className="p-3"><div className="text-xs text-slate-400">Sem conexão nenhuma</div><div className="text-xl font-bold tabular-nums">{todos.filter((x) => x.tipo === 'fora').length}</div></Card>
        <Card className="p-3"><div className="text-xs text-slate-400">Na Leona esperando</div><div className="text-xl font-bold tabular-nums">{todos.filter((x) => x.tipo === 'leona').length}</div></Card>
        <Card className="p-3"><div className="text-xs text-slate-400">1 dia ou mais</div><div className="text-xl font-bold tabular-nums text-emerald-300">{todos.filter((x) => x.min >= 1440).length}</div></Card>
      </div>

      <div className="flex flex-wrap gap-2 items-center">
        <Input placeholder="🔎 Buscar número ou chip…" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs flex-1 min-w-[200px]" />
        <div className="flex flex-wrap gap-1.5">
          {filtro(!tipo, () => setTipo(''), 'Todos', todos.length)}
          {Object.entries(TIPOS).map(([k, v]) => filtro(tipo === k, () => setTipo(tipo === k ? '' : k), v.label, todos.filter((x) => x.tipo === k).length))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {FAIXAS.map((f) => filtro(faixa === f, () => setFaixa(faixa === f ? '' : f), f, todos.filter((x) => x.faixa === f).length))}
        </div>
      </div>

      {!lista.length && <Empty>{todos.length ? 'Nenhum chip com esse filtro.' : 'Nenhum chip descansando agora.'}</Empty>}
      <div className="space-y-1.5">
        {lista.map((x) => (
          <button key={x.chip.id} onClick={() => flows.openDetail(x.chip)}
            className="w-full text-left rounded-xl bg-white/[.03] hover:bg-white/[.06] ring-1 ring-white/10 px-3 py-2 text-sm flex flex-wrap items-center gap-x-3 gap-y-1">
            <b className="min-w-[120px]">{x.chip.nickname || fmtPhone(x.chip.number)}</b>
            <span className={cx('tabular-nums font-semibold min-w-[90px]', x.min >= 1440 ? 'text-emerald-300' : x.min >= 60 ? 'text-amber-200' : 'text-red-300')}>{fmtMin(x.min)}</span>
            <Badge tone={TIPOS[x.tipo].tone}>{x.tipo === 'leona' ? 'Leona · esperando "Usar"' : STATUS[x.chip.status]?.label ?? x.chip.status}</Badge>
            <span className="text-[11px] text-slate-500">
              {x.desdeCadastro ? `pelo menos desde ${fmtDateTime(x.desde)} (cadastro na Central)` : `desde ${fmtDateTime(x.desde)}`}{x.saiuDe && ` · saiu da ${x.saiuDe}`}{x.chip.celular && ` · ${celularLabel(x.chip.celular)}`}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}
