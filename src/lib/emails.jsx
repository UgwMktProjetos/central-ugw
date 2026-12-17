// Painel "E-mails": endereços gerados num domínio próprio + caixa de entrada única (tabelas em supabase/sql/23_emails.sql).
// Enquanto o banco não tiver as tabelas (prévia), tudo fica neste navegador com dados de exemplo.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { supabase } from './backendSupabase'
import { IS_DEMO, useStore } from './store'
import { uid } from './utils'
import { aplicarMudanca } from './aoVivo'

const TABLES = ['email_dominios', 'email_caixas', 'email_mensagens']
const LOCAL_KEY = 'cc-emails-previa-v1'
// Economia de tráfego do Supabase: a lista vem sem o HTML (é a parte mais pesada de cada e-mail).
// O HTML só vem dos e-mails recentes que podem ter link de confirmação, e de um e-mail quando ele é aberto sem texto.
const COLUNAS_MSG = 'id, caixa_id, para, de, de_nome, assunto, texto, codigo, plataforma, lido, recebido_em, created_at'
const TALVEZ_LINK = ['assunto.ilike.*confirm*', 'assunto.ilike.*verif*', 'assunto.ilike.*ativ*', 'assunto.ilike.*activ*',
  'texto.ilike.*confirm*', 'texto.ilike.*verif*', 'texto.ilike.*ativar*', 'texto.ilike.*activate*', 'de.ilike.*forwarding*'].join(',')

// ------------------------------------------------------------------ código e plataforma
export const PLATAFORMAS = {
  meta: { label: 'Meta', icon: 'ⓕ', tone: 'sky' },
  whatsapp: { label: 'WhatsApp', icon: '✆', tone: 'green' },
  outro: { label: 'Outro', icon: '✉', tone: 'slate' },
}

export function plataformaDe(de = '', assunto = '') {
  const s = (de + ' ' + assunto).toLowerCase()
  if (/whatsapp/.test(s)) return 'whatsapp'
  if (/facebook|facebookmail|instagram|meta\.com|\bmeta\b/.test(s)) return 'meta'
  return 'outro'
}

// links no texto: os números dentro deles (ex.: support.google.com/mail/answer/10957) não são código
const RE_LINK = /\bhttps?:\/\/[^\s<>"'`]+|\bwww\.[^\s<>"'`]+/gi
const semLinks = (s = '') => String(s ?? '').replace(RE_LINK, ' ')

/** acha o código de confirmação no assunto / texto (Meta manda "FB-12345", WhatsApp "123-456", outros 4 a 8 dígitos) */
export function acharCodigo(assunto = '', texto = '') {
  assunto = semLinks(assunto); texto = semLinks(texto)
  const tudo = `${assunto}\n${texto}`
  const limpa = (c) => c.replace(/[\s-]/g, '')
  let m = tudo.match(/\bFB-(\d{5,8})\b/)
  if (m) return m[1]
  m = tudo.match(/(c[oó]digo|code|c[oó]d\.?|pin)[^0-9\n]{0,60}(\d{3}[ -]\d{3}|\d{4,8})\b/i)
  if (m) return limpa(m[2])
  m = assunto.match(/\b(\d{3}[ -]\d{3}|\d{4,8})\b/)
  if (m) return limpa(m[1])
  m = texto.match(/\b(\d{3}-\d{3}|\d{6})\b/)
  return m ? limpa(m[1]) : null
}

const desfazHtml = (u) => u.replace(/&amp;/g, '&').replace(/&#61;|&#x3d;/gi, '=')
/** todos os links do texto e dos href do HTML, sem pontuação no fim */
function linksDe(texto = '', html = '') {
  const daqui = String(texto ?? '').match(RE_LINK) ?? []
  const hrefs = [...String(html ?? '').matchAll(/href\s*=\s*["']([^"']+)["']/gi)].map((x) => desfazHtml(x[1]))
  return [...daqui, ...hrefs].map((u) => u.replace(/[.,;:!?)\]}>]+$/, '')).filter((u) => /^https?:\/\//i.test(u))
}

