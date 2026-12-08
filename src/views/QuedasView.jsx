// Quedas do Leona: guarda todo aviso de chip que caiu na Leona (eventos "disconnected" da plataforma Leona),
// com quanto tempo ficou fora (até o próximo "reconnected" / "activated" do mesmo chip).
import { useMemo, useState } from 'react'
import { useFlows } from '../components/flows'
import { Card, Input } from '../components/ui'
import { OPERATIONS, sourceOf } from '../lib/constants'
import { useStore } from '../lib/store'
import { cx, DAY, digits, fmtPhone } from '../lib/utils'

const PERIODOS = [['7', '7 dias'], ['30', '30 dias'], ['tudo', 'Tudo']]
const VOLTOU = new Set(['reconnected', 'activated', 'approved'])
const hora = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
const diaLabel = (iso) => {
  const d = new Date(iso); const hoje = new Date(); const ontem = new Date(Date.now() - DAY)
  if (d.toDateString() === hoje.toDateString()) return 'Hoje'
  if (d.toDateString() === ontem.toDateString()) return 'Ontem'
  const s = d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' })
  return s.charAt(0).toUpperCase() + s.slice(1)
}
const duracao = (ms) => {
  const min = Math.round(ms / 60000)
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60), m = min % 60
  return h < 48 ? `${h}h${m ? ` ${String(m).padStart(2, '0')}min` : ''}` : `${Math.round(h / 24)} dias`
}

