import { EVENT_TYPES, REASON } from '../lib/constants'
import { useStore } from '../lib/store'
import { fmtDate, fmtDateTime, fmtPhone } from '../lib/utils'
import { Empty } from './ui'

export function describeEvent(e, memberName) {
  const p = e.payload ?? {}
  switch (e.type) {
    case 'banned': return [p.reason && `Motivo: ${REASON[p.reason] ?? p.reason}`, p.note].filter(Boolean).join(' — ')
    case 'analysis_submitted': return p.attempt > 1 ? `${p.attempt}ª tentativa` : ''
    case 'approved': case 'denied': return p.analysis_hours != null ? `Resposta em ${p.analysis_hours < 48 ? `${p.analysis_hours} h` : `${Math.round(p.analysis_hours / 24)} dias`}` : ''
    case 'offer_change': return `${p.from || '—'} → ${p.to || '—'}`
    case 'recharge': return `Recarga em ${fmtDate(p.date)}${p.due ? ` · vence ${fmtDate(p.due)}` : ''}`
    case 'assignee_change': return `→ ${p.to ?? (p.to_id ? memberName(p.to_id) : 'ninguém')}`
    case 'swap': return `Substituiu ${fmtPhone(p.replaced)}`
    default: return ''
  }
}

export default function Timeline({ events, showChip }) {
  const { derived } = useStore()
  if (!events.length) return <Empty>Nenhum evento.</Empty>
  return (
    <ol className="relative border-l border-white/10 ml-2">
      {events.map((e) => {
        const t = EVENT_TYPES[e.type] ?? { label: e.type, color: 'text-slate-300', icon: '•' }
        const desc = describeEvent(e, derived.memberName)
        return (
          <li key={e.id} className="ml-4 pb-3">
            <span className={`absolute -left-[9px] mt-0.5 flex h-[18px] w-[18px] items-center justify-center rounded-full bg-[#141414] ring-1 ring-white/15 text-[10px] ${t.color}`}>{t.icon}</span>
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className={`text-sm font-medium ${t.color}`}>{t.label}</span>
              {showChip && <span className="text-xs font-mono text-slate-300">{fmtPhone(e.number)}</span>}
              {showChip && <span className="text-[11px] text-slate-500">{e.platform}{e.offer ? ` · ${e.offer}` : ''}</span>}
            </div>
            {desc && <div className="text-xs text-slate-400">{desc}</div>}
            <div className="text-[11px] text-slate-500">{fmtDateTime(e.created_at)} · {e.actor_name}</div>
          </li>
        )
      })}
    </ol>
  )
}