/** link para confirmar (o Gmail manda só um link, sem código, para liberar o encaminhamento) */
export function acharLink(assunto = '', texto = '', html = '') {
  const links = linksDe(texto, html)
  // encaminhamento do Gmail: mail-settings.google.com/mail/vf-... (ou mail.google.com/mail/vf-...)
  const gmail = links.find((u) => /^https:\/\/(mail-settings|mail|isolated\.mail)\.google\.com\/mail\/(u\/\d+\/)?vf-/i.test(u))
  if (gmail) return gmail
  // outros: só se o e-mail fala em confirmar e o link também tem cara de confirmação
  if (!/confirm|verifi|verify|ativar|activate/i.test(`${assunto}\n${semLinks(texto)}`)) return null
  return links.find((u) => /confirm|verif|activate|ativar/i.test(u.replace(/^https?:\/\/[^/]+/, ''))) ?? null
}

// ------------------------------------------------------------------ nomes com cara de gente
const NOMES = ['ana', 'mariana', 'juliana', 'camila', 'fernanda', 'beatriz', 'larissa', 'amanda', 'bruna', 'leticia', 'carolina', 'gabriela', 'patricia', 'aline', 'renata', 'vanessa', 'tatiane', 'priscila', 'daniela', 'luana',
  'lucas', 'gabriel', 'rafael', 'bruno', 'felipe', 'gustavo', 'thiago', 'rodrigo', 'diego', 'leonardo', 'matheus', 'pedro', 'vinicius', 'eduardo', 'marcelo', 'andre', 'ricardo', 'fabio', 'leandro', 'caio']
const SOBRENOMES = ['silva', 'santos', 'oliveira', 'souza', 'rodrigues', 'ferreira', 'alves', 'pereira', 'lima', 'gomes', 'costa', 'ribeiro', 'martins', 'carvalho', 'almeida', 'lopes', 'soares', 'fernandes', 'vieira', 'barbosa',
  'rocha', 'dias', 'nascimento', 'andrade', 'moreira', 'nunes', 'marques', 'machado', 'mendes', 'freitas', 'cardoso', 'ramos', 'goncalves', 'santana', 'teixeira', 'araujo', 'pinto', 'campos', 'moura', 'cavalcanti']
const pick = (a) => a[Math.floor(Math.random() * a.length)]
const num = (min, max) => String(Math.floor(min + Math.random() * (max - min + 1)))

export function nomeAleatorio() {
  const n = pick(NOMES), s = pick(SOBRENOMES), s2 = pick(SOBRENOMES)
  const formas = [
    () => `${n}.${s}${num(10, 99)}`,
    () => `${n}${s}${num(1, 999)}`,
    () => `${n}_${s}`,
    () => `${n}.${s}.${s2}`,
    () => `${n[0]}${s}${num(70, 2005)}`,
    () => `${n}${num(80, 2004)}`,
  ]
  return pick(formas)()
}

/** só letras minúsculas, números, ponto, traço e _ ; sem ponto no começo/fim */
export const limparLocal = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9._-]/g, '').replace(/^[._-]+|[._-]+$/g, '').replace(/\.{2,}/g, '.')

// ------------------------------------------------------------------ armazenamento
async function q(p) { const { data, error } = await p; if (error) throw error; return data }
const isMissingTable = (e) => /does not exist|schema cache|PGRST205|42P01|column .*emails/i.test(String(e?.message ?? e))

function makeRemote() {
  return {
    local: false,
    async load(t) {
      if (t !== 'email_mensagens') return q(supabase.from(t).select('*').order('created_at'))
      const desde = new Date(Date.now() - 2 * 86_400_000).toISOString()
      const [lista, comHtml] = await Promise.all([
        q(supabase.from(t).select(COLUNAS_MSG).order('recebido_em', { ascending: false }).limit(1000)),
        q(supabase.from(t).select('id, html').gte('recebido_em', desde).not('html', 'is', null).or(TALVEZ_LINK).limit(60)),
      ])
      const html = new Map(comHtml.map((x) => [x.id, x.html]))
      return lista.map((m) => (html.has(m.id) ? { ...m, html: html.get(m.id) } : m))
    },
    async html(id) {
      const r = await q(supabase.from('email_mensagens').select('html').eq('id', id).maybeSingle())
      return r?.html ?? ''
    },
    subscribe(fn) {
      const ch = supabase.channel('emails-realtime')
      TABLES.forEach((t) => ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, (payload) => fn(t, payload)))
      ch.subscribe()
      return () => supabase.removeChannel(ch)
    },
    insert: (t, rows) => q(supabase.from(t).insert(rows).select()),
    update: (t, id, patch) => q(supabase.from(t).update(patch).eq('id', id)),
    updateMany: (t, ids, patch) => q(supabase.from(t).update(patch).in('id', ids)),
    remove: (t, id) => q(supabase.from(t).delete().eq('id', id)),
    setAccess: (target, allow) => q(supabase.rpc('set_emails_access', { target, allow })),
  }
}

