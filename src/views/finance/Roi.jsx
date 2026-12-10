// ROI por Campanha e Chip: gasto da Meta (lido sozinho a cada 30 min) × vendas da Leona (as duas contas), em R$.
// Venda → anúncio → campanha → chip pelos 4 últimos dígitos no começo do nome da campanha.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Badge, Card, Toggle } from '../../components/ui'
import { addDays, fetchRates, useFinance } from '../../lib/finance'
import { carregarRoi, faltaTabela, marcarContaFaturamento, montarRoi } from '../../lib/roi'
import { useStore } from '../../lib/store'
import { cx, fmtAgo } from '../../lib/utils'
import { fmtDia, Loading, money, NoAccess } from './common'

const num = (v, d = 2) => (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d })
const usd = (v) => 'US$ ' + num(v)
const roiDe = (fat, gasto) => (gasto > 0 ? fat / gasto : null)
const fmtRoi = (r) => (r == null ? '—' : num(r) + 'x')
const corRoi = (r) => (r == null ? 'text-slate-500' : r >= 1 ? 'text-emerald-300' : 'text-red-300')
const cpa = (gasto, vendas) => (vendas ? money(gasto / vendas) : gasto > 0 ? 'Sem Venda' : '—')

const hojeSP = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
const PERIODOS = [
  ['hoje', 'Hoje', (h) => [h, h]],
  ['ontem', 'Ontem', (h) => [addDays(h, -1), addDays(h, -1)]],
  ['7d', '7 Dias', (h) => [addDays(h, -6), h]],
  ['30d', '30 Dias', (h) => [addDays(h, -29), h]],
  ['mes', 'Este Mês', (h) => [h.slice(0, 8) + '01', h]],
]

