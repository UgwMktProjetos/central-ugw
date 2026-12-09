import { useState } from 'react'
import { EVENT_TYPES, REASON } from '../lib/constants'
import { supabase } from '../lib/backendSupabase'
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
    case 'troca_instancia': return p.confirmada ? `Confirmada por ${p.por}` : 'Caiu e voltou em menos de 3 min — confirme se foi troca de instância'
    case 'liberado_uso': return [p.minutos != null && `Descansou ${p.minutos >= 1440 ? Math.round(p.minutos / 144) / 10 + ' dias' : Math.round(p.minutos / 6) / 10 + ' h'} na Leona`, p.antes_do_prazo && 'liberado antes do prazo'].filter(Boolean).join(' · ')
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
            {e.payload?.retirada && <div className="text-xs text-amber-200/80">Era "troca de instância" — {e.payload.por} marcou que caiu</div>}
            {(e.type === 'troca_instancia' || e.payload?.retirada) && <AcoesTroca e={e} />}
            <div className="text-[11px] text-slate-500">{fmtDateTime(e.created_at)} · {e.actor_name}</div>
          </li>
        )
      })}
    </ol>
  )
}

// Troca de instância: confirmar (não conta como queda) ou retirar (passa a contar como queda / restrição / análise / ban)
const RETIRAR = [['queda', 'Caiu'], ['restricao', 'Restrição'], ['analise', 'Análise'], ['ban', 'Ban']]
function AcoesTroca({ e }) {
  const { reload, toast } = useStore()
  const [abrir, setAbrir] = useState(false)
  const [busy, setBusy] = useState(false)
  async function fazer(acao) {
    setBusy(true)
    try {
      if (supabase) {
        const { error } = await supabase.rpc('reclassificar_troca', { p_evento: e.id, p_acao: acao })
        if (error) throw error
      } else { // modo demonstração
        const db = JSON.parse(localStorage.getItem('cc-demo-v2'))
        const ev = db.events.find((x) => x.id === e.id)
        const tipo = { confirmar: 'troca_instancia', queda: 'disconnected', restricao: 'restricted', analise: 'analysis_submitted', ban: 'banned' }[acao]
        ev.type = tipo
        ev.payload = { ...ev.payload, tipo_original: 'disconnected', por: 'Você', confirmada: acao === 'confirmar' || undefined, retirada: acao !== 'confirmar' || undefined }
        localStorage.setItem('cc-demo-v2', JSON.stringify(db))
      }
      await reload('events')
      toast(acao === 'confirmar' ? 'Troca de instância confirmada' : 'Agora conta como ' + RETIRAR.find(([k]) => k === acao)[1].toLowerCase())
      setAbrir(false)
    } catch (err) { toast(err.message, 'err') } finally { setBusy(false) }
  }
  const btn = 'rounded-md px-2 py-0.5 text-[11px] ring-1 ring-white/15 hover:bg-white/10 disabled:opacity-50'
  return (
    <div className="flex flex-wrap items-center gap-1 mt-1">
      {e.type === 'troca_instancia' && !e.payload?.confirmada && <button disabled={busy} className={btn + ' text-emerald-300'} onClick={() => fazer('confirmar')}>✓ Confirmar troca</button>}
      {e.payload?.retirada && <button disabled={busy} className={btn} onClick={() => fazer('confirmar')}>↺ Era troca de instância</button>}
      {e.type === 'troca_instancia' && !abrir && <button disabled={busy} className={btn + ' text-red-300'} onClick={() => setAbrir(true)}>✕ Não foi troca</button>}
      {abrir && <><span className="text-[11px] text-slate-400">O que aconteceu?</span>
        {RETIRAR.map(([k, l]) => <button key={k} disabled={busy} className={btn + ' text-red-300'} onClick={() => fazer(k)}>{l}</button>)}
        <button className={btn} onClick={() => setAbrir(false)}>Cancelar</button></>}
    </div>
  )
}