function localLoad() {
  try { const db = JSON.parse(localStorage.getItem(LOCAL_KEY)); if (db) return db } catch { /* nada */ }
  const db = exemplo(); localSave(db); return db
}
function localSave(db) { try { localStorage.setItem(LOCAL_KEY, JSON.stringify(db)) } catch { /* sem storage */ } }

function makeLocal() {
  const listeners = new Set()
  const fire = (t) => listeners.forEach((fn) => fn(t))
  const now = () => new Date().toISOString()
  return {
    local: true,
    async load(t) { return structuredClone(localLoad()[t] ?? []) },
    subscribe(fn) {
      listeners.add(fn)
      const onStorage = (e) => { if (e.key === LOCAL_KEY) fire('*') }
      window.addEventListener('storage', onStorage)
      return () => { listeners.delete(fn); window.removeEventListener('storage', onStorage) }
    },
    async insert(t, rows) {
      const db = localLoad()
      const list = [].concat(rows)
      if (t === 'email_caixas') for (const r of list) if (db.email_caixas.some((c) => c.endereco === r.endereco)) throw new Error(`${r.endereco} já existe`)
      if (t === 'email_dominios') for (const r of list) if (db.email_dominios.some((c) => c.dominio === r.dominio)) throw new Error(`${r.dominio} já está ligado`)
      const out = list.map((r) => ({ id: uid(), created_at: now(), ...(t === 'email_mensagens' ? { lido: false, recebido_em: now() } : {}), ...(t === 'email_caixas' ? { arquivado: false } : {}), ...r }))
      db[t] = [...db[t], ...out]; localSave(db); fire(t); return out
    },
    async update(t, id, patch) { const db = localLoad(); db[t] = db[t].map((r) => (r.id === id ? { ...r, ...patch } : r)); localSave(db); fire(t) },
    async updateMany(t, ids, patch) { const s = new Set(ids); const db = localLoad(); db[t] = db[t].map((r) => (s.has(r.id) ? { ...r, ...patch } : r)); localSave(db); fire(t) },
    async remove(t, id) { const db = localLoad(); db[t] = db[t].filter((r) => r.id !== id); localSave(db); fire(t) },
    async setAccess() { throw new Error('Na prévia o acesso aos e-mails ainda não é salvo no banco.') },
    async reset() { localStorage.removeItem(LOCAL_KEY); fire('*') },
  }
}

// ------------------------------------------------------------------ contexto
const Ctx = createContext(null)
export const useEmails = () => useContext(Ctx)

/** número do chip pelo nome ("TIM 07 - 1683" → 7, "CHIP 115" → 115) */
export const numeroDoChip = (chip) => { const m = String(chip?.nickname ?? '').match(/(?:TIM|CHIP|CEL|VIVO|CLARO|OI)\s*0*(\d{1,4})/i); return m ? Number(m[1]) : null }
/** faixas de chips do e-mail: até duas (ex.: 1–10 e 121–125) → [[1, 10], [121, 125]] */
export const faixasDe = (c) => [[c.faixa_de, c.faixa_ate], [c.faixa2_de, c.faixa2_ate]].filter(([de]) => de != null).map(([de, ate]) => [de, ate ?? de])
export const naFaixa = (c, n) => n != null && faixasDe(c).some(([de, ate]) => n >= de && n <= ate)
/** E-mail planejado do chip: a caixa ligada direto a ele, ou a caixa cuja faixa (ex.: Chips 1–10) inclui o número dele */
export function emailDoChip(caixas, chip) {
  const ativas = (caixas ?? []).filter((c) => !c.arquivado)
  const direto = ativas.find((c) => c.chip_id === chip?.id)
  if (direto) return direto
  const n = numeroDoChip(chip)
  if (n == null) return null
  return ativas.find((c) => naFaixa(c, n)) ?? null
}