export default function Roi() {
  const { allowed, fin } = useFinance()
  const { data, toast } = useStore()
  const [periodo, setPeriodo] = useState('hoje')
  const [faixa, setFaixa] = useState(() => PERIODOS[0][2](hojeSP()))
  const [bruto, setBruto] = useState(null)
  const [erro, setErro] = useState(null)
  const [carregando, setCarregando] = useState(false)
  const [agora, setAgora] = useState(null)
  const [filtro, setFiltro] = useState(null) // { tipo: 'chip' | 'campanha', valor, nome }
  const [aberta, setAberta] = useState(null)
  const [busca, setBusca] = useState('')

  const [ini, fim] = faixa
  const carregar = useCallback(async () => {
    setCarregando(true)
    try { setBruto(await carregarRoi(ini, fim)); setErro(null) } catch (e) { setErro(e) } finally { setCarregando(false) }
  }, [ini, fim])
  useEffect(() => { carregar() }, [carregar])
  useEffect(() => { const t = setInterval(carregar, 5 * 60_000); return () => clearInterval(t) }, [carregar])
  useEffect(() => { fetchRates().then(setAgora).catch(() => {}) }, [])

  // cotação de cada dia: a do Faturamento daquele dia; sem ela, a de agora
  const cot = useMemo(() => {
    const porDia = Object.fromEntries((fin?.dias ?? []).map((d) => [d.dia, d]))
    return (dia, moeda) => {
      if (moeda === 'BRL') return 1
      const d = porDia[dia]
      if (moeda === 'USD') return Number(d?.cot_usd) || agora?.usd || null
      if (moeda === 'MXN') return Number(d?.cot_mxn) || agora?.mxn || null
      return null
    }
  }, [fin, agora])

  const r = useMemo(() => (bruto ? montarRoi(bruto, cot, filtro) : null), [bruto, cot, filtro])

  // nome do chip na Central pelo final do número
  const chipPorFinal = useMemo(() => {
    const m = {}
    for (const c of data?.chips ?? []) {
      const f = String(c.number ?? '').replace(/\D/g, '').slice(-4)
      if (f && c.status !== 'perdido') (m[f] ??= []).push(c)
    }
    return m
  }, [data?.chips])

  if (!allowed) return <NoAccess />

  const escolherPeriodo = (k) => { setPeriodo(k); setFaixa(PERIODOS.find((p) => p[0] === k)[2](hojeSP())) }
  const filtrar = (tipo, valor, nome) => setFiltro((f) => (f?.tipo === tipo && f.valor === valor ? null : { tipo, valor, nome }))
  const campanhas = (r?.campanhas ?? []).filter((c) =>
    (!filtro || filtro.tipo !== 'chip' || (c.final ?? 'sem') === filtro.valor) &&
    (!busca || (c.nome + ' ' + c.conta).toLowerCase().includes(busca.toLowerCase())))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-xl bg-white/[.03] ring-1 ring-white/10 p-1">
          {PERIODOS.map(([k, label]) => (
            <button key={k} onClick={() => escolherPeriodo(k)}
              className={cx('px-3 py-1.5 rounded-lg text-sm', periodo === k ? 'bg-white text-black font-semibold' : 'text-slate-300 hover:bg-white/10')}>{label}</button>
          ))}
        </div>
        <div className="flex items-center gap-1 text-sm">
          <input type="date" value={ini} max={fim} onChange={(e) => { setPeriodo(''); setFaixa([e.target.value, fim]) }} className="bg-[#1a1a1a] rounded-lg px-2 py-1.5 ring-1 ring-white/10" />
          <span className="text-slate-500">até</span>
          <input type="date" value={fim} min={ini} onChange={(e) => { setPeriodo(''); setFaixa([ini, e.target.value]) }} className="bg-[#1a1a1a] rounded-lg px-2 py-1.5 ring-1 ring-white/10" />
        </div>
        <button className="rounded-lg px-2.5 py-1.5 text-sm ring-1 ring-white/10 hover:bg-white/10 disabled:opacity-50" disabled={carregando} onClick={carregar}>{carregando ? 'Atualizando…' : '↻ Atualizar'}</button>
        {r && <span className="text-xs text-slate-500">Meta lida {r.lidoMeta ? fmtAgo(r.lidoMeta) : '—'} · Leona lida {r.lidoLeona ? fmtAgo(r.lidoLeona) : '—'}</span>}
      </div>

      {erro && (faltaTabela(erro) ? <FaltaAtivar /> : <Card className="p-4 text-sm text-red-300">Não consegui carregar: {String(erro.message ?? erro)}</Card>)}
      {!erro && !r && <Loading />}

      {r && (
        <>
          <div className="grid gap-2 grid-cols-2 lg:grid-cols-5">
            <Kpi label="Gasto na Meta" valor={money(r.total.gastoBrl)} sub={usd(r.total.gastoUsd)} tom="text-red-300" />
            <Kpi label="Vendas (Leona)" valor={r.total.vendas.toLocaleString('pt-BR')} sub={r.semAnuncio.vendas ? `+ ${r.semAnuncio.vendas} sem anúncio ligado` : 'todas ligadas a anúncio'} />
            <Kpi label="Faturamento (Leona)" valor={money(r.total.fatBrl)} sub="Vendas ligadas a anúncio, em R$" tom="text-emerald-300" />
            <Kpi label="CPA" valor={cpa(r.total.gastoBrl, r.total.vendas)} sub="Gasto ÷ vendas" />
            <Kpi label="ROI" valor={fmtRoi(roiDe(r.total.fatBrl, r.total.gastoBrl))} sub="Faturamento ÷ gasto" tom={corRoi(roiDe(r.total.fatBrl, r.total.gastoBrl))} />
          </div>

          {filtro && (
            <div className="flex items-center gap-2 text-sm">
              <span className="text-slate-400">Filtrando:</span>
              <Badge tone="sky">{filtro.nome}</Badge>
              <button className="text-xs text-slate-400 hover:text-white underline" onClick={() => setFiltro(null)}>Tirar Filtro</button>
            </div>
          )}

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
            <Card className="overflow-x-auto">
              <div className="px-3 pt-3 pb-1 text-sm font-semibold">Por Chip</div>
              <table className="w-full text-sm min-w-[560px]">
                <thead className="text-[11px] text-slate-400 border-b border-white/10">
                  <tr><th className="text-left font-medium px-3 py-2">Chip</th><Th>Gasto</Th><Th>Vendas</Th><Th>Faturamento</Th><Th>CPA</Th><Th>ROI</Th></tr>
                </thead>
                <tbody>
                  {r.chips.map((c) => {
                    const k = c.final ?? 'sem'
                    const naCentral = c.final ? chipPorFinal[c.final] : null
                    const nome = c.final ? (c.instancias[0] || naCentral?.[0]?.nickname || '') : ''
                    const on = filtro?.tipo === 'chip' && filtro.valor === k
                    return (
                      <tr key={k} onClick={() => filtrar('chip', k, c.final ? 'Final ' + c.final : 'Sem Final no Nome')}
                        className={cx('border-b border-white/5 cursor-pointer', on ? 'bg-sky-500/10' : 'hover:bg-white/[.03]')}>
                        <td className="px-3 py-1.5">
                          {c.final ? <><b className="tabular-nums">{c.final}</b> <span className="text-xs text-slate-400">{nome}</span></> : <span className="text-slate-400">Sem Final no Nome</span>}
                          <div className="text-[11px] text-slate-500">{c.campanhas} campanha{c.campanhas === 1 ? '' : 's'}{c.final && !naCentral ? ' · não achei na Central' : ''}</div>
                        </td>
                        <Linha m={c} />
                      </tr>
                    )
                  })}
                  {!r.chips.length && <tr><td colSpan={6} className="text-center text-slate-500 py-8">Nada nesse período.</td></tr>}
                </tbody>
              </table>
            </Card>

            <Card className="overflow-x-auto">
              <div className="flex items-center gap-2 px-3 pt-3 pb-1">
                <div className="text-sm font-semibold flex-1">Por Campanha</div>
                <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar campanha ou conta" className="bg-[#1a1a1a] rounded-lg px-2 py-1 text-xs ring-1 ring-white/10 w-48" />
              </div>
              <table className="w-full text-sm min-w-[720px]">
                <thead className="text-[11px] text-slate-400 border-b border-white/10">
                  <tr><th className="text-left font-medium px-3 py-2">Campanha</th><Th>Gasto</Th><Th>Vendas</Th><Th>Faturamento</Th><Th>CPA</Th><Th>ROI</Th></tr>
                </thead>
                <tbody>
                  {campanhas.map((c) => (
                    <CampanhaLinha key={c.id} c={c} aberta={aberta === c.id} onAbrir={() => setAberta((a) => (a === c.id ? null : c.id))}
                      filtrada={filtro?.tipo === 'campanha' && filtro.valor === c.id} onFiltrar={() => filtrar('campanha', c.id, c.nome)} />
                  ))}
                  {!campanhas.length && <tr><td colSpan={6} className="text-center text-slate-500 py-8">Nenhuma campanha nesse período.</td></tr>}
                </tbody>
              </table>
            </Card>
          </div>

          <Card className="overflow-x-auto">
            <div className="px-3 pt-3 pb-1 text-sm font-semibold">Dia a Dia{filtro ? ' · ' + filtro.nome : ''}</div>
            <table className="w-full text-sm min-w-[560px]">
              <thead className="text-[11px] text-slate-400 border-b border-white/10">
                <tr><th className="text-left font-medium px-3 py-2">Dia</th><Th>Gasto</Th><Th>Vendas</Th><Th>Faturamento</Th><Th>CPA</Th><Th>ROI</Th></tr>
              </thead>
              <tbody>
                {r.dias.map((d) => <tr key={d.dia} className="border-b border-white/5"><td className="px-3 py-1.5 tabular-nums">{fmtDia(d.dia)}</td><Linha m={d} /></tr>)}
                {!r.dias.length && <tr><td colSpan={6} className="text-center text-slate-500 py-6">Nada nesse período.</td></tr>}
              </tbody>
            </table>
          </Card>

          {r.semAnuncio.vendas > 0 && (
            <Card className="p-3 text-sm">
              <div className="font-semibold mb-1">Vendas sem Anúncio Ligado · {r.semAnuncio.vendas} · {money(r.semAnuncio.fatBrl)}</div>
              <p className="text-xs text-slate-400 mb-2">A venda veio sem o ID do anúncio na Leona, ou o anúncio ainda não apareceu na leitura da Meta. Elas não entram no ROI das campanhas.</p>
              <div className="flex flex-wrap gap-1.5">
                {r.semAnuncio.porNumero.slice(0, 20).map(([nome, n]) => <Badge key={nome}>{nome} · {n}</Badge>)}
              </div>
            </Card>
          )}

          <ContasMeta contas={bruto.contas} onMudou={carregar} toast={toast} />

          <p className="text-xs text-slate-500">
            O gasto vem da Meta (lido sozinho a cada 30 minutos) e as vendas vêm das duas contas da Leona, nunca do pixel. Cada venda é ligada ao anúncio de onde veio, e o anúncio à campanha.
            O chip é o número de 4 dígitos no começo do nome da campanha (ex.: "1683 - TESTE - ORQUIDEA"). Dólar e peso são convertidos para reais com a cotação daquele dia no Faturamento (ou a de agora, se o dia ainda não tem).
            Toque num chip ou numa campanha para ver o dia a dia só dele.
          </p>
        </>
      )}
    </div>
  )
}

