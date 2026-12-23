// Pauta de Criação (Mineração → Pauta de Criação). Tabela public.criacao_docs (supabase/sql/71_pauta_criacao.sql).
// A página é a mesma Pauta que morava no claude.ai (public/pauta/index.html), aberta num iframe;
// a Central entrega para ela o banco e quem está vendo em window.__ccPauta.
// O Swipe (outro iframe) usa window.__ccCriacao para mandar o pedido direto para a Pauta e ver o andamento.
// A equipe de criação (copywriter/editora) entra só na Pauta: ver SoPauta em App.jsx.
import { supabase } from './backendSupabase'
import { IS_DEMO } from './store'

async function q(p) { const { data, error } = await p; if (error) throw new Error(error.message); return data }
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)))
const DEL = (v) => v && typeof v === 'object' && v.__delete__ === true
const DEMO_KEY = 'cc-pauta-demo-v1'

function mesclar(atual, patch) {
  const novo = { ...atual }
  for (const [k, v] of Object.entries(patch)) { if (DEL(v)) delete novo[k]; else novo[k] = clone(v) }
  return novo
}

// ---------------------------------------------------------------- banco no formato que a página já usava
function criarDb() {
  const ouvintes = new Set()
  let docs = new Map(), carregado = false, canal = null, erro = null

  const emitir = (o) => {
    if (erro) return o.err?.({ code: erro, message: erro })
    if (!carregado) return
    if (o.tipo === 'col') {
      // só os filhos diretos: 'pedidos' não traz 'pedidos/x/itens/y'
      const lista = [...docs].filter(([p]) => p.startsWith(o.prefixo + '/') && !p.slice(o.prefixo.length + 1).includes('/'))
        .map(([p, d]) => ({ id: p.slice(o.prefixo.length + 1), data: () => clone(d) }))
      o.cb({ docs: lista, metadata: { fromCache: false } })
    } else {
      const d = docs.get(o.path)
      o.cb({ exists: d !== undefined, data: () => clone(d) })
    }
  }
  const avisar = () => { for (const o of ouvintes) { try { emitir(o) } catch (e) { console.error(e) } } }

  const demo = IS_DEMO || !supabase
  const salvarDemo = () => localStorage.setItem(DEMO_KEY, JSON.stringify(Object.fromEntries(docs)))

  function ligar() {
    if (carregado || canal) return
    if (demo) {
      try { docs = new Map(Object.entries(JSON.parse(localStorage.getItem(DEMO_KEY) || '{}'))) } catch { docs = new Map() }
      carregado = true
      addEventListener('storage', (e) => { if (e.key === DEMO_KEY) { try { docs = new Map(Object.entries(JSON.parse(e.newValue || '{}'))) } catch { /* */ } avisar() } })
      return
    }
    canal = supabase.channel('criacao-docs-' + uid())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'criacao_docs' }, (p) => {
        if (p.eventType === 'DELETE') { if (p.old?.path) docs.delete(p.old.path) } else docs.set(p.new.path, p.new.data)
        avisar()
      })
      .subscribe()
    q(supabase.from('criacao_docs').select('path,data'))
      .then((rows) => { docs = new Map(rows.map((r) => [r.path, r.data])); carregado = true; avisar() })
      .catch((e) => { erro = String(e.message ?? e); avisar() })
  }
  const ouvir = (o) => { ouvintes.add(o); ligar(); emitir(o); return () => ouvintes.delete(o) }

  const doc = (path) => ({
    async set(data) {
      docs.set(path, clone(data)); avisar()
      if (demo) return salvarDemo()
      await q(supabase.from('criacao_docs').upsert({ path, data, updated_at: new Date().toISOString() }))
    },
    async update(patch) {
      const atual = docs.get(path)
      if (atual === undefined) throw new Error('Esse pedido não existe mais')
      docs.set(path, mesclar(atual, patch)); avisar()
      if (demo) return salvarDemo()
      try {
        const novo = await q(supabase.rpc('criacao_merge', { p: path, patch }))
        if (novo) { docs.set(path, novo); avisar() }
      } catch (e) { docs.set(path, atual); avisar(); throw e }
    },
    async delete() {
      const tinha = docs.get(path)
      docs.delete(path); avisar()
      if (demo) return salvarDemo()
      try { await q(supabase.from('criacao_docs').delete().eq('path', path)) } catch (e) { if (tinha !== undefined) docs.set(path, tinha); avisar(); throw e }
    },
    onSnapshot: (cb, err) => ouvir({ tipo: 'doc', path, cb, err }),
  })

  return {
    collection: (prefixo) => ({ onSnapshot: (cb, err) => ouvir({ tipo: 'col', prefixo, cb, err }) }),
    doc,
    /** pedidos atuais (para o Swipe) */
    pedidos: () => [...docs].filter(([p]) => /^pedidos\/[^/]+$/.test(p)).map(([, d]) => d),
    ouvirPedidos(cb) { return ouvir({ tipo: 'col', prefixo: 'pedidos', cb: (s) => cb(s.docs.map((d) => d.data())) }) },
  }
}

let dbUnico = null
const pegarDb = () => (dbUnico ??= criarDb())

