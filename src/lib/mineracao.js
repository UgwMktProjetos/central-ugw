// Mineração (aba da Central): ofertas do Minerador + Swipe UGW.
// Tabelas public.mineracao_ofertas e public.swipe_docs, arquivos no bucket "swipe" (supabase/sql/69_mineracao_swipe.sql).
// A rotina das 11h (PC do Vinícius) manda o CSV pela função mineracao_importar.
// O Swipe é a mesma página que morava no claude.ai (public/swipe/index.html), aberta num iframe;
// a Central entrega para ela o banco, os arquivos e os downloads em window.__ccSwipe.
import { useCallback, useEffect, useState } from 'react'
import { supabase } from './backendSupabase'
import { IS_DEMO } from './store'

async function q(p) { const { data, error } = await p; if (error) throw new Error(error.message); return data }
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)))

// ---------------------------------------------------------------- Swipe: banco no formato que a página já usava
function criarDb() {
  const ouvintes = new Set()
  let docs = new Map(), carregado = false, canal = null, erro = null

  const emitir = (o) => {
    if (erro) return o.err?.({ code: erro })
    if (!carregado) return
    if (o.tipo === 'col') {
      const lista = [...docs].filter(([p]) => p.startsWith(o.prefixo + '/'))
        .map(([p, d]) => ({ id: p.slice(o.prefixo.length + 1), data: () => clone(d) }))
      o.cb({ docs: lista, metadata: { fromCache: false } })
    } else {
      const d = docs.get(o.path)
      o.cb({ exists: d !== undefined, data: () => clone(d) })
    }
  }
  const avisar = () => { for (const o of ouvintes) { try { emitir(o) } catch (e) { console.error(e) } } }

  function ligar() {
    if (canal) return
    canal = supabase.channel('swipe-docs-' + uid())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'swipe_docs' }, (p) => {
        if (p.eventType === 'DELETE') { if (p.old?.path) docs.delete(p.old.path) } else docs.set(p.new.path, p.new.data)
        avisar()
      })
      .subscribe()
    q(supabase.from('swipe_docs').select('path,data'))
      .then((rows) => { docs = new Map(rows.map((r) => [r.path, r.data])); carregado = true; avisar() })
      .catch((e) => { erro = String(e.message ?? e); avisar() })
  }
  const ouvir = (o) => { ouvintes.add(o); ligar(); emitir(o); return () => ouvintes.delete(o) }

  return {
    collection: (prefixo) => ({ onSnapshot: (cb, err) => ouvir({ tipo: 'col', prefixo, cb, err }) }),
    doc: (path) => ({
      async set(data) {
        docs.set(path, clone(data)); avisar()
        await q(supabase.from('swipe_docs').upsert({ path, data, updated_at: new Date().toISOString() }))
      },
      async delete() {
        docs.delete(path); avisar()
        await q(supabase.from('swipe_docs').delete().eq('path', path))
      },
      onSnapshot: (cb, err) => ouvir({ tipo: 'doc', path, cb, err }),
    }),
    fechar() { ouvintes.clear(); if (canal) supabase.removeChannel(canal); canal = null },
  }
}

function criarArquivos() {
  const bucket = () => supabase.storage.from('swipe')
  const urls = {}
  return {
    async upload(file) {
      const ext = (file.name?.match(/\.[a-z0-9]{1,5}$/i)?.[0] ?? '').toLowerCase()
      const id = uid() + ext
      await q(bucket().upload(id, file, { contentType: file.type || undefined, upsert: false }))
      return { id }
    },
    async delete(id) { await q(bucket().remove([id])); delete urls[id] },
    async url(id) {
      const c = urls[id]
      if (c && c.ate > Date.now()) return c.url
      const { data } = await bucket().createSignedUrl(id, 60 * 60 * 24)
      if (!data?.signedUrl) return null
      urls[id] = { url: data.signedUrl, ate: Date.now() + 60 * 60 * 23 * 1000 }
      return data.signedUrl
    },
  }
}

const downloads = {
  async save({ filename, data }) {
    const blob = data instanceof Blob ? data : new Blob([typeof data === 'string' ? data : JSON.stringify(data, null, 2)])
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob); a.download = filename || 'swipe'
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  },
}

/** Liga o Swipe (iframe) ao Supabase enquanto a aba estiver aberta. No modo demonstração ele guarda no navegador. */
export function useSwipeNaCentral() {
  const [pronto, setPronto] = useState(false)
  useEffect(() => {
    if (IS_DEMO || !supabase) { setPronto(true); return }
    const db = criarDb()
    window.__ccSwipe = { db, assets: criarArquivos(), downloads }
    setPronto(true)
    return () => { db.fechar(); delete window.__ccSwipe }
  }, [])
  return pronto
}