const Th = ({ children }) => <th className="text-right font-medium px-2 py-2">{children}</th>

function Kpi({ label, valor, sub, tom = 'text-white' }) {
  return (
    <Card className="p-3">
      <div className="text-xs text-slate-400">{label}</div>
      <div className={cx('text-lg sm:text-xl font-bold tabular-nums', tom)}>{valor}</div>
      <div className="text-[11px] text-slate-500 tabular-nums">{sub}</div>
    </Card>
  )
}

function Linha({ m }) {
  const roi = roiDe(m.fatBrl, m.gastoBrl)
  return (
    <>
      <td className="px-2 py-1.5 text-right tabular-nums whitespace-nowrap text-red-300/90">{money(m.gastoBrl)}{m.gastoUsd > 0 && <div className="text-[10px] text-slate-500">{usd(m.gastoUsd)}</div>}</td>
      <td className="px-2 py-1.5 text-right tabular-nums">{m.vendas}</td>
      <td className="px-2 py-1.5 text-right tabular-nums whitespace-nowrap text-emerald-300/90">{money(m.fatBrl)}</td>
      <td className="px-2 py-1.5 text-right tabular-nums whitespace-nowrap">{cpa(m.gastoBrl, m.vendas)}</td>
      <td className={cx('px-2 py-1.5 text-right tabular-nums font-semibold', corRoi(roi))}>{fmtRoi(roi)}</td>
    </>
  )
}

