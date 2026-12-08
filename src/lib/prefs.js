// Preferências por usuário (filtros, colunas, campos da ficha).
// Ficam no perfil da pessoa (team_members.prefs) e valem em qualquer computador/celular em que ela entrar.
// Uma cópia local deixa a tela certa já na abertura, antes do banco responder.
import { useCallback, useEffect, useRef, useState } from 'react'
import { backend, useStore } from './store'

let latest = null // prefs mais recentes do usuário logado (junta as mudanças de várias telas)
let latestUser = null
let timer = null

export function usePref(key, def) {
  const { derived } = useStore()
  const me = derived?.me
  const uid = me?.user_id ?? null
  const server = me?.prefs ?? null
  if (uid !== latestUser) { latestUser = uid; latest = server ? { ...server } : null }
  else if (latest == null && server) latest = { ...server }
  const lsKey = `pref.${uid ?? 'anon'}.${key}`

  const [val, setVal] = useState(() => {
    if (latest && key in latest) return latest[key]
    try { const v = localStorage.getItem(lsKey); if (v != null) return JSON.parse(v) } catch { /* sem localStorage */ }
    return typeof def === 'function' ? def() : def
  })

  // o perfil chegou do banco depois da primeira tela: adota a escolha salva (uma vez)
  const adopted = useRef(false)
  useEffect(() => {
    if (!adopted.current && server && key in server) { adopted.current = true; setVal(server[key]) }
  }, [server, key])

  const valRef = useRef(val)
  valRef.current = val
  const set = useCallback((v) => {
    const next = typeof v === 'function' ? v(valRef.current) : v
    valRef.current = next
    adopted.current = true
    setVal(next)
    latest = { ...(latest ?? {}), [key]: next }
    try { localStorage.setItem(lsKey, JSON.stringify(next)) } catch { /* ok */ }
    clearTimeout(timer)
    const toSave = latest
    timer = setTimeout(() => { backend.updateMe({ prefs: toSave }).catch(() => {}) }, 700)
  }, [key, lsKey])

  return [val, set]
}