// ---------------------------------------------------------------- Minerador
const DEMO_KEY = 'cc-mineracao-demo-v2'
const DEMO = [
  { chave: 'ex1', data_coleta: new Date().toISOString().slice(0, 10), status: 'aprovada', oferta: 'Exemplo: app de receitas de crochê', nicho: 'Artesanato', tipo: 'DIRETO', subtipo: 'Quiz → Checkout', preco: 'R$ 13,90', criterio: 'A', pontuacao: 68, classificacao: 'Escalada', pagina: 'Página exemplo', link_biblioteca: 'https://www.facebook.com/ads/library/', inicio_mais_antigo_ativo: '2026-08-16', dias_no_ar: 128, anuncios_ativos_oferta: '57', duplicacoes_max: '2', busca_usada: 'receitas em pdf', funil: 'Anúncio → quiz → oferta', destino: 'quiz.exemplo.com', resumo: 'App com mais de 2.000 receitas de crochê, contador de carreiras e calculadora de preço. O anúncio leva a um quiz e depois à oferta.' },
  { chave: 'ex2', data_coleta: new Date().toISOString().slice(0, 10), status: 'aprovada', oferta: 'Exemplo: saladas no pote em PDF', nicho: 'Receitas / renda extra', tipo: 'X1', subtipo: 'X1 direto', preco: 'não identificado', criterio: 'A', pontuacao: 60, classificacao: 'Escalada', pagina: 'Página exemplo 2', resumo: 'PDF de receitas de saladas no pote para fazer e vender. A pessoa recebe no WhatsApp e paga no Pix depois.', link_biblioteca: 'https://www.facebook.com/ads/library/', dias_no_ar: 75, anuncios_ativos_oferta: '22', funil: 'Anúncio → WhatsApp' },
  { chave: 'ex3', data_coleta: new Date(Date.now() - 86400000).toISOString().slice(0, 10), status: 'observação', oferta: 'Exemplo: desafio 21 dias', nicho: 'Emagrecimento', tipo: 'não confirmado', pontuacao: 30, classificacao: 'Validada, escala baixa', pagina: 'Página exemplo 3', dias_no_ar: 20, anuncios_ativos_oferta: '4', falta: 'destino não abriu' },
]
const lerDemo = () => { try { return JSON.parse(localStorage.getItem(DEMO_KEY)) ?? DEMO } catch { return DEMO } }

export function useMinerador() {
  const [linhas, setLinhas] = useState(null)
  const [erro, setErro] = useState(null)

  const carregar = useCallback(async () => {
    if (IS_DEMO || !supabase) { setLinhas(lerDemo()); return }
    try {
      setLinhas(await q(supabase.from('mineracao_ofertas').select('*').order('data_coleta', { ascending: false }).order('pontuacao', { ascending: false, nullsFirst: false })))
      setErro(null)
    } catch (e) { setErro(String(e.message ?? e)); setLinhas([]) }
  }, [])

  useEffect(() => {
    carregar()
    if (IS_DEMO || !supabase) return
    const ch = supabase.channel('mineracao-' + uid())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'mineracao_ofertas' }, () => carregar())
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [carregar])

  /** Cria a oferta no Swipe (coluna "Ofertas Mineradas") a partir de uma linha do Minerador */
  const mandarProSwipe = useCallback(async (l) => {
    const agora = new Date().toISOString()
    const num = (v) => { const n = parseInt(String(v ?? '').replace(/\D/g, ''), 10); return Number.isFinite(n) ? n : null }
    const ativos = num(l.anuncios_ativos_oferta)
    const linhaNota = [
      `Veio do Minerador (coleta de ${l.data_coleta.split('-').reverse().join('/')}).`,
      l.pontuacao != null && `Pontuação ${l.pontuacao} (${l.classificacao || 'sem classificação'}), critério ${l.criterio || '—'}.`,
      l.tipo && `Funil: ${l.tipo}${l.subtipo ? ' — ' + l.subtipo : ''}${l.funil ? ' · ' + l.funil : ''}.`,
      l.destino && `Destino: ${l.destino}.`,
      l.preco && `Preço: ${l.preco}.`,
      l.busca_usada && `Busca usada: "${l.busca_usada}".`,
    ].filter(Boolean).join(' ')
    const oferta = {
      id: uid(), nome: l.oferta, status: 'minerada', pais: 'Brasil', moeda: 'BRL', prioridade: 'media',
      mineradaEm: agora, statusDesde: agora,
      oferta: l.resumo || [l.subtipo || l.tipo, l.preco].filter(Boolean).join(' · '),
      link: l.link_biblioteca || '', linkBiblioteca: l.link_biblioteca || '',
      pagina: l.pagina || '', nicho: l.nicho || '',
      sinais: { x1: l.tipo === 'X1' ? 'sim' : l.tipo === 'DIRETO' ? 'nao' : '', maisAntigo: l.inicio_mais_antigo_ativo || '' },
      historicoSinais: ativos != null ? [{ data: l.data_coleta, ativos }] : [],
      notas: [{ em: agora, texto: linhaNota }],
      concorrente: { script: {}, prints: [] }, produto: { upsells: [] }, criterios: {}, criativos: [], testes: [], revisao: [], historicoStatus: [],
    }
    if (IS_DEMO || !supabase) {
      const nova = lerDemo().map((x) => (x.chave === l.chave ? { ...x, swipe_id: oferta.id } : x))
      localStorage.setItem(DEMO_KEY, JSON.stringify(nova)); setLinhas(nova)
      return oferta.id
    }
    await q(supabase.from('swipe_docs').insert({ path: 'offers/' + oferta.id, data: oferta }))
    await q(supabase.from('mineracao_ofertas').update({ swipe_id: oferta.id }).eq('chave', l.chave))
    await carregar()
    return oferta.id
  }, [carregar])

  return { linhas, erro, mandarProSwipe, recarregar: carregar }
}

/** Quantas ofertas há no Swipe (para a página de entrada da Mineração). No modo demonstração: null. */
export async function contarSwipe() {
  if (IS_DEMO || !supabase) return null
  const { count, error } = await supabase.from('swipe_docs').select('path', { count: 'exact', head: true }).like('path', 'offers/%')
  if (error) throw new Error(error.message)
  return count
}
