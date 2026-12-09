import { useMemo, useState } from 'react'
import Timeline, { describeEvent } from '../components/Timeline'
import { Button, Card, Field, Input, Select } from '../components/ui'
import { DISCARDED, EVENT_TYPES, PLATFORMS, STATUS, STATUSES } from '../lib/constants'

// eventos que existem no fluxo de 3 abas
const FILTER_EVENTS = ['created', 'disconnected', 'restricted', 'reconnected', 'analysis_submitted', 'analysis_resent', 'approved', 'denied', 'offer_change', 'recharge', 'assignee_change', 'troca_instancia', 'liberado_uso']
import { useStore } from '../lib/store'
import { digits, downloadFile, fmtDateTime, toCSV, todayISO } from '../lib/utils'

const PAGE = 100

export default function HistoryView() {
  const { data, derived } = useStore()
  const [f, setF] = useState({ q: '', chip: '', platform: '', actor: '', type: '', status: '', offer: '', from: '', to: '' })
  const [limit, setLimit] = useState(PAGE)
  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.value })); setLimit(PAGE) }
  const offers = [...new Set(data.events.map((e) => e.offer).filter(Boolean))].sort()
  const actors = [...new Set(data.events.map((e) => e.actor_name))].sort()

  const rows = useMemo(() => {
    const dq = digits(f.q)
    const from = f.from ? new Date(f.from + 'T00:00:00') : null
    const to = f.to ? new Date(f.to + 'T23:59:59') : null
    return data.events.filter((e) =>
      (!dq || digits(e.number).includes(dq)) &&
      (!f.chip || e.chip_id === f.chip) &&
      (!f.platform || e.platform === f.platform) &&
      (!f.actor || e.actor_name === f.actor) &&
      (!f.type || e.type === f.type) &&
      (!f.status || e.to_status === f.status || e.from_status === f.status) &&
      (!f.offer || e.offer === f.offer) &&
      (!from || new Date(e.created_at) >= from) && (!to || new Date(e.created_at) <= to))
  }, [data.events, f])

  function exportCSV() {
    const csv = toCSV(rows, [
      { label: 'Data/hora', get: (e) => fmtDateTime(e.created_at) },
      { label: 'Evento', get: (e) => EVENT_TYPES[e.type]?.label ?? e.type },
      { label: 'Número', get: (e) => e.number },
      { label: 'Plataforma', get: (e) => e.platform },
      { label: 'Oferta', get: (e) => e.offer },
      { label: 'De', get: (e) => STATUS[e.from_status]?.short ?? '' },
      { label: 'Para', get: (e) => STATUS[e.to_status]?.short ?? '' },
      { label: 'Detalhes', get: (e) => describeEvent(e, derived.memberName) },
      { label: 'Sócio', get: (e) => e.actor_name },
    ])
    downloadFile(`historico-chips-${todayISO()}.csv`, csv)
  }
  const anyFilter = Object.values(f).some(Boolean)

  return (
    <div className="space-y-3">
      <Card className="p-3">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <Field label="Buscar Número" className="col-span-2 sm:col-span-1"><Input inputMode="tel" placeholder="Ex.: 98765" value={f.q} onChange={set('q')} /></Field>
          <Field label="Chip"><Select value={f.chip} onChange={set('chip')} options={[{ value: '', label: 'Todos' }, ...data.chips.map((c) => ({ value: c.id, label: c.nickname || c.number }))]} /></Field>
          <Field label="Evento"><Select value={f.type} onChange={set('type')} options={[{ value: '', label: 'Todos' }, ...FILTER_EVENTS.map((k) => ({ value: k, label: EVENT_TYPES[k].label }))]} /></Field>
          <Field label="Status"><Select value={f.status} onChange={set('status')} options={[{ value: '', label: 'Todos' }, ...[...STATUSES, DISCARDED].map((s) => ({ value: s.key, label: s.short }))]} /></Field>
          <Field label="Plataforma"><Select value={f.platform} onChange={set('platform')} options={[{ value: '', label: 'Todas' }, ...PLATFORMS]} /></Field>
          <Field label="Sócio"><Select value={f.actor} onChange={set('actor')} options={[{ value: '', label: 'Todos' }, ...actors]} /></Field>
          <Field label="Oferta"><Select value={f.offer} onChange={set('offer')} options={[{ value: '', label: 'Todas' }, ...offers]} /></Field>
          <div className="grid grid-cols-2 gap-2 col-span-2 sm:col-span-1">
            <Field label="De"><Input type="date" value={f.from} onChange={set('from')} /></Field>
            <Field label="Até"><Input type="date" value={f.to} onChange={set('to')} /></Field>
          </div>
        </div>
        <div className="flex items-center justify-between mt-3 gap-2">
          <span className="text-xs text-slate-400">{rows.length} evento(s)</span>
          <div className="flex gap-2">
            {anyFilter && <Button size="sm" onClick={() => setF({ q: '', chip: '', platform: '', actor: '', type: '', status: '', offer: '', from: '', to: '' })}>Limpar</Button>}
            <Button size="sm" variant="primary" onClick={exportCSV} disabled={!rows.length}>↓ Exportar Planilha</Button>
          </div>
        </div>
      </Card>
      <Card className="p-4">
        <Timeline events={rows.slice(0, limit)} showChip />
        {rows.length > limit && <div className="text-center"><Button size="sm" onClick={() => setLimit((l) => l + PAGE)}>Carregar Mais</Button></div>}
      </Card>
    </div>
  )
}
