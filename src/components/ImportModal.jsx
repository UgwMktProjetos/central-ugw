// Importar a planilha do Drive: colar (Ctrl+V) ou enviar arquivo → prévia organizada → importar
import { useMemo, useState } from 'react'
import { STAGE, STATUS } from '../lib/constants'
import { buildImport, detectColumns, FIELDS, mergePatch, parseFile, parseText } from '../lib/importSheet'
import { useStore } from '../lib/store'
import { cx, fmtPhone, todayISO } from '../lib/utils'
import { Badge, Button, Modal, Select, StatusPill, Textarea } from './ui'

export default function ImportModal({ onClose }) {
  const { data, actions, toast } = useStore()
  const [sheets, setSheets] = useState(null) // [{name, rows}]
  const [sheetIdx, setSheetIdx] = useState(0)
  const [pasted, setPasted] = useState('')
  const [cols, setCols] = useState(null)
  const [overwrite, setOverwrite] = useState(false)
  const [showIgnored, setShowIgnored] = useState(false)
  const [excluded, setExcluded] = useState(() => new Set())
  const [busy, setBusy] = useState(false)
  const [showMap, setShowMap] = useState(false)

  const rows = sheets?.[sheetIdx]?.rows ?? []

  function loadSheets(list) {
    const withData = list.filter((s) => s.rows.some((r) => r.some(Boolean)))
    // começa pela aba com mais telefones
    const best = withData.map((s, i) => [i, detectColumns(s.rows)]).sort((a, b) =>
      buildImport(withData[b[0]].rows, b[1]).summary.novo - buildImport(withData[a[0]].rows, a[1]).summary.novo)[0]
    setSheets(withData)
    setSheetIdx(best ? best[0] : 0)
    setCols(best ? best[1] : null)
    setExcluded(new Set())
  }
  function selectSheet(i) {
    setSheetIdx(i); setCols(detectColumns(sheets[i].rows)); setExcluded(new Set())
  }
  async function onFile(e) {
    const f = e.target.files?.[0]
    if (!f) return
    try { loadSheets(await parseFile(f)) } catch (err) { toast('Não consegui ler o arquivo: ' + err.message, 'err', 6000) }
  }
  function onPasteDone() {
    const r = parseText(pasted)
    if (!r.length) return
    loadSheets([{ name: 'Colado', rows: r }])
  }

  const result = useMemo(() => (cols ? buildImport(rows, cols, data.chips) : null), [rows, cols, data.chips])
  const items = result?.items ?? []
  const toImport = items.filter((it) => it.action !== 'ignorar' && !excluded.has(it.line))
  const visible = showIgnored ? items : items.filter((it) => it.action !== 'ignorar')

  function setField(key, value) {
    setCols((c) => {
      const map = { ...c.map }
      for (const k of Object.keys(map)) if (k !== 'notes' && map[k] === value) delete map[k]
      if (value === '') delete map[key]; else map[key] = Number(value)
      const width = Math.max(...rows.map((r) => r.length))
      map.notes = [...Array(width).keys()].filter((i) => !Object.entries(map).some(([k, v]) => k !== 'notes' && v === i))
      return { ...c, map }
    })
  }

  async function doImport() {
    setBusy(true)
    try {
      const novos = toImport.filter((it) => it.action === 'novo').map(({ chip }) => {
        const { recharge, ...c } = chip
        return { ...c, recharge_due_at: recharge ? todayISO() : null }
      })
      if (novos.length) await actions.createChips(novos)
      let upd = 0
      for (const it of toImport.filter((x) => x.action === 'atualizar')) {
        const patch = mergePatch(it.existing, it.chip, { overwriteStatus: overwrite })
        if (Object.keys(patch).length) { await actions.updateChip(it.existing.id, patch, null); upd++ }
      }
      toast(`Importação concluída: ${novos.length} número(s) novo(s)${upd ? `, ${upd} atualizado(s)` : ''}.`, 'ok', 6000)
      onClose()
    } catch { setBusy(false) }
  }

  const header = cols?.headerRow >= 0 ? rows[cols.headerRow] : null
  const colName = (i) => `${String.fromCharCode(65 + i)}${header?.[i] ? ` — ${header[i]}` : ''}`
  const width = Math.max(0, ...rows.map((r) => r.length))

  return (
    <Modal open onClose={onClose} wide title="Importar planilha"
      footer={sheets ? (
        <>
          <Button onClick={() => { setSheets(null); setCols(null); setPasted('') }}>← Voltar</Button>
          <Button variant="primary" onClick={doImport} disabled={busy || !toImport.length}>
            {busy ? 'Importando…' : `Importar ${toImport.length} número(s)`}
          </Button>
        </>
      ) : <Button onClick={onClose}>Cancelar</Button>}>

      {!sheets ? (
        <div className="space-y-5">
          <section className="rounded-xl bg-white/[.03] ring-1 ring-white/10 p-3 space-y-2">
            <div className="text-sm font-semibold">Opção 1 — Copiar e colar <Badge tone="green">mais fácil</Badge></div>
            <ol className="text-xs text-slate-400 list-decimal pl-4 space-y-0.5">
              <li>Abra a planilha no Google Drive, na aba que quer importar.</li>
              <li>Aperte <b className="text-slate-200">Ctrl+A</b> (seleciona tudo) e depois <b className="text-slate-200">Ctrl+C</b> (copia).</li>
              <li>Clique na caixa abaixo e aperte <b className="text-slate-200">Ctrl+V</b>.</li>
            </ol>
            <Textarea rows={5} placeholder="Cole aqui (Ctrl+V)…" value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              onPaste={(e) => { const t = e.clipboardData.getData('text'); setTimeout(() => { setPasted(t); const r = parseText(t); if (r.length) loadSheets([{ name: 'Colado', rows: r }]) }, 0) }} />
            {pasted && <Button size="sm" variant="primary" onClick={onPasteDone}>Continuar</Button>}
          </section>
          <section className="rounded-xl bg-white/[.03] ring-1 ring-white/10 p-3 space-y-2">
            <div className="text-sm font-semibold">Opção 2 — Enviar o arquivo</div>
            <p className="text-xs text-slate-400">No Google Planilhas: <b className="text-slate-200">Arquivo → Fazer download → Microsoft Excel (.xlsx)</b>. Depois escolha o arquivo baixado. Funciona com todas as abas de uma vez.</p>
            <input type="file" accept=".xlsx,.xls,.ods,.csv,.tsv,.txt" onChange={onFile}
              className="block w-full text-sm text-slate-300 file:mr-3 file:rounded-lg file:border-0 file:bg-sky-600 file:px-3 file:py-2 file:text-white file:cursor-pointer" />
          </section>
        </div>
      ) : (
        <div className="space-y-3">
          {sheets.length > 1 && (
            <div className="flex flex-wrap gap-1.5">
              {sheets.map((s, i) => (
                <button key={i} onClick={() => selectSheet(i)}
                  className={cx('rounded-full px-3 py-1 text-xs ring-1', i === sheetIdx ? 'bg-sky-500/15 ring-sky-500 text-sky-200' : 'ring-white/10 text-slate-400')}>
                  Aba: {s.name}
                </button>
              ))}
            </div>
          )}

          {/* resumo */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-emerald-500/10 ring-1 ring-emerald-500/30 p-2.5"><div className="text-2xl font-bold">{toImport.filter((i) => i.action === 'novo').length}</div><div className="text-[11px] text-slate-400">números novos</div></div>
            <div className="rounded-xl bg-sky-500/10 ring-1 ring-sky-500/30 p-2.5"><div className="text-2xl font-bold">{toImport.filter((i) => i.action === 'atualizar').length}</div><div className="text-[11px] text-slate-400">já existem (completar)</div></div>
            <button onClick={() => setShowIgnored((v) => !v)} className="text-left rounded-xl bg-white/5 ring-1 ring-white/10 p-2.5"><div className="text-2xl font-bold">{result.summary.ignorar}</div><div className="text-[11px] text-slate-400">ignorados · {showIgnored ? 'esconder' : 'ver'}</div></button>
          </div>
          <div className="flex flex-wrap gap-1.5 text-[11px]">
            {Object.entries(result.summary.byStatus).map(([k, n]) => <span key={k} className="flex items-center gap-1"><StatusPill status={k} /> {n}</span>)}
          </div>

          {/* colunas */}
          <div className="text-xs">
            <button onClick={() => setShowMap((v) => !v)} className="text-sky-300 hover:underline">{showMap ? '▾' : '▸'} Ajustar colunas (se algo saiu no lugar errado)</button>
            {showMap && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-2">
                {FIELDS.map((f) => (
                  <label key={f.key} className="block">
                    <span className="block text-[11px] text-slate-400 mb-0.5">{f.label}</span>
                    <Select value={cols.map[f.key] ?? ''} onChange={(e) => setField(f.key, e.target.value)}
                      options={[{ value: '', label: '— Nenhuma —' }, ...[...Array(width).keys()].map((i) => ({ value: i, label: colName(i) }))]} />
                  </label>
                ))}
              </div>
            )}
          </div>

          {result.summary.atualizar > 0 && (
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} />
              Também atualizar a situação dos números que já existem no app (senão, só completa campos vazios)
            </label>
          )}

          {/* prévia */}
          <div className="overflow-auto max-h-[45dvh] rounded-xl ring-1 ring-white/10">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-[#1a1a1a] text-slate-400">
                <tr>
                  <th className="px-2 py-1.5 text-left">✓</th>
                  <th className="px-2 py-1.5 text-left">Chip</th>
                  <th className="px-2 py-1.5 text-left">Telefone</th>
                  <th className="px-2 py-1.5 text-left">Situação</th>
                  <th className="px-2 py-1.5 text-left">Onde roda</th>
                  <th className="px-2 py-1.5 text-left">Aparelho / conta</th>
                  <th className="px-2 py-1.5 text-left">Observações</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((it) => {
                  const off = it.action === 'ignorar' || excluded.has(it.line)
                  return (
                    <tr key={it.line} className={cx('border-t border-white/5 align-top', off && 'opacity-40')}>
                      <td className="px-2 py-1.5">
                        {it.action !== 'ignorar' && (
                          <input type="checkbox" checked={!excluded.has(it.line)}
                            onChange={() => setExcluded((s) => { const n = new Set(s); n.has(it.line) ? n.delete(it.line) : n.add(it.line); return n })} />
                        )}
                      </td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{it.chip.nickname || '—'}<div className="text-[10px] text-slate-500">linha {it.line}</div></td>
                      <td className="px-2 py-1.5 whitespace-nowrap font-mono">
                        {it.chip.number ? fmtPhone(it.chip.number) : <span className="text-red-300">{it.raw.number || '—'}</span>}
                        {it.raw.number && it.chip.number && <div className="text-[10px] text-slate-500 font-sans">era: {it.raw.number}</div>}
                      </td>
                      <td className="px-2 py-1.5 whitespace-nowrap">
                        <StatusPill status={it.chip.status} />
                        {it.chip.stage && <span className="ml-1 text-violet-300">{STAGE[it.chip.stage]}</span>}
                        {it.raw.status && <div className="text-[10px] text-slate-500">era: {it.raw.status}</div>}
                      </td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{it.chip.running_on || '—'}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{[it.chip.device, it.chip.wa_account].filter(Boolean).join(' · ') || '—'}</td>
                      <td className="px-2 py-1.5 min-w-[200px]">
                        {it.reason && <div className={it.action === 'ignorar' ? 'text-red-300' : 'text-sky-300'}>{it.reason}</div>}
                        <span className="text-slate-400">{it.chip.notes}</span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-slate-500">
            Telefones padronizados com DDD (o 9 que faltava foi acrescentado). Números repetidos entram uma vez só. Chips sem uso entram como <b className="text-violet-300">Estoque</b> com a etapa (novo, aquecendo, pronto).
            Desmarque o que não quiser importar.
          </p>
        </div>
      )}
    </Modal>
  )
}
