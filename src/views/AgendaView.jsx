// Agenda da UGW: quadro de post-its compartilhado (como um quadro de planejamento de verdade).
// Semanal = 7 colunas; Mensal = calendário gigante. Cada post-it é uma tarefa, uma nota ou algo que foi feito;
// a cor diz a etiqueta (legenda no topo). Clique para abrir; arraste para outro dia.
import { createContext, useContext, useMemo, useState } from 'react'
import { Button, Select } from '../components/ui'
import { camposResp, COR_TODOS, CORES_PESSOA, corItem, diaDe, fundoItem, mapaCores, nomesResp, porOrdem, respsDe, TAGS, tarefaDe, useAgenda } from '../lib/agenda'
import { useStore } from '../lib/store'
import { addDaysISO, cx, todayISO } from '../lib/utils'
import { capricha, giroDe, MAO } from './PostitsView'

const SEMANA = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']
const TIPOS = [
  { key: 'tarefa', label: 'Tarefa', icon: '☐' },
  { key: 'nota', label: 'Nota', icon: '📝' },
]
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1)
const fmt = (iso, o) => new Date(iso + 'T12:00:00').toLocaleDateString('pt-BR', o)
const dataCurta = (iso) => fmt(iso, { day: '2-digit', month: '2-digit' })
const hora = (v) => (v ? new Date(v).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '')
const inicioSemana = (iso) => { const d = new Date(iso + 'T12:00:00'); return addDaysISO(iso, -((d.getDay() + 6) % 7)) }
const addMes = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(1); d.setMonth(d.getMonth() + n); return d.toLocaleDateString('en-CA') }
const DIA_SEMANA = (iso) => cap(fmt(iso, { weekday: 'long', day: '2-digit', month: '2-digit' }))
/** fundo de folha de caderno do review */
const CADERNO = { backgroundImage: 'repeating-linear-gradient(to bottom, transparent 0 21px, rgba(56,189,248,.28) 21px 22px)' }
/** cor de cada pessoa ({ user_id: { key, nome, hex } }) e como reordenar, para os post-its lá embaixo */
const AgendaCtx = createContext({ cores: {}, onSoltar: null })

