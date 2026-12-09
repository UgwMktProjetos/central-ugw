// Painel: visão da operação num relance — saúde, caminho do chip (Aquecimento → Fortes → Leona),
// onde estão os problemas, quedas dos últimos 14 dias e cada conta. Tudo clicável.
import { useMemo, useState } from 'react'
import { useFlows } from '../components/flows'
import { Badge, Card, SectionTitle } from '../components/ui'
import { CHIPFLOW_ACCOUNTS, chipflowLabel, isWarming, OPERATIONS, sourceOf, STATUS } from '../lib/constants'
import { useStore } from '../lib/store'
import LivePanel from './LivePanel'
import { analysisHours, byChipNumber, cx, DAY, daysUntil, fmtAgo, fmtHours, fmtMoney, fmtPhone } from '../lib/utils'

// ------------------------------------------------------------------ dados
function useMetrics() {
  const { data } = useStore()
  return useMemo(() => {
    const ev = data.events
    const since30 = Date.now() - 30 * DAY
    const drops30 = ev.filter((e) => e.type === 'disconnected' && new Date(e.created_at).getTime() >= since30)
    const approved = ev.filter((e) => e.type === 'approved')
    const denied = ev.filter((e) => e.type === 'denied')
    const hours = [...approved, ...denied].map((e) => e.payload?.analysis_hours).filter((h) => h != null)
    const now = new Date()
    const lostMonth = data.chips.filter((c) => c.status === 'perdido' && c.lost_at && new Date(c.lost_at).getMonth() === now.getMonth() && new Date(c.lost_at).getFullYear() === now.getFullYear())

    // quedas por dia (14 dias, hoje por último)
    const days = []
    for (let i = 13; i >= 0; i--) {
      const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - i)
      days.push({ d, n: 0, names: [] })
    }
    for (const e of ev) {
      if (e.type !== 'disconnected') continue
      const t = new Date(e.created_at); t.setHours(0, 0, 0, 0)
      const day = days.find((x) => x.d.getTime() === t.getTime())
      if (day) { day.n++; day.names.push(fmtPhone(e.number)) }
    }
    // como estava há 24h: agora − (quem entrou na situação nas últimas 24h) + (quem saiu)
    const since24 = Date.now() - DAY
    const moves = ev.filter((e) => new Date(e.created_at).getTime() >= since24 && (e.to_status || e.from_status) && e.type !== 'liberado_uso')
    const delta = (st) => moves.filter((e) => e.to_status === st).length - moves.filter((e) => (e.from_status === 'leona_descanso' ? 'ativo' : e.from_status) === st).length
    const today = days[days.length - 1].n, yesterday = days[days.length - 2].n
    return {
      delta, dropsToday: today, dropsYesterday: yesterday,
      drops30: new Set(drops30.map((e) => e.chip_id)).size,
      approved: approved.length, denied: denied.length,
      recovery: approved.length + denied.length ? approved.length / (approved.length + denied.length) : null,
      avgResp: hours.length ? hours.reduce((a, b) => a + b, 0) / hours.length : null,
      lostMonth, lostCost: lostMonth.reduce((a, c) => a + (Number(c.cost) || 0), 0), days,
    }
  }, [data.chips, data.events])
}

// ------------------------------------------------------------------ peças
/** Anel de saúde: % dos chips em uso que estão conectados */
function HealthRing({ pct }) {
  const r = 52, c = 2 * Math.PI * r
  const tone = pct == null ? '#64748b' : pct >= 80 ? '#34d399' : pct >= 60 ? '#fbbf24' : '#f87171'
  return (
    <svg viewBox="0 0 128 128" className="w-32 h-32 shrink-0 -rotate-90" aria-hidden>
      <circle cx="64" cy="64" r={r} fill="none" stroke="rgba(255,255,255,.07)" strokeWidth="12" />
      <circle cx="64" cy="64" r={r} fill="none" stroke={tone} strokeWidth="12" strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - (pct ?? 0) / 100)} style={{ transition: 'stroke-dashoffset .8s ease' }} />
    </svg>
  )
}

