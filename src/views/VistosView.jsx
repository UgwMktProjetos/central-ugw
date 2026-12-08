// Aba "Vistos hoje": chips que alguém já viu hoje, com o responsável.
// Quem não é o responsável não mexe nesses chips no dia. No dia seguinte a lista começa vazia.
import { useMemo, useState } from 'react'
import { useFlows } from '../components/flows'
import { Button, Card, Empty, Input, Select, StatusPill } from '../components/ui'
import { celularLabel, baseStatus } from '../lib/constants'
import { useStore } from '../lib/store'
import { byChipNumber, digits, fmtPhone } from '../lib/utils'

const hora = (v) => new Date(v).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

export default function VistosView() {
  const { data, derived, actions, user } = useStore()
  const flows = useFlows()
  const [q, setQ] = useState('')
  const [quem, setQuem] = useState('')
  const all = derived.seen

  // agrupado por responsável (o meu grupo primeiro), cada grupo na ordem dos chips
  const groups = useMemo(() => {
    const dq = digits(q); const lq = q.toLowerCase()
    const list = all.filter((c) => (!quem || c.visto_por === quem) && (!q || (dq && digits(c.number).includes(dq)) || (c.nickname ?? '').toLowerCase().includes(lq)))
    const by = {}
    for (const c of list) (by[c.visto_por ?? ''] ??= []).push(c)
    return Object.entries(by)
      .sort(([a], [b]) => (a === user.id ? -1 : b === user.id ? 1 : derived.memberName(a).localeCompare(derived.memberName(b))))
      .map(([k, items]) => [k, items.sort(byChipNumber)])
  }, [all, q, quem, user.id, derived])

  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-500">Alguém já viu hoje. Se não é seu, <b className="text-pink-200">não mexa nele hoje</b>.</p>
      <div className="flex flex-wrap gap-2">
        <Input placeholder="🔎 Buscar número ou chip…" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-md flex-1 min-w-[200px]" />
        <Select className="!w-auto min-w-[200px]" value={quem} onChange={(e) => setQuem(e.target.value)}
          options={[{ value: '', label: 'Todos os Responsáveis' }, ...data.members.map((m) => ({ value: m.user_id, label: m.name }))]} />
      </div>

      {!groups.length && <Empty>{all.length ? 'Nenhum chip com esses filtros.' : 'Nenhum chip foi marcado como visto hoje.'}</Empty>}

      {groups.map(([who, items]) => (
        <section key={who} className="space-y-2">
          <div className="flex items-baseline gap-2">
            <h3 className="text-sm font-semibold">👁 {who ? derived.memberName(who) : 'Sem responsável'}{who === user.id && <span className="text-slate-500 font-normal"> (você)</span>}</h3>
            <span className="text-xs text-slate-500">{items.length} chip(s)</span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {items.map((c) => (
              <Card key={c.id} className="p-3 ring-1 ring-pink-500/20">
                <button className="text-left w-full min-w-0" onClick={() => flows.openDetail(c)}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm truncate">{c.nickname || 'Sem nome'}</span>
                    <StatusPill status={baseStatus(c)} />
                  </div>
                  <div className="text-xs text-slate-400 font-mono mt-0.5">{fmtPhone(c.number)}</div>
                  <div className="text-xs text-slate-400 mt-1">
                    visto às <b className="text-slate-200">{hora(c.visto_em)}</b>{c.celular && <> · 📱 {celularLabel(c.celular)}</>}
                  </div>
                </button>
                <div className="flex items-center gap-2 mt-2">
                  <Select className="!py-1 !min-h-0 text-xs flex-1" value={c.visto_por ?? ''} onChange={(e) => actions.updateChip(c.id, { visto_por: e.target.value || null }, 'Responsável do dia atualizado')}
                    options={[{ value: '', label: '— Sem Responsável —' }, ...data.members.map((m) => ({ value: m.user_id, label: m.name }))]} />
                  <Button size="sm" variant="ghost" onClick={() => actions.updateChip(c.id, { visto_em: null, visto_por: null }, 'Tirado de Vistos hoje')}>Desmarcar</Button>
                </div>
              </Card>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