export default function AgendaView() {
  const { data, derived, actions } = useStore()
  const { itens, atrasadas, act, local } = useAgenda()
  const membros = data.members ?? []
  const me = derived.me
  const hoje = todayISO()
  const [modo, setModo] = useState('semana')
  const [ref, setRef] = useState(hoje)
  const [pessoa, setPessoa] = useState('')
  const [tag, setTag] = useState('')
  const [verAtrasadas, setVerAtrasadas] = useState(false)
  const [aberto, setAberto] = useState(null) // { id } de um item, { novo: true, dia } ou { review: true, dia, id? }

  const daPessoa = (i) => !pessoa || (i.tipo === 'tarefa' ? tarefaDe(i, pessoa) : i.autor === pessoa)
  const visiveis = useMemo(() => (itens ?? []).filter((i) => daPessoa(i) && (!tag || (i.tipo !== 'review' && corItem(i).key === tag))), [itens, pessoa, tag]) // eslint-disable-line react-hooks/exhaustive-deps
  const porDia = useMemo(() => {
    const m = new Map()
    for (const i of visiveis) { if (!m.has(i.dia)) m.set(i.dia, []); m.get(i.dia).push(i) }
    for (const l of m.values()) l.sort(porOrdem)
    return m
  }, [visiveis])
  const escolhidas = data.settings?.cores_pessoas
  const cores = useMemo(() => mapaCores(membros, escolhidas), [membros, escolhidas])
  // cada pessoa escolhe só a própria cor (fica salva para todo o time)
  const trocarCor = (key) => me?.user_id && actions.updateSettings({ cores_pessoas: { ...(escolhidas ?? {}), [me.user_id]: key } })

  // período visível
  const de = modo === 'semana' ? inicioSemana(ref) : ref.slice(0, 8) + '01'
  const ate = modo === 'semana' ? addDaysISO(de, 6) : addDaysISO(addMes(de, 1), -1)
  const atrasadasVis = atrasadas.filter(daPessoa)
  const reviewsPorDia = useMemo(() => {
    const m = new Map()
    for (const i of visiveis) if (i.tipo === 'review' && i.dia >= de && i.dia <= ate) { if (!m.has(i.dia)) m.set(i.dia, []); m.get(i.dia).push(i) }
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0]))
  }, [visiveis, de, ate])

  if (!itens) return <div className="text-center text-sm text-slate-500 py-12">Carregando a agenda…</div>

  const mover = (dir) => setRef((r) => (modo === 'semana' ? addDaysISO(r, 7 * dir) : addMes(r, dir)))
  // ordem dos post-its no dia (ordem manual; sem ela, a automática de chaveOrdem)
  const listaDia = (dia, semId) => itens.filter((x) => x.dia === dia && x.tipo !== 'review' && x.id !== semId).sort(porOrdem)
  // soltou no espaço vazio do dia: vai para o fim
  const moverItem = (id, dia) => {
    const i = itens.find((x) => x.id === id); if (!i) return
    const l = listaDia(dia, id)
    if (i.dia === dia && l.length && porOrdem(i, l[l.length - 1]) > 0) return // já é o último
    act.ordenar(dia, [...l, i])
  }
  // soltou em cima de outro post-it: entra antes dele (no dia dele)
  const soltarAntes = (id, alvo) => {
    const i = itens.find((x) => x.id === id); if (!i || id === alvo.id) return
    const l = listaDia(alvo.dia, id)
    l.splice(l.findIndex((x) => x.id === alvo.id), 0, i)
    act.ordenar(alvo.dia, l)
  }
  // ↑ / ↓ no post-it aberto (funciona no celular, onde não dá para arrastar)
  const subirDescer = (i, dir) => {
    const l = listaDia(i.dia)
    const k = l.findIndex((x) => x.id === i.id); const j = k + dir
    if (k < 0 || j < 0 || j >= l.length) return
    ;[l[k], l[j]] = [l[j], l[k]]
    act.ordenar(i.dia, l)
  }
  const posicao = (i) => { const l = listaDia(i.dia); return { k: l.findIndex((x) => x.id === i.id), n: l.length } }
  const itemAberto = aberto?.id ? itens.find((i) => i.id === aberto.id) : null
  const tituloPeriodo = modo === 'semana'
    ? `${fmt(de, { day: 'numeric', month: 'short' }).replace('.', '')} a ${fmt(ate, { day: 'numeric', month: 'short' }).replace('.', '')}`
    : cap(fmt(de, { month: 'long', year: 'numeric' }))
  const abrirReview = (dia) => setAberto({ review: true, dia })
  const abrir = (i) => (i.tipo === 'review' ? abrirReview(i.dia, i) : setAberto({ id: i.id }))
  const props = { porDia, hoje, me, onAbrir: abrir, onReview: abrirReview, onCriar: (dia) => setAberto({ novo: true, dia }), onMover: moverItem, onMarcar: (i) => act.marcar(i, !i.feito) }

  return (
    <AgendaCtx.Provider value={{ cores, onSoltar: soltarAntes }}>
    <div className="space-y-4">
      {local && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-amber-200">
          <span className="rounded-md bg-amber-400/10 ring-1 ring-amber-400/30 px-2 py-1">Prévia com exemplos: fica só neste navegador.</span>
          <button className="text-slate-400 hover:text-white" onClick={act.resetPrevia}>↺ Zerar prévia</button>
        </div>
      )}

      <CoresDoTime membros={membros} cores={cores} me={me} pessoa={pessoa} onPessoa={setPessoa} onCor={trocarCor} escolheu={!!escolhidas?.[me?.user_id]} />

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-xl bg-white/5 ring-1 ring-white/10 p-0.5 text-sm">
          {[['semana', 'Semanal'], ['mes', 'Mensal']].map(([k, l]) => (
            <button key={k} onClick={() => setModo(k)} className={cx('rounded-lg px-3 py-1.5', modo === k ? 'bg-white text-black font-semibold' : 'text-slate-400 hover:text-white')}>{l}</button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <Button size="sm" onClick={() => mover(-1)} aria-label="Anterior">‹</Button>
          <Button size="sm" onClick={() => setRef(hoje)}>Hoje</Button>
          <Button size="sm" onClick={() => mover(1)} aria-label="Próximo">›</Button>
        </div>
        <div className="w-full sm:w-48">
          <Select value={pessoa} onChange={(e) => setPessoa(e.target.value)}
            options={[{ value: '', label: '👥 Todo o Time' }, ...membros.map((m) => ({ value: m.user_id, label: '👤 ' + m.name + (m.user_id === me?.user_id ? ' (você)' : '') }))]} />
        </div>
        <div className="w-full sm:w-52">
          <Select value={tag} onChange={(e) => setTag(e.target.value)}
            options={[{ value: '', label: '🏷️ Todas as etiquetas' }, ...TAGS.map((t) => ({ value: t.key, label: `${t.icon} ${t.label}` }))]} />
        </div>
        {atrasadasVis.length > 0 && (
          <button onClick={() => setVerAtrasadas((v) => !v)}
            className={cx('rounded-lg px-2.5 py-1.5 text-xs ring-1', verAtrasadas ? 'bg-orange-500 text-black ring-orange-500 font-semibold' : 'ring-orange-500/40 text-orange-200 hover:bg-orange-500/10')}>
            ⏰ {atrasadasVis.length} {atrasadasVis.length === 1 ? 'atrasada' : 'atrasadas'}
          </button>
        )}
        <div className="flex gap-2 sm:ml-auto">
          <Button onClick={() => abrirReview(hoje)}>📝 Review de Hoje</Button>
          <Button variant="primary" onClick={() => setAberto({ novo: true, dia: hoje })}>＋ Novo Post-it</Button>
        </div>
      </div>

      {verAtrasadas && atrasadasVis.length > 0 && <Atrasadas lista={atrasadasVis} hoje={hoje} onTrazer={(i) => act.atualizar(i, { dia: hoje })} onAbrir={(i) => setAberto({ id: i.id })} />}

      {modo === 'semana'
        ? <Quadro inicio={de} titulo={tituloPeriodo} {...props} />
        : <Mes inicioMes={de} titulo={tituloPeriodo} {...props} onSemana={(d) => { setModo('semana'); setRef(d) }} />}

      <Reviews titulo={modo === 'semana' ? 'Reviews da Semana' : 'Reviews do Mês'} dias={reviewsPorDia} onAbrir={abrirReview} />

      {aberto && (aberto.novo || itemAberto) && (
        <ItemAberto key={aberto.id ?? 'novo'} item={itemAberto} dia={aberto.dia} membros={membros} me={me} act={act}
          tagPadrao={tag} onFechar={() => setAberto(null)} onOrdem={subirDescer} posicao={itemAberto ? posicao(itemAberto) : null} />
      )}
      {aberto?.review && (
        <ReviewAberto key={'review-' + aberto.dia} dia={aberto.dia} me={me} act={act} membros={membros}
          revs={itens.filter((i) => i.tipo === 'review' && i.dia === aberto.dia)}
          pendentes={itens.filter((i) => i.tipo === 'tarefa' && !i.feito && i.dia === aberto.dia && tarefaDe(i, me?.user_id))}
          onFechar={() => setAberto(null)} />
      )}
    </div>
    </AgendaCtx.Provider>
  )
}

/** cor de cada pessoa. Clicar em outra pessoa filtra a agenda; clicar em você abre a escolha da sua cor.
 *  Quem ainda não escolheu a cor vê o painel aberto; depois de escolher, ele some. */
function CoresDoTime({ membros, cores, me, pessoa, onPessoa, onCor, escolheu }) {
  const [editar, setEditar] = useState(null) // null = automático (aberto só para quem ainda não escolheu)
  const aberto = editar ?? (!!me?.user_id && !escolheu)
  const minha = cores[me?.user_id]
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {membros.map((m) => {
          const eu = m.user_id === me?.user_id
          return (
            <button key={m.user_id} onClick={() => (eu ? setEditar(!aberto) : onPessoa(pessoa === m.user_id ? '' : m.user_id))}
              title={eu ? 'Clique para trocar a sua cor' : `Ver só os post-its de ${m.name}`}
              className={cx('flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs ring-1 transition',
                pessoa === m.user_id ? 'bg-white text-black ring-white font-semibold' : 'ring-white/10 text-slate-300 hover:bg-white/5', pessoa && pessoa !== m.user_id && 'opacity-50',
                eu && aberto && 'ring-white/60')}>
              <span className="h-3 w-3 rounded-full ring-1 ring-black/30" style={{ background: cores[m.user_id]?.hex }} />
              {m.name}{eu ? ' (você) 🎨' : ''}
            </button>
          )
        })}
        <span className="flex items-center gap-1.5 px-1.5 text-xs text-slate-500" title="Tarefa para todo o time, sem responsável">
          <span className="h-3 w-3 rounded-full ring-1 ring-black/30" style={{ background: COR_TODOS }} />Todos
        </span>
        {membros.length > 1 && (
          <span className="flex items-center gap-1.5 px-1.5 text-xs text-slate-500" title="Tarefa de mais de uma pessoa: as cores se misturam">
            <span className="h-3 w-3 rounded-full ring-1 ring-black/30" style={{ background: `linear-gradient(135deg, ${membros.slice(0, 3).map((m) => cores[m.user_id]?.hex).join(', ')})` }} />Várias pessoas
          </span>
        )}
        {pessoa && <button onClick={() => onPessoa('')} className="px-1.5 text-xs text-slate-400 hover:text-white">✕ Limpar</button>}
      </div>
      {aberto && (
        <div className="rounded-xl bg-white/[.03] ring-1 ring-white/10 p-3 space-y-2">
          <div className="flex items-center gap-2">
            <div className="text-sm font-semibold text-slate-100">🎨 {escolheu ? 'Trocar a sua cor' : 'Escolha a sua cor'}</div>
            {escolheu && <button onClick={() => setEditar(false)} className="ml-auto text-xs text-slate-500 hover:text-white">Fechar</button>}
          </div>
          <div className="text-xs text-slate-400">Seus post-its ficam nessa cor para todo o time. Tarefa de várias pessoas mistura as cores delas.</div>
          <div className="flex flex-wrap items-center gap-1.5">
            {CORES_PESSOA.map((c) => {
              const de = membros.find((o) => o.user_id !== me?.user_id && cores[o.user_id]?.key === c.key)
              return (
                <button key={c.key} onClick={() => { onCor(c.key); setEditar(false) }} title={c.nome + (de ? ` (já é de ${de.name})` : '')}
                  className={cx('h-8 w-8 rounded-full ring-2 transition hover:scale-110', escolheu && minha?.key === c.key ? 'ring-white' : 'ring-transparent', de && 'opacity-30')}
                  style={{ background: c.hex }} />
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

/* ---------- semanal: o quadro */
function Quadro({ inicio, titulo, porDia, hoje, me, onAbrir, onReview, onCriar, onMover, onMarcar }) {
  const dias = Array.from({ length: 7 }, (_, i) => addDaysISO(inicio, i))
  return (
    <div className="rounded-3xl bg-white/[.04] ring-1 ring-white/10 p-3 sm:p-5 overflow-x-auto">
      <div className="text-center mb-4">
        <div className="text-2xl sm:text-3xl font-bold tracking-tight">Agenda da Semana</div>
        <div className="text-sm text-slate-400 mt-0.5">{titulo}</div>
      </div>
      <div className="grid min-w-[840px] grid-cols-7 gap-2">
        {dias.map((d, i) => (
          <div key={d} className={cx('rounded-t-xl py-1.5 text-center', d === hoje ? 'bg-white text-black' : 'bg-white/10 text-slate-200')}>
            <div className="text-xs font-bold uppercase tracking-wider">{SEMANA[i]}</div>
            <div className={cx('text-[11px]', d === hoje ? 'text-neutral-600' : 'text-slate-400')}>{dataCurta(d)}</div>
          </div>
        ))}
        {dias.map((d) => (
          <DropArea key={d} dia={d} onMover={onMover}
            className={cx('group rounded-b-xl p-2 min-h-[420px] flex flex-col gap-2.5', d === hoje ? 'bg-white/[.09]' : 'bg-white/[.05]')}>
            {(porDia.get(d) ?? []).filter((i) => i.tipo !== 'review').map((i) => <ItemPostit key={i.id} i={i} me={me} onAbrir={onAbrir} onMarcar={onMarcar} />)}
            <div className="mt-auto flex flex-col gap-2.5 pt-1">
              <ReviewDia dia={d} revs={(porDia.get(d) ?? []).filter((i) => i.tipo === 'review')} onAbrir={onReview} />
              <div className="flex gap-1.5 opacity-60 group-hover:opacity-100 transition">
                <button onClick={() => onCriar(d)} title="Colar um post-it neste dia"
                  className="flex-1 rounded-md border border-dashed border-white/10 py-2 text-lg leading-none text-slate-600 hover:text-white hover:border-white/30">＋</button>
                {d <= hoje && (
                  <button onClick={() => onReview(d)} title="Review do dia"
                    className="rounded-md border border-dashed border-white/10 px-2 py-2 text-sm leading-none text-slate-600 hover:text-white hover:border-white/30">📝</button>
                )}
              </div>
            </div>
          </DropArea>
        ))}
      </div>
    </div>
  )
}

/* ---------- mensal: calendário gigante */
function Mes({ inicioMes, titulo, porDia, hoje, me, onAbrir, onCriar, onMover, onMarcar, onSemana }) {
  const inicial = (n) => (n ?? '?').trim().charAt(0).toUpperCase()
  const primeiro = inicioSemana(inicioMes)
  const fimMes = addDaysISO(addMes(inicioMes, 1), -1)
  const semanas = Math.ceil((Math.round((new Date(fimMes + 'T12:00:00') - new Date(primeiro + 'T12:00:00')) / 86_400_000) + 1) / 7)
  const dias = Array.from({ length: semanas * 7 }, (_, i) => addDaysISO(primeiro, i))
  return (
    <div className="rounded-3xl bg-white/[.04] ring-1 ring-white/10 p-3 sm:p-5">
      <div className="text-center text-2xl sm:text-3xl font-bold tracking-tight mb-4">{titulo}</div>
      <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
        {SEMANA.map((s) => <div key={s} className="rounded-t-lg bg-white/10 py-1.5 text-center text-[11px] font-bold uppercase tracking-wider text-slate-300">{s}</div>)}
        {dias.map((d) => {
          const lista = (porDia.get(d) ?? []).filter((i) => i.tipo !== 'review')
          const revs = (porDia.get(d) ?? []).filter((i) => i.tipo === 'review')
          const fora = d.slice(0, 7) !== inicioMes.slice(0, 7)
          return (
            <DropArea key={d} dia={d} onMover={onMover}
              className={cx('group relative min-h-[64px] sm:min-h-[150px] xl:min-h-[170px] rounded-md p-1 sm:p-1.5', fora ? 'bg-white/[.02]' : d === hoje ? 'bg-white/[.09]' : 'bg-white/[.05]')}>
              <div className="flex items-center justify-between mb-1">
                <button onClick={() => onSemana(d)} title="Abrir a semana deste dia"
                  className={cx('h-6 min-w-6 px-1 rounded-full text-xs grid place-items-center hover:bg-white/10', d === hoje ? 'bg-white text-black font-bold hover:bg-white' : fora ? 'text-slate-600' : 'text-slate-300')}>
                  {Number(d.slice(8))}
                </button>
                {!!revs.length && (
                  <button onClick={() => onAbrir(revs[0])} title={`📝 Review do dia: ${revs.map((r) => r.autor_nome ?? '—').join(', ')}`}
                    className="hidden sm:flex items-center gap-1 mr-auto ml-1 rounded-[2px] bg-white border-l-2 border-red-300 px-1.5 py-0.5 text-[10px] font-bold text-neutral-700 hover:scale-105 transition">
                    📝 {revs.map((r) => inicial(r.autor_nome)).join(' · ')}
                  </button>
                )}
                <button onClick={() => onCriar(d)} title="Colar um post-it neste dia"
                  className="hidden sm:grid h-6 w-6 place-items-center rounded-full text-slate-500 hover:bg-white/10 hover:text-white opacity-0 group-hover:opacity-100 transition">＋</button>
              </div>
              <button className="sm:hidden flex flex-wrap gap-0.5 w-full" onClick={() => onSemana(d)} aria-label="Abrir a semana">
                {lista.slice(0, 6).map((i) => <Bolinha key={i.id} i={i} />)}
              </button>
              <div className="hidden sm:flex flex-col gap-1">
                {lista.slice(0, 3).map((i) => <ItemPostit key={i.id} i={i} me={me} onAbrir={onAbrir} onMarcar={onMarcar} pequeno />)}
                {lista.length > 3 && <button onClick={() => onSemana(d)} className="text-left text-[11px] text-slate-400 hover:text-white">+{lista.length - 3} post-its</button>}
              </div>
            </DropArea>
          )
        })}
      </div>
    </div>
  )
}

/** quadradinho com a cor do post-it (da pessoa ou mistura) */
function Bolinha({ i, className }) {
  const { cores } = useContext(AgendaCtx)
  return <span className={cx('h-2.5 w-2.5 shrink-0 rounded-[2px] ring-1 ring-black/20', className)} style={fundoItem(i, cores)} />
}

/** um item da agenda em forma de post-it: a cor é da pessoa (várias pessoas = cores misturadas); arraste para outro dia ou em cima de outro post-it para mudar a ordem */
function ItemPostit({ i, me, onAbrir, onMarcar, pequeno }) {
  const { cores, onSoltar } = useContext(AgendaCtx)
  const [sobre, setSobre] = useState(false)
  const c = corItem(i)
  const quem = i.tipo === 'tarefa' ? nomesResp(i) : i.autor_nome
  const dele = i.tipo === 'tarefa' && tarefaDe(i, me?.user_id)
  return (
    <div role="button" tabIndex={0} onClick={() => onAbrir(i)} onKeyDown={(e) => e.key === 'Enter' && onAbrir(i)}
      draggable onDragStart={(e) => { e.dataTransfer.setData('text/agenda', i.id); e.dataTransfer.effectAllowed = 'move' }}
      onDragOver={(e) => { if (onSoltar && e.dataTransfer.types.includes('text/agenda')) { e.preventDefault(); e.stopPropagation(); setSobre(true) } }}
      onDragLeave={() => setSobre(false)}
      onDrop={(e) => { if (!onSoltar) return; e.preventDefault(); e.stopPropagation(); setSobre(false); const id = e.dataTransfer.getData('text/agenda'); if (id) onSoltar(id, i) }}
      title={`${c.icon} ${c.label}${i.texto ? ': ' + i.texto : ''}`} style={{ ...MAO, ...fundoItem(i, cores), transform: `rotate(${giroDe(i.id)}deg)` }}
      className={cx('relative w-full rounded-[2px] text-left text-neutral-900 shadow-[0_4px_10px_rgba(0,0,0,.45)] transition hover:rotate-0 hover:scale-105 hover:z-20 cursor-grab active:cursor-grabbing',
        pequeno ? 'p-1.5 text-[14px] leading-tight' : 'min-h-[96px] p-2.5 pt-3 text-[17px] leading-[1.15] flex flex-col', i.feito && 'opacity-60',
        sobre && 'outline outline-4 outline-offset-2 outline-white/80')}>
      {!pequeno && <span aria-hidden className="absolute -top-1.5 left-1/2 -translate-x-1/2 h-3 w-10 rounded-sm bg-white/45 rotate-[-2deg]" />}
      <span className={cx('flex items-start gap-1.5', !pequeno && 'flex-1')}>
        {i.tipo === 'tarefa' && (
          <button onClick={(e) => { e.stopPropagation(); onMarcar(i) }} title={i.feito ? 'Desmarcar' : 'Marcar como feita'}
            className={cx('mt-0.5 shrink-0 grid place-items-center rounded-[3px] ring-1 ring-black/40 text-[11px] font-bold', pequeno ? 'h-3.5 w-3.5' : 'h-4 w-4', i.feito ? 'bg-black/80 text-white' : 'bg-white/40 hover:bg-white/80')}>
            {i.feito ? '✓' : ''}
          </button>
        )}
        {i.tipo === 'feito' && <span className="shrink-0 font-bold">✓</span>}
        <span className={cx('break-words', pequeno ? 'line-clamp-2' : 'line-clamp-6 whitespace-pre-wrap', i.feito && 'line-through')}>{i.texto}</span>
      </span>
      {!pequeno && (
        <span className="mt-1.5 flex items-center gap-1 font-sans text-[10px] text-neutral-700">
          <span className="shrink-0 text-[11px]" title={c.label}>{c.icon}</span>
          <span className={cx('rounded px-1 bg-black/10 min-w-0 truncate', dele && !i.feito && 'bg-black/20 font-semibold')} title={quem ?? ''}>{i.tipo === 'tarefa' ? (respsDe(i).length > 1 ? '👥 ' : '👤 ') : i.tipo === 'nota' ? '📝 ' : '🏁 '}{quem ?? '—'}</span>
          {i.feito && <span className="ml-auto">{i.feito_por} {hora(i.feito_em)}</span>}
        </span>
      )}
    </div>
  )
}

/** separa as anotações de cada pessoa dentro do review do dia */
function SecaoPessoa({ r, pequeno }) {
  const vazio = !r.texto && !r.pendente
  return (
    <div className={cx(pequeno ? 'pt-1' : 'pt-2')}>
      <div className="font-sans text-[10px] font-bold uppercase tracking-wider text-neutral-600">{r.autor_nome ?? '—'}</div>
      {vazio && <div className="text-neutral-500">Dia tranquilo. 👍</div>}
      {r.texto && <div className={cx('break-words', pequeno && 'line-clamp-3')}>⚠️ {r.texto}</div>}
      {r.pendente && <div className={cx('break-words', pequeno && 'line-clamp-3')}>⏳ {r.pendente}</div>}
    </div>
  )
}

/** review do dia: uma folha de caderno compartilhada, no pé da coluna do dia */
function ReviewDia({ dia, revs, onAbrir }) {
  if (!revs.length) return null
  return (
    <div role="button" tabIndex={0} onClick={() => onAbrir(dia)} onKeyDown={(e) => e.key === 'Enter' && onAbrir(dia)} title="Abrir o review do dia"
      className="relative w-full rounded-[2px] bg-white text-left text-neutral-900 shadow-[0_4px_10px_rgba(0,0,0,.45)] transition hover:scale-105 hover:z-20 cursor-pointer border-l-[3px] border-red-300 p-2 pt-2.5">
      <span aria-hidden className="absolute -top-1.5 left-1/2 -translate-x-1/2 h-3 w-10 rounded-sm bg-neutral-300/70 rotate-[2deg]" />
      <div className="font-sans text-[11px] font-bold text-neutral-700">📝 Review do Dia</div>
      <div style={{ ...MAO, ...CADERNO }} className="text-[15px] leading-[22px] divide-y divide-neutral-200">
        {revs.map((r) => <SecaoPessoa key={r.id} r={r} pequeno />)}
      </div>
    </div>
  )
}

/** reviews do período, um por dia, para ler tudo de uma vez */
function Reviews({ titulo, dias, onAbrir }) {
  if (!dias.length) return null
  return (
    <div className="rounded-2xl bg-white/[.03] ring-1 ring-white/10 p-4 space-y-3">
      <div className="font-semibold">📝 {titulo} <span className="text-xs font-normal text-slate-500">· {dias.length} {dias.length === 1 ? 'dia' : 'dias'}</span></div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {dias.map(([dia, revs]) => (
          <button key={dia} onClick={() => onAbrir(dia)} className="text-left rounded-[2px] bg-white border-l-4 border-red-300 p-3 text-neutral-900 shadow-[0_4px_10px_rgba(0,0,0,.45)] hover:scale-[1.02] transition">
            <div className="text-sm font-bold">📝 {DIA_SEMANA(dia)}</div>
            <div style={{ ...MAO, ...CADERNO }} className="text-[17px] leading-[22px] divide-y divide-neutral-200">
              {revs.map((r) => <SecaoPessoa key={r.id} r={r} />)}
            </div>
          </button>
        ))}
      </div>
    </div>
  )
}

/** área que aceita post-it arrastado */
function DropArea({ dia, onMover, className, children }) {
  const [sobre, setSobre] = useState(false)
  return (
    <div className={cx(className, sobre && 'ring-2 ring-inset ring-white/50 bg-white/15')}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('text/agenda')) { e.preventDefault(); setSobre(true) } }}
      onDragLeave={() => setSobre(false)}
      onDrop={(e) => { e.preventDefault(); setSobre(false); const id = e.dataTransfer.getData('text/agenda'); if (id) onMover(id, dia) }}>
      {children}
    </div>
  )
}

function Atrasadas({ lista, hoje, onTrazer, onAbrir }) {
  return (
    <div className="rounded-2xl bg-white/[.03] ring-1 ring-orange-500/30 p-4 space-y-2">
      <div className="font-semibold text-orange-200">⏰ Tarefas Atrasadas ({lista.length})</div>
      {!lista.length ? <div className="text-sm text-slate-500">Nenhuma tarefa atrasada. 🎉</div> : (
        <ul className="space-y-1.5">
          {[...lista].sort((a, b) => a.dia.localeCompare(b.dia)).map((t) => (
            <li key={t.id} className="flex items-center gap-2 text-sm">
              <Bolinha i={t} />
              <span className="text-xs text-slate-500 tabular-nums">{dataCurta(t.dia)}</span>
              <button onClick={() => onAbrir(t)} className="flex-1 min-w-0 truncate text-left hover:underline" title={t.texto}>{t.texto}</button>
              <span className="text-xs text-slate-400 shrink-0">{nomesResp(t)}</span>
              <button className="text-xs text-orange-300 hover:underline shrink-0" onClick={() => onTrazer(t)} disabled={t.dia === hoje}>Trazer para hoje</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Pilula({ ativo, onClick, children }) {
  return <button onClick={onClick} className={cx('flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs ring-1', ativo ? 'ring-white bg-white/10 text-white' : 'ring-white/10 text-slate-300 hover:bg-white/5')}>{children}</button>
}

/* ---------- post-it aberto: criar ou editar */
function ItemAberto({ item, dia: diaNovo, membros, me, act, tagPadrao, onFechar, onOrdem, posicao }) {
  const { cores } = useContext(AgendaCtx)
  const novo = !item
  const [texto, setTexto] = useState(item?.texto ?? '')
  const [tipo, setTipo] = useState(item?.tipo ?? 'tarefa')
  const [tag, setTag] = useState(item ? corItem(item).key : (tagPadrao || 'afazer'))
  // responsáveis marcados (ids); vazio = Todos. Dá para marcar mais de uma pessoa.
  const [resp, setResp] = useState(item ? respsDe(item).map((r) => r.user_id) : (me?.user_id ? [me.user_id] : []))
  const alternar = (id) => setResp((v) => (v.includes(id) ? v.filter((x) => x !== id) : [...v, id]))
  const [dia, setDia] = useState(item?.dia ?? diaNovo)
  const c = corItem({ tag })

  const salvar = () => {
    const t = capricha(texto)
    if (!t) { onFechar(); return }
    const antes = item ? respsDe(item) : []
    const r = resp.map((id) => membros.find((m) => m.user_id === id) ?? antes.find((x) => x.user_id === id)).filter(Boolean)
    if (novo) {
      if (tipo === 'tarefa') act.tarefa(dia, t, r, tag)
      else if (tipo === 'nota') act.nota(dia, t, tag)
      else act.feito(dia, t, tag)
    } else {
      const patch = {}
      if (t !== item.texto) patch.texto = t
      if (tipo !== item.tipo) patch.tipo = tipo
      if ((tag || null) !== (item.tag ?? null)) patch.tag = tag || null
      if (dia !== item.dia) patch.dia = dia
      if (tipo === 'tarefa' && [...resp].sort().join() !== antes.map((x) => x.user_id).sort().join()) Object.assign(patch, camposResp(r))
      if (Object.keys(patch).length) act.atualizar(item, patch)
    }
    onFechar()
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 backdrop-blur-sm p-4 overflow-y-auto" onMouseDown={(e) => { if (e.target === e.currentTarget) salvar() }}
      onKeyDown={(e) => { if (e.key === 'Escape') salvar() }}>
      <div className="w-full max-w-md space-y-3 my-auto">
        <div className="relative aspect-[4/3] mx-auto rounded-[3px] p-6 pt-8 text-neutral-900 shadow-[0_20px_50px_rgba(0,0,0,.7)] flex flex-col rotate-[-1deg]"
          style={fundoItem({ tipo, responsaveis: resp, autor: item?.autor ?? me?.user_id }, cores)}>
          <span aria-hidden className="absolute -top-3 left-1/2 -translate-x-1/2 h-6 w-24 rounded-sm bg-white/45 rotate-[-3deg]" />
          <div className="flex items-center gap-2 text-xs font-semibold text-neutral-700 mb-1">
            <span>{c.icon} {c.label}</span>
            <button onClick={salvar} className="ml-auto text-lg leading-none text-neutral-600 hover:text-black" title="Fechar (Esc)">✕</button>
          </div>
          <textarea autoFocus value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Escreva aqui…" style={MAO}
            className={cx('flex-1 w-full resize-none bg-transparent outline-none text-2xl leading-snug placeholder:text-neutral-500', item?.feito && 'line-through')} />
          {item?.feito && <div className="text-xs text-neutral-700">✓ Feita por {item.feito_por} em {dataCurta(diaDe(item.feito_em))} às {hora(item.feito_em)}</div>}
        </div>

        <div className="rounded-2xl bg-neutral-900 ring-1 ring-white/10 p-3 space-y-3 text-sm">
          <div className="flex flex-wrap gap-1.5">
            {TIPOS.map((t) => <Pilula key={t.key} ativo={tipo === t.key} onClick={() => setTipo(t.key)}>{t.icon} {t.label}</Pilula>)}
          </div>
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">Etiqueta</div>
            <div className="flex flex-wrap gap-1.5">
              {TAGS.map((o) => (
                <Pilula key={o.key || 'sem'} ativo={tag === o.key} onClick={() => setTag(o.key)}>{o.icon} {o.label}</Pilula>
              ))}
            </div>
          </div>
          {tipo === 'tarefa' && (
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                Responsáveis <span className="normal-case tracking-normal font-normal text-slate-500">· pode marcar mais de uma pessoa</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Pilula ativo={!resp.length} onClick={() => setResp([])}>Todos</Pilula>
                {membros.map((m) => <Pilula key={m.user_id} ativo={resp.includes(m.user_id)} onClick={() => alternar(m.user_id)}>{resp.includes(m.user_id) ? '✓ ' : ''}{m.name}</Pilula>)}
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <input type="date" value={dia} onChange={(e) => e.target.value && setDia(e.target.value)}
              className="rounded-lg bg-white/5 ring-1 ring-white/10 px-2 py-1 text-slate-200 [color-scheme:dark]" title="Dia do post-it" />
            {!novo && item.tipo === 'tarefa' && (
              <Pilula ativo={item.feito} onClick={() => act.marcar(item, !item.feito)}>{item.feito ? '✓ Feita' : '☐ Marcar como feita'}</Pilula>
            )}
            {!novo && posicao?.n > 1 && (
              <span className="flex items-center gap-1" title="Mudar a posição deste post-it no dia (no computador também dá para arrastar em cima de outro post-it)">
                <Pilula ativo={false} onClick={() => onOrdem(item, -1)}>↑ Subir</Pilula>
                <Pilula ativo={false} onClick={() => onOrdem(item, 1)}>↓ Descer</Pilula>
                <span className="text-[11px] text-slate-500 tabular-nums">{posicao.k + 1}º de {posicao.n}</span>
              </span>
            )}
            {!novo && <span className="text-[11px] text-slate-500">Criado por {item.autor_nome ?? '—'}</span>}
          </div>
          <div className="flex items-center gap-2">
            {!novo && <button onClick={() => { if (window.confirm('Apagar este post-it?')) { act.excluir(item); onFechar() } }} className="text-xs text-slate-500 hover:text-red-300">Apagar</button>}
            <Button className="ml-auto" size="sm" onClick={onFechar}>Cancelar</Button>
            <Button size="sm" variant="primary" onClick={salvar}>{novo ? 'Colar Post-it' : 'Salvar'}</Button>
          </div>
        </div>
      </div>
    </div>
  )
}

/* ---------- review do dia: folha compartilhada; cada um escreve na sua parte */
function ReviewAberto({ dia, revs, me, act, membros, pendentes, onFechar }) {
  const meu = revs.find((r) => r.autor === me?.user_id) ?? null
  const outros = revs.filter((r) => r !== meu)
  const [ruim, setRuim] = useState(meu?.texto ?? '')
  const [pendente, setPendente] = useState(meu?.pendente ?? '')
  const amanha = addDaysISO(dia, 1)
  const faltam = membros.filter((m) => !revs.some((r) => r.autor === m.user_id))

  const salvar = () => {
    const r = capricha(ruim), p = capricha(pendente)
    if (!meu) { if (r || p) act.review(dia, r, p) }
    else if (r !== (meu.texto ?? '') || p !== (meu.pendente ?? '')) act.atualizar(meu, { texto: r, pendente: p || null })
    onFechar()
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 backdrop-blur-sm p-4 overflow-y-auto" onMouseDown={(e) => { if (e.target === e.currentTarget) salvar() }}
      onKeyDown={(e) => { if (e.key === 'Escape') salvar() }}>
      <div className="w-full max-w-lg space-y-3 my-auto">
        <div className="relative mx-auto rounded-[3px] bg-white border-l-4 border-red-300 p-5 pt-6 text-neutral-900 shadow-[0_20px_50px_rgba(0,0,0,.7)] rotate-[-.5deg]">
          <span aria-hidden className="absolute -top-3 left-1/2 -translate-x-1/2 h-6 w-24 rounded-sm bg-neutral-300/70 rotate-[-3deg]" />
          <div className="flex items-start gap-2 mb-2">
            <div>
              <div className="text-lg font-bold">📝 Review do Dia</div>
              <div className="text-xs text-neutral-500">{DIA_SEMANA(dia)}{faltam.length ? ` · Falta: ${faltam.map((m) => m.name).join(', ')}` : ' · Todos preencheram'}</div>
            </div>
            <button onClick={salvar} className="ml-auto text-lg leading-none text-neutral-500 hover:text-black" title="Fechar (Esc)">✕</button>
          </div>

          {!!outros.length && (
            <div style={{ ...MAO, ...CADERNO }} className="text-xl leading-[22px] divide-y divide-neutral-200 mb-2">
              {outros.map((r) => <SecaoPessoa key={r.id} r={r} />)}
            </div>
          )}

          <div className={cx(outros.length && 'border-t-2 border-dashed border-neutral-300 pt-3')}>
            <div className="font-sans text-[11px] font-bold uppercase tracking-wider text-neutral-600 mb-2">{me?.name ?? 'Você'} (você)</div>
            <label className="block text-xs font-bold uppercase tracking-wider text-red-700 mb-1">⚠️ Aconteceu algo de ruim?</label>
            <textarea autoFocus value={ruim} onChange={(e) => setRuim(e.target.value)} rows={3} placeholder="Ex.: o SPEI caiu à tarde e perdemos vendas…"
              style={{ ...MAO, ...CADERNO }} className="w-full resize-none bg-transparent outline-none text-xl leading-[22px] placeholder:text-neutral-400 mb-2" />
            <label className="block text-xs font-bold uppercase tracking-wider text-orange-700 mb-1">⏳ O que foi proposto e não terminou? Por quê?</label>
            <textarea value={pendente} onChange={(e) => setPendente(e.target.value)} rows={3} placeholder="Ex.: não terminei o funil porque faltou o áudio…"
              style={{ ...MAO, ...CADERNO }} className="w-full resize-none bg-transparent outline-none text-xl leading-[22px] placeholder:text-neutral-400" />
          </div>
        </div>

        <div className="rounded-2xl bg-neutral-900 ring-1 ring-white/10 p-3 space-y-3 text-sm">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">Suas tarefas deste dia que ficaram abertas</div>
            {!pendentes.length ? <div className="text-slate-500 text-xs">Nenhuma: tudo o que foi proposto foi feito. 🎉</div> : (
              <ul className="space-y-1.5">
                {pendentes.map((t) => (
                  <li key={t.id} className="flex items-center gap-2">
                    <Bolinha i={t} />
                    <span className="flex-1 min-w-0 truncate" title={t.texto}>{t.texto}</span>
                    <button className="text-xs text-slate-400 hover:text-white shrink-0" onClick={() => act.marcar(t, true)}>✓ Feita</button>
                    <button className="text-xs text-orange-300 hover:underline shrink-0" onClick={() => act.atualizar(t, { dia: amanha })}>Levar para {dataCurta(amanha)}</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex items-center gap-2">
            {meu && <button onClick={() => { if (window.confirm('Apagar a sua parte do review?')) { act.excluir(meu); onFechar() } }} className="text-xs text-slate-500 hover:text-red-300">Apagar minha parte</button>}
            <Button className="ml-auto" size="sm" onClick={onFechar}>Cancelar</Button>
            <Button size="sm" variant="primary" onClick={salvar}>Salvar Review</Button>
          </div>
        </div>
      </div>
    </div>
  )
}
