import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { supabase, supabaseBackend } from './backendSupabase'
import { demoBackend } from './backendDemo'
import { DEFAULT_SETTINGS, inStatus, isWarming, seenToday, viewStatus } from './constants'
import { pendingOf } from './pending'
import { addDaysISO, daysSince, daysUntil, fmtPhone, todayISO, analysisHours } from './utils'
import { playAlertSound, showLocalNotification } from './notify'

export const backend = supabase ? supabaseBackend : demoBackend
export const IS_DEMO = backend.mode === 'demo'

const Ctx = createContext(null)
export const useStore = () => useContext(Ctx)

export function StoreProvider({ user, children }) {
  const [data, setData] = useState(null)
  const [toasts, setToasts] = useState([])
  const seenEvents = useRef(null)

  const toast = useCallback((msg, kind = 'ok', ms = 3500) => {
    const id = Math.random()
    setToasts((t) => [...t, { id, msg, kind }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), ms)
  }, [])

  // ---------------------------------------------------------------- carga + tempo real
  const reload = useCallback(async (table) => {
    if (!table || table === '*' || !backend.loadTable) {
      const all = await backend.loadAll()
      setData({ ...all, settings: { ...DEFAULT_SETTINGS, ...all.settings } })
      return
    }
    const rows = await backend.loadTable(table)
    const key = table === 'team_members' ? 'members' : table
    setData((d) => ({ ...d, [key]: key === 'settings' ? { ...DEFAULT_SETTINGS, ...rows } : rows }))
  }, [])

  useEffect(() => {
    reload().catch((e) => toast(e.message, 'err'))
    const timers = {}
    const unsub = backend.subscribe((table) => {
      clearTimeout(timers[table])
      timers[table] = setTimeout(() => reload(table).catch(() => {}), 150)
    })
    // garantia: mesmo se a conexão ao vivo cair (celular em segundo plano), as etiquetas se atualizam sozinhas —
    // a cada 1 min relê os chips e, ao voltar para o app, relê tudo
    const tick = setInterval(() => reload('chips').catch(() => {}), 60_000)
    const onVisible = () => { if (document.visibilityState === 'visible') reload().catch(() => {}) }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => {
      unsub(); clearInterval(tick)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [reload, toast])

  // ---------------------------------------------------------------- alertas ao vivo
  useEffect(() => {
    if (!data?.events) return
    if (!seenEvents.current) { seenEvents.current = new Set(data.events.map((e) => e.id)); return }
    const fresh = data.events.filter((e) => !seenEvents.current.has(e.id))
    fresh.forEach((e) => seenEvents.current.add(e.id))
    for (const e of fresh) {
      if (!['disconnected', 'banned'].includes(e.type)) continue
      if (Date.now() - new Date(e.created_at).getTime() > 5 * 60_000) continue
      const ban = e.type === 'banned'
      const title = ban ? '🔴 Chip BANIDO' : '🟡 Chip DESCONECTADO'
      const body = `${fmtPhone(e.number)} — ${e.platform}${e.offer ? ` — ${e.offer}` : ''} (por ${e.actor_name})`
      playAlertSound()
      showLocalNotification(title, body, `chip-${e.chip_id}`, `/?chip=${e.chip_id}`)
      toast(`${title}: ${body}`, ban ? 'err' : 'warn', 8000)
    }
  }, [data?.events, toast])

  // ---------------------------------------------------------------- ações
  // aplica na hora o chip que o banco devolveu (todas as abas, inclusive Todos os números, mudam sem esperar o tempo real)
  const applyRow = useCallback((row) => {
    if (row?.id) setData((d) => (d ? { ...d, chips: d.chips.map((c) => (c.id === row.id ? { ...c, ...row } : c)) } : d))
    return row
  }, [])
  const run = useCallback(async (fn, okMsg) => {
    try {
      const r = await fn()
      if (okMsg) toast(okMsg)
      return r
    } catch (e) {
      toast(e.message || String(e), 'err', 6000)
      throw e
    }
  }, [toast])

  const actions = useMemo(() => ({
    createChip: (d) => run(() => backend.insertChip(d), 'Chip cadastrado'),
    createChips: (list) => run(() => backend.insertChips(list)),
    updateChip: (id, p, msg = 'Salvo') => run(() => backend.updateChip(id, p).then(applyRow), msg),
    deleteChip: (id) => run(() => backend.deleteChip(id), 'Chip excluído'),
    setStatus: (id, status, extra = {}, msg) => run(() => backend.updateChip(id, { status, ...extra }).then(applyRow), msg ?? 'Status atualizado'),
    resendAnalysis: (id) => run(() => backend.updateChip(id, { analysis_resent_at: new Date().toISOString() }), 'Reenvio registrado'),
    recharge: (chip, cycle) => run(() => backend.updateChip(chip.id, { last_recharge_at: todayISO(), recharge_due_at: addDaysISO(todayISO(), cycle) }), 'Recarga registrada'),
    insert: (t, r, msg) => run(() => backend.insert(t, r), msg),
    update: (t, id, p, msg) => run(() => backend.update(t, id, p), msg),
    remove: (t, id, msg) => run(() => backend.remove(t, id), msg),
    updateSettings: (p) => run(() => backend.update('settings', 1, p), 'Configurações salvas'),
    updateMe: (p) => run(() => backend.updateMe(p), 'Perfil salvo'),
    rotateInvite: () => run(() => backend.rotateInvite(), 'Novo link gerado'),
  }), [run, applyRow])

  // ---------------------------------------------------------------- derivados
  const derived = useMemo(() => {
    if (!data) return null
    const s = data.settings
    const byStatus = {}
    // por situação de exibição: Chips Fortes e Aquecimento saem de Ativos/Estoque e têm aba própria
    for (const c of data.chips) (byStatus[viewStatus(c)] ??= []).push(c)
    // Leona (aba e número do menu) = todos os conectados na Leona, inclusive os Chips Fortes, igual à tabela Todos os Números
    byStatus.ativo = data.chips.filter((c) => inStatus(c, 'ativo'))
    const overdueAnalysis = (byStatus.em_analise ?? []).filter((c) => analysisHours(c) >= (s.analysis_alert_hours ?? 30))
    const rechargeDue = data.chips.filter((c) => c.status !== 'perdido' && c.recharge_due_at && daysUntil(c.recharge_due_at) <= s.recharge_warn_days)
      .sort((a, b) => a.recharge_due_at.localeCompare(b.recharge_due_at))
    const memberName = (id) => data.members.find((m) => m.user_id === id)?.name ?? '—'
    const me = data.members.find((m) => m.user_id === user.id)
    const pending = data.chips.map((c) => ({ c, p: pendingOf(c) })).filter((x) => x.p)
    // subiram para análise e a conexão ainda precisa ser apagada na Leona
    const leonaDelete = data.chips.filter((c) => c.leona_delete_pending && c.status !== 'perdido')
    // no Chip Flow = aquecendo (aba Aquecimento): TODOS, inclusive os que também estão em Quebra Galho / Chips Fortes
    const warming = data.chips.filter(isWarming)
    const strong = byStatus.fortes ?? []
    const quebra = byStatus.quebra_galho ?? []
    // vistos hoje (ninguém mais mexe neles hoje)
    const seen = data.chips.filter(seenToday)
    // conectados na Leona e no ChipFlow ao mesmo tempo (marcado pela função check-connections)
    const dual = data.chips.filter((c) => c.dupla_plataforma)
    return { byStatus, overdueAnalysis, rechargeDue, memberName, me, pending, leonaDelete, warming, strong, quebra, seen, dual }
  }, [data, user.id])

  const value = useMemo(() => ({ data, derived, actions, toast, user, reload }), [data, derived, actions, toast, user, reload])

  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="fixed inset-x-0 top-2 z-[100] flex flex-col items-center gap-2 px-3 pointer-events-none">
        {toasts.map((t) => (
          <div key={t.id} className={`pointer-events-auto max-w-md w-full rounded-xl px-4 py-3 text-sm shadow-2xl ring-1 backdrop-blur
            ${t.kind === 'err' ? 'bg-red-950/95 ring-red-500/50 text-red-100' : t.kind === 'warn' ? 'bg-amber-950/95 ring-amber-400/50 text-amber-100' : 'bg-slate-800/95 ring-white/10 text-slate-100'}`}>
            {t.msg}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  )
}
