// Erros dos Chips: anota cada erro que um chip deu (código que não chega, erro de segurança, caiu rápido...)
// e mostra quais chips e quais celulares mais dão erro. Tabela public.chip_erros (src/lib/chipErros.js).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Card, Empty, Input, SectionTitle, Select, Textarea } from '../components/ui'
import { APPS, ERROS, isMissingTable, makeLocal, novoStore, ONDE, ondeLabel } from '../lib/chipErros'
import { IS_DEMO, useStore } from '../lib/store'
import { byChipNumber, cx, fmtDateTime } from '../lib/utils'

const VAZIO = { chip: '', celular: '', onde: 'whatsapp', app: '', erro: ERROS[0], detalhe: '' }
const DIAS_RANKING = 30

export default function ChipErrosView() {
  const { data, derived, toast } = useStore()
  const [store, setStore] = useState(novoStore)
  const [lista, setLista] = useState(null)
  const [form, setForm] = useState(VAZIO)
  const [salvando, setSalvando] = useState(false)
  const [busca, setBusca] = useState('')
  const [filtroErro, setFiltroErro] = useState('')
  const [filtroOnde, setFiltroOnde] = useState('')
  const [verResolvidos, setVerResolvidos] = useState(false)

  const reload = useCallback(async () => {
    try { setLista(await store.load()) } catch (e) {
      if (!store.local && isMissingTable(e)) setStore(makeLocal())
      else toast(e.message || String(e), 'err', 6000)
    }
  }, [store, toast])
  useEffect(() => { reload() }, [reload])
  useEffect(() => store.subscribe(() => reload()), [store, reload])

  const chips = useMemo(() => [...data.chips].sort(byChipNumber), [data.chips])
  const chipPorNome = useMemo(() => new Map(chips.map((c) => [(c.nickname || c.number || '').toLowerCase(), c])), [chips])
  const set = (k, v) => setForm((f) => {
    const n = { ...f, [k]: v }
    if (k === 'chip') { const c = chipPorNome.get(v.trim().toLowerCase()); if (c?.celular) n.celular = c.celular }
    return n
  })

  const registrar = async () => {
    if (!form.chip.trim()) return toast('Escolha o chip.', 'err')
    const c = chipPorNome.get(form.chip.trim().toLowerCase())
    setSalvando(true)
    try {
      await store.add({
        chip_id: c?.id ?? null, etiqueta: c ? (c.nickname || c.number) : form.chip.trim(), celular: form.celular.trim() || null,
        onde: form.onde, app: form.app || null, erro: form.erro, detalhe: form.detalhe.trim() || null, criado_por_nome: derived.me?.name ?? null,
      })
      setForm(VAZIO)
      toast('Erro anotado.')
      await reload()
    } catch (e) { toast(e.message || String(e), 'err', 6000) } finally { setSalvando(false) }
  }
  const run = async (fn) => { try { await fn(); await reload() } catch (e) { toast(e.message || String(e), 'err', 6000) } }

  const desde = Date.now() - DIAS_RANKING * 86_400_000
  const recentes = useMemo(() => (lista ?? []).filter((r) => new Date(r.created_at).getTime() >= desde), [lista, desde])
  const contar = (chave) => {
    const m = new Map()
    for (const r of recentes) { const k = r[chave] || '—'; m.set(k, (m.get(k) ?? 0) + 1) }
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }
  const porChip = useMemo(() => contar('etiqueta'), [recentes]) // eslint-disable-line react-hooks/exhaustive-deps
  const porCelular = useMemo(() => contar('celular'), [recentes]) // eslint-disable-line react-hooks/exhaustive-deps
  const porErro = useMemo(() => contar('erro'), [recentes]) // eslint-disable-line react-hooks/exhaustive-deps

  const filtrada = useMemo(() => {
    const b = busca.trim().toLowerCase()
    return (lista ?? []).filter((r) => (verResolvidos || !r.resolvido)
      && (!filtroErro || r.erro === filtroErro) && (!filtroOnde || r.onde === filtroOnde)
      && (!b || [r.etiqueta, r.celular, r.app, r.erro, r.detalhe, r.criado_por_nome].some((x) => String(x ?? '').toLowerCase().includes(b))))
  }, [lista, busca, filtroErro, filtroOnde, verResolvidos])

  if (!lista) return <Empty>Carregando os erros…</Empty>

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Erros dos Chips</h2>
        <p className="text-sm text-slate-400">Anote aqui cada erro que um chip der. Com o tempo dá para ver se o problema é o chip, o celular ou o app.</p>
        {store.local && !IS_DEMO && <p className="mt-1 text-xs text-amber-400">A tabela ainda não existe no banco: por enquanto os erros ficam só neste navegador.</p>}
      </div>

      <Card className="p-4 space-y-3">
        <SectionTitle>Anotar Erro</SectionTitle>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="text-xs text-slate-400 space-y-1">
            <span>Chip</span>
            <Input list="chip-erros-chips" value={form.chip} onChange={(e) => set('chip', e.target.value)} placeholder="Ex.: TIM 05 - 3211" />
            <datalist id="chip-erros-chips">{chips.map((c) => <option key={c.id} value={c.nickname || c.number} />)}</datalist>
          </label>
          <label className="text-xs text-slate-400 space-y-1">
            <span>Celular</span>
            <Input value={form.celular} onChange={(e) => set('celular', e.target.value)} placeholder="Ex.: F" />
          </label>
          <label className="text-xs text-slate-400 space-y-1">
            <span>Onde</span>
            <Select value={form.onde} onChange={(e) => set('onde', e.target.value)} options={ONDE} />
          </label>
          <label className="text-xs text-slate-400 space-y-1">
            <span>App</span>
            <Select value={form.app} onChange={(e) => set('app', e.target.value)} options={[{ value: '', label: '—' }, ...APPS]} />
          </label>
          <label className="text-xs text-slate-400 space-y-1">
            <span>Erro</span>
            <Select value={form.erro} onChange={(e) => set('erro', e.target.value)} options={ERROS} />
          </label>
        </div>
        <Textarea rows={2} value={form.detalhe} onChange={(e) => set('detalhe', e.target.value)} placeholder="O que aconteceu (opcional)" />
        <div className="flex justify-end"><Button variant="primary" onClick={registrar} disabled={salvando}>{salvando ? 'Anotando…' : 'Anotar Erro'}</Button></div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        {[['Chips com Mais Erros', porChip], ['Celulares com Mais Erros', porCelular], ['Erros Mais Comuns', porErro]].map(([titulo, linhas]) => (
          <Card key={titulo} className="p-4">
            <SectionTitle right={<span className="text-xs text-slate-500">Últimos {DIAS_RANKING} Dias</span>}>{titulo}</SectionTitle>
            {linhas.length === 0 ? <p className="text-sm text-slate-500">Nenhum erro anotado.</p> : (
              <ul className="space-y-1 text-sm">
                {linhas.slice(0, 8).map(([k, n]) => (
                  <li key={k} className="flex justify-between gap-2">
                    <button className="truncate text-left hover:underline" onClick={() => setBusca(k === '—' ? '' : k)}>{k}</button>
                    <span className={cx('rounded-full px-2 text-xs tabular-nums', n >= 3 ? 'bg-red-500 text-white' : 'bg-white/10')}>{n}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ))}
      </div>

      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap gap-2 items-center">
          <Input className="max-w-xs" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar chip, celular, app…" />
          <Select className="max-w-[220px]" value={filtroErro} onChange={(e) => setFiltroErro(e.target.value)} options={[{ value: '', label: 'Todos os Erros' }, ...ERROS]} />
          <Select className="max-w-[180px]" value={filtroOnde} onChange={(e) => setFiltroOnde(e.target.value)} options={[{ value: '', label: 'Todos os Lugares' }, ...ONDE]} />
          <label className="flex items-center gap-1.5 text-sm text-slate-400"><input type="checkbox" checked={verResolvidos} onChange={(e) => setVerResolvidos(e.target.checked)} /> Mostrar Resolvidos</label>
          <span className="ml-auto text-xs text-slate-500">{filtrada.length} {filtrada.length === 1 ? 'erro' : 'erros'}</span>
        </div>
        {filtrada.length === 0 ? <Empty>Nenhum erro por aqui.</Empty> : (
          <div className="divide-y divide-white/5">
            {filtrada.map((r) => (
              <div key={r.id} className={cx('py-2.5 flex flex-wrap items-start gap-x-3 gap-y-1 text-sm', r.resolvido && 'opacity-50')}>
                <span className="w-32 shrink-0 text-xs text-slate-500 tabular-nums">{fmtDateTime(r.created_at)}</span>
                <span className="font-medium">{r.etiqueta || '—'}</span>
                {r.celular && <span className="rounded-full bg-white/10 px-2 text-xs">Celular {r.celular}</span>}
                <span className="rounded-full bg-red-500/20 text-red-200 px-2 text-xs">{r.erro}</span>
                <span className="text-xs text-slate-400">{ondeLabel(r.onde)}{r.app ? ` · ${r.app}` : ''}</span>
                {r.detalhe && <p className="basis-full text-slate-300 sm:pl-[8.75rem]">{r.detalhe}</p>}
                <div className="basis-full flex gap-2 sm:pl-[8.75rem] text-xs text-slate-500 items-center">
                  {r.criado_por_nome && <span>Anotado por {r.criado_por_nome}</span>}
                  <Button size="sm" onClick={() => run(() => store.update(r.id, { resolvido: !r.resolvido }))}>{r.resolvido ? 'Reabrir' : 'Resolvido'}</Button>
                  <Button size="sm" onClick={() => window.confirm('Apagar este erro?') && run(() => store.remove(r.id))}>Apagar</Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}
