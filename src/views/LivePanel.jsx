// Coluna "ao vivo" do Painel: por operação, últimas quedas/reconexões e sincronização.
// Em telas largas fica à direita do Painel; nas menores, vai para baixo.
import { useEffect, useMemo, useState } from 'react'
import { useFlows } from '../components/flows'
import { Card, SectionTitle } from '../components/ui'
import { IS_DEMO } from '../lib/store'
import { CHIPFLOW_ACCOUNTS, chipflowLabel, isWarming, OPERATIONS, sourceOf } from '../lib/constants'
import { useStore } from '../lib/store'
import { cx, DAY, fmtAgo } from '../lib/utils'

const SOURCES = [...OPERATIONS.map((o) => o.label), ...CHIPFLOW_ACCOUNTS.map(chipflowLabel)]
const EVENT_LOOK = {
  disconnected: { icon: '🔴', label: 'caiu' },
  reconnected: { icon: '🟢', label: 'reconectou' },
  approved: { icon: '🟢', label: 'voltou da análise' },
  analysis_submitted: { icon: '🟡', label: 'foi para análise' },
  denied: { icon: '⚫', label: 'análise negada' },
}
const hhmm = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

export default function LivePanel() {
  const { data, derived } = useStore()
  const flows = useFlows()
  // re-renderiza a cada 30s para os "há X min" andarem sozinhos
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 30_000); return () => clearInterval(t) }, [])

  const bySource = useMemo(() => {
    const out = Object.fromEntries(SOURCES.map((s) => [s, { ativo: 0, desconectado: 0, em_analise: 0, aquecimento: 0 }]))
    for (const c of data.chips) {
      const s = sourceOf(c)
      const k = isWarming(c) ? 'aquecimento' : c.status // Chips Fortes contam junto (seguem rodando)
      if (out[s] && out[s][k] != null) out[s][k]++
    }
    return out
  }, [data.chips])

  const chipOf = useMemo(() => new Map(data.chips.map((c) => [c.id, c])), [data.chips])
  const feed = useMemo(() => {
    const since = Date.now() - DAY
    return data.events
      .filter((e) => EVENT_LOOK[e.type] && new Date(e.created_at).getTime() >= since)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 20)
  }, [data.events])

  const last = data.settings.last_check_at
  const minAgo = last ? (Date.now() - new Date(last).getTime()) / 60000 : null
  const syncOk = minAgo != null && minAgo < (data.settings.check_interval_min ?? 3) * 2 + 1

  return (
    <aside className="space-y-5">
      {/* sincronização */}
      <Card className="p-3 flex items-center gap-3">
        <span className={cx('h-2.5 w-2.5 rounded-full shrink-0', IS_DEMO ? 'bg-neutral-500' : syncOk ? 'bg-emerald-400 animate-pulse' : 'bg-red-500')} />
        <div className="min-w-0">
          <div className="text-sm font-medium">{IS_DEMO ? 'Modo demonstração' : syncOk ? 'Sincronizado com a Leona' : 'Sincronização atrasada'}</div>
          <div className="text-[11px] text-slate-400">
            {IS_DEMO ? 'Sem leitura da Leona neste modo' : last ? `Última leitura ${fmtAgo(last)} · a cada ${data.settings.check_interval_min ?? 3} min` : 'Ainda não leu a Leona'}
          </div>
        </div>
      </Card>

      {/* "por operação" saiu daqui: o Painel mostra cada conta nos cartões "Contas" */}

      {/* linha do tempo */}
      <section>
        <SectionTitle>Últimas 24h</SectionTitle>
        <Card className="p-1">
          {feed.length === 0 && <div className="text-xs text-slate-500 text-center py-6">Nenhuma queda ou volta nas últimas 24h ✅</div>}
          <ul>
            {feed.map((e) => {
              const c = chipOf.get(e.chip_id)
              const look = EVENT_LOOK[e.type]
              return (
                <li key={e.id}>
                  <button onClick={() => c && flows.openDetail(c)} className="w-full text-left flex items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-white/5">
                    <span className="text-xs leading-5">{look.icon}</span>
                    <span className="min-w-0 flex-1">
                      <span className="text-sm"><b className="font-semibold">{c?.nickname || e.number}</b> {look.label}</span>
                      <span className="block text-[11px] text-slate-500 truncate">{c ? sourceOf(c) || c.platform : e.platform} · {e.actor_name}</span>
                    </span>
                    <span className="text-[11px] text-slate-500 tabular-nums leading-5">{hhmm(e.created_at)}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </Card>
      </section>

    </aside>
  )
}
