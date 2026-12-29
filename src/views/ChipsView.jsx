import { useMemo, useState } from 'react'
import ChipCard from '../components/ChipCard'
import { Empty, Input, Select } from '../components/ui'
import { DISCARDED, missingInLeona, showsStrong, SOURCES, sourceOf, STATUS, STATUSES } from '../lib/constants'
import { useStore } from '../lib/store'
import { byChipNumber, cx, digits } from '../lib/utils'
import { tabSorter, TAB_ORDERS, useWarmOrder } from '../lib/warmOrder'
// abas com a opção de ordenar pelo tempo que o chip está nela
const WARM_SORT_TABS = ['desconectado', 'em_analise']

/** `so`: filtro opcional; as contagens das abas passam a valer só para os chips que passam nele */
export function StatusTabsBar({ value, onChange, so }) {
  const { derived } = useStore()
  return (
    <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4 pb-1">
      {['desconectado', 'em_analise', 'restricao'].map((k) => STATUS[k]).concat(DISCARDED).map((s) => {
        const chips = derived.byStatus[s.key] ?? []
        const n = so ? chips.filter(so).length : chips.length
        const active = value === s.key
        return (
          <button key={s.key} onClick={() => onChange(s.key)}
            className={cx('shrink-0 flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm ring-1 transition',
              active ? cx(s.soft, s.text, s.ring) : 'ring-white/10 text-slate-400 hover:text-slate-200')}>
            <span className={cx('h-2 w-2 rounded-full', s.dot)} />
            {s.label}
            <span className={cx('rounded-full px-1.5 text-xs font-semibold', active ? 'bg-black/30' : 'bg-white/10')}>{n}</span>
          </button>
        )
      })}
    </div>
  )
}

const MISSING = '__nao_achado'

/** Filtro rápido por operação, com a contagem de cada uma */
function OperationPills({ list, f }) {
  const count = {}
  for (const c of list) { const s = sourceOf(c); count[s] = (count[s] ?? 0) + 1 }
  const missing = list.filter(missingInLeona).length
  const pills = [['', 'Todas', list.length], ...SOURCES.filter((s) => count[s]).map((s) => [s, s, count[s]])]
  if (missing) pills.push([MISSING, '⚠ Não achado na Leona', missing])
  return (
    <div className="flex flex-wrap gap-1.5">
      {pills.map(([v, l, n]) => (
        <button key={v || 'all'} onClick={() => f.setPlatform(v)}
          className={cx('flex items-center gap-1.5 rounded-full px-3 py-1 text-xs ring-1 transition',
            f.platform === v ? 'bg-white text-black ring-white font-semibold' : v === MISSING ? 'ring-amber-400/40 text-amber-200 hover:bg-amber-400/10' : 'ring-white/10 text-slate-300 hover:bg-white/5')}>
          {l}<span className={cx('rounded-full px-1.5 tabular-nums', f.platform === v ? 'bg-black/10' : 'bg-white/10')}>{n}</span>
        </button>
      ))}
    </div>
  )
}

export function useChipFilter(chips) {
  const [q, setQ] = useState('')
  const [platform, setPlatform] = useState('')
  const [offer, setOffer] = useState('')
  const filtered = useMemo(() => {
    const dq = digits(q); const lq = q.toLowerCase()
    return chips.filter((c) =>
      (!platform || (platform === MISSING ? missingInLeona(c) : sourceOf(c) === platform)) && (!offer || c.offer === offer) &&
      (!q || (dq && digits(c.number).includes(dq)) || (c.nickname ?? '').toLowerCase().includes(lq) || (c.offer ?? '').toLowerCase().includes(lq) || (c.device ?? '').toLowerCase().includes(lq)))
  }, [chips, q, platform, offer])
  return { q, setQ, platform, setPlatform, offer, setOffer, filtered }
}

export function FilterBar({ f, offers }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-[1fr_160px_220px] gap-2">
      <Input className="col-span-2 sm:col-span-1" placeholder="🔎 Buscar número, apelido, oferta…" value={f.q} onChange={(e) => f.setQ(e.target.value)} />
      <Select value={f.platform} onChange={(e) => f.setPlatform(e.target.value)} options={[{ value: '', label: 'Todas Operações' }, ...SOURCES]} />
      <Select value={f.offer} onChange={(e) => f.setOffer(e.target.value)} options={[{ value: '', label: 'Todas Ofertas' }, ...offers]} />
    </div>
  )
}


export default function ChipsView({ status, setStatus }) {
  const { data, derived } = useStore()
  const todos = derived.byStatus[status] ?? []
  // Status: "só chips fortes" vale ao trocar entre Desconectados, Em análise, Restrição e Reposição (na Leona não aparece)
  const [soFortes, setSoFortes] = useState(false)
  const fortesLigado = soFortes && status !== 'ativo'
  const nFortes = todos.filter(showsStrong).length
  const list = useMemo(() => (fortesLigado ? todos.filter(showsStrong) : todos), [todos, fortesLigado])
  const f = useChipFilter(list)
  const offers = [...new Set(data.chips.map((c) => c.offer).filter(Boolean))].sort()
  const [order, changeOrder] = useWarmOrder(status)
  const canWarmSort = WARM_SORT_TABS.includes(status)
  // todas as abas: ordem numérica do chip; Desconectados / Em análise podem ordenar pelo tempo na aba
  const sorted = [...f.filtered].sort(canWarmSort ? tabSorter(order) : byChipNumber)
  const st = STATUS[status]

  return (
    <div className="space-y-3">
      {/* a Leona tem as próprias abas (Leona, Descanso, Caídos); aqui ficam só os status */}
      {status !== 'ativo' && <StatusTabsBar value={status} onChange={setStatus} so={fortesLigado ? showsStrong : undefined} />}
      <FilterBar f={f} offers={offers} />
      {canWarmSort && (
        <div className="w-full sm:w-64"><Select value={order} onChange={(e) => changeOrder(e.target.value)} options={TAB_ORDERS} /></div>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {status !== 'ativo' && (
          <button type="button" aria-pressed={soFortes} onClick={() => setSoFortes((x) => !x)}
            className={cx('flex items-center gap-1.5 rounded-full px-3 py-1 text-xs ring-1 transition',
              soFortes ? 'bg-blue-500 text-white ring-blue-500 font-semibold' : 'ring-blue-500/40 text-blue-300 hover:bg-blue-500/10')}>
            💎 Chips Fortes<span className={cx('rounded-full px-1.5 tabular-nums', soFortes ? 'bg-black/20' : 'bg-white/10')}>{nFortes}</span>
          </button>
        )}
        <OperationPills list={list} f={f} />
      </div>
      {status === 'em_analise' && derived.overdueAnalysis.length > 0 && (
        <div className="rounded-xl bg-red-500/10 ring-1 ring-red-500/40 p-3 text-sm text-red-200">
          ⚠ {derived.overdueAnalysis.length} número(s) há mais de {data.settings.analysis_alert_hours ?? 30}h em análise sem reconectar — o grupo do Telegram é avisado.
        </div>
      )}
      {sorted.length ? (
        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">{sorted.map((c) => <ChipCard key={c.id} chip={c} />)}</div>
      ) : (
        <Empty>Nenhum chip em <b className={st.text}>{st.label}</b>{f.q || f.platform || f.offer || fortesLigado ? ' com esses filtros' : ''}.</Empty>
      )}
    </div>
  )
}
