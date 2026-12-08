// Modo demonstração: tudo salvo no navegador (localStorage), sincronizado entre abas.
// Ativado automaticamente quando VITE_SUPABASE_URL não está configurado.
import { DEFAULT_SETTINGS } from './constants'
import { applyChipPatch } from './chipRules'
import { uid } from './utils'

const KEY = 'cc-demo-v2' // v2 = app com 3 abas (dados de exemplo novos)
const SESSION_KEY = 'cc-demo-session'
const listeners = new Set()
let db = null

const DEMO_MEMBERS = [
  { user_id: 'u-voce', name: 'Você', email: 'voce@demo.local', role: 'dono' },
  { user_id: 'u-rafa', name: 'Rafa', email: 'rafa@demo.local', role: 'socio' },
  { user_id: 'u-bia', name: 'Bia', email: 'bia@demo.local', role: 'socio' },
]

function iso(daysAgo, hour = 10) {
  const d = new Date(); d.setDate(d.getDate() - daysAgo); d.setHours(hour, 0, 0, 0)
  return d.toISOString()
}

// Números dos chips de exemplo antigos (Leona 01…08, Flow 01…06). Removidos automaticamente.
const OLD_DEMO_NUMBERS = new Set([
  '5511987650001', '5511987650002', '5521998880003', '5521998880004', '5511987650005', '5511987650006', '5521998880007',
  '5511987650008', '5511987650009', '5521998880010', '5511987650011', '5511987650012', '5521998880013', '5521998880014',
])

// Começa sem nenhum chip: os números entram pela importação da planilha (e, no app real, pela Leona / Chip Flow).
function seed() {
  return {
    members: DEMO_MEMBERS,
    settings: { ...DEFAULT_SETTINGS, id: 1, invite_code: 'demo-convite-123' },
    chips: [],
    events: [],
    templates: [
      { id: uid(), title: 'Padrão — uso comercial', body: 'Olá, equipe do WhatsApp. Meu número foi banido por engano. Utilizo esta conta para atendimento a clientes que entram em contato comigo voluntariamente, respeitando os Termos de Serviço. Peço, por gentileza, a revisão e reativação da conta. Obrigado.', created_at: iso(30) },
      { id: uid(), title: 'Curto', body: 'Olá! Acredito que meu número foi suspenso por engano. Uso o WhatsApp apenas para conversar com clientes que me procuraram. Poderiam revisar, por favor?', created_at: iso(30) },
      { id: uid(), title: 'Chip novo', body: 'Olá, equipe do WhatsApp. Acabei de ativar este número e ele foi bloqueado logo no início do uso. Não enviei mensagens em massa nem spam. Solicito a revisão da conta. Obrigado.', created_at: iso(30) },
    ],
    swaps: [],
    nextEventId: 1,
  }
}

/** Tira os chips de exemplo (e o histórico deles) de dados já salvos, sem mexer no que foi importado */
function removeOldDemoChips() {
  const ids = new Set(db.chips.filter((c) => OLD_DEMO_NUMBERS.has(c.number)).map((c) => c.id))
  if (!ids.size) return false
  db.chips = db.chips.filter((c) => !ids.has(c.id))
  db.events = db.events.filter((e) => !ids.has(e.chip_id))
  db.swaps = (db.swaps ?? []).filter((w) => !ids.has(w.banned_chip_id) && !ids.has(w.replacement_chip_id))
  return true
}

/** Prévia sem planilha: alguns chips de exemplo (Leona, Descanso, Desconectados, ChipFlow) para ver as abas funcionando */
function exampleChips() {
  const h = (n) => new Date(Date.now() + n * 3_600_000).toISOString()
  const mk = (n, nick, extra) => ({ id: uid(), number: '55119900' + String(n).padStart(5, '0'), nickname: nick, analysis_attempts: 0, created_at: iso(40), updated_at: h(0), status_changed_at: iso(20), activated_at: iso(20), celular: null, ...extra })
  const L = { status: 'ativo', platform: 'Leona', operation: 'Operação UGW' }
  const V = { status: 'ativo', platform: 'Leona', operation: 'Operação Vinícius' }
  const D = (origem, desde, ate) => ({ descanso_origem: origem, descanso_desde: h(desde), descanso_ate: h(ate), status_changed_at: h(desde) })
  return [
    mk(1, 'Chip 12', { ...L, ...D('caiu', -20, 4) }),
    mk(2, 'Chip 37', { ...V, ...D('caiu', -3, 21) }),
    mk(3, 'Chip 58', { ...L, ...D('chipflow', -23.5, 0.5) }),
    mk(4, 'Chip 81', { ...V, ...D('chipflow', -26, -2) }),
    mk(5, 'Chip 120', { ...L, ...D('direto', -10, 38) }),
    mk(6, 'Chip 9', { ...V }), mk(7, 'Chip 44', { ...L }), mk(8, 'Chip 101', { ...V }),
    mk(9, 'Chip 150', { status: 'desconectado', platform: 'Leona', operation: 'Operação UGW', status_changed_at: h(-5) }),
    mk(10, 'Chip 77', { status: 'restricao', platform: 'Leona', operation: 'Operação Vinícius', status_changed_at: h(-8) }),
    mk(11, 'Chip 200', { status: 'estoque', platform: 'Chip Flow', chipflow_account: 'UGW', stage: 'aquecendo', warmup_started_at: iso(9) }),
  ]
}

