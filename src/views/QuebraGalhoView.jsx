// Aba "Quebra Galho": chips aquecendo no Chip Flow entre 5 e 7 dias, separados pela conta.
// Continuam aparecendo também em Aquecimento; quando ficam prontos (Chip Forte) saem daqui.
import { useMemo, useState } from 'react'
import { useFlows } from '../components/flows'
import { Card, Empty, Input, Select } from '../components/ui'
import { celularLabel, CHIPFLOW_ACCOUNTS, chipflowLabel, QUEBRA_MAX, QUEBRA_MIN, STAGE, warmDays } from '../lib/constants'
import { useStore } from '../lib/store'
import { EmailDoChip } from '../lib/emails'
import { byChipNumber, digits, fmtPhone } from '../lib/utils'
import { useWarmOrder, WARM_ORDERS, warmSorter } from '../lib/warmOrder'

const OTHER = '__sem_conta'

export default function QuebraGalhoView() {
  const { derived } = useStore()
  const flows = useFlows()
  const [q, setQ] = useState('')
  const [order, changeOrder] = useWarmOrder('quebra_galho')
  const all = derived.quebra

  const groups = useMemo(() => {
    const dq = digits(q); const lq = q.toLowerCase()
    const list = all.filter((c) => !q || (dq && digits(c.number).includes(dq)) || (c.nickname ?? '').toLowerCase().includes(lq))
    const by = {}
    for (const c of list) (by[CHIPFLOW_ACCOUNTS.includes(c.chipflow_account) ? c.chipflow_account : OTHER] ??= []).push(c)
    const sorter = warmSorter(order)
    return [...CHIPFLOW_ACCOUNTS, OTHER].filter((k) => by[k]).map((k) => [k, by[k].sort(sorter)])
  }, [all, q, order])

  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-500">Chips com <b className="text-slate-300">{QUEBRA_MIN} a {QUEBRA_MAX} dias</b> aquecendo no Chip Flow: já quebram um galho.</p>
      <div className="flex flex-wrap gap-2">
        <Input placeholder="🔎 Buscar número ou chip…" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-md flex-1 min-w-[200px]" />
        <div className="w-full sm:w-64"><Select value={order} onChange={(e) => changeOrder(e.target.value)} options={WARM_ORDERS} /></div>
      </div>

      {!groups.length && <Empty>{all.length ? 'Nenhum chip com essa busca.' : `Nenhum chip entre ${QUEBRA_MIN} e ${QUEBRA_MAX} dias de aquecimento agora.`}</Empty>}

      {groups.map(([acc, items]) => (
        <section key={acc} className="space-y-2">
          <div className="flex items-baseline gap-2">
            <h3 className="text-sm font-semibold">{acc === OTHER ? 'Chip Flow — conta não identificada' : chipflowLabel(acc).replace('Chip Flow ', 'Chip Flow — ')}</h3>
            <span className="text-xs text-slate-500">{items.length}</span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6">
            {items.map((c) => (
              <Card key={c.id} className="p-3">
                <button className="text-left w-full min-w-0" onClick={() => flows.openDetail(c)}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm truncate">{c.nickname || 'Sem nome'}</span>
                    <span className="text-[11px] text-teal-300 shrink-0">🔧 {warmDays(c) != null ? `${warmDays(c)} dia(s) aquecendo` : (STAGE[c.stage] ?? 'Aquecendo')}</span>
                  </div>
                  <div className="text-xs text-slate-400 font-mono">{fmtPhone(c.number)}{c.celular && <span className="font-sans text-slate-300"> · 📱 {celularLabel(c.celular)}</span>}</div>
                  <EmailDoChip chip={c} />
                </button>
              </Card>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
