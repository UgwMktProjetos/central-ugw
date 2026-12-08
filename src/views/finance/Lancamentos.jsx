// Entradas (faturamento) e saídas (custos) do mês, com importação de planilha
import { useMemo, useState } from 'react'
import { Button, Card, Empty, Field, Input, Modal, Select, Textarea } from '../../components/ui'
import { CAT_SAQUE, fmtMonth, monthSaques, monthTotals, useFinance } from '../../lib/finance'
import { SaqueModal } from './Saque'
import { buildRows, detectColumns, readFinanceFile } from '../../lib/importFinance'
import { parseText } from '../../lib/importSheet'
import { useStore } from '../../lib/store'
import { cx, downloadFile, toCSV } from '../../lib/utils'
import { fmtDia, LancamentoModal, Loading, money, MonthPicker, NoAccess, PreviewBanner } from './common'

export default function Lancamentos() {
  const { allowed, fin, mes, act } = useFinance()
  const [tipo, setTipo] = useState('')
  const [cat, setCat] = useState('')
  const [q, setQ] = useState('')
  const [edit, setEdit] = useState(null)
  const [imp, setImp] = useState(false)
  const [cats, setCats] = useState(false)
  const [saque, setSaque] = useState(null)

  const t = useMemo(() => fin && monthTotals(fin, mes), [fin, mes])
  const list = useMemo(() => {
    if (!t) return []
    const lq = q.toLowerCase()
    return t.lanc.filter((l) => (!tipo || l.tipo === tipo) && (!cat || l.categoria === cat) &&
      (!q || `${l.descricao} ${l.categoria}`.toLowerCase().includes(lq)))
  }, [t, tipo, cat, q])

  if (!allowed) return <NoAccess />
  if (!fin) return <Loading />
  const allCats = [...new Set(t.lanc.map((l) => l.categoria).filter(Boolean))].sort()
  const filtEnt = list.filter((l) => l.tipo === 'entrada').reduce((a, l) => a + l.valor, 0)
  const filtSai = list.filter((l) => l.tipo === 'saida').reduce((a, l) => a + l.valor, 0)

  const exportar = () => downloadFile(`lancamentos-${mes.slice(0, 7)}.csv`, toCSV(list, [
    { label: 'Data', get: (l) => fmtDia(l.data) }, { label: 'Tipo', get: (l) => (l.tipo === 'entrada' ? 'Entrada' : 'Saída') },
    { label: 'Categoria', get: (l) => l.categoria }, { label: 'Descrição', get: (l) => l.descricao },
    { label: 'Valor', get: (l) => l.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) },
  ]))

  return (
    <div className="space-y-4">
      <PreviewBanner />
      <MonthPicker />
      <div className="flex flex-wrap items-center gap-2 justify-end">
        <div className="flex flex-wrap gap-2">
          <Button variant="ok" onClick={() => setSaque({})}>⇣ Saque XPAG</Button>
          <Button variant="ok" onClick={() => setEdit({ tipo: 'entrada' })}>↑ Entrada</Button>
          <Button variant="danger" onClick={() => setEdit({ tipo: 'saida' })}>↓ Saída</Button>
          <Button onClick={() => setImp(true)}>⇪ Importar Planilha</Button>
          <Button onClick={exportar} disabled={!list.length}>⇩ Exportar</Button>
          <Button onClick={() => setCats(true)}>Categorias</Button>
        </div>
      </div>

      <div className="grid gap-2 grid-cols-3">
        {[['Faturamento', t.entradas, 'text-emerald-300'], ['Custos', t.saidas, 'text-red-300'], ['Lucro', t.lucro, t.lucro >= 0 ? 'text-white' : 'text-red-300']].map(([l, v, c]) => (
          <Card key={l} className="p-3"><div className="text-xs text-slate-400">{l}</div><div className={cx('text-lg sm:text-xl font-bold tabular-nums', c)}>{money(v)}</div></Card>
        ))}
      </div>

      <SaquesResumo />

      <div className="flex flex-wrap gap-2">
        <Input placeholder="🔎 Buscar descrição ou categoria…" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-sm flex-1 min-w-[200px]" />
        <Select className="!w-auto" value={tipo} onChange={(e) => setTipo(e.target.value)} options={[{ value: '', label: 'Entradas e Saídas' }, { value: 'entrada', label: 'Só Entradas' }, { value: 'saida', label: 'Só Saídas' }]} />
        <Select className="!w-auto" value={cat} onChange={(e) => setCat(e.target.value)} options={[{ value: '', label: 'Todas as Categorias' }, ...allCats]} />
      </div>

      {!list.length ? <Empty>{t.lanc.length ? 'Nenhum lançamento com esses filtros.' : `Nenhum lançamento em ${fmtMonth(mes)}.`}</Empty> : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-slate-400 border-b border-white/10">
              <tr><th className="text-left font-medium px-3 py-2">Data</th><th className="text-left font-medium px-3 py-2">Categoria</th>
                <th className="text-left font-medium px-3 py-2">Descrição</th><th className="text-right font-medium px-3 py-2">Valor</th><th className="w-20" /></tr>
            </thead>
            <tbody>
              {list.map((l) => (
                <tr key={l.id} className="border-b border-white/5 hover:bg-white/[.03] cursor-pointer" onClick={() => (l.diario ? (window.location.hash = '#/faturamento') : l.taxa ? setSaque(l.saque) : l.categoria === CAT_SAQUE ? setSaque(l.banco ? { data: l.data, valor: l.valor } : l) : l.banco ? (window.location.hash = '#/banco') : setEdit(l))}>
                  <td className="px-3 py-2 tabular-nums text-slate-400 whitespace-nowrap">{fmtDia(l.data)}</td>
                  <td className="px-3 py-2 whitespace-nowrap"><span className={cx('inline-block h-2 w-2 rounded-full mr-2', l.tipo === 'entrada' ? 'bg-emerald-500' : 'bg-red-500')} />{l.categoria || '—'}</td>
                  <td className="px-3 py-2 text-slate-300 max-w-[360px] truncate">{l.descricao}{l.diario && <span className="ml-2 text-[10px] rounded bg-sky-500/15 text-sky-300 px-1.5 py-0.5">Faturamento Diário</span>}{l.banco && <span className="ml-2 text-[10px] rounded bg-violet-500/15 text-violet-300 px-1.5 py-0.5">Conta Simples</span>}{l.categoria === CAT_SAQUE && <span className="ml-2 text-[10px] rounded bg-white/10 text-slate-300 px-1.5 py-0.5" title="O saque é dinheiro saindo da XPAG para a conta: entra no caixa, não no faturamento">Só caixa</span>}</td>
                  <td className={cx('px-3 py-2 text-right tabular-nums font-medium whitespace-nowrap', l.tipo === 'entrada' ? 'text-emerald-300' : 'text-red-300')}>{l.tipo === 'saida' ? '− ' : '+ '}{money(l.valor)}</td>
                  <td className="px-2 py-2 text-right" onClick={(e) => e.stopPropagation()}>
                    {!l.diario && !l.banco && !l.taxa && <button className="text-xs text-slate-500 hover:text-red-300 px-2 py-1" onClick={() => confirm(`Excluir ${l.tipo === 'entrada' ? 'entrada' : 'saída'} de ${money(l.valor)}?`) && act.remove('fin_lancamentos', l.id)}>Excluir</button>}
                  </td>
                </tr>
              ))}
            </tbody>
            {(tipo || cat || q) && (
              <tfoot><tr className="text-xs text-slate-400"><td colSpan={3} className="px-3 py-2">{list.length} lançamento(s) filtrado(s)</td>
                <td className="px-3 py-2 text-right tabular-nums">{money(filtEnt - filtSai)}</td><td /></tr></tfoot>
            )}
          </table>
        </Card>
      )}

      {edit && <LancamentoModal open initial={edit} onClose={() => setEdit(null)} />}
      {saque && <SaqueModal initial={saque.id || saque.data ? saque : null} onClose={() => setSaque(null)} />}
      {imp && <ImportModal onClose={() => setImp(false)} />}
      {cats && <CategoriasModal onClose={() => setCats(false)} />}
    </div>
  )
}

