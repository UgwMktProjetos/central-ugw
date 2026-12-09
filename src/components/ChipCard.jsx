import { celularLabel, descansoAcabou, inDescanso, missingInLeona, OPERATIONS, seenToday, sourceOf, STATUS, warmDays } from '../lib/constants'
import { EmailDoChip } from '../lib/emails'
import { useStore } from '../lib/store'
import { missingFicha } from '../lib/pending'
import { analysisHours, cx, daysUntil, fmtAgo, fmtHours, fmtPhone } from '../lib/utils'
import { useFlows } from './flows'
import { ChipTimer, fmtLeft, TIMER_STATUSES } from './ChipTimer'
import { Badge, Button, StrongTag } from './ui'

export function ActionButtons({ chip, size = 'sm', className }) {
  const flows = useFlows()
  return (
    <div className={cx('flex flex-wrap gap-1.5', className)} onClick={(e) => e.stopPropagation()}>
      {flows.actionsFor(chip).map((a) => (
        <Button key={a.label} size={size} variant={a.variant}
          onClick={() => { if (!a.confirm || window.confirm(a.confirm)) a.onClick() }}>
          {a.label}
        </Button>
      ))}
    </div>
  )
}

/** Selos informativos: dias no status, aquecimento, recarga, motivo */
export function ChipBadges({ chip, className }) {
  const { data, derived } = useStore()
  const s = data.settings
  const out = []
  if (chip.status === 'em_analise') {
    const h = analysisHours(chip)
    const late = h >= (s.analysis_alert_hours ?? 30)
    out.push(<Badge key="an" tone={late ? 'red' : 'sky'}>{late ? '⚠ ' : ''}{fmtHours(h)} em análise{late ? ' — parado' : ''}</Badge>)
    if (chip.analysis_attempts > 1) out.push(<Badge key="att">{chip.analysis_attempts}ª tentativa</Badge>)
  }
  if (chip.status !== 'perdido' && chip.recharge_due_at) {
    const u = daysUntil(chip.recharge_due_at)
    if (u <= s.recharge_warn_days) out.push(<Badge key="rc" tone={u < 0 ? 'red' : 'amber'}>💳 {u < 0 ? `recarga vencida há ${-u}d` : u === 0 ? 'recarga vence hoje' : `recarga em ${u}d`}</Badge>)
  }
  if (missingInLeona(chip)) {
    out.push(<Badge key="nl" tone="amber" title="A planilha diz que roda na Leona, mas o número não aparece em nenhuma conexão da Leona">⚠ não achado na Leona</Badge>)
  }
  if (chip.status === 'desconectado') {
    out.push(<Badge key="ago" tone="red">caiu {fmtAgo(chip.status_changed_at)}</Badge>)
  }
  const falta = missingFicha(chip)
  if (falta.length) out.push(<Badge key="ficha" tone="amber" title={'Entrou sozinho da plataforma. Falta: ' + falta.join(', ')}>⚠ completar ficha: {falta.join(', ')}</Badge>)
  // celular físico: em Desconectados / Restrição / Análise aparece sempre (é onde precisa achar o chip)
  if (chip.celular) out.push(<Badge key="cel" tone={['desconectado', 'restricao', 'em_analise'].includes(chip.status) ? 'sky' : undefined}>📱 {celularLabel(chip.celular)}{chip.wa_account ? ' · ' + chip.wa_account : ''}</Badge>)
  else if (['desconectado', 'restricao', 'em_analise'].includes(chip.status)) out.push(<Badge key="cel" title="Celular ainda não preenchido na ficha">📱 Celular ?</Badge>)
  // chip do Chip Flow que caiu / restrição / análise: quantos dias tinha aquecido
  if (chip.platform === 'Chip Flow' && ['desconectado', 'restricao', 'em_analise'].includes(chip.status) && warmDays(chip) != null) {
    out.push(<Badge key="warm" tone="amber" title="Dias aquecendo no Chip Flow até cair">♨ aqueceu {warmDays(chip)} dia(s)</Badge>)
  }
  if (chip.status === 'restricao') {
    out.push(<Badge key="rs" tone="yellow">restrição {fmtAgo(chip.status_changed_at)}</Badge>)
  }
  // conectado na Leona e no ChipFlow ao mesmo tempo: erro de cadastro, primeiro selo de todos
  if (chip.dupla_plataforma) out.unshift(<Badge key="dual" tone="red" className="animate-pulse" title={`Leona: ${chip.dupla_plataforma.leona ?? '?'} · ChipFlow: conta ${chip.dupla_plataforma.chipflow ?? '?'}`}>⚠ na Leona e no ChipFlow</Badge>)
  // visto hoje por alguém: os outros não mexem nele hoje
  if (seenToday(chip)) out.unshift(<Badge key="seen" tone="pink" title="Já visto hoje — não mexer neste chip hoje">👁 visto hoje · {derived.memberName(chip.visto_por)}</Badge>)
  // descansando (aba Descanso): quanto falta para poder usar
  if (inDescanso(chip)) out.unshift(descansoAcabou(chip)
    ? <Badge key="desc" tone="green" title="Descanso acabou — pode usar (aba Descanso)">✓ descanso acabou</Badge>
    : <Badge key="desc" tone="violet" title={'Em descanso até ' + new Date(chip.descanso_ate).toLocaleString('pt-BR')}>😴 descanso · faltam {fmtLeft(new Date(chip.descanso_ate).getTime() - Date.now())}</Badge>)
  // timer editável por chip (Desconectados / Restrição) — sempre o primeiro selo
  if (TIMER_STATUSES.includes(chip.status)) out.unshift(<ChipTimer key="timer" chip={chip} />)
  return out.length ? <div className={className ?? 'flex flex-wrap gap-1.5'}>{out}</div> : null
}