function CampanhaLinha({ c, aberta, onAbrir, filtrada, onFiltrar }) {
  return (
    <>
      <tr className={cx('border-b border-white/5', filtrada ? 'bg-sky-500/10' : 'hover:bg-white/[.03]')}>
        <td className="px-3 py-1.5 max-w-[360px]">
          <button className="text-left w-full" onClick={onAbrir} title="Ver os anúncios">
            <span className="text-slate-500 mr-1">{aberta ? '▾' : '▸'}</span>
            <span className="break-words">{c.nome || c.id}</span>
          </button>
          <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-2">
            <span>{c.conta}</span>
            {c.instancias.length > 0 && <span>· {c.instancias.join(', ')}</span>}
            <button className="underline hover:text-white" onClick={onFiltrar}>{filtrada ? 'Tirar Filtro' : 'Dia a Dia'}</button>
          </div>
        </td>
        <Linha m={c} />
      </tr>
      {aberta && c.anuncios.map((a) => (
        <tr key={a.id} className="border-b border-white/5 bg-white/[.015] text-xs">
          <td className="pl-8 pr-3 py-1 text-slate-300 break-words">{a.nome || a.id}</td>
          <Linha m={a} />
        </tr>
      ))}
    </>
  )
}

function ContasMeta({ contas, onMudou, toast }) {
  const [aberto, setAberto] = useState(false)
  return (
    <Card className="p-3">
      <button className="text-sm font-semibold w-full text-left" onClick={() => setAberto((a) => !a)}>
        {aberto ? '▾' : '▸'} Contas de Anúncio ({contas.length})
        <span className="ml-2 text-xs font-normal text-slate-400">quais somam no Gasto US$ do Faturamento</span>
      </button>
      {aberto && (
        <div className="mt-2 divide-y divide-white/5">
          {contas.map((c) => (
            <div key={c.id} className="py-1">
              <Toggle checked={!!c.entra_faturamento} label={<span>{c.nome || c.id} <span className="text-xs text-slate-500">· {c.moeda}{c.moeda !== 'USD' ? ' (só contas em dólar somam)' : ''}</span></span>}
                onChange={async (v) => { try { await marcarContaFaturamento(c.id, v); toast?.('Salvo. O Faturamento se ajusta na próxima leitura (até 30 min).'); onMudou() } catch (e) { toast?.(e.message, 'err') } }} />
            </div>
          ))}
          {!contas.length && <div className="text-xs text-slate-500 py-2">Nenhuma conta lida ainda.</div>}
        </div>
      )}
    </Card>
  )
}

function FaltaAtivar() {
  return (
    <Card className="p-4 text-sm space-y-1">
      <div className="font-semibold">Falta Ativar no Supabase</div>
      <p className="text-slate-400">Esta tela lê as tabelas do gasto da Meta e das vendas da Leona, que ainda não foram criadas. Rode os SQL 48 a 51 e publique as funções "meta-gasto" e "leona-vendas" (o passo a passo está em supabase/ATIVAR-GASTO-META-E-ROI.md).</p>
    </Card>
  )
}
