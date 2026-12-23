// Mineração: página de entrada (#/mineracao) com duas páginas próprias.
//  • Minerador (#/minerador): as ofertas que a rotina das 11h acha na Biblioteca de Anúncios (tabela mineracao_ofertas).
//  • Swipe UGW (#/swipe): o kanban das ofertas que o time vai modelar (public/swipe/index.html num iframe, dados em swipe_docs).
import { useEffect, useMemo, useState } from 'react'
import { Badge, Button, Card, Empty, Input, Select } from '../components/ui'
import { contarSwipe, useMinerador, useSwipeNaCentral } from '../lib/mineracao'
import { IS_DEMO, useStore } from '../lib/store'
import { ligarCriacaoNoSwipe } from '../lib/pauta'
import { cx } from '../lib/utils'

const dataBR = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '—')
const linkSeguro = (u) => (/^https?:\/\//i.test(String(u ?? '')) ? u : null)
const toneTipo = (t) => (t === 'X1' ? 'green' : t === 'DIRETO' ? 'sky' : 'slate')
const toneClasse = (p) => (p >= 70 ? 'red' : p >= 45 ? 'orange' : 'amber')
const rotuloDia = (d) => {
  const hoje = new Date(); const s = (x) => x.toISOString().slice(0, 10)
  if (d === s(hoje)) return 'Hoje'
  if (d === s(new Date(hoje.getTime() - 86400000))) return 'Ontem'
  return dataBR(d)
}


// ---------------------------------------------------------------- página de entrada
export default function MineracaoView({ nav }) {
  const { linhas } = useMinerador()
  const [swipe, setSwipe] = useState(null)
  useEffect(() => { contarSwipe().then(setSwipe).catch(() => setSwipe(null)) }, [])
  const ultimoDia = useMemo(() => [...new Set((linhas ?? []).map((l) => l.data_coleta))].sort().pop(), [linhas])
  const doDia = (linhas ?? []).filter((l) => l.data_coleta === ultimoDia)

  const cartoes = [
    {
      key: 'minerador', icone: '⛏', nome: 'Minerador', cor: 'bg-orange-400/15 ring-orange-400/30',
      texto: 'Ofertas escaladas de infoprodutos que a rotina das 11h encontra na Biblioteca de Anúncios, com os sinais de que vendem e a pontuação de cada uma.',
      info: linhas === null ? 'Carregando…' : ultimoDia
        ? `${doDia.length} ofertas na coleta de ${rotuloDia(ultimoDia).toLowerCase() === 'hoje' ? 'hoje' : dataBR(ultimoDia)} · ${doDia.filter((l) => l.status === 'aprovada').length} aprovadas`
        : 'Nenhuma coleta ainda',
    },
    {
      key: 'swipe', icone: '🗂', nome: 'Swipe UGW', cor: 'bg-violet-400/15 ring-violet-400/30',
      texto: 'Swipe file das ofertas para o X1: salvar a oferta minerada, analisar, montar o funil, revisar, subir o teste e decidir se mata ou escala.',
      info: swipe == null ? (IS_DEMO ? 'Demonstração: guarda só neste navegador' : 'Carregando…') : `${swipe} ofertas no Swipe`,
    },
  ]

  return (
    <div className="max-w-5xl">
      <div className="grid gap-4 md:grid-cols-2">
        {cartoes.map((c) => (
          <button key={c.key} onClick={() => nav(c.key)}
            className="group flex flex-col rounded-2xl bg-white/[.03] p-6 text-left ring-1 ring-white/10 transition hover:bg-white/[.06] hover:ring-white/25">
            <div className="flex items-start gap-4">
              <div className={cx('grid h-14 w-14 shrink-0 place-items-center rounded-2xl text-3xl ring-1', c.cor)}>{c.icone}</div>
              <div className="min-w-0 flex-1 space-y-1">
                <h2 className="text-lg font-semibold">{c.nome}</h2>
                <p className="text-sm text-slate-400">{c.texto}</p>
              </div>
            </div>
            <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-5">
              <span className="text-sm text-slate-300">{c.info}</span>
              <span className="shrink-0 whitespace-nowrap rounded-xl bg-white px-3.5 py-2 text-sm font-semibold text-black group-hover:bg-slate-200">Abrir {c.nome} →</span>
            </div>
          </button>
        ))}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- Minerador
export function MineradorView({ nav }) {
  const irSwipe = () => nav('swipe')
  const { linhas, erro, mandarProSwipe } = useMinerador()
  const [dia, setDia] = useState('')
  const [status, setStatus] = useState('')
  const [tipo, setTipo] = useState('')
  const [busca, setBusca] = useState('')
  const [soSwipe, setSoSwipe] = useState(false)
  const [enviando, setEnviando] = useState(null)
  const [aberta, setAberta] = useState(null)

  const dias = useMemo(() => [...new Set((linhas ?? []).map((l) => l.data_coleta))].sort().reverse(), [linhas])
  const diaAtual = dia || dias[0] || ''
  const visiveis = useMemo(() => {
    const b = busca.trim().toLowerCase()
    return (linhas ?? [])
      .filter((l) => diaAtual === 'todos' || l.data_coleta === diaAtual)
      .filter((l) => !status || (status === 'aprovada' ? l.status === 'aprovada' : l.status !== 'aprovada'))
      .filter((l) => !soSwipe || l.swipe_id)
      .filter((l) => !tipo || (tipo === 'outro' ? !['X1', 'DIRETO'].includes(l.tipo) : l.tipo === tipo))
      .filter((l) => !b || [l.oferta, l.nicho, l.pagina, l.destino, l.busca_usada, l.resumo].some((x) => String(x ?? '').toLowerCase().includes(b)))
      .sort((a, b2) => (a.status === b2.status ? 0 : a.status === 'aprovada' ? -1 : 1) || (b2.pontuacao ?? -1) - (a.pontuacao ?? -1))
  }, [linhas, diaAtual, status, tipo, busca, soSwipe])

  const resumo = useMemo(() => {
    const base = (linhas ?? []).filter((l) => diaAtual === 'todos' || l.data_coleta === diaAtual)
    return {
      total: base.length,
      aprovadas: base.filter((l) => l.status === 'aprovada').length,
      obs: base.filter((l) => l.status !== 'aprovada').length,
      x1: base.filter((l) => l.tipo === 'X1').length,
      direto: base.filter((l) => l.tipo === 'DIRETO').length,
      noSwipe: base.filter((l) => l.swipe_id).length,
    }
  }, [linhas, diaAtual])

  async function enviar(l) {
    setEnviando(l.chave)
    try { await mandarProSwipe(l) } catch (e) { alert('Não consegui mandar para o Swipe: ' + (e.message ?? e)) } finally { setEnviando(null) }
  }

  if (linhas === null) return <Empty>Carregando as ofertas mineradas…</Empty>

  const porDia = (d) => {
    const base = (linhas ?? []).filter((l) => d === 'todos' || l.data_coleta === d)
    return { n: base.length, ap: base.filter((l) => l.status === 'aprovada').length }
  }
  const itemDia = (d, titulo, sub) => {
    const { n, ap } = porDia(d)
    const on = diaAtual === d
    return (
      <button key={d} onClick={() => setDia(d)}
        className={cx('flex w-full shrink-0 items-center justify-between gap-3 rounded-xl px-3 py-2 text-left ring-1 transition lg:shrink',
          on ? 'bg-orange-400 text-black ring-orange-400' : 'ring-transparent text-slate-300 hover:bg-white/5')}>
        <span className="min-w-0">
          <span className={cx('block whitespace-nowrap text-sm', on ? 'font-semibold' : 'font-medium')}>{titulo}</span>
          {sub && <span className={cx('block whitespace-nowrap text-[11px]', on ? 'text-black/70' : 'text-slate-500')}>{sub}</span>}
        </span>
        <span className="text-right leading-tight">
          <span className="block text-sm font-semibold tabular-nums">{n}</span>
          <span className={cx('block whitespace-nowrap text-[10px]', on ? 'text-black/70' : 'text-emerald-300/80')}>{ap} aprov.</span>
        </span>
      </button>
    )
  }
  const semana = (d) => new Date(d + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long' })

  return (
    <div className="flex max-w-7xl flex-col gap-4 lg:flex-row lg:items-start">
      {/* coluna das datas de coleta */}
      <aside className="lg:sticky lg:top-4 lg:w-56 lg:shrink-0">
        <Card className="p-2">
          <div className="px-2 pb-2 pt-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Datas de coleta</div>
          <div className="flex gap-1 overflow-x-auto no-scrollbar lg:max-h-[calc(100vh-140px)] lg:flex-col lg:overflow-y-auto">
            {dias.length > 1 && itemDia('todos', 'Todos os dias', `${dias.length} coletas`)}
            {dias.map((d) => {
              const r = rotuloDia(d)
              return itemDia(d, r === dataBR(d) ? dataBR(d) : `${r} · ${dataBR(d).slice(0, 5)}`, semana(d))
            })}
            {!dias.length && <div className="px-2 py-3 text-xs text-slate-500">Nenhuma coleta ainda.</div>}
          </div>
        </Card>
      </aside>

      <div className="min-w-0 flex-1 space-y-4">
      {erro && (
        <Card className="p-4 text-sm text-amber-200 ring-amber-400/40">
          Não consegui ler as ofertas ({erro}). Confira se o script <b>69_mineracao_swipe.sql</b> foi rodado no Supabase.
        </Card>
      )}
      {IS_DEMO && <p className="text-xs text-slate-500">Modo demonstração: ofertas de exemplo.</p>}

      <h2 className="text-lg font-semibold">
        {diaAtual === 'todos' ? 'Todas as coletas' : diaAtual ? `Coleta de ${dataBR(diaAtual)}` : 'Ofertas mineradas'}
        {diaAtual && diaAtual !== 'todos' && <span className="ml-2 text-sm font-normal capitalize text-slate-500">{semana(diaAtual)}</span>}
      </h2>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {[
          ['Ofertas', resumo.total, 'text-slate-100', !status && !tipo && !soSwipe, () => { setStatus(''); setTipo(''); setSoSwipe(false) }],
          ['Aprovadas', resumo.aprovadas, 'text-emerald-300', status === 'aprovada', () => setStatus(status === 'aprovada' ? '' : 'aprovada')],
          ['Em observação', resumo.obs, 'text-amber-200', status === 'observação', () => setStatus(status === 'observação' ? '' : 'observação')],
          ['X1', resumo.x1, 'text-emerald-300', tipo === 'X1', () => setTipo(tipo === 'X1' ? '' : 'X1')],
          ['Tráfego direto', resumo.direto, 'text-sky-300', tipo === 'DIRETO', () => setTipo(tipo === 'DIRETO' ? '' : 'DIRETO')],
          ['Já no Swipe', resumo.noSwipe, 'text-violet-200', soSwipe, () => setSoSwipe(!soSwipe)],
        ].map(([l, n, c, on, clicar]) => (
          <button key={l} type="button" onClick={clicar} title={on && l !== 'Ofertas' ? 'Clique de novo para tirar o filtro' : 'Filtrar por ' + l.toLowerCase()}
            className={cx('rounded-2xl px-4 py-3 text-left transition',
              on ? 'bg-orange-400/10 ring-2 ring-orange-400' : 'bg-white/[.03] ring-1 ring-white/10 hover:bg-white/[.07] hover:ring-white/25')}>
            <div className={cx('text-[11px] uppercase tracking-wider', on ? 'text-orange-300' : 'text-slate-500')}>{l}</div>
            <div className={cx('text-2xl font-semibold tabular-nums', c)}>{n}</div>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar oferta, nicho, página…" className="!w-72 max-w-full" />
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="!w-auto"
          options={[{ value: '', label: 'Aprovadas e em observação' }, { value: 'aprovada', label: 'Só aprovadas' }, { value: 'observação', label: 'Só em observação' }]} />
        <Select value={tipo} onChange={(e) => setTipo(e.target.value)} className="!w-auto"
          options={[{ value: '', label: 'Todos os funis' }, { value: 'X1', label: 'X1 (venda no WhatsApp)' }, { value: 'DIRETO', label: 'Tráfego direto' }, { value: 'outro', label: 'Funil não confirmado' }]} />
      </div>

      {!visiveis.length ? (
        <Empty>{(linhas ?? []).length ? 'Nenhuma oferta com esses filtros.' : 'Nenhuma oferta minerada ainda. A rotina das 11h acrescenta as novas aqui.'}</Empty>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {visiveis.map((l) => {
            const bib = linkSeguro(l.link_biblioteca)
            const destino = l.destino ? (linkSeguro(l.destino) ?? linkSeguro('https://' + String(l.destino).replace(/^\/+/, ''))) : null
            const open = aberta === l.chave
            return (
              <Card key={l.chave} className="flex flex-col gap-3 p-4">
                <div className="flex items-start gap-3">
                  <div className={cx('grid h-12 w-12 shrink-0 place-items-center rounded-xl text-lg font-bold tabular-nums ring-1',
                    l.pontuacao == null ? 'bg-white/5 ring-white/10 text-slate-400' : l.pontuacao >= 70 ? 'bg-red-500/15 ring-red-500/40 text-red-200' : l.pontuacao >= 45 ? 'bg-orange-500/15 ring-orange-500/40 text-orange-200' : 'bg-amber-400/15 ring-amber-400/40 text-amber-200')}
                    title="Pontuação (0 a 100, só para ordenar)">
                    {l.pontuacao ?? '—'}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold leading-snug">{l.oferta}</h3>
                    <div className="mt-1 flex flex-wrap gap-1">
                      <Badge tone={l.status === 'aprovada' ? 'green' : 'amber'}>{l.status === 'aprovada' ? 'Aprovada' : 'Em observação'}</Badge>
                      <Badge tone={toneTipo(l.tipo)}>{l.tipo === 'DIRETO' ? 'Tráfego direto' : l.tipo || 'Funil ?'}</Badge>
                      {l.classificacao && <Badge tone={toneClasse(l.pontuacao ?? 0)}>{l.classificacao}</Badge>}
                      {l.nicho && <Badge>{l.nicho}</Badge>}
                    </div>
                  </div>
                </div>

                {l.resumo && (
                  <p className="rounded-lg bg-white/[.03] px-3 py-2 text-sm leading-relaxed text-slate-300 ring-1 ring-white/5">
                    <span className="mr-1 text-[10px] font-semibold uppercase tracking-wider text-orange-300/90">O que é</span>{l.resumo}
                  </p>
                )}

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-white/[.03] px-2 py-1.5"><div className="text-[10px] uppercase text-slate-500">No ar</div><div className="font-semibold tabular-nums">{l.dias_no_ar != null ? `${l.dias_no_ar} dias` : '—'}</div></div>
                  <div className="rounded-lg bg-white/[.03] px-2 py-1.5"><div className="text-[10px] uppercase text-slate-500">Anúncios ativos</div><div className="font-semibold tabular-nums">{l.anuncios_ativos_oferta || '—'}</div></div>
                  <div className="rounded-lg bg-white/[.03] px-2 py-1.5"><div className="text-[10px] uppercase text-slate-500">Preço</div><div className="truncate font-semibold" title={l.preco}>{l.preco || '—'}</div></div>
                </div>

                <div className="space-y-1 text-sm text-slate-300">
                  {l.subtipo && <div><span className="text-slate-500">Funil: </span>{l.subtipo}{l.funil ? <span className="text-slate-400"> · {l.funil}</span> : null}</div>}
                  {l.pagina && <div><span className="text-slate-500">Página: </span>{l.pagina}</div>}
                  {l.falta && <div className="text-amber-200"><span className="text-slate-500">Falta: </span>{l.falta}</div>}
                </div>

                {open && (
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-lg bg-white/[.03] p-3 text-xs text-slate-300">
                    {[['Coletada em', dataBR(l.data_coleta)], ['Critério', l.criterio], ['Anúncio mais antigo ativo', l.inicio_mais_antigo_ativo && dataBR(l.inicio_mais_antigo_ativo)],
                      ['Ativos na página', l.anuncios_ativos_pagina], ['Duplicações (máx.)', l.duplicacoes_max], ['Busca usada', l.busca_usada],
                      ['Posição na busca', l.posicao_na_busca], ['ID do anúncio', l.id_anuncio_principal], ['ID da página', l.page_id], ['Destino', l.destino]]
                      .filter(([, v]) => v).map(([k, v]) => (
                        <div key={k} className="min-w-0"><span className="text-slate-500">{k}: </span><span className="break-words">{v}</span></div>
                      ))}
                  </div>
                )}

                <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                  {l.swipe_id ? (
                    <Button size="sm" onClick={irSwipe} className="text-violet-200">✓ No Swipe · abrir</Button>
                  ) : (
                    <Button size="sm" variant="primary" disabled={enviando === l.chave} onClick={() => enviar(l)}>
                      {enviando === l.chave ? 'Mandando…' : '➕ Mandar pro Swipe'}
                    </Button>
                  )}
                  {bib && <a href={bib} target="_blank" rel="noopener noreferrer" className="text-sm text-sky-300 hover:underline">Biblioteca ↗</a>}
                  {destino && <a href={destino} target="_blank" rel="noopener noreferrer" className="text-sm text-slate-400 hover:underline">Destino ↗</a>}
                  <button onClick={() => setAberta(open ? null : l.chave)} className="ml-auto text-xs text-slate-500 hover:text-slate-300">{open ? 'menos detalhes' : 'mais detalhes'}</button>
                </div>
              </Card>
            )
          })}
        </div>
      )}
      <p className="px-1 text-xs text-slate-500">
        Todo dia às 11h a rotina do Minerador procura ofertas novas na Biblioteca de Anúncios e acrescenta aqui, sem repetir as que já foram mineradas.
        "Mandar pro Swipe" cria a oferta na coluna "Ofertas Mineradas" do Swipe UGW.
      </p>
      </div>
    </div>
  )
}

// ?v= muda a cada publicação: o navegador não reaproveita um Swipe velho do cache
// eslint-disable-next-line no-undef
const SWIPE_SRC = `./swipe/index.html?v=${typeof __BUILD__ === 'undefined' ? Date.now() : __BUILD__}`

export function SwipeView({ nav }) {
  const pronto = useSwipeNaCentral()
  const { user } = useStore()
  // o botão "Mandar para a criação" do Swipe cria o pedido direto na Pauta de Criação da Central
  useEffect(() => ligarCriacaoNoSwipe({ id: user?.id }), [user?.id])
  return (
    <div>
      {pronto && (
        <iframe title="Swipe UGW" src={SWIPE_SRC} allow="clipboard-write"
          className="block w-full rounded-2xl bg-[#07080c] ring-1 ring-white/10 [--swipe-h:calc(100dvh-56px-96px-env(safe-area-inset-bottom))] lg:[--swipe-h:calc(100dvh-56px-24px)]"
          style={{ height: 'var(--swipe-h)', minHeight: 480 }} />
      )}
      {IS_DEMO && <p className="mt-2 px-1 text-xs text-slate-500">Modo demonstração: o Swipe guarda só neste navegador.</p>}
    </div>
  )
}