/** quem pode ver os e-mails (o banco confere de novo com is_emails()) */
export function emailsAccess(me) {
  if (IS_DEMO || !supabase) return true
  if (!me) return false
  if (me.emails === undefined) return true // tabelas ainda não criadas: cai na prévia local
  return me.role === 'dono' || me.emails === true
}

export function EmailsProvider({ children }) {
  const { derived, toast } = useStore()
  const allowed = emailsAccess(derived?.me)
  const [store, setStore] = useState(() => (IS_DEMO || !supabase ? makeLocal() : makeRemote()))
  const [raw, setRaw] = useState(null)

  const reload = useCallback(async (t) => {
    const list = !t || t === '*' ? TABLES : [t]
    try {
      const res = await Promise.all(list.map((x) => store.load(x)))
      setRaw((d) => ({ ...(d ?? {}), ...Object.fromEntries(list.map((x, i) => [x, res[i]])) }))
    } catch (e) {
      if (!store.local && isMissingTable(e)) setStore(makeLocal())
      else toast?.(e.message || String(e), 'err', 6000)
    }
  }, [store, toast])

  useEffect(() => {
    if (!allowed) return
    reload()
    const timers = {}
    const recarregar = (t) => { clearTimeout(timers[t]); timers[t] = setTimeout(() => reload(t), 150) }
    // tempo real: aplica só o e-mail que chegou ou mudou, sem baixar a caixa toda de novo
    return store.subscribe((t, payload) => {
      if (!payload) return recarregar(t)
      setRaw((d) => {
        const l = d?.[t] ? aplicarMudanca(d[t], payload, { novasNoFim: t !== 'email_mensagens' }) : null
        if (!l) { queueMicrotask(() => recarregar(t)); return d }
        return { ...d, [t]: l }
      })
    })
  }, [allowed, store, reload])

  const em = useMemo(() => {
    if (!raw || TABLES.some((t) => !raw[t])) return null
    // código e link calculados de novo aqui: corrige mensagens antigas (ex.: número de um link do Google lido como código)
    const msgs = raw.email_mensagens.map((m) => {
      const temTexto = m.texto || m.assunto
      const link = acharLink(m.assunto, m.texto, m.html)
      const codigo = temTexto ? acharCodigo(m.assunto, m.texto) : m.codigo
      return { ...m, codigo, link }
    }).sort((a, b) => b.recebido_em.localeCompare(a.recebido_em))
    const porEndereco = {}
    for (const m of msgs) (porEndereco[m.para] ??= []).push(m)
    return { dominios: raw.email_dominios, caixas: raw.email_caixas, mensagens: msgs, porEndereco }
  }, [raw])

  const run = useCallback(async (fn, ok) => {
    try { const r = await fn(); if (ok) toast(ok); return r }
    catch (e) { toast(e.message || String(e), 'err', 6000); throw e }
  }, [toast])

  const act = useMemo(() => ({
    gerar: (rows, ok) => run(() => store.insert('email_caixas', rows).then((r) => { reload('email_caixas'); return r }), ok),
    atualizarCaixa: (id, patch, ok = 'Salvo') => run(() => store.update('email_caixas', id, patch).then(() => reload('email_caixas')), ok),
    excluirCaixa: (id) => run(() => store.remove('email_caixas', id).then(() => reload('email_caixas')), 'E-mail excluído'),
    addDominio: (dominio) => run(() => store.insert('email_dominios', [{ dominio }]).then(() => reload('email_dominios')), 'Domínio adicionado'),
    atualizarDominio: (id, patch) => run(() => store.update('email_dominios', id, patch).then(() => reload('email_dominios'))),
    excluirDominio: (id) => run(() => store.remove('email_dominios', id).then(() => reload('email_dominios')), 'Domínio removido'),
    marcarLido: (ids, lido = true) => ids.length && run(() => store.updateMany('email_mensagens', ids, { lido }).then(() => {
      if (store.local) return reload('email_mensagens')
      const s = new Set(ids) // muda aqui mesmo, sem baixar a caixa toda de novo
      setRaw((d) => (d?.email_mensagens ? { ...d, email_mensagens: d.email_mensagens.map((m) => (s.has(m.id) ? { ...m, lido } : m)) } : d))
    })),
    excluirMsg: (id) => run(() => store.remove('email_mensagens', id).then(() => {
      if (store.local) return reload('email_mensagens')
      setRaw((d) => (d?.email_mensagens ? { ...d, email_mensagens: d.email_mensagens.filter((m) => m.id !== id) } : d))
    }), 'Mensagem apagada'),
    /** o HTML de um e-mail que chegou sem texto (a lista vem sem HTML, para gastar menos) */
    carregarHtml: async (id) => {
      if (!store.html) return
      try {
        const html = await store.html(id)
        setRaw((d) => (d?.email_mensagens ? { ...d, email_mensagens: d.email_mensagens.map((m) => (m.id === id ? { ...m, html } : m)) } : d))
      } catch { /* sem internet: tenta de novo ao abrir */ }
    },
    setAccess: (target, allow) => run(() => store.setAccess(target, allow), allow ? 'E-mails liberados' : 'Acesso aos e-mails retirado'),
    /** prévia: finge que chegou um e-mail com código nesse endereço */
    simular: (caixa) => run(() => store.insert('email_mensagens', [mensagemExemplo(caixa, 0)]).then(() => reload('email_mensagens')), 'Chegou um e-mail de teste'),
    resetPrevia: () => run(() => store.reset().then(() => reload()), 'Prévia zerada'),
  }), [run, store, reload])

  const value = useMemo(() => ({ allowed, em, act, local: store.local }), [allowed, em, act, store.local])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

// ------------------------------------------------------------------ exemplo (só na prévia)
const DOMINIO_EX = 'seudominio.com'
function mensagemExemplo(caixa, minutosAtras) {
  const cod6 = num(100000, 999999), cod5 = num(10000, 99999)
  const tipos = [
    { de: 'security@facebookmail.com', de_nome: 'Facebook', assunto: `FB-${cod5} é seu código de confirmação`, texto: `Olá,\n\nAlguém tentou criar uma conta do Facebook com este e-mail. Use este código para confirmar:\n\nFB-${cod5}\n\nSe não foi você, ignore este e-mail.\n\nObrigado,\nEquipe do Facebook` },
    { de: 'notification@facebookmail.com', de_nome: 'Meta for Business', assunto: 'Confirme seu e-mail no Gerenciador de Negócios', texto: `Seu código de confirmação é ${cod6}.\n\nDigite este código no Meta Business Suite para confirmar o e-mail da sua empresa.` },
    { de: 'security@mail.instagram.com', de_nome: 'Instagram', assunto: `${cod6.slice(0, 3)} ${cod6.slice(3)} é seu código do Instagram`, texto: `Oi,\n\nUse o código ${cod6.slice(0, 3)} ${cod6.slice(3)} para confirmar seu e-mail.\n\nInstagram` },
    { de: 'noreply@whatsapp.com', de_nome: 'WhatsApp', assunto: 'Código de verificação do WhatsApp', texto: `Seu código do WhatsApp: ${cod6.slice(0, 3)}-${cod6.slice(3)}\n\nNão compartilhe esse código com ninguém.` },
    { de: 'business@whatsapp.com', de_nome: 'WhatsApp Business', assunto: 'Confirme o e-mail da sua conta comercial', texto: `Para confirmar o e-mail da sua conta do WhatsApp Business, digite o código ${cod6}.\n\nEle expira em 10 minutos.` },
  ]
  const t = pick(tipos)
  const quando = new Date(Date.now() - minutosAtras * 60_000).toISOString()
  return { id: uid(), caixa_id: caixa.id, para: caixa.endereco, ...t, codigo: acharCodigo(t.assunto, t.texto), plataforma: plataformaDe(t.de, t.assunto), lido: minutosAtras > 30, recebido_em: quando, created_at: quando }
}

function exemplo() {
  const agora = Date.now()
  const iso = (minAtras) => new Date(agora - minAtras * 60_000).toISOString()
  const locais = ['mariana.souza84', 'lucas.ferreira27', 'camila_rocha', 'rafael.alves.lima', 'bsantos1998', 'juliana2001', 'thiago.martins52', 'fernanda.dias.costa']
  const caixas = locais.map((l, i) => ({ id: uid(), endereco: `${l}@${DOMINIO_EX}`, dominio: DOMINIO_EX, chip_id: null, obs: i === 0 ? 'BM principal' : null, arquivado: false, created_at: iso(60 * 24 * (8 - i)) }))
  const mensagens = []
  const tempos = [2, 9, 26, 55, 80, 140, 200, 320, 600, 900, 1300, 1700, 2600, 3900]
  tempos.forEach((m, i) => mensagens.push(mensagemExemplo(caixas[i % 6], m)))
  // um e-mail sem código (aviso comum) e um para endereço que não foi gerado aqui
  mensagens.push({ id: uid(), caixa_id: caixas[1].id, para: caixas[1].endereco, de: 'advertise-noreply@support.facebook.com', de_nome: 'Meta Ads', assunto: 'Sua conta de anúncios foi criada', texto: 'Parabéns! Sua conta de anúncios está pronta. Acesse o Gerenciador de Anúncios para criar sua primeira campanha.', codigo: null, plataforma: 'meta', lido: true, recebido_em: iso(400), created_at: iso(400) })
  // confirmação de encaminhamento do Gmail: só um link, sem código
  const gTexto = `Para permitir que ${caixas[2].endereco.split('@')[0]}@gmail.com encaminhe e-mails automaticamente para o seu endereço, clique no link abaixo para confirmar a solicitação:\n\nhttps://mail-settings.google.com/mail/vf-%5BANGjdJ8exemplo%5D-exemplo123\n\nSe o link não funcionar, copie e cole numa janela nova do navegador.\n\nSe você não aprovar esta solicitação, não é preciso fazer nada. Saiba mais em https://support.google.com/mail/answer/10957\n\nEquipe do Gmail`
  mensagens.push({ id: uid(), caixa_id: caixas[2].id, para: caixas[2].endereco, de: 'forwarding-noreply@google.com', de_nome: 'Equipe do Gmail', assunto: `(#7213048856) Confirmação de encaminhamento do Gmail - Receber e-mails de ${caixas[2].endereco.split('@')[0]}@gmail.com`, texto: gTexto, codigo: '10957', plataforma: 'outro', lido: false, recebido_em: iso(5), created_at: iso(5) })
  mensagens.push({ id: uid(), caixa_id: null, para: `contato@${DOMINIO_EX}`, de: 'noreply@whatsapp.com', de_nome: 'WhatsApp', assunto: 'Código de verificação do WhatsApp', texto: 'Seu código do WhatsApp: 552-901', codigo: '552901', plataforma: 'whatsapp', lido: false, recebido_em: iso(45), created_at: iso(45) })
  return {
    email_dominios: [{ id: uid(), dominio: DOMINIO_EX, ativo: true, created_at: iso(60 * 24 * 10) }],
    email_caixas: caixas,
    email_mensagens: mensagens,
  }
}

/** E-mail(s) vinculado(s) ao chip — linha pequena abaixo do número. Só aparece para quem tem acesso aos e-mails. Clique copia. */
export function EmailDoChip({ chip, className = '' }) {
  const ctx = useContext(Ctx)
  const { toast } = useStore()
  const lista = ctx?.allowed && ctx.em ? ctx.em.caixas.filter((c) => c.chip_id === chip?.id && !c.arquivado) : []
  if (!lista.length) return null
  const copiar = async (e, txt) => {
    e.stopPropagation()
    try { await navigator.clipboard.writeText(txt) } catch { /* sem permissão: ignora */ }
    toast?.('E-mail copiado ✓')
  }
  return (
    <div className={'text-[11px] text-sky-300/80 truncate font-sans ' + className}>
      {lista.map((c, i) => (
        <span key={c.id} role="button" tabIndex={0} onClick={(e) => copiar(e, c.endereco)} onKeyDown={(e) => e.key === 'Enter' && copiar(e, c.endereco)} title="Copiar e-mail" className="cursor-pointer hover:text-sky-200 hover:underline">
          {i ? ' · ' : '✉ '}{c.endereco}
        </span>
      ))}
    </div>
  )
}

// ------------------------------------------------------------------ aviso de código em qualquer tela
const AVISO_MIN = 15 // código do WhatsApp chegado há mais que isso não aparece mais no aviso
const so8 = (s) => String(s ?? '').replace(/\D/g, '').slice(-8)

/** Cartão flutuante (canto da tela) com o código do WhatsApp que acabou de chegar: copia sem sair da tela atual. */
export function AvisoCodigos({ esconder = false, onAbrir }) {
  const ctx = useContext(Ctx)
  const { data, toast } = useStore()
  const [fechados, setFechados] = useState(() => new Set())
  const [agora, setAgora] = useState(() => Date.now())
  const [vistos] = useState(() => new Set()) // ids que já tocaram o som
  useEffect(() => { const t = setInterval(() => setAgora(Date.now()), 20_000); return () => clearInterval(t) }, [])

  const lista = useMemo(() => {
    if (!ctx?.allowed || !ctx.em) return []
    return ctx.em.mensagens
      .filter((m) => m.plataforma === 'whatsapp' || plataformaDe(m.de, m.assunto) === 'whatsapp')
      .filter((m) => !m.lido && !fechados.has(m.id) && agora - new Date(m.recebido_em).getTime() < AVISO_MIN * 60_000)
      .slice(0, 3)
  }, [ctx, fechados, agora])

  // som curto quando chega um código novo
  useEffect(() => {
    const novos = lista.filter((m) => !vistos.has(m.id))
    novos.forEach((m) => vistos.add(m.id))
    if (novos.length && !esconder) import('./notify').then((n) => n.playAlertSound('soft')).catch(() => {})
  }, [lista, vistos, esconder])

  if (esconder || !lista.length) return null
  const caixaDe = (m) => ctx.em.caixas.find((c) => c.id === m.caixa_id)
  // o e-mail do WhatsApp às vezes traz o número: acha o chip pelos 8 últimos dígitos
  const chipDe = (m) => {
    const dig = String(m.texto ?? '').replace(/[^\d\n ]/g, '').replace(/ (?=\d)/g, '')
    return (data?.chips ?? []).find((c) => { const n = so8(c.number); return n.length === 8 && dig.includes(n) })
  }
  const fechar = (m, lido) => {
    setFechados((s) => new Set(s).add(m.id))
    if (lido) ctx.act.marcarLido([m.id]).catch(() => {})
  }
  const copiar = async (m) => {
    try { await navigator.clipboard.writeText(m.codigo) } catch { /* sem permissão */ }
    toast?.('Código copiado ✓')
    fechar(m, true)
  }
  const minutos = (m) => Math.max(0, Math.round((agora - new Date(m.recebido_em).getTime()) / 60_000))

  return (
    <div className="fixed right-3 bottom-20 lg:bottom-4 z-40 flex flex-col gap-2 w-[300px] max-w-[calc(100vw-1.5rem)]">
      {lista.map((m) => {
        const cx = caixaDe(m); const chip = chipDe(m)
        return (
          <div key={m.id} className="rounded-2xl border border-emerald-500/40 bg-[#0d1f17]/95 backdrop-blur shadow-2xl p-3 text-sm">
            <div className="flex items-start gap-2">
              <span className="text-emerald-400 text-lg leading-none">✆</span>
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-emerald-300">Código do WhatsApp{chip ? ' · ' + chip.nickname : ''}</div>
                <div className="text-[11px] text-slate-400 truncate">{cx?.endereco ?? m.para} · {minutos(m) ? `há ${minutos(m)} min` : 'agora'}</div>
              </div>
              <button onClick={() => fechar(m, false)} title="Fechar" className="text-slate-500 hover:text-slate-200 px-1">✕</button>
            </div>
            {m.codigo ? (
              <button onClick={() => copiar(m)} title="Copiar o código"
                className="mt-2 w-full rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 py-1.5 font-mono text-xl tracking-[0.2em] text-white">
                {m.codigo.length === 6 ? m.codigo.slice(0, 3) + '-' + m.codigo.slice(3) : m.codigo}
                <span className="ml-2 font-sans text-[11px] tracking-normal text-emerald-300/80">Copiar</span>
              </button>
            ) : (
              <div className="mt-2 text-xs text-slate-300 line-clamp-2">{m.assunto}</div>
            )}
            {onAbrir && <button onClick={() => { fechar(m, false); onAbrir(m) }} className="mt-1.5 text-[11px] text-sky-300 hover:underline">Abrir na Aba E-mails</button>}
          </div>
        )
      })}
    </div>
  )
}
