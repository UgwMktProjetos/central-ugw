// Minhas Anotações: mural de post-its pessoais, filtrado por dia, semana ou mês.
// A cor de cada post-it diz o que ele é (legenda no topo, que também filtra).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Legenda from '../components/Legenda'
import { Button, Input } from '../components/ui'
import { CORES_POSTIT, corPostit, diaPostit, isMissingTable, makeLocal, novoStore, periodoAgora } from '../lib/postits'
import { useStore } from '../lib/store'
import { addDaysISO, cx, todayISO } from '../lib/utils'

const MODOS = [['dia', 'Dia'], ['semana', 'Semana'], ['mes', 'Mês'], ['tudo', 'Tudo']]
export const MAO = { fontFamily: "'Patrick Hand', 'Comic Sans MS', cursive" }
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1)
const fmt = (iso, o) => new Date(iso + 'T12:00:00').toLocaleDateString('pt-BR', o)
const inicioSemana = (iso) => { const d = new Date(iso + 'T12:00:00'); return addDaysISO(iso, -((d.getDay() + 6) % 7)) }
const addMes = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(1); d.setMonth(d.getMonth() + n); return d.toLocaleDateString('en-CA') }
export const giroDe = (id) => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0; return ((Math.abs(h) % 7) - 3) * 0.6 }
/** primeira letra maiúscula, sem espaços sobrando */
export const capricha = (t) => { const s = String(t ?? '').replace(/[ \t]+\n/g, '\n').trim(); return s.charAt(0).toUpperCase() + s.slice(1) }

/** intervalo [de, ate] do período escolhido + título */
function periodo(modo, ref) {
  if (modo === 'dia') return { de: ref, ate: ref, titulo: ref === todayISO() ? 'Hoje' : cap(fmt(ref, { weekday: 'long', day: 'numeric', month: 'long' })) }
  if (modo === 'semana') {
    const de = inicioSemana(ref), ate = addDaysISO(de, 6)
    return { de, ate, titulo: `${fmt(de, { day: 'numeric', month: 'short' }).replace('.', '')} a ${fmt(ate, { day: 'numeric', month: 'short' }).replace('.', '')}` }
  }
  if (modo === 'mes') {
    const de = ref.slice(0, 8) + '01', ate = addDaysISO(addMes(de, 1), -1)
    return { de, ate, titulo: cap(fmt(de, { month: 'long', year: 'numeric' })) }
  }
  return { de: null, ate: null, titulo: 'Todas as Anotações' }
}

export default function PostitsView() {
  const { toast } = useStore()
  const [store, setStore] = useState(novoStore)
  const [lista, setLista] = useState(null)
  const [modo, setModo] = useState('semana')
  const [ref, setRef] = useState(todayISO)
  const [busca, setBusca] = useState('')
  const [cat, setCat] = useState('')
  const [novoId, setNovoId] = useState(null)

  const reload = useCallback(async () => {
    try { setLista(await store.load()) } catch (e) {
      if (!store.local && isMissingTable(e)) setStore(makeLocal())
      else toast(e.message || String(e), 'err', 6000)
    }
  }, [store, toast])
  useEffect(() => { reload() }, [reload])

  const run = async (fn) => { try { const r = await fn(); await reload(); return r } catch (e) { toast(e.message || String(e), 'err', 6000) } }
  const novo = () => run(async () => {
    const dia = modo === 'dia' ? ref : todayISO()
    const n = await store.add({ dia, periodo: periodoAgora(), texto: '', cor: cat || 'amarelo' })
    setNovoId(n.id)
    if (modo !== 'dia' && modo !== 'tudo') setRef(todayISO())
  })
  const salvar = (n, patch) => run(() => store.update(n.id, patch))
  const apagar = (n) => run(() => store.remove(n.id))

  const p = periodo(modo, ref)
  const mover = (dir) => setRef((r) => (modo === 'dia' ? addDaysISO(r, dir) : modo === 'semana' ? addDaysISO(r, 7 * dir) : addMes(r, dir)))

  const { fixados, doPeriodo } = useMemo(() => {
    const b = busca.trim().toLowerCase()
    const ok = (n) => n.id === novoId || ((!b || n.texto.toLowerCase().includes(b)) && (!cat || n.cor === cat))
    const noPeriodo = (n) => !p.de || (diaPostit(n) >= p.de && diaPostit(n) <= p.ate)
    const todos = (lista ?? []).filter(ok).sort((a, b2) => diaPostit(b2).localeCompare(diaPostit(a)) || b2.created_at.localeCompare(a.created_at))
    return {
      fixados: todos.filter((n) => n.fixado),
      doPeriodo: todos.filter((n) => !n.fixado && (noPeriodo(n) || n.id === novoId)),
    }
  }, [lista, busca, cat, p.de, p.ate, novoId])
  const contaCat = useMemo(() => { const c = {}; for (const n of lista ?? []) c[n.cor] = (c[n.cor] ?? 0) + 1; return c }, [lista])

  if (!lista) return <div className="text-center text-sm text-slate-500 py-12">Carregando suas anotações…</div>

  return (
    <div className="space-y-4">
      {store.local && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-amber-200">
          <span className="rounded-md bg-amber-400/10 ring-1 ring-amber-400/30 px-2 py-1">Prévia com exemplos: fica só neste navegador.</span>
          <button className="text-slate-400 hover:text-white" onClick={() => run(() => store.reset())}>↺ Zerar prévia</button>
        </div>
      )}

      <Legenda itens={CORES_POSTIT} ativo={cat} onAtivo={setCat} conta={contaCat} />

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-xl bg-white/5 ring-1 ring-white/10 p-0.5 text-sm">
          {MODOS.map(([k, l]) => (
            <button key={k} onClick={() => { setModo(k); setRef(todayISO()) }} className={cx('rounded-lg px-3 py-1.5', modo === k ? 'bg-white text-black font-semibold' : 'text-slate-400 hover:text-white')}>{l}</button>
          ))}
        </div>
        {modo !== 'tudo' && (
          <div className="flex items-center gap-1">
            <Button size="sm" onClick={() => mover(-1)} aria-label="Período anterior">‹</Button>
            <span className="min-w-[9rem] text-center font-semibold">{p.titulo}</span>
            <Button size="sm" onClick={() => mover(1)} aria-label="Próximo período">›</Button>
          </div>
        )}
        <div className="w-full sm:w-56 sm:ml-auto"><Input placeholder="🔎 Procurar nas anotações…" value={busca} onChange={(e) => setBusca(e.target.value)} /></div>
        <Button variant="primary" onClick={novo}>＋ Novo Post-it</Button>
      </div>

      {fixados.length > 0 && (
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">📌 Fixados</div>
          <Mural notas={fixados} novoId={novoId} onSalvar={salvar} onApagar={apagar} onPronto={() => setNovoId(null)} />
        </div>
      )}

      <div>
        <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
          {modo === 'tudo' ? 'Todas' : p.titulo} · {doPeriodo.length} {doPeriodo.length === 1 ? 'anotação' : 'anotações'}
        </div>
        {!doPeriodo.length
          ? <div className="rounded-2xl border border-dashed border-white/15 text-center text-sm text-slate-500 py-12">Nenhum post-it {modo === 'tudo' ? 'ainda' : 'neste período'}. Clique em <b>＋ Novo Post-it</b>.</div>
          : <Mural notas={doPeriodo} novoId={novoId} onSalvar={salvar} onApagar={apagar} onPronto={() => setNovoId(null)} />}
      </div>
    </div>
  )
}

