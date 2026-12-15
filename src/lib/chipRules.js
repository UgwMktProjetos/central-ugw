// Espelho em JS dos triggers do banco (supabase/sql/01_schema.sql).
// Usado pelo modo demonstração para gerar os mesmos carimbos e eventos.
import { celularFor, DEFAULT_SETTINGS, DESCANSO_ORIGENS, isStrong, nomeComFinal, origemDescanso } from './constants'

export function eventTypeFor(from, to) {
  switch (to) {
    case 'desconectado': return 'disconnected'
    case 'banido': return 'banned'
    case 'em_analise': return 'analysis_submitted'
    case 'recuperado': return 'approved'
    case 'perdido': return from === 'em_analise' ? 'denied' : 'lost'
    case 'ativo': return from === 'em_analise' ? 'approved' : from === 'desconectado' ? 'reconnected' : 'activated'
    case 'reserva': return 'to_reserve'
    case 'restricao': return 'restricted'
    case 'estoque': return from === 'em_analise' ? 'approved' : 'to_stock'
    default: return 'edited'
  }
}

/** Aplica um patch a um chip e devolve {next, events} como o banco faria */
export function applyChipPatch(old, patch, actor, nowISO = new Date().toISOString(), settings = DEFAULT_SETTINGS) {
  const next = { ...old, ...patch, updated_at: nowISO, updated_by: actor?.id ?? null }
  // espelho do trigger chips_leona_chipflow_exclusivos: Leona (ativo) nunca carrega Chip Flow
  if (next.status === 'ativo') { if (!next.platform || next.platform === 'Chip Flow') next.platform = 'Leona'; next.chipflow_account = null }
  next.nickname = nomeComFinal(next) // espelho do trigger chips_nome_final
  if (!next.celular && next.nickname) next.celular = celularFor(next.nickname) // espelho do trigger chips_celular_faixa
  const events = []
  const base = { chip_id: old.id, number: next.number, platform: next.platform, offer: next.offer, actor_id: actor?.id ?? null, actor_name: actor?.name ?? 'Sistema', created_at: nowISO }

  if (patch.status && patch.status !== old.status) {
    // espelho do trigger chips_strong_flag: caiu sendo Chip Forte → pode usar "Reconectado"
    // (64) uma vez forte, continua forte ao voltar para o ChipFlow ou a Leona; zera em Reposição.
    // O banco também zera com Restrição + Análise, 2 Restrições ou 2 Análises em 7 dias (pelo histórico).
    const KEEP = ['desconectado', 'restricao', 'em_analise']
    next.was_strong = next.status === 'perdido' ? false
      : KEEP.includes(next.status) && !KEEP.includes(old.status) ? !!old.was_strong || isStrong(old)
        : !!old.was_strong
    next.status_changed_at = nowISO
    if (!('timer_until' in patch)) next.timer_until = null // espelho do trigger chips_clear_timer
    // espelho do trigger chips_descanso: entrou na Leona → descansa; saiu da Leona → sai do descanso
    if (!('descanso_ate' in patch)) {
      const origem = next.status === 'ativo' ? origemDescanso(old) : null
      const h = origem ? Number(settings?.[DESCANSO_ORIGENS[origem].setting] ?? DEFAULT_SETTINGS[DESCANSO_ORIGENS[origem].setting]) : 0
      if (origem && h > 0) {
        Object.assign(next, { descanso_origem: origem, descanso_desde: nowISO, descanso_ate: new Date(new Date(nowISO).getTime() + h * 3_600_000).toISOString() })
      } else if (next.status !== 'ativo') Object.assign(next, { descanso_origem: null, descanso_desde: null, descanso_ate: null })
    }
    let payload = {}
    if (next.status === 'banido') {
      next.banned_at = nowISO
      payload = { reason: next.ban_reason, note: next.ban_note }
    } else if (next.status === 'em_analise') {
      next.analysis_submitted_at = nowISO
      next.analysis_submitted_by = actor?.id ?? null
      next.analysis_attempts = (old.analysis_attempts || 0) + 1
      next.analysis_resent_at = null
      if (next.platform !== 'Chip Flow') next.leona_delete_pending = true
      payload = { attempt: next.analysis_attempts }
    } else if (next.status === 'ativo') {
      next.leona_delete_pending = false
    } else if (next.status === 'perdido') {
      next.lost_at = nowISO
    }
    if (old.status === 'em_analise' && old.analysis_submitted_at && next.status !== 'em_analise') {
      payload = { analysis_hours: Math.round(((new Date(nowISO) - new Date(old.analysis_submitted_at)) / 3600000) * 10) / 10 }
    }
    if (['ativo', 'reserva'].includes(next.status) && ['recuperado', 'perdido'].includes(old.status)) {
      next.ban_reason = null; next.ban_note = null
    }
    events.push({ ...base, type: eventTypeFor(old.status, next.status), from_status: old.status, to_status: next.status, payload })
  }
  if ('offer' in patch && (patch.offer ?? '') !== (old.offer ?? '')) {
    events.push({ ...base, type: 'offer_change', payload: { from: old.offer, to: next.offer } })
  }
  if ('last_recharge_at' in patch && patch.last_recharge_at !== old.last_recharge_at) {
    events.push({ ...base, type: 'recharge', payload: { date: next.last_recharge_at, due: next.recharge_due_at } })
  }
  if (patch.analysis_resent_at && patch.analysis_resent_at !== old.analysis_resent_at) {
    events.push({ ...base, type: 'analysis_resent', payload: {} })
  }
  if ('assignee_id' in patch && patch.assignee_id !== old.assignee_id) {
    events.push({ ...base, type: 'assignee_change', payload: { to_id: patch.assignee_id } })
  }
  return { next, events }
}