/** Comparação com 24h atrás. good = 'up' (subir é bom) ou 'down' (subir é ruim) */
function Delta({ d, good = 'up', className, unit = '' }) {
  if (d == null) return null
  const better = good === 'up' ? d > 0 : d < 0
  return (
    <span className={cx('inline-flex items-center gap-0.5 rounded-full px-1.5 py-px text-[10px] font-semibold tabular-nums ring-1',
      d === 0 ? 'text-slate-400 ring-white/10' : better ? 'text-emerald-300 bg-emerald-400/10 ring-emerald-400/25' : 'text-red-300 bg-red-400/10 ring-red-400/25', className)}
      title="comparado com 24h atrás">
      {d === 0 ? '= ontem' : `${d > 0 ? '▲' : '▼'} ${Math.abs(d)}${unit} vs ontem`}
    </span>
  )
}

/** Etapa do caminho do chip */
function Stage({ tone, icon, label, n, sub, onClick, big, alert, delta, good }) {
  return (
    <button onClick={onClick}
      className={cx('group relative flex-1 min-w-[120px] rounded-2xl p-3 text-left ring-1 transition hover:-translate-y-0.5 hover:brightness-125', tone)}>
      <div className="flex items-center justify-between gap-2 text-xs font-medium opacity-90">
        <span>{label}</span><span className="text-base leading-none">{icon}</span>
      </div>
      <div className="flex items-center gap-2 mt-1">
        <span className={cx('font-bold tabular-nums text-white', big ? 'text-4xl' : 'text-3xl')}>{n}</span>
        <Delta d={delta} good={good} />
      </div>
      {sub && <div className="text-[11px] text-slate-300/80 mt-0.5">{sub}</div>}
      <span className="absolute right-2.5 bottom-2 text-slate-500 group-hover:text-slate-200 transition">›</span>
      {alert && <span className="absolute -top-1 -right-1 flex h-3 w-3"><span className="absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75 animate-ping" /><span className="relative inline-flex h-3 w-3 rounded-full bg-red-500" /></span>}
    </button>
  )
}
const Arrow = () => <div className="hidden md:flex items-center text-slate-600 text-xl select-none">→</div>