// ---------------------------------------------------------------- quem está vendo
function criarUser({ id, podeEditar, nomeProprio }) {
  const cache = {}
  return {
    id: async () => id,
    canEdit: async () => !!podeEditar,
    async profiles(ids) {
      const faltam = ids.filter((x) => x && !(x in cache))
      if (faltam.length) {
        if (IS_DEMO || !supabase) faltam.forEach((x) => { cache[x] = x === id ? (nomeProprio || 'Você') : 'Equipe' })
        else {
          try {
            const rows = await q(supabase.rpc('criacao_nomes', { ids: faltam.filter((x) => /^[0-9a-f-]{36}$/i.test(x)) }))
            faltam.forEach((x) => { cache[x] = rows.find((r) => r.id === x)?.nome ?? '' })
          } catch { /* sem nomes: a página mostra "Alguém" */ }
        }
      }
      return Object.fromEntries(ids.map((x) => [x, { name: cache[x] ?? '' }]))
    },
  }
}

/** Entrega a Pauta (iframe) o banco e quem está vendo. Chame enquanto a Pauta estiver na tela. */
export function ligarPauta({ id, podeEditar, nome }) {
  window.__ccPauta = { db: pegarDb(), user: criarUser({ id, podeEditar, nomeProprio: nome }) }
  return () => { delete window.__ccPauta }
}

// ---------------------------------------------------------------- Swipe → Pauta
const N_PADRAO = 12
const resumoDe = (lista) => {
  const r = {}
  for (const p of lista) {
    const oid = String(p?.ofertaId ?? ''); if (!oid) continue
    const n = Math.max(1, Math.min(30, +p.n || N_PADRAO))
    let copy = 0, video = 0
    for (let i = 1; i <= n; i++) { const s = p['c' + String(i).padStart(2, '0')] || {}; if (s.copySt === 'pronta') copy++; if (s.arteSt === 'pronto') video++ }
    const a = (r[oid] ??= { pedidos: 0, n: 0, copy: 0, video: 0, finalizadas: 0 })
    a.pedidos++; a.n += n; a.copy += copy; a.video += video; if (p.concluidaEm) a.finalizadas++
  }
  return r
}

/** O Swipe usa isto para mandar o pedido e ver o andamento no card. */
export function ligarCriacaoNoSwipe({ id }) {
  const db = pegarDb()
  window.__ccCriacao = {
    async enviar(d) {
      const chave = String(d?.chave ?? '')
      const ja = chave && db.pedidos().find((p) => p.chave === chave)
      if (ja) return { id: ja.id, ja: true }
      const pid = uid()
      const refs = Array.isArray(d.refs) ? d.refs.map(String).filter((u) => /^https:\/\//i.test(u)).slice(0, 30) : []
      const criativos = Array.isArray(d.criativos) ? d.criativos.slice(0, 30).map((c) => ({
        gancho: String(c?.gancho ?? ''), copy: String(c?.copy ?? ''), link: /^https:\/\//i.test(c?.link ?? '') ? String(c.link) : '', formato: String(c?.formato ?? ''),
      })) : []
      await db.doc('pedidos/' + pid).set({
        id: pid, oferta: String(d.oferta || 'Oferta'), ofertaId: String(d.ofertaId ?? ''), briefing: String(d.briefing ?? ''),
        refs, criativos, prazo: '', chave, n: N_PADRAO, criadoEm: new Date().toISOString(), criadoPor: id ?? '', nComent: 0,
      })
      return { id: pid, ja: false }
    },
    ouvir(cb) { return db.ouvirPedidos((lista) => cb(resumoDe(lista))) },
  }
  return () => { delete window.__ccCriacao }
}

// ---------------------------------------------------------------- equipe de criação (só dono/sócios)
export const equipeCriacao = {
  async listar() {
    if (IS_DEMO || !supabase) return JSON.parse(localStorage.getItem('cc-pauta-equipe-demo') || '[]')
    return q(supabase.from('criacao_equipe').select('*').order('entrou_em'))
  },
  async convite() {
    if (IS_DEMO || !supabase) return 'demo123'
    return q(supabase.rpc('criacao_convite_atual'))
  },
  async novoConvite() {
    if (IS_DEMO || !supabase) return 'demo' + Math.random().toString(36).slice(2, 6)
    return q(supabase.rpc('rotate_criacao_convite'))
  },
  async mudar(userId, patch) {
    if (IS_DEMO || !supabase) return
    return q(supabase.from('criacao_equipe').update(patch).eq('user_id', userId))
  },
  async remover(userId) {
    if (IS_DEMO || !supabase) return
    return q(supabase.from('criacao_equipe').delete().eq('user_id', userId))
  },
}

/** Equipe de criação: entra com o código do link (?criacao=...) ou já faz parte. Devolve { nome, papel } ou null. */
export async function entrarNaCriacao() {
  if (IS_DEMO || !supabase) return null
  const code = localStorage.getItem('cc-criacao') ?? ''
  const nome = localStorage.getItem('cc-criacao-nome') ?? ''
  const papel = localStorage.getItem('cc-criacao-papel') ?? 'copy'
  const ok = await q(supabase.rpc('join_criacao', { code, display_name: nome, papel_: papel }))
  if (!ok) return null
  localStorage.removeItem('cc-criacao'); localStorage.removeItem('cc-criacao-nome'); localStorage.removeItem('cc-criacao-papel')
  const { data: { user } } = await supabase.auth.getUser()
  const eu = await q(supabase.from('criacao_equipe').select('nome,papel').eq('user_id', user.id).maybeSingle())
  return eu ?? { nome: '', papel }
}