/** legenda de cores (clique numa cor para filtrar) — usada aqui e na Agenda */
function Mural({ notas, novoId, onSalvar, onApagar, onPronto }) {
  return (
    <div className="grid gap-4 grid-cols-[repeat(auto-fill,minmax(190px,1fr))]">
      {notas.map((n) => <Postit key={n.id} n={n} novo={n.id === novoId} onSalvar={onSalvar} onApagar={onApagar} onPronto={onPronto} />)}
    </div>
  )
}

function Postit({ n, novo, onSalvar, onApagar, onPronto }) {
  const [editando, setEditando] = useState(novo)
  const [texto, setTexto] = useState(n.texto)
  const ref = useRef(null)
  useEffect(() => { if (!editando) setTexto(n.texto) }, [n.texto, editando])
  useEffect(() => { if (editando) ref.current?.focus() }, [editando])
  const giro = useMemo(() => giroDe(n.id), [n.id])
  const cor = corPostit(n.cor)

  const fechar = () => {
    setEditando(false)
    if (novo) onPronto()
    const t = capricha(texto)
    if (!t) { if (!n.texto) onApagar(n); else setTexto(n.texto); return }
    if (t !== n.texto) onSalvar(n, { texto: t })
  }

  return (
    <div style={{ transform: `rotate(${editando ? 0 : giro}deg)` }} title={`${cor.icon} ${cor.label}`}
      className={cx('group relative min-h-[180px] rounded-sm p-3 pt-4 text-neutral-900 shadow-[0_6px_14px_rgba(0,0,0,.45)] transition hover:rotate-0 hover:scale-[1.02] flex flex-col', cor.cls)}>
      <span className="absolute -top-2 left-1/2 -translate-x-1/2 h-4 w-14 rounded-sm bg-white/40 rotate-[-2deg]" aria-hidden />
      {editando ? (
        <textarea ref={ref} value={texto} onChange={(e) => setTexto(e.target.value)} onBlur={fechar} style={MAO}
          onKeyDown={(e) => { if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) e.currentTarget.blur() }}
          placeholder="O que você aprendeu ou quer lembrar?" className="flex-1 w-full resize-none bg-transparent outline-none text-lg leading-snug placeholder:text-neutral-500" />
      ) : (
        <div onClick={() => setEditando(true)} style={MAO} className="flex-1 cursor-text whitespace-pre-wrap break-words text-lg leading-snug">{n.texto}</div>
      )}
      <div className="mt-2 flex items-center gap-1.5 text-[11px] text-neutral-700">
        <span title={new Date(diaPostit(n) + 'T12:00:00').toLocaleDateString('pt-BR')}>{fmt(diaPostit(n), { day: '2-digit', month: '2-digit' })}</span>
        <span className="ml-auto flex items-center gap-1 opacity-60 group-hover:opacity-100 transition">
          {CORES_POSTIT.map((c) => (
            <button key={c.key} onMouseDown={(e) => e.preventDefault()} onClick={() => onSalvar(n, { cor: c.key })} title={`${c.icon} ${c.label}`}
              className={cx('h-3 w-3 rounded-full ring-1 ring-black/25', c.dot, n.cor === c.key && 'ring-2 ring-black/70')} />
          ))}
          <button onMouseDown={(e) => e.preventDefault()} onClick={() => onSalvar(n, { fixado: !n.fixado })} title={n.fixado ? 'Desafixar' : 'Fixar (aparece sempre)'}
            className={cx('ml-1', n.fixado ? '' : 'grayscale opacity-50 hover:opacity-100')}>📌</button>
          <button onMouseDown={(e) => e.preventDefault()} onClick={() => window.confirm('Apagar este post-it?') && onApagar(n)} title="Apagar" className="hover:text-red-700">✕</button>
        </span>
      </div>
    </div>
  )
}