/** linha com os saques da XPAG do mês e quanto foi de taxa */
export function SaquesResumo() {
  const { fin, mes } = useFinance()
  const [abrir, setAbrir] = useState(null)
  const s = monthSaques(fin, mes)
  if (!s.n) return null
  const semMxn = s.list.filter((l) => !l.orig_valor || !l.cotacao)
  return (
    <div className="rounded-xl bg-white/[.03] ring-1 ring-white/10 px-4 py-2.5 text-sm flex flex-wrap items-center gap-x-5 gap-y-1 tabular-nums">
      {abrir && <SaqueModal initial={abrir.banco ? { data: abrir.data, valor: abrir.valor } : abrir} onClose={() => setAbrir(null)} />}
      {semMxn.length > 0 && (
        <button className="basis-full text-left text-amber-300 hover:text-amber-200" onClick={() => setAbrir(semMxn[semMxn.length - 1])}>
          ⚠ {semMxn.length} saque(s) sem o valor em MX$: a taxa deles ainda não desconta do lucro. Informar o de {fmtDia(semMxn[semMxn.length - 1].data)} ({money(semMxn[semMxn.length - 1].valor)}) →
        </button>
      )}
      <span className="text-slate-400">Saques da XPAG no mês: <b className="text-slate-200">{s.n}</b></span>
      <span className="text-slate-400">Sacado: <b className="text-slate-200">MX$ {s.mxn.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b></span>
      <span className="text-slate-400">Caiu na conta: <b className="text-emerald-300">{money(s.recebido)}</b></span>
      {s.pct != null && <span className="text-slate-400">Taxas (spread + saque): <b className="text-red-300">{money(s.taxas)} · {s.pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%</b></span>}
    </div>
  )
}

function ImportModal({ onClose }) {
  const { fin, act } = useFinance()
  const { toast } = useStore()
  const [sheets, setSheets] = useState(null)
  const [sheet, setSheet] = useState(0)
  const [text, setText] = useState('')
  const [defTipo, setDefTipo] = useState('entrada')
  const [skipDup, setSkipDup] = useState(true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const rows = sheets ? sheets[sheet]?.rows ?? [] : text.trim() ? parseText(text) : []
  const det = rows.length ? detectColumns(rows) : null
  const res = det ? buildRows(rows, det, defTipo, fin.lancamentos.filter((l) => !l.diario && !l.banco)) : null
  const toImport = res ? res.items.filter((i) => !(skipDup && i.duplicado)) : []
  const dups = res ? res.items.filter((i) => i.duplicado).length : 0
  const tem = (k) => det?.idx[k] != null

  const onFile = async (f) => {
    if (!f) return
    setErr('')
    try { const s = await readFinanceFile(f); setSheets(s); setSheet(Math.max(0, s.findIndex((x) => detectColumns(x.rows)))) }
    catch (e) { setErr('Não consegui ler o arquivo: ' + e.message) }
  }
  const go = async () => {
    setBusy(true)
    try {
      const list = toImport.map(({ duplicado, ...r }) => r)
      for (let i = 0; i < list.length; i += 500) await act.add('fin_lancamentos', list.slice(i, i + 500), null)
      toast(`${list.length} lançamento(s) importado(s)`)
      onClose()
    } finally { setBusy(false) }
  }

  return (
    <Modal open wide onClose={onClose} title="Importar Entradas e Saídas"
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" disabled={!toImport.length || busy} onClick={go}>{busy ? 'Importando…' : `Importar ${toImport.length} Lançamento(s)`}</Button></>}>
      <p className="text-sm text-slate-400 mb-3">
        A planilha precisa ter uma coluna de <b className="text-slate-200">Data</b> e uma de <b className="text-slate-200">Valor</b> (ou colunas separadas de <b className="text-slate-200">Entrada</b> e <b className="text-slate-200">Saída</b>).
        Categoria, Descrição e Tipo são opcionais. Valor negativo vira saída.
      </p>
      <div className="grid sm:grid-cols-2 gap-3 mb-3">
        <Field label="Arquivo (Excel ou CSV)">
          <input type="file" accept=".xlsx,.xls,.ods,.csv,.tsv,.txt" onChange={(e) => onFile(e.target.files[0])}
            className="block w-full text-sm text-slate-400 file:mr-3 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-2 file:text-slate-200" />
        </Field>
        {sheets?.length > 1 && <Field label="Aba da Planilha"><Select value={sheet} onChange={(e) => setSheet(Number(e.target.value))} options={sheets.map((s, i) => ({ value: i, label: s.name }))} /></Field>}
      </div>
      {!sheets && (
        <Field label="Ou cole aqui (copie as células do Google Planilhas / Excel, com os títulos)">
          <Textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Data\tCategoria\tDescrição\tValor\n01/12/2026\tVendas\tVendas do dia\t8.450,00'} />
        </Field>
      )}
      {sheets && <button className="text-xs text-slate-400 hover:text-white" onClick={() => { setSheets(null); setSheet(0) }}>× Trocar arquivo / colar texto</button>}
      {err && <p className="text-sm text-red-300 mt-2">{err}</p>}

      {rows.length > 0 && !det && <p className="text-sm text-amber-300 mt-3">Não achei as colunas de Data e Valor. Confira se a primeira linha tem os títulos.</p>}

      {res && (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400">
            <span>Colunas: {['data', 'tipo', 'categoria', 'descricao', 'valor', 'entrada', 'saida'].filter(tem).map((k) => ({ data: 'Data', tipo: 'Tipo', categoria: 'Categoria', descricao: 'Descrição', valor: 'Valor', entrada: 'Entrada', saida: 'Saída' }[k])).join(' · ')}</span>
            {res.skipped.length > 0 && <span className="text-amber-300" title={res.skipped.slice(0, 20).map((s) => `linha ${s.linha}: ${s.motivo}`).join('\n')}>{res.skipped.length} linha(s) ignorada(s)</span>}
          </div>
          <div className="flex flex-wrap gap-3 items-end">
            {!tem('tipo') && !tem('entrada') && !tem('saida') && (
              <Field label="A planilha não diz se é entrada ou saída. Valores positivos são:">
                <Select className="!w-auto" value={defTipo} onChange={(e) => setDefTipo(e.target.value)} options={[{ value: 'entrada', label: 'Entradas (faturamento)' }, { value: 'saida', label: 'Saídas (custos)' }]} />
              </Field>
            )}
            {dups > 0 && (
              <label className="flex items-center gap-2 text-sm text-slate-300 pb-2">
                <input type="checkbox" checked={skipDup} onChange={(e) => setSkipDup(e.target.checked)} /> Pular {dups} que já estão lançados
              </label>
            )}
          </div>
          <div className="text-sm">
            <b className="text-emerald-300 tabular-nums">+ {money(toImport.filter((i) => i.tipo === 'entrada').reduce((a, i) => a + i.valor, 0))}</b>
            <span className="text-slate-500"> em entradas · </span>
            <b className="text-red-300 tabular-nums">− {money(toImport.filter((i) => i.tipo === 'saida').reduce((a, i) => a + i.valor, 0))}</b>
            <span className="text-slate-500"> em saídas</span>
          </div>
          <div className="max-h-64 overflow-auto rounded-xl ring-1 ring-white/10">
            <table className="w-full text-xs">
              <tbody>
                {res.items.slice(0, 200).map((i, k) => (
                  <tr key={k} className={cx('border-b border-white/5', i.duplicado && skipDup && 'opacity-40 line-through')}>
                    <td className="px-2 py-1.5 tabular-nums text-slate-400">{fmtDia(i.data)}</td>
                    <td className="px-2 py-1.5">{i.categoria || <span className="text-slate-600">Sem categoria</span>}</td>
                    <td className="px-2 py-1.5 text-slate-400 truncate max-w-[220px]">{i.descricao}</td>
                    <td className={cx('px-2 py-1.5 text-right tabular-nums', i.tipo === 'entrada' ? 'text-emerald-300' : 'text-red-300')}>{i.tipo === 'saida' ? '− ' : '+ '}{money(i.valor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {res.items.length > 200 && <div className="text-xs text-slate-500 px-2 py-1.5">… e mais {res.items.length - 200}</div>}
          </div>
        </div>
      )}
    </Modal>
  )
}

function CategoriasModal({ onClose }) {
  const { fin, act } = useFinance()
  const [ent, setEnt] = useState(fin.config.cat_entrada.join('\n'))
  const [sai, setSai] = useState(fin.config.cat_saida.join('\n'))
  const clean = (s) => [...new Set(s.split('\n').map((x) => x.trim()).filter(Boolean))]
  const save = async () => { await act.saveConfig({ cat_entrada: clean(ent), cat_saida: clean(sai) }, 'Categorias salvas'); onClose() }
  return (
    <Modal open onClose={onClose} title="Categorias"
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={save}>Salvar</Button></>}>
      <p className="text-xs text-slate-400 mb-3">Uma por linha. Mudar o nome aqui não altera lançamentos que já foram feitos.</p>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="↑ Categorias de Entrada"><Textarea rows={8} value={ent} onChange={(e) => setEnt(e.target.value)} /></Field>
        <Field label="↓ Categorias de Saída"><Textarea rows={8} value={sai} onChange={(e) => setSai(e.target.value)} /></Field>
      </div>
    </Modal>
  )
}