/** Quedas por dia — barras com dica ao passar o mouse */
function DropsChart({ days, today, yesterday }) {
  const [hover, setHover] = useState(null)
  const max = Math.max(1, ...days.map((d) => d.n))
  const total = days.reduce((a, d) => a + d.n, 0)
  const h = hover != null ? days[hover] : null
  return (
    <Card className="p-3">
      <div className="flex items-baseline justify-between gap-2 mb-2">
        <div className="text-xs font-semibold text-slate-400">Quedas por dia · 14 dias</div>
        <div className="text-xs text-slate-300 tabular-nums">{h ? `${h.d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}: ${h.n} queda(s)` : <span>hoje <b>{today}</b> · ontem <b>{yesterday}</b> <Delta d={today - yesterday} good="down" /></span>}</div>
      </div>
      <div className="flex items-end gap-[3px] h-24" onMouseLeave={() => setHover(null)}>
        {days.map((d, i) => (
          <div key={i} className="flex-1 h-full flex items-end cursor-default" onMouseEnter={() => setHover(i)} title={d.names.slice(0, 6).join(', ')}>
            <div className={cx('w-full rounded-t-[4px] transition', d.n ? (hover === i ? 'bg-red-300' : 'bg-red-400/80') : 'bg-white/[.06]')}
              style={{ height: d.n ? `${Math.max(8, (d.n / max) * 100)}%` : '4px' }} />
          </div>
        ))}
      </div>
      <div className="flex justify-between text-[10px] text-slate-500 mt-1">
        <span>{days[0].d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</span><span>hoje</span>
      </div>
    </Card>
  )
}

/** Uma conta (Leona Vinícius/UGW, Chip Flow Vinícius/UGW): conectados x com problema */
function AccountCard({ name, kind, ok, bad, okLabel, onClick }) {
  const total = ok + bad
  const pct = total ? Math.round((ok / total) * 100) : 0
  return (
    <button onClick={onClick} className="rounded-2xl bg-white/[.03] hover:bg-white/[.06] ring-1 ring-white/10 p-3 text-left transition">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold truncate"><span className="sm:hidden">{name.replace('Chip Flow ', 'CF ')}</span><span className="hidden sm:inline">{name}</span></span>
        <span className="hidden sm:inline text-[10px] uppercase tracking-wider text-slate-500">{kind}</span>
      </div>
      <div className="flex items-baseline gap-1.5 mt-1.5">
        <span className="text-2xl font-bold tabular-nums">{ok}</span>
        <span className="text-xs text-slate-400 truncate">{okLabel}</span>
        {bad > 0 && <span className="ml-auto text-xs text-red-300 tabular-nums whitespace-nowrap" title={bad + ' com problema'}>⚠ {bad}<span className="hidden sm:inline"> com problema</span></span>}
      </div>
      <div className="flex gap-[2px] h-2 mt-2 rounded-full overflow-hidden bg-white/5" title={`${pct}% ok`}>
        {ok > 0 && <div className={kind === 'Leona' ? 'bg-purple-500' : 'bg-green-500'} style={{ width: `${(ok / Math.max(1, total)) * 100}%` }} />}
        {bad > 0 && <div className="bg-red-400" style={{ width: `${(bad / total) * 100}%` }} />}
      </div>
    </button>
  )
}

function Big({ label, value, sub, tone = 'text-slate-100' }) {
  return (
    <Card className="p-3">
      <div className="text-xs text-slate-400">{label}</div>
      <div className={cx('text-2xl font-bold mt-0.5 tabular-nums', tone)}>{value}</div>
      {sub && <div className="text-[11px] text-slate-500">{sub}</div>}
    </Card>
  )
}

// ------------------------------------------------------------------ painel
export default function Dashboard({ go, nav }) {
  const { data, derived } = useStore()
  const flows = useFlows()
  const m = useMetrics()
  const s = data.settings
  const n = (k) => derived.byStatus[k]?.length ?? 0
  const open = (view) => (nav ? nav(view) : (window.location.hash = '/' + view))

  const strong = derived.strong ?? []
  const strongLeona = strong.filter((c) => !isWarming(c)).length
  const inLeona = n('ativo') + strongLeona // conectados na Leona (fortes também rodam lá)
  const problems = n('desconectado') + n('restricao') + n('em_analise')
  const health = inLeona + problems ? Math.round((inLeona / (inLeona + problems)) * 100) : null
  // 24h atrás
  const dLeona = m.delta('ativo')
  const dProblems = m.delta('desconectado') + m.delta('restricao') + m.delta('em_analise')
  const inLeonaY = inLeona - dLeona, problemsY = problems - dProblems
  const healthY = inLeonaY + problemsY > 0 ? Math.round((inLeonaY / (inLeonaY + problemsY)) * 100) : null
  const dHealth = health != null && healthY != null ? health - healthY : null

  // por conta
  const accounts = [
    ...OPERATIONS.map((o) => {
      const mine = data.chips.filter((c) => sourceOf(c) === o.label)
      return { name: o.label.replace('Operação ', 'Leona '), kind: 'Leona', ok: mine.filter((c) => c.status === 'ativo').length, bad: mine.filter((c) => ['desconectado', 'restricao', 'em_analise'].includes(c.status)).length, okLabel: 'conectados', to: () => go('ativo') }
    }),
    ...CHIPFLOW_ACCOUNTS.map((a) => {
      const mine = data.chips.filter((c) => sourceOf(c) === chipflowLabel(a))
      return { name: chipflowLabel(a), kind: 'Chip Flow', ok: mine.filter(isWarming).length, bad: mine.filter((c) => ['desconectado', 'restricao', 'em_analise'].includes(c.status)).length, okLabel: 'aquecendo', to: () => open('aquecimento') }
    }),
  ]

  const alerts = [
    ...[...(derived.byStatus.desconectado ?? [])].sort(byChipNumber).map((c) => ({ tone: 'red', chip: c, text: `${c.nickname || fmtPhone(c.number)} caiu ${fmtAgo(c.status_changed_at)}`, sub: sourceOf(c) })),
    ...derived.overdueAnalysis.map((c) => ({ tone: 'red', chip: c, text: `${c.nickname || fmtPhone(c.number)} há ${fmtHours(analysisHours(c))} em análise`, sub: 'parado sem reconectar' })),
    ...derived.rechargeDue.map((c) => {
      const u = daysUntil(c.recharge_due_at)
      return { tone: u < 0 ? 'red' : 'amber', chip: c, text: `Recarga de ${c.nickname || fmtPhone(c.number)} ${u < 0 ? `venceu há ${-u}d` : u === 0 ? 'vence hoje' : `vence em ${u}d`}`, sub: 'recarregar' }
    }),
  ]
  const [showAll, setShowAll] = useState(false)

  return (
    <div className="grid gap-5 2xl:grid-cols-[minmax(0,1fr)_400px] items-start">
      <div className="space-y-5 min-w-0">

        {/* ----- saúde da operação */}
        <div className="relative overflow-hidden rounded-3xl ring-1 ring-white/10 bg-gradient-to-br from-white/[.06] via-white/[.02] to-transparent p-4 sm:p-5">
          <div className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full blur-3xl opacity-30"
            style={{ background: health == null ? '#64748b' : health >= 80 ? '#10b981' : health >= 60 ? '#f59e0b' : '#ef4444' }} />
          <div className="relative flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="relative w-32 h-32 shrink-0">
              <HealthRing pct={health} />
              <div className="absolute inset-0 grid place-items-center text-center">
                <div><div className="text-3xl font-bold tabular-nums">{health ?? '—'}<span className="text-base text-slate-400">%</span></div><div className="text-[10px] uppercase tracking-wider text-slate-400">saúde</div>{dHealth != null && <Delta d={dHealth} unit=" pts" className="mt-1" />}</div>
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-xs uppercase tracking-[0.2em] text-slate-400">Operação agora</div>
              <div className="text-2xl sm:text-3xl font-bold mt-1 leading-tight">
                {inLeona} conectados na Leona
                {problems > 0 ? <span className="text-red-300"> · {problems} com problema</span> : <span className="text-emerald-300"> · tudo de pé ✓</span>}
              </div>
              <div className="flex flex-wrap gap-1.5 mt-2">
                <span className="text-xs text-slate-400">Leona</span><Delta d={dLeona} good="up" />
                <span className="text-xs text-slate-400 ml-2">problemas</span><Delta d={dProblems} good="down" />
                <span className="text-xs text-slate-400 ml-2">quedas hoje {m.dropsToday}</span><Delta d={m.dropsToday - m.dropsYesterday} good="down" />
              </div>
              <div className="text-sm text-slate-400 mt-1.5">
                {derived.warming.length} aquecendo no Chip Flow ({n('quebra_galho')} quebra galho) · {strong.length} chip(s) forte(s) · {n('estoque')} no estoque
              </div>
            </div>
          </div>
        </div>

        {/* ----- caminho do chip */}
        <section>
          <SectionTitle>Caminho do chip</SectionTitle>
          <div className="flex flex-wrap md:flex-nowrap gap-2.5">
            <Stage tone="bg-green-500/10 ring-green-500/30 text-green-200" icon="♨" label="ChipFlow" n={derived.warming.length} sub="todos no Chip Flow" onClick={() => open('aquecimento')} />
            <Arrow />
            <Stage tone="bg-teal-400/10 ring-teal-400/30 text-teal-200" icon="🔧" label="Quebra Galho" n={n('quebra_galho')} sub="5 a 7 dias aquecendo" onClick={() => open('quebra')} />
            <Arrow />
            <Stage tone="bg-blue-500/10 ring-blue-500/30 text-blue-200" icon="💪" label="Chips Fortes" n={strong.length} sub={`${strong.length - strongLeona} prontos · ${strongLeona} na Leona 15d+`} onClick={() => open('fortes')} />
            <Arrow />
            <Stage big tone="bg-purple-500/10 ring-purple-500/30 text-purple-200" icon="●" label="Leona" n={inLeona} delta={dLeona} good="up" sub="rodando tráfego" onClick={() => go('ativo')} />
          </div>
          <div className="grid grid-cols-3 gap-2.5 mt-2.5">
            <Stage tone={cx(STATUS.restricao.soft, STATUS.restricao.ring, 'text-yellow-200')} icon="◐" label="Restrição" n={n('restricao')} delta={m.delta('restricao')} good="down" sub="esperando liberar" onClick={() => go('restricao')} />
            <Stage tone={cx(STATUS.em_analise.soft, STATUS.em_analise.ring, 'text-orange-200')} icon="⏳" label="Em Análise" n={n('em_analise')} delta={m.delta('em_analise')} good="down" sub={derived.overdueAnalysis.length ? `${derived.overdueAnalysis.length} parado(s) 30h+` : 'no prazo'} onClick={() => go('em_analise')} />
            <Stage alert={n('desconectado') > 0} tone={cx(STATUS.desconectado.soft, STATUS.desconectado.ring, 'text-red-200')} icon="⚡" label="Desconectados" n={n('desconectado')} delta={m.delta('desconectado')} good="down" sub={n('desconectado') ? 'decidir agora' : 'nenhuma queda'} onClick={() => go('desconectado')} />
          </div>
        </section>

        {/* ----- atenção agora */}
        {alerts.length > 0 && (
          <section>
            <SectionTitle right={alerts.length > 5 && <button className="text-xs text-slate-400 hover:text-white" onClick={() => setShowAll((v) => !v)}>{showAll ? 'mostrar menos' : `ver todos (${alerts.length})`}</button>}>
              Atenção agora
            </SectionTitle>
            <div className="grid sm:grid-cols-2 gap-1.5">
              {(showAll ? alerts : alerts.slice(0, 6)).map((a, i) => (
                <button key={i} onClick={() => flows.openDetail(a.chip)}
                  className={cx('text-left rounded-xl px-3 py-2 ring-1 flex items-center justify-between gap-2 transition hover:brightness-125',
                    a.tone === 'red' ? 'bg-red-500/10 ring-red-500/30' : 'bg-amber-400/10 ring-amber-400/30')}>
                  <div className="min-w-0">
                    <div className={cx('text-sm truncate', a.tone === 'red' ? 'text-red-100' : 'text-amber-100')}>{a.text}</div>
                    {a.sub && <div className="text-[11px] text-slate-400 truncate">{a.sub}</div>}
                  </div>
                  <span className="text-slate-500">›</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* ----- contas + quedas */}
        <section className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2.5">
          <div className="grid grid-cols-2 gap-2.5">
            {accounts.map((a) => <AccountCard key={a.name} {...a} onClick={a.to} />)}
          </div>
          <DropsChart days={m.days} today={m.dropsToday} yesterday={m.dropsYesterday} />
        </section>

        {/* ----- números do mês */}
        <section>
          <SectionTitle right={<Badge>resumo no Telegram às {String(s.daily_summary_hour).padStart(2, '0')}h</Badge>}>Números do mês</SectionTitle>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <Big label="Chips que Caíram (30 Dias)" value={m.drops30} tone="text-red-300" />
            <Big label="Taxa de Recuperação" value={m.recovery != null ? `${Math.round(m.recovery * 100)}%` : '—'} sub={`${m.approved} aprovada(s) · ${m.denied} negada(s)`} tone="text-emerald-300" />
            <Big label="Tempo Médio da Análise" value={m.avgResp != null ? (m.avgResp < 48 ? `${m.avgResp.toFixed(0)} h` : `${(m.avgResp / 24).toFixed(1)} dias`) : '—'} tone="text-sky-300" />
            <Big label="Custo Perdido no Mês" value={fmtMoney(m.lostCost)} sub={`${m.lostMonth.length} banido(s)`} tone="text-slate-200" />
          </div>
        </section>
      </div>
      <LivePanel />
    </div>
  )
}