export default function ChipCard({ chip, compact }) {
  const { derived } = useStore()
  const flows = useFlows()
  const st = STATUS[chip.status]
  return (
    <div onClick={() => flows.openDetail(chip)} role="button" tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && flows.openDetail(chip)}
      className={cx('group rounded-2xl bg-white/[.03] hover:bg-white/[.06] ring-1 ring-white/10 p-3 cursor-pointer transition border-l-4',
        st.border)}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 min-w-0"><span className="font-semibold text-sm truncate">{chip.nickname || fmtPhone(chip.number)}</span><StrongTag chip={chip} /></div>
          <div className="text-xs text-slate-400 font-mono truncate">{fmtPhone(chip.number)}</div>
          <EmailDoChip chip={chip} />
        </div>
        <span className={cx('text-[10px] font-semibold rounded-md px-1.5 py-0.5 shrink-0',
          chip.platform === 'Chip Flow' ? 'ring-1 ring-white/30 text-neutral-200'
            : !OPERATIONS.some((o) => o.label === sourceOf(chip)) ? 'border border-dashed border-white/25 text-neutral-400'
            : /UGW/.test(sourceOf(chip)) ? 'bg-neutral-700 text-white' : 'bg-white text-black')}>{sourceOf(chip)}</span>
      </div>
      {!compact && (chip.offer || chip.device) && (
        <div className="text-xs text-slate-400 mt-1.5 space-y-0.5">
          {chip.offer && <div className="truncate">🎯 {chip.offer}</div>}
          {chip.device && <div className="truncate">📱 {chip.device}{chip.slot ? ` · ${chip.slot}` : ''}{chip.carrier ? ` · ${chip.carrier}` : ''}</div>}
        </div>
      )}
      {/* observação aparece direto no card, sem precisar abrir */}
      {chip.notes?.trim() && (
        <div className="mt-1.5 rounded-lg bg-red-500/[.07] px-2 py-1 text-xs text-slate-300 whitespace-pre-line line-clamp-3" title={'Problemas: ' + chip.notes}>⚠ {chip.notes.trim()}</div>
      )}
      {chip.caracteristicas?.trim() && (
        <div className="mt-1 rounded-lg bg-sky-500/[.07] px-2 py-1 text-xs text-slate-300 whitespace-pre-line line-clamp-2" title={'Características: ' + chip.caracteristicas}>★ {chip.caracteristicas.trim()}</div>
      )}
      <div className="mt-2"><ChipBadges chip={chip} /></div>
      {chip.assignee_id && <div className="text-[11px] text-slate-500 mt-1.5">👤 {derived.memberName(chip.assignee_id)}</div>}
      <ActionButtons chip={chip} className="mt-2.5" />
    </div>
  )
}
