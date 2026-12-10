// Peças compartilhadas da área Anúncios (Copiloto de Anúncios)
import { useState } from 'react'
import { Badge, Button, Card, Modal } from '../../components/ui'
import * as E from '../../lib/copiloto/engine'
import { budBRL, budMovedFor, CLS_LABEL, OP_NOME, OPERACOES, curSym, diaLocal, horaLocal, seqVis, unitBud } from '../../lib/copiloto/analise'
import { useCopiloto } from '../../lib/copiloto/store'
import { cx, fmtAgo } from '../../lib/utils'

export const { brl, xf, nf, pct } = E.fmt
export const fdate = (iso) => (iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) : '—')
export const corLucro = (v) => (v == null ? '' : v < 0 ? 'text-red-300' : 'text-emerald-300')

const TOM = { pausar: 'red', olho: 'amber', escalar: 'green', testar: 'yellow', observar: 'slate' }
export function Acao({ a, className }) {
  const x = E.ACTIONS[a]
  return <Badge tone={TOM[a]} className={className}><span aria-hidden="true">{x.emoji}</span>{x.label}</Badge>
}
const DIA_COR = { bom: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/40', mediano: 'bg-amber-400/15 text-amber-200 ring-amber-400/40', ruim: 'bg-red-500/15 text-red-300 ring-red-500/40', sem: 'bg-white/5 text-slate-400 ring-white/10' }
/** hoje, ontem e anteontem como bolinhas: bom / mediano / ruim / sem dados */
export function SeqChips({ seq }) {
  if (!seq) return null
  return (
    <div className="flex items-center gap-1 my-1" aria-label="Últimos 3 dias">
      {seq.classes.map((c, i) => (
        <span key={i} className="flex items-center gap-1">
          {i > 0 && <span className="text-[10px] text-slate-600" aria-hidden="true">→</span>}
          <span className={cx('rounded-full px-2 py-px text-[11px] font-semibold ring-1', DIA_COR[c])}
            title={fdate(seq.dates[i]) + ': ' + (seq.cpas[i] != null ? brl(seq.cpas[i]) + ' por compra' : 'gasto ' + brl(seq.spends[i]) + ', sem vendas')}>
            {CLS_LABEL[c]}
          </span>
        </span>
      ))}
    </div>
  )
}
const ST = { ACTIVE: ['Ativa', 'green'], PAUSED: ['Pausada', 'slate'], CAMPAIGN_PAUSED: ['Pausada', 'slate'], ADSET_PAUSED: ['Pausada', 'slate'], ARCHIVED: ['Arquivada', 'slate'], DELETED: ['Excluída', 'slate'], WITH_ISSUES: ['Com Problemas', 'amber'], DISAPPROVED: ['Reprovada', 'red'], IN_PROCESS: ['Em Processo', 'amber'], PENDING_REVIEW: ['Em Análise', 'amber'], PENDING_BILLING_INFO: ['Pagamento Pendente', 'amber'] }
export function StatusMeta({ s }) {
  if (!s) return <span className="text-slate-600">—</span>
  const x = ST[s] || [String(s).toLowerCase().replace(/_/g, ' '), 'slate']
  return <Badge tone={x[1]}>{x[0]}</Badge>
}
export const moneyIn = (model, v, acct) => curSym(model, acct) + ' ' + nf(v, 2)
export const cpaUsd = (model, cpa, acct) => (cpa != null && isFinite(cpa) && model.acctCur(acct) !== 'BRL' ? 'US$ ' + nf(cpa / model.ctx.fx, 2) : null)

/** orçamento de uma campanha ou conjunto, em reais e na moeda da conta */
export function Orcamento({ model, bud }) {
  if (!bud || !bud.known) return <span className="text-slate-600" title="Aparece depois da próxima leitura">—</span>
  if (bud.daily != null) return (
    <div className="leading-tight">
      <div>Diário: <b>{brl(budBRL(model, bud.daily, bud.acct))}</b></div>
      {model.acctCur(bud.acct) !== 'BRL' && <div className="text-[11px] text-slate-500">{moneyIn(model, bud.daily, bud.acct)}</div>}
    </div>
  )
  if (bud.lifetime != null) return <div>Vitalício: <b>{brl(budBRL(model, bud.lifetime, bud.acct))}</b></div>
  return <span className="text-slate-500">{bud.level === 'campaign' ? 'Nos Conjuntos' : 'Da Campanha'}</span>
}
/** "Mexido Hoje": se o orçamento mudou hoje (por qualquer caminho), a que horas e para quanto */
export function Mexido({ model, bud }) {
  const x = budMovedFor(bud, model.eventos, model.today)
  const din = (v, r) => (r.cur === 'BRL' ? 'R$ ' : 'US$ ') + nf(v, 2)
  if (x.aplicado) {
    const r = x.aplicado, min = Math.round((Date.now() - new Date(r.at).getTime()) / 60000)
    return (
      <div className="leading-tight text-xs">
        <div className="font-semibold text-emerald-300 whitespace-nowrap">{r.to > r.from ? '▲' : '▼'} {horaLocal(r.at)} <span className="font-normal text-slate-500">({min < 60 ? 'há ' + Math.max(min, 0) + ' min' : 'há ' + Math.floor(min / 60) + 'h' + String(min % 60).padStart(2, '0')})</span></div>
        <div className="text-slate-400">para <b>{din(r.to, r)}</b> · era {din(r.from, r)}</div>
      </div>
    )
  }
  if (x.ultima) return <div className="text-xs text-slate-500 whitespace-nowrap">última: {fdate(diaLocal(x.ultima.at))} {horaLocal(x.ultima.at)}<br />para {din(x.ultima.to, x.ultima)}</div>
  return <span className="text-slate-600">—</span>
}

export function Kpi({ l, v, s, className }) {
  return (
    <Card className="p-3">
      <div className="text-xs text-slate-400">{l}</div>
      <div className={cx('text-lg sm:text-xl font-bold tabular-nums', className)}>{v}</div>
      {s && <div className="text-[11px] text-slate-500">{s}</div>}
    </Card>
  )
}

/** botão-cartão de contagem (Diário, Testes, Visão Geral) */
const BORDA = { pausar: 'border-t-red-500', olho: 'border-t-amber-400', escalar: 'border-t-emerald-500', testar: 'border-t-yellow-400', observar: 'border-t-slate-500' }
export function Contador({ tom, titulo, n, desc, on, onClick }) {
  return (
    <button onClick={onClick} aria-pressed={!!on}
      className={cx('text-left rounded-2xl bg-white/[.03] ring-1 border-t-[3px] p-3 transition hover:bg-white/[.06]', BORDA[tom], on ? 'ring-white/60' : 'ring-white/10', !onClick && 'cursor-default')}>
      <div className="text-sm font-semibold">{titulo}</div>
      <div className="text-2xl font-bold tabular-nums">{n}</div>
      {desc && <div className="text-[11px] text-slate-500 leading-snug">{desc}</div>}
    </button>
  )
}

/** cabeçalho de coluna que ordena */
export function Th({ k, label, sort, setSort, num }) {
  const on = sort.key === k
  return (
    <th className={cx('px-3 py-2 font-medium whitespace-nowrap', num ? 'text-right' : 'text-left')} aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
      <button className={cx('hover:text-white', on && 'text-white')} onClick={() => setSort({ key: k, dir: on && sort.dir === 'desc' ? 'asc' : 'desc' })}>
        {label}{on ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}
      </button>
    </th>
  )
}
export function sortBy(list, sort, get = (r, k) => r[k]) {
  const dir = sort.dir === 'asc' ? 1 : -1
  return list.slice().sort((a, b) => {
    let x = get(a, sort.key), y = get(b, sort.key)
    if (typeof x === 'string') x = x.toLowerCase()
    if (typeof y === 'string') y = y.toLowerCase()
    if (x == null && y == null) return 0
    if (x == null) return 1
    if (y == null) return -1
    return (x < y ? -1 : x > y ? 1 : 0) * dir
  })
}

/* ---------------------------------------------------------------- topo: situação, período, contas, atualizar */
const PERIODOS = [['hoje', 'Hoje'], ['ontem', 'Ontem'], ['7d', 'Últimos 7 Dias'], ['custom', 'Personalizado']]
export function Topo({ periodo: comPeriodo = true }) {
  const { previa, sync, atualizar, atualizando, periodo, setPeriodo, contas, contasTela, setContasTela, operacao, setOperacao, erro, model } = useCopiloto()
  const [abrirContas, setAbrirContas] = useState(false)
  const det = sync?.detalhes || {}
  const usadas = contas.filter((c) => c.usar)
  const sel = contasTela ? Object.keys(contasTela) : usadas.map((c) => c.id)
  const toggle = (id) => {
    const set = new Set(sel)
    set.has(id) ? set.delete(id) : set.add(id)
    setContasTela(set.size === usadas.length || !set.size ? null : Object.fromEntries([...set].map((x) => [x, true])))
  }
  const min = sync?.em ? Math.round((Date.now() - new Date(sync.em).getTime()) / 60000) : null
  return (
    <div className="space-y-3 mb-4">
      {previa && (
        <div className="rounded-xl bg-sky-500/10 ring-1 ring-sky-500/30 px-4 py-3 text-sm text-sky-100">
          <b>Dados de exemplo.</b> As tabelas do Copiloto ainda não existem no Supabase, então esta tela mostra anúncios fictícios só para você conhecer. Para ligar de verdade: rodar <code>supabase/sql/57_copiloto.sql</code> e publicar a função <code>copiloto-sync</code> (passo a passo no COMO-LIGAR-COPILOTO.md).
        </div>
      )}
      {erro && <div className="rounded-xl bg-red-500/15 ring-1 ring-red-500/40 px-4 py-3 text-sm text-red-100"><b>Não consegui ler os dados do Copiloto.</b> {erro}</div>}
      {!previa && sync?.erro && <div className="rounded-xl bg-red-500/15 ring-1 ring-red-500/40 px-4 py-3 text-sm text-red-100"><b>A última leitura falhou:</b> {sync.erro}</div>}
      {!previa && (det.avisos || []).length > 0 && (
        <div className="rounded-xl bg-amber-400/10 ring-1 ring-amber-400/30 px-4 py-3 text-sm text-amber-100 space-y-1">
          {det.avisos.map((a, i) => <div key={i}>⚠ {a}</div>)}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {!previa && (min == null
          ? <Badge tone="amber">Ainda Não Leu Nenhuma Vez</Badge>
          : <Badge tone={min > 45 ? 'slate' : 'green'} title={'Os dados só mudam quando alguém clica em Atualizar Agora. Última leitura: ' + sync.em}>Atualizado {fmtAgo(sync.em)}</Badge>)}
        {model && <Badge tone="slate" title="Cotação usada para converter o gasto em dólar">Dólar: R$ {nf(model.ctx.fx, 4)}</Badge>}
        <div className="flex-1" />
        {comPeriodo && (
          <select value={periodo.key} onChange={(e) => setPeriodo({ ...periodo, key: e.target.value })}
            className="rounded-xl bg-[#1a1a1a] ring-1 ring-white/10 px-3 py-2 text-sm" aria-label="Período">
            {PERIODOS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        )}
        {comPeriodo && periodo.key === 'custom' && (
          <>
            <input type="date" value={periodo.start || ''} max={model?.today} onChange={(e) => setPeriodo({ ...periodo, start: e.target.value })} className="rounded-xl bg-white/5 ring-1 ring-white/10 px-2 py-1.5 text-sm" aria-label="De" />
            <input type="date" value={periodo.end || ''} max={model?.today} onChange={(e) => setPeriodo({ ...periodo, end: e.target.value })} className="rounded-xl bg-white/5 ring-1 ring-white/10 px-2 py-1.5 text-sm" aria-label="Até" />
          </>
        )}
        <select value={operacao} onChange={(e) => setOperacao(e.target.value)}
          className="rounded-xl bg-[#1a1a1a] ring-1 ring-white/10 px-3 py-2 text-sm" aria-label="Operação">
          {OPERACOES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <div className="relative">
          <Button size="sm" onClick={() => setAbrirContas((v) => !v)} aria-haspopup="true">
            {contasTela ? sel.length + ' Conta(s)' : 'Todas as Contas'} ▾
          </Button>
          {abrirContas && (
            <div className="absolute right-0 z-20 mt-1 w-64 rounded-xl bg-[#141414] ring-1 ring-white/10 p-2 shadow-2xl">
              {usadas.map((c) => (
                <label key={c.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white/5 text-sm cursor-pointer">
                  <input type="checkbox" checked={sel.includes(c.id)} onChange={() => toggle(c.id)} className="accent-sky-500" />
                  <span className="truncate">{c.nome}</span>
                </label>
              ))}
              {!usadas.length && <div className="text-xs text-slate-500 p-2">Nenhuma conta lida ainda.</div>}
              <div className="text-[11px] text-slate-500 px-2 pt-1">Só muda o que a tela mostra. Quais contas são lidas fica em Regras.</div>
            </div>
          )}
        </div>
        <Button size="sm" variant="primary" disabled={atualizando || previa} onClick={() => atualizar()}>
          {atualizando ? 'Buscando…' : 'Atualizar Agora'}
        </Button>
      </div>
    </div>
  )
}

/* ---------------------------------------------------------------- janela da campanha (o cartão clicável) */
export function UnitModal({ unitId, onClose }) {
  const { model } = useCopiloto()
  const u = unitId && model ? model.unitById[unitId] : null
  if (!u) return null
  const r = u.res, tg = u.targets, sv = seqVis(model, u, tg), bud = unitBud(model, u)
  const m7 = E.summarize(u, E.dateRange(model.today, 7), model.ctx), mh = E.summarize(u, [model.today], model.ctx)
  const metaUrl = u.acct && u.campId ? 'https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=' + encodeURIComponent(u.acct) + '&selected_campaign_ids=' + encodeURIComponent(u.campId) : ''
  return (
    <Modal open onClose={onClose} wide title={E.ACTIONS[r.action].emoji + ' ' + E.ACTIONS[r.action].label}
      footer={<>
        {metaUrl && <a className="inline-flex items-center rounded-xl px-3.5 py-2 text-sm bg-white/5 ring-1 ring-white/10 hover:bg-white/10" href={metaUrl} target="_blank" rel="noopener noreferrer">Abrir na Meta</a>}
        <a className="inline-flex items-center rounded-xl px-3.5 py-2 text-sm bg-white/5 ring-1 ring-white/10 hover:bg-white/10" href="https://app.leonasolutions.io/facebook/campaigns" target="_blank" rel="noopener noreferrer">Abrir na Leona</a>
        <Button variant="primary" onClick={onClose}>Fechar</Button>
      </>}>
      <div className="space-y-4 text-sm">
        <div className="rounded-xl bg-white/[.03] ring-1 ring-white/10 p-3">
          <div className="text-[10px] uppercase tracking-wider text-slate-500">{u.abo ? 'Conjunto (Orçamento ABO)' : 'Campanha'}</div>
          <div className="font-semibold break-words">{u.camp}</div>
          {u.abo && <div className="text-xs text-slate-400">Conjunto: {u.adset}</div>}
          <div className="text-xs text-sky-300 uppercase">{u.acctName}{u.offer ? ' · ' + u.offer : ''}{u.op ? ' · Operação ' + OP_NOME[u.op] : ''}</div>
          <div className="text-[11px] font-mono text-slate-500">{u.campId}</div>
        </div>
        <p className="text-slate-200">{r.primary}</p>
        <div className="flex flex-wrap gap-6 items-center">
          <div><div className="text-xs text-slate-500">Orçamento</div><Orcamento model={model} bud={bud} /></div>
          <div><div className="text-xs text-slate-500">Mexido Hoje</div><Mexido model={model} bud={bud} /></div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {sv.classes.map((c, i) => {
            const d = sv.dates[i], lab = d === model.today ? 'hoje' : d === E.addDays(model.today, -1) ? 'ontem' : 'anteontem'
            return (
              <div key={d} className={cx('rounded-xl ring-1 p-2', DIA_COR[c])}>
                <div className="font-bold tabular-nums">{sv.cpas[i] != null ? E.fmCpa(tg, sv.cpas[i]) : sv.spends[i] > 0 ? 'sem vendas' : 'sem gasto'}</div>
                <div className="text-[11px] opacity-80">{lab} · {CLS_LABEL[c]}</div>
              </div>
            )
          })}
        </div>
        <p className="text-xs text-slate-400">
          Meta desta oferta: bom até {E.fmCpa(tg, tg.target)} · mediano até {E.fmCpa(tg, tg.limit)} · ruim acima.<br />
          Últimos 7 dias: {brl(m7.spend)} gastos, {brl(m7.revenue)} de faturamento, {nf(m7.sales)} compras, lucro de <b className={corLucro(m7.profit)}>{brl(m7.profit)}</b>.<br />
          Hoje: {brl(mh.spend)} gastos, {brl(mh.revenue)} de faturamento, {nf(mh.sales)} compras, lucro de <b className={corLucro(mh.profit)}>{brl(mh.profit)}</b>.
        </p>
        <details>
          <summary className="cursor-pointer text-xs text-slate-400">Como o motor chegou nisso</summary>
          <div className="mt-2 space-y-1.5">
            {r.rules.map((x) => (
              <div key={x.id} className="flex gap-2 text-xs">
                <span className={x.fired ? 'text-amber-300' : 'text-slate-600'}>{x.fired ? '●' : '○'}</span>
                <div><b className={x.fired ? '' : 'text-slate-400'}>{x.name}</b>{x.fired && x.info && <span className="text-slate-500"> (sinal, não decide)</span>}<div className="text-slate-500">{x.detail}</div></div>
              </div>
            ))}
          </div>
        </details>
        <p className="text-[11px] text-slate-500">Pausar, ativar e mudar orçamento por aqui chegam na fase 2. Por enquanto, use os botões acima para abrir a campanha.</p>
      </div>
    </Modal>
  )
}

export function SemAcesso() {
  return <div className="text-center text-sm text-slate-500 py-12">Esta área mostra gasto e faturamento, por isso só aparece para quem tem acesso ao financeiro.</div>
}
export function Carregando() {
  return <div className="text-center text-sm text-slate-500 py-12">Carregando os anúncios…</div>
}
