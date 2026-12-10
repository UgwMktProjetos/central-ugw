// Anúncios › Regras: as metas e os limites que o motor usa para recomendar
import { useEffect, useMemo, useState } from 'react'
import { Button, Card, SectionTitle, Toggle } from '../../components/ui'
import * as E from '../../lib/copiloto/engine'
import { useCopiloto } from '../../lib/copiloto/store'
import { Carregando, nf, SemAcesso } from './comum'

const EXTRAS = [
  { group: 'Metas por Produto', key: 'roiBom', label: 'ROI que Ainda Conta como Dia Bom', unit: 'x', min: 0, max: 20, step: 0.1,
    help: 'Dia com custo por compra acima do "bom" (mas até o empate) conta como BOM se o retorno do dia for pelo menos este. 0 desliga.' },
  { group: 'Câmbio', key: 'mxTicket', label: 'Ticket Real da Venda em Peso Mexicano', unit: 'MXN', min: 1, max: 100000, step: 1,
    help: 'Só vale para venda registrada em peso mexicano (MXN) na Leona: cada uma conta este valor convertido para reais. Venda em reais entra pelo valor real.' },
  { group: 'Câmbio', key: 'mxFxBrl', label: 'Peso Mexicano em Reais', unit: 'R$', min: 0.01, max: 10, step: 0.005,
    help: 'Quanto vale 1 MXN em reais.' },
  { group: 'Câmbio', key: 'fxUsdBrl', label: 'Dólar Reserva', unit: 'R$', min: 1, max: 20, step: 0.01,
    help: 'Usado só se a cotação do dia não puder ser lida.' },
]
const GRUPOS = ['Geral', 'Pausar', 'Escalar', 'Testar']

function Campo({ f, v, onChange }) {
  return (
    <label className="block py-2 border-b border-white/5 last:border-0">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm">{f.label}</span>
        <span className="flex items-center gap-1.5 shrink-0">
          <input type="number" value={v ?? ''} min={f.min} max={f.max} step={f.step} onChange={(e) => onChange(e.target.value)}
            className="w-24 rounded-lg bg-white/5 ring-1 ring-white/10 px-2 py-1 text-right text-sm tabular-nums" />
          <span className="text-xs text-slate-500 w-16">{f.unit}</span>
        </span>
      </div>
      <span className="block text-[11px] text-slate-500 mt-1">{f.help}</span>
    </label>
  )
}

