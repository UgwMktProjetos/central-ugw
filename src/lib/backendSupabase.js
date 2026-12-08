import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY
export const supabase = url && key ? createClient(url, key) : null

const TABLES = ['chips', 'events', 'templates', 'swaps', 'settings', 'team_members']

function authMsg(e) {
  const m = String(e?.message ?? e)
  if (/invalid login credentials/i.test(m)) return 'E-mail ou senha incorretos.'
  if (/already registered|already been registered|user_already_exists/i.test(m)) return 'Esse e-mail já tem conta. Toque em "Entrar".'
  if (/password should be at least|weak/i.test(m)) return 'A senha precisa ter pelo menos 6 caracteres.'
  if (/rate limit/i.test(m)) return 'Muitas tentativas seguidas. Espere um minuto e tente de novo.'
  if (/email.*invalid|invalid.*email/i.test(m)) return 'E-mail inválido.'
  return m
}

async function q(p) {
  const { data, error } = await p
  if (error) throw new Error(error.message)
  return data
}

export const supabaseBackend = {
  mode: 'supabase',
  async getSession() {
    const { data } = await supabase.auth.getSession()
    const u = data.session?.user
    return u ? { id: u.id, email: u.email } : null
  },
  onAuth(cb) {
    const { data } = supabase.auth.onAuthStateChange((_e, s) => cb(s?.user ? { id: s.user.id, email: s.user.email } : null))
    return () => data.subscription.unsubscribe()
  },
  // Login com e-mail + senha: nenhum e-mail é enviado (o Supabase grátis só manda 2 por hora)
  async signIn(email, password) {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) throw new Error(authMsg(error))
    return { ok: true }
  },
  async signUp(email, password) {
    const { data, error } = await supabase.auth.signUp({ email, password })
    if (error) throw new Error(authMsg(error))
    // "Confirm email" desligado no Supabase → a sessão já vem pronta
    if (!data.session) throw new Error('Conta criada, mas o Supabase pediu confirmação por e-mail. Avise o Vinícius.')
    return { ok: true }
  },
  // "Esqueci minha senha": o Supabase manda um link; ao abrir, a pessoa entra e o app pede a senha nova (?recuperar=1)
  async resetPassword(email) {
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + window.location.pathname + '?recuperar=1' })
    if (error) throw new Error(authMsg(error))
  },
  async setPassword(password) {
    const { error } = await supabase.auth.updateUser({ password })
    if (error) throw new Error(authMsg(error))
  },
  async signOut() { await supabase.auth.signOut() },
  async joinTeam(code, name) {
    return q(supabase.rpc('join_team', { code: code ?? '', display_name: name ?? '' }))
  },
  async isMember() {
    const { data: { user } } = await supabase.auth.getUser()
    const r = await q(supabase.from('team_members').select('user_id').eq('user_id', user.id))
    return r.length > 0
  },
  async loadTable(t) {
    switch (t) {
      case 'chips': return q(supabase.from('chips').select('*').order('created_at'))
      case 'events': return q(supabase.from('events').select('*').order('created_at', { ascending: false }).limit(10000))
      case 'templates': return q(supabase.from('templates').select('*').order('created_at'))
      case 'swaps': return q(supabase.from('swaps').select('*').order('created_at', { ascending: false }))
      case 'settings': return q(supabase.from('settings').select('*').eq('id', 1).single())
      case 'team_members': return q(supabase.from('team_members').select('*').order('joined_at'))
    }
  },
  async loadAll() {
    const [chips, events, templates, swaps, settings, members] = await Promise.all(TABLES.map((t) => this.loadTable(t)))
    return { chips, events, templates, swaps, settings, members }
  },
  subscribe(fn) {
    const ch = supabase.channel('cc-realtime')
    TABLES.forEach((t) => ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, (payload) => fn(t, payload)))
    ch.subscribe()
    return () => supabase.removeChannel(ch)
  },
  async insertChip(data) { return q(supabase.from('chips').insert(data).select().single()) },
  /** inserção em lote (importação de planilha) — o trigger grava o "Cadastro" de cada um no histórico */
  async insertChips(list) {
    const out = []
    for (let i = 0; i < list.length; i += 200) out.push(...(await q(supabase.from('chips').insert(list.slice(i, i + 200)).select())))
    return out
  },
  async updateChip(id, patch) { return q(supabase.from('chips').update(patch).eq('id', id).select().single()) },
  async deleteChip(id) { return q(supabase.from('chips').delete().eq('id', id)) },
  async insert(table, row) {
    if (table === 'events') {
      const { data: { user } } = await supabase.auth.getUser()
      const m = await q(supabase.from('team_members').select('name').eq('user_id', user.id).single())
      row = { actor_id: user.id, actor_name: m?.name ?? 'Sócio', ...row }
    }
    return q(supabase.from(table).insert(row).select().single())
  },
  async update(table, id, patch) { return q(supabase.from(table).update(patch).eq('id', id)) },
  async remove(table, id) { return q(supabase.from(table).delete().eq('id', id)) },
  async updateMe(patch) {
    const { data: { user } } = await supabase.auth.getUser()
    return q(supabase.from('team_members').update(patch).eq('user_id', user.id))
  },
  async rotateInvite() { return q(supabase.rpc('rotate_invite_code')) },
  async savePushSubscription(sub) {
    const { data: { user } } = await supabase.auth.getUser()
    const j = sub.toJSON()
    return q(supabase.from('push_subscriptions').upsert({ endpoint: j.endpoint, user_id: user.id, p256dh: j.keys.p256dh, auth: j.keys.auth }))
  },
}