function load() {
  try { db = JSON.parse(localStorage.getItem(KEY)) } catch { db = null }
  if (!db) { db = seed(); db.chips = exampleChips(); persist(false) }
  else if (removeOldDemoChips()) persist(false)
  return db
}
function persist(notify = true, tables = ['*']) {
  try { localStorage.setItem(KEY, JSON.stringify(db)) } catch { /* sem storage */ }
  if (notify) tables.forEach((t) => listeners.forEach((fn) => fn(t)))
}
window.addEventListener('storage', (e) => {
  if (e.key === KEY) { load(); listeners.forEach((fn) => fn('*')) }
})

let session = null
const authListeners = new Set()
function me() {
  const m = db.members.find((x) => x.user_id === session?.id)
  return { id: session?.id, name: m?.name ?? 'Você' }
}
function pushEvents(evts) {
  for (const e of evts) db.events.unshift({ id: db.nextEventId++, payload: {}, ...e })
}

export const demoBackend = {
  mode: 'demo',
  async getSession() {
    load()
    try { session = JSON.parse(localStorage.getItem(SESSION_KEY)) } catch { session = null }
    return session
  },
  onAuth(cb) { authListeners.add(cb); return () => authListeners.delete(cb) },
  async signIn(email) {
    load()
    const m = db.members.find((x) => x.email === email) ?? db.members[0]
    session = { id: m.user_id, email: m.email }
    localStorage.setItem(SESSION_KEY, JSON.stringify(session))
    authListeners.forEach((fn) => fn(session))
    return { demo: true }
  },
  async signUp(email) { return this.signIn(email) },
  async setPassword() { /* sem senha no modo demo */ },
  async resetPassword() { /* sem e-mail no modo demo */ },
  async signOut() {
    session = null
    localStorage.removeItem(SESSION_KEY)
    authListeners.forEach((fn) => fn(null))
  },
  async joinTeam() { return true },
  async loadAll() {
    load()
    const { nextEventId, ...rest } = db
    return structuredClone(rest)
  },
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
  async resetDemo() { localStorage.removeItem(KEY); load(); persist(true) },

  async insertChip(data) {
    const now = new Date().toISOString()
    const chip = {
      id: uid(), analysis_attempts: 0, created_at: now, updated_at: now, status_changed_at: now,
      created_by: session?.id, ...data,
    }
    if (chip.status === 'banido') chip.banned_at = now
    db.chips.push(chip)
    pushEvents([{ chip_id: chip.id, type: 'created', to_status: chip.status, number: chip.number, platform: chip.platform, offer: chip.offer, actor_id: session?.id, actor_name: me().name, created_at: now }])
    persist(true, ['chips', 'events'])
    return chip
  },
  async insertChips(list) {
    const now = new Date().toISOString()
    const out = list.map((data) => ({ id: uid(), analysis_attempts: 0, created_at: now, updated_at: now, status_changed_at: now, created_by: session?.id, ...data }))
    db.chips.push(...out)
    pushEvents(out.map((chip) => ({ chip_id: chip.id, type: 'created', to_status: chip.status, number: chip.number, platform: chip.platform, offer: chip.offer, actor_id: session?.id, actor_name: me().name, created_at: now, payload: { source: 'planilha' } })))
    persist(true, ['chips', 'events'])
    return out
  },
  async updateChip(id, patch) {
    const i = db.chips.findIndex((c) => c.id === id)
    if (i < 0) throw new Error('Chip não encontrado')
    const { next, events } = applyChipPatch(db.chips[i], patch, me(), undefined, db.settings)
    db.chips[i] = next
    pushEvents(events)
    persist(true, ['chips', 'events'])
    return next
  },
  async deleteChip(id) {
    db.chips = db.chips.filter((c) => c.id !== id)
    persist(true, ['chips'])
  },
  async insert(table, row) {
    const r = { id: uid(), created_at: new Date().toISOString(), created_by: session?.id, ...row }
    if (table === 'events') { pushEvents([{ actor_id: session?.id, actor_name: me().name, ...row, created_at: r.created_at }]) }
    else db[table].push(r)
    persist(true, [table])
    return r
  },
  async update(table, id, patch) {
    if (table === 'settings') db.settings = { ...db.settings, ...patch }
    else db[table] = db[table].map((r) => (r.id === id ? { ...r, ...patch } : r))
    persist(true, [table])
  },
  async remove(table, id) {
    db[table] = db[table].filter((r) => r.id !== id)
    persist(true, [table])
  },
  async updateMe(patch) {
    db.members = db.members.map((m) => (m.user_id === session?.id ? { ...m, ...patch } : m))
    persist(true, ['team_members'])
  },
  async rotateInvite() {
    db.settings.invite_code = Math.random().toString(36).slice(2, 12)
    persist(true, ['settings'])
    return db.settings.invite_code
  },
  async savePushSubscription() { /* sem servidor no modo demo */ },
  /** simula o monitor detectando uma queda (para testar o alerta) */
  async simulateDisconnect(id) {
    const i = db.chips.findIndex((c) => c.id === id)
    const { next, events } = applyChipPatch(db.chips[i], { status: 'desconectado' }, null)
    db.chips[i] = next
    pushEvents(events)
    persist(true, ['chips', 'events'])
  },
}