export default function CopilotoRegras() {
  const { allowed, cfg, cfgSaved, salvarRegras, contas, usarConta, previa, sync } = useCopiloto()
  const [rascunho, setRascunho] = useState(null)
  const [salvando, setSalvando] = useState(false)
  useEffect(() => { if (cfgSaved) setRascunho(E.mergeCfg(cfgSaved)) }, [cfgSaved])
  const mudou = useMemo(() => rascunho && JSON.stringify(rascunho) !== JSON.stringify(cfg), [rascunho, cfg])
  if (!allowed) return <SemAcesso />
  if (!rascunho) return <Carregando />

  const set = (k, v) => setRascunho((r) => ({ ...r, [k]: v === '' ? '' : Number(v) }))
  const setProd = (i, k, v) => setRascunho((r) => ({ ...r, cpaProducts: r.cpaProducts.map((p, j) => (j === i ? { ...p, [k]: v } : p)) }))
  const erros = []
  ;[...E.FIELDS, ...EXTRAS].forEach((f) => { const v = rascunho[f.key]; if (v === '' || !isFinite(v) || v < f.min || v > f.max) erros.push(f.label) })
  rascunho.cpaProducts.forEach((p) => { if (!p.name || !p.keys || !(Number(p.good) > 0) || !(Number(p.bad) >= Number(p.good))) erros.push('Meta de "' + (p.name || 'sem nome') + '"') })
  const salvar = async () => {
    setSalvando(true)
    try {
      const valores = { ...rascunho, cpaProducts: rascunho.cpaProducts.map((p) => ({ ...p, good: Number(p.good), bad: Number(p.bad), ...(p.cur === 'BRL' ? { cur: 'BRL' } : { cur: undefined }) })) }
      await salvarRegras(JSON.parse(JSON.stringify(valores)))
    } catch { /* o aviso já apareceu */ } finally { setSalvando(false) }
  }
  const porGrupo = (g, lista) => lista.filter((f) => f.group === g)
  return (
    <div className="space-y-5 pb-24">
      <p className="text-sm text-slate-400">Mudou aqui, muda para todo mundo que usa a Central. As recomendações são recalculadas na hora.{previa && ' (Na prévia, fica salvo só neste navegador.)'}</p>

      <div className="grid gap-4 lg:grid-cols-2">
        {GRUPOS.map((g) => (
          <Card key={g} className="p-4">
            <SectionTitle>{g}</SectionTitle>
            {porGrupo(g, E.FIELDS).map((f) => <Campo key={f.key} f={f} v={rascunho[f.key]} onChange={(v) => set(f.key, v)} />)}
          </Card>
        ))}
      </div>

      <Card className="p-4">
        <SectionTitle right={<Button size="sm" onClick={() => setRascunho((r) => ({ ...r, cpaProducts: [...r.cpaProducts, { name: '', keys: '', good: 2, bad: 2.5 }] }))}>Adicionar Produto</Button>}>Metas por Produto</SectionTitle>
        <p className="text-[11px] text-slate-500 mb-2">O produto é reconhecido pelas palavras no nome da campanha. Vírgula = "ou"; mais (+) = "e". Vale a PRIMEIRA linha que bater, então deixe as exceções em cima. Valores em dólar, a não ser que marque "Em Reais".</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-slate-400"><tr>
              <th className="text-left px-2 py-1 font-medium">Produto</th><th className="text-left px-2 py-1 font-medium">Palavras no Nome</th>
              <th className="text-right px-2 py-1 font-medium">Bom até</th><th className="text-right px-2 py-1 font-medium">Mediano até</th>
              <th className="px-2 py-1 font-medium">Em Reais</th><th />
            </tr></thead>
            <tbody>
              {rascunho.cpaProducts.map((p, i) => (
                <tr key={i} className="border-t border-white/5">
                  <td className="px-2 py-1"><input value={p.name} onChange={(e) => setProd(i, 'name', e.target.value)} className="w-36 rounded-lg bg-white/5 ring-1 ring-white/10 px-2 py-1" aria-label="Produto" /></td>
                  <td className="px-2 py-1"><input value={p.keys} onChange={(e) => setProd(i, 'keys', e.target.value)} className="w-44 rounded-lg bg-white/5 ring-1 ring-white/10 px-2 py-1" aria-label="Palavras no nome" /></td>
                  <td className="px-2 py-1 text-right"><input type="number" step="0.1" value={p.good} onChange={(e) => setProd(i, 'good', e.target.value)} className="w-20 rounded-lg bg-white/5 ring-1 ring-white/10 px-2 py-1 text-right" aria-label="Bom até" /></td>
                  <td className="px-2 py-1 text-right"><input type="number" step="0.1" value={p.bad} onChange={(e) => setProd(i, 'bad', e.target.value)} className="w-20 rounded-lg bg-white/5 ring-1 ring-white/10 px-2 py-1 text-right" aria-label="Mediano até" /></td>
                  <td className="px-2 py-1 text-center"><input type="checkbox" checked={p.cur === 'BRL'} onChange={(e) => setProd(i, 'cur', e.target.checked ? 'BRL' : undefined)} aria-label="Em reais" /></td>
                  <td className="px-2 py-1 whitespace-nowrap">
                    <button className="px-1 text-slate-400 hover:text-white disabled:opacity-30" disabled={i === 0} title="Subir" onClick={() => setRascunho((r) => { const l = r.cpaProducts.slice(); [l[i - 1], l[i]] = [l[i], l[i - 1]]; return { ...r, cpaProducts: l } })}>▲</button>
                    <button className="px-1 text-red-300 hover:text-red-200" title="Remover" onClick={() => setRascunho((r) => ({ ...r, cpaProducts: r.cpaProducts.filter((_, j) => j !== i) }))}>✕</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3">{porGrupo('Metas por Produto', EXTRAS).map((f) => <Campo key={f.key} f={f} v={rascunho[f.key]} onChange={(v) => set(f.key, v)} />)}</div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <SectionTitle>Câmbio</SectionTitle>
          {porGrupo('Câmbio', EXTRAS).map((f) => <Campo key={f.key} f={f} v={rascunho[f.key]} onChange={(v) => set(f.key, v)} />)}
          {sync?.detalhes?.fx && <p className="text-[11px] text-slate-500 mt-2">Cotação do dólar lida na última atualização: R$ {nf(sync.detalhes.fx, 4)}.</p>}
        </Card>
        <Card className="p-4">
          <SectionTitle>Contas de Anúncio Lidas</SectionTitle>
          <p className="text-[11px] text-slate-500 mb-2">Só as contas ligadas entram quando você clica em Atualizar Agora. Conta nova aparece aqui sozinha.</p>
          {contas.length === 0 ? <p className="text-sm text-slate-500">Nenhuma conta lida ainda.</p> : contas.map((c) => (
            <div key={c.id} className="border-b border-white/5 last:border-0">
              <Toggle checked={!!c.usar} onChange={(v) => usarConta(c.id, v)} label={<span>{c.nome} <span className="text-[11px] text-slate-500">{c.moeda}{c.status && String(c.status) !== '1' ? ' · desativada na Meta' : ''}</span></span>} />
            </div>
          ))}
        </Card>
      </div>

      {(mudou || erros.length > 0) && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 rounded-2xl bg-[#141414] ring-1 ring-white/15 shadow-2xl px-4 py-3 text-sm max-w-[95vw]">
          {erros.length ? <span className="text-amber-200">Corrija: {erros.slice(0, 2).join(', ')}{erros.length > 2 ? ' e mais ' + (erros.length - 2) : ''}</span> : <span>Há mudanças não salvas.</span>}
          <Button size="sm" onClick={() => setRascunho(E.mergeCfg(cfgSaved))}>Desfazer</Button>
          <Button size="sm" variant="primary" disabled={!!erros.length || salvando || !mudou} onClick={salvar}>{salvando ? 'Salvando…' : 'Salvar Regras'}</Button>
        </div>
      )}
    </div>
  )
}