export default function QuedasView() {
  const { data } = useStore()
  const flows = useFlows()
  const [periodo, setPeriodo] = useState('7')
  const [op, setOp] = useState('')
  const [q, setQ] = useState('')
  const chipDe = useMemo(() => Object.fromEntries(data.chips.map((c) => [c.id, c])), [data.chips])

  const quedas = useMemo(() => {
    // eventos do mais antigo para o mais novo, para achar quando cada chip voltou
    const ev = [...data.events].sort((a, b) => a.created_at.localeCompare(b.created_at))
    const out = []
    ev.forEach((e, i) => {
      if (e.type !== 'disconnected' || (e.platform && e.platform !== 'Leona')) return
      const volta = ev.slice(i + 1).find((x) => x.chip_id === e.chip_id && (VOLTOU.has(x.type) || x.type === 'disconnected'))
      const voltou = volta && volta.type !== 'disconnected' ? volta : null
      out.push({ e, chip: chipDe[e.chip_id], voltou, fora: (voltou ? new Date(voltou.created_at) : new Date()) - new Date(e.created_at) })
    })
    return out.reverse()
  }, [data.events, chipDe])

  const desde = periodo === 'tudo' ? 0 : Date.now() - Number(periodo) * DAY
  const dq = digits(q), lq = q.trim().toLowerCase()
  const lista = quedas.filter(({ e, chip }) => new Date(e.created_at).getTime() >= desde &&
    (!op || sourceOf(chip ?? {}) === op) &&
    (!lq || (dq && digits(e.number).includes(dq)) || (chip?.nickname ?? '').toLowerCase().includes(lq)))

  const hoje = quedas.filter(({ e }) => new Date(e.created_at).toDateString() === new Date().toDateString()).length
  const voltaram = lista.filter((x) => x.voltou)
  const media = voltaram.length ? voltaram.reduce((s, x) => s + x.fora, 0) / voltaram.length : null
  const foraAgora = lista.filter((x) => !x.voltou).length
  const ranking = Object.values(lista.reduce((acc, x) => { const k = x.e.chip_id; (acc[k] ??= { chip: x.chip, n: 0, number: x.e.number }).n++; return acc }, {}))
    .filter((r) => r.n > 1).sort((a, b) => b.n - a.n).slice(0, 6)

  const porDia = []
  for (const x of lista) {
    const k = new Date(x.e.created_at).toDateString()
    const g = porDia.at(-1)
    if (g?.k === k) g.itens.push(x); else porDia.push({ k, label: diaLabel(x.e.created_at), itens: [x] })
  }

  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-500">Todo aviso de chip que caiu na Leona fica guardado aqui, com quanto tempo ficou fora.</p>
      <div className="grid gap-2 grid-cols-2 lg:grid-cols-4">
        <Card className="p-3"><div className="text-xs text-slate-400">Quedas Hoje</div><div className={cx('text-xl font-bold tabular-nums', hoje ? 'text-red-300' : 'text-slate-500')}>{hoje}</div></Card>
        <Card className="p-3"><div className="text-xs text-slate-400">No Período</div><div className="text-xl font-bold tabular-nums">{lista.length}</div></Card>
        <Card className="p-3"><div className="text-xs text-slate-400">Ainda Fora</div><div className={cx('text-xl font-bold tabular-nums', foraAgora ? 'text-red-300' : 'text-slate-500')}>{foraAgora}</div></Card>
        <Card className="p-3"><div className="text-xs text-slate-400">Tempo Médio Fora</div><div className="text-xl font-bold tabular-nums">{media == null ? '—' : duracao(media)}</div></Card>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-xl bg-white/5 ring-1 ring-white/10 p-0.5 text-sm">
          {PERIODOS.map(([k, l]) => <button key={k} onClick={() => setPeriodo(k)} className={cx('rounded-lg px-3 py-1.5', periodo === k ? 'bg-white text-black font-semibold' : 'text-slate-400 hover:text-white')}>{l}</button>)}
        </div>
        <div className="flex rounded-xl bg-white/5 ring-1 ring-white/10 p-0.5 text-sm">
          {[['', 'Todas'], ...OPERATIONS.map((o) => [o.label, o.label.replace('Operação ', '')])].map(([k, l]) => (
            <button key={k} onClick={() => setOp(k)} className={cx('rounded-lg px-3 py-1.5', op === k ? 'bg-white text-black font-semibold' : 'text-slate-400 hover:text-white')}>{l}</button>
          ))}
        </div>
        <div className="w-full sm:w-56 sm:ml-auto"><Input placeholder="🔎 Chip ou número…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>

      {ranking.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-500">Caem mais:</span>
          {ranking.map((r) => (
            <button key={r.number} onClick={() => r.chip && flows.openDetail(r.chip)} className="rounded-full bg-red-500/10 ring-1 ring-red-500/30 px-2 py-0.5 text-red-200 hover:bg-red-500/20">
              {r.chip?.nickname || fmtPhone(r.number)} · {r.n}×
            </button>
          ))}
        </div>
      )}

      {!porDia.length ? <Card className="p-8 text-center text-sm text-slate-500">Nenhuma queda no período. ✓</Card> : porDia.map((g) => (
        <section key={g.k}>
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">{g.label} · {g.itens.length} {g.itens.length === 1 ? 'queda' : 'quedas'}</div>
          <Card className="divide-y divide-white/5">
            {g.itens.map(({ e, chip, voltou, fora }) => (
              <button key={e.id} onClick={() => chip && flows.openDetail(chip)} className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-white/5">
                <span className="tabular-nums text-sm text-slate-400 w-12 shrink-0">{hora(e.created_at)}</span>
                <span className={cx('h-2.5 w-2.5 rounded-full shrink-0', voltou ? 'bg-purple-500' : 'bg-red-500')} />
                <span className="min-w-0 flex-1">
                  <span className="font-semibold">{chip?.nickname || 'Chip'}</span>
                  <span className="block text-xs text-slate-500 truncate">{fmtPhone(e.number)}{chip && sourceOf(chip) ? ` · ${sourceOf(chip)}` : ''}</span>
                </span>
                <span className={cx('text-xs text-right shrink-0', voltou ? 'text-slate-400' : 'text-red-300 font-semibold')}>
                  {voltou ? <>Voltou às {hora(voltou.created_at)}<span className="block text-slate-500">ficou {duracao(fora)} fora</span></> : <>Ainda fora<span className="block font-normal text-red-300/70">há {duracao(fora)}</span></>}
                </span>
              </button>
            ))}
          </Card>
        </section>
      ))}
    </div>
  )
}
