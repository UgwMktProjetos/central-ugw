// "Todos os números": controle geral de todos os chips (substitui a planilha do Drive)
import { useMemo, useState } from 'react'
import ImportModal from '../components/ImportModal'
import { useFlows } from '../components/flows'
import { Button, Card, Input, Select, StatusPill, StrongTag } from '../components/ui'
import { aparelhoDe, celularLista, celularLabel, ALL_STATUSES, baseStatus, inStatus, isQuebraGalho, isStrong, isWarming, seenToday, showsStrong, sourceOf, STAGE, STATUS } from '../lib/constants'
import { usePref } from '../lib/prefs'
import { useStore } from '../lib/store'
import { useCelulares } from '../lib/frota'
import { emailDoChip, numeroDoChip, useEmails } from '../lib/emails'
import { cx, daysSince, digits, downloadFile, fmtDate, fmtDateTime, fmtPhone, toCSV, todayISO } from '../lib/utils'

// campo em branco de número que entrou sozinho (Leona / Chip Flow): sinaliza para preencher
const blank = (c) => (c.needs_info ? <span className="text-amber-300 text-xs" title="Entrou sozinho da plataforma — preencher">⚠ preencher</span> : '—')
const STATUS_ORDER = { desconectado: 0, restricao: 1, em_analise: 2, ativo: 3, fortes: 4, aquecimento: 5, estoque: 6, perdido: 7 }
const STAGE_ORDER = { pronto: 0, aquecendo: 1, cadastrado: 2, novo: 3 }
const statusLabel = (c) => (baseStatus(c) === 'estoque' && c.stage ? `Estoque · ${STAGE[c.stage]}` : STATUS[baseStatus(c)]?.short ?? c.status) +
  (isQuebraGalho(c) ? ' · Quebra Galho' : isStrong(c) ? ' · Chip Forte' : '')

// Filtro principal Leona / ChipFlow e, ao lado, o filtro secundário de cada um
const PLATFORMS = [{ value: '', label: 'Leona e ChipFlow' }, { value: 'leona', label: 'Leona' }, { value: 'chipflow', label: 'ChipFlow' }]
const SUBFILTERS = {
  leona: [{ value: '', label: 'Todas as Operações' }, { value: 'vini', label: 'Empresa VINICIUS VIEIRA', test: (c) => sourceOf(c) === 'Operação Vinícius' }, { value: 'mexico', label: 'Empresa João Vitor de Melo', test: (c) => sourceOf(c) === 'Operação UGW' }],
  chipflow: [{ value: '', label: 'Todos do ChipFlow' }, { value: 'quebra', label: 'Quebra Galho', test: isQuebraGalho }, { value: 'fortes', label: 'Chips Fortes (Todos)', test: showsStrong, todos: true }],
}
// colunas que começam escondidas (dá para ligar no botão "Colunas"); a escolha fica salva neste navegador
const DEFAULT_HIDDEN = ['operation', 'drops', 'recharge', 'assignee']
const COLS_KEY = 'numeros.colunasEscondidas'
function loadHidden() {
  try { const v = JSON.parse(localStorage.getItem(COLS_KEY)); if (Array.isArray(v)) return v } catch { /* sem localStorage */ }
  return DEFAULT_HIDDEN
}

// WhatsApp atualizado / desatualizado (null = não informado)
const WHATS_OPTS = [{ value: '', label: '—' }, { value: 'sim', label: '✅ Atualizado' }, { value: 'nao', label: '⚠️ Desatualizado' }]
const whatsValue = (c) => (c.whats_atualizado === true ? 'sim' : c.whats_atualizado === false ? 'nao' : '')
const whatsLabel = (c) => (c.whats_atualizado === true ? 'Atualizado' : c.whats_atualizado === false ? 'Desatualizado' : '')

// E-mail planejado (aba E-mails) e se já foi cadastrado no WhatsApp do chip
const DUAS_FILTROS = [{ value: '', label: 'Duas Etapas: Todos' }, { value: 'falta', label: 'Duas Etapas: Falta Cadastrar' }, { value: 'ok', label: 'Duas Etapas: Cadastrado' }]
const EMAIL_FILTROS = [{ value: '', label: 'E-mail: Todos' }, { value: 'falta', label: 'E-mail: Falta Cadastrar' }, { value: 'ok', label: 'E-mail: Cadastrado' }]

const inPlatform = (c, p) => !p || (p === 'leona' ? c.status === 'ativo' : isWarming(c))

// Vários filtros ao mesmo tempo. A preferência antiga era um texto só ('' ou 'desconectado'); a nova é uma lista.
const lista = (v) => (Array.isArray(v) ? v : v ? [v] : [])
const alterna = (k) => (v) => { const l = lista(v); return l.includes(k) ? l.filter((x) => x !== k) : [...l, k] }

/** Situações marcadas: somam entre si (Desconectados + Em Análise = os dois).
 *  Chips Fortes é etiqueta, então restringe (Desconectados + Chips Fortes = os fortes que caíram); Quebra Galho restringe o ChipFlow. */
function naSituacao(c, marcadas) {
  if (marcadas.includes('fortes') && !inStatus(c, 'fortes')) return false
  const outras = marcadas.filter((k) => k !== 'fortes' && !(k === 'aquecimento' && marcadas.includes('quebra_galho')))
  return !outras.length || outras.some((k) => inStatus(c, k))
}

export default function NumbersView() {
  const { data, derived, actions } = useStore()
  useCelulares()
  const flows = useFlows()
  const [q, setQ] = useState('')
  // filtros, ordem e colunas ficam salvos no perfil de cada usuário
  const [statusPref, setStatus] = usePref('numeros.situacao', [])
  const situacoes = useMemo(() => lista(statusPref), [statusPref])
  const [platform, setPlatform] = usePref('numeros.plataforma', '')
  const [sub, setSub] = usePref('numeros.sub', '')
  const [aparelhoPref, setAparelho] = usePref('numeros.aparelho', []) // vazio = todos · '-' = sem celular
  const aparelhos = useMemo(() => lista(aparelhoPref), [aparelhoPref])
  const subOpt = SUBFILTERS[platform]?.find((o) => o.value === sub)
  const subTest = subOpt?.test
  // Chips Fortes (Todos): traz os fortes de qualquer situação (desconectados, Leona e ChipFlow), não só os do ChipFlow
  const platformFiltro = subOpt?.todos ? '' : platform
  // ordem padrão: pelo chip (TIM 01, TIM 02, … TIM 10)
  const [sort, setSort] = usePref('numeros.ordem', { key: 'nickname', dir: 1 })
  const [importing, setImporting] = useState(false)
  const [hidden, setHidden] = usePref('numeros.colunas', loadHidden)
  const [colsOpen, setColsOpen] = useState(false)
  const emails = useEmails()
  const comEmail = !!(emails?.allowed && emails.em)
  const [filtroEmail, setFiltroEmail] = usePref('numeros.email', '')
  const [filtroDuas, setFiltroDuas] = usePref('numeros.duasEtapas', '')
  const emailDe = useMemo(() => {
    const m = {}
    if (comEmail) for (const c of data.chips) m[c.id] = emailDoChip(emails.em.caixas, c)
    return m
  }, [comEmail, emails, data.chips])
  const toggleCol = (k) => setHidden((h) => (h.includes(k) ? h.filter((x) => x !== k) : [...h, k]))

  // estatísticas por chip a partir do histórico
  const stats = useMemo(() => {
    const s = {}
    for (const e of data.events) {
      const x = (s[e.chip_id] ??= { drops: 0, analyses: 0, approved: 0, lastDrop: null })
      if (e.type === 'disconnected') { x.drops++; if (!x.lastDrop || e.created_at > x.lastDrop) x.lastDrop = e.created_at }
      if (e.type === 'analysis_submitted' || e.type === 'analysis_resent') x.analyses++
      if (e.type === 'approved') x.approved++
    }
    return s
  }, [data.events])


  // Reposição: chip perdido que já tem outro chip ativo com o mesmo número (TIM 15 novo no lugar do TIM 15 perdido)
  const reposicao = useMemo(() => {
    const vivos = new Set(data.chips.filter((c) => c.status !== 'perdido').map(numeroDoChip).filter((n) => n != null))
    const substituidos = new Set(), faltam = []
    for (const c of data.chips) if (c.status === 'perdido') { const n = numeroDoChip(c); if (n != null && vivos.has(n)) substituidos.add(c.id); else faltam.push(c) }
    faltam.sort((a, b) => (numeroDoChip(a) ?? 9999) - (numeroDoChip(b) ?? 9999))
    return { substituidos, faltam }
  }, [data.chips])

  const rows = useMemo(() => {
    const dq = digits(q); const lq = q.toLowerCase()
    const list = data.chips
      .filter((c) => (situacoes.length ? naSituacao(c, situacoes) : !reposicao.substituidos.has(c.id)) && inPlatform(c, platformFiltro) && (!subTest || subTest(c))
        && (!aparelhos.length || aparelhos.includes(c.celular || '-'))
        && (!comEmail || !filtroEmail || (filtroEmail === 'ok' ? !!c.email_cadastrado_em : !c.email_cadastrado_em && !!emailDe[c.id] && c.status !== 'perdido'))
        && (!filtroDuas || (filtroDuas === 'ok' ? !!c.duas_etapas_em : !c.duas_etapas_em && c.status !== 'perdido')))
      .filter((c) => !q || (dq && digits(c.number).includes(dq)) || [c.nickname, c.offer, c.device, c.carrier, c.connection_ref, c.notes, c.caracteristicas, c.running_on, c.wa_account, sourceOf(c)]
        .some((v) => (v ?? '').toLowerCase().includes(lq)))
      .map((c) => ({
        c,
        st: stats[c.id] ?? { drops: 0, analyses: 0, approved: 0, lastDrop: null },
        life: daysSince(c.activated_at || c.created_at),
      }))
    const get = {
      number: (r) => r.c.number,
      // "TIM 2" antes de "TIM 10"
      // pelo número do chip: TIM 01, TIM 02 … TIM 98, CHIP 115 … (sem número / sem nome vão para o fim)
      nickname: (r) => {
        const n = r.c.nickname?.match(/\d+/)
        return n ? n[0].padStart(6, '0') + ' ' + r.c.nickname.toLowerCase() : '~~~ ' + (r.c.nickname || '~').toLowerCase()
      },
      platform: (r) => r.c.platform,
      operation: (r) => sourceOf(r.c) || '~',
      status: (r) => (STATUS_ORDER[baseStatus(r.c)] ?? 9) * 10 + (STAGE_ORDER[r.c.stage] ?? 0),
      running_on: (r) => (r.c.running_on || '~').toLowerCase(),
      wa_account: (r) => (r.c.wa_account || '~').toLowerCase(),
      offer: (r) => (r.c.offer || '').toLowerCase(),
      celular: (r) => r.c.celular || '~',
      whats: (r) => ({ nao: 0, sim: 1, '': 2 })[whatsValue(r.c)],
      activated: (r) => r.c.activated_at || '',
      life: (r) => r.life ?? -1,
      drops: (r) => r.st.drops,
      lastDrop: (r) => r.st.lastDrop || '',
      visto: (r) => r.c.visto_em || '',
      recharge: (r) => r.c.recharge_due_at || '9999',
      cost: (r) => Number(r.c.cost) || 0,
      assignee: (r) => derived.memberName(r.c.assignee_id),
      notes: (r) => (r.c.notes || '~').toLowerCase(),
      caracteristicas: (r) => (r.c.caracteristicas || '~').toLowerCase(),
      duas: (r) => (r.c.duas_etapas_em ? '1' : '0'),
      email: (r) => (r.c.email_cadastrado_em ? '1' : emailDe[r.c.id] ? '0' : '2') + (emailDe[r.c.id]?.endereco ?? ''),
    }[sort.key] ?? ((r) => r.c.number) // ordem salva de uma coluna que não existe mais
    return list.sort((a, b) => {
      const x = get(a), y = get(b)
      // empate (mesmo chip): desempata pelo telefone
      return ((x < y ? -1 : x > y ? 1 : 0) * sort.dir) || a.c.number.localeCompare(b.c.number)
    })
  }, [data.chips, aparelhos, stats, q, situacoes, platformFiltro, subTest, sort, derived, comEmail, filtroEmail, emailDe, reposicao, filtroDuas])

  const totals = useMemo(() => {
    const t = { n: rows.length, cost: 0, drops: 0, byStatus: {} }
    for (const r of rows) {
      t.cost += Number(r.c.cost) || 0
      t.drops += r.st.drops
      t.byStatus[r.c.status] = (t.byStatus[r.c.status] ?? 0) + 1
    }
    return t
  }, [rows])

  const ALL_COLS = [
    { key: 'number', label: 'Número', cls: 'sticky left-0 z-10 bg-[#0a0a0a]', render: (r) => <span className="font-mono">{fmtPhone(r.c.number)}</span> },
    { key: 'nickname', label: 'Chip', render: (r) => <span className="inline-flex items-center gap-1.5 whitespace-nowrap">{r.c.nickname || '—'}<StrongTag chip={r.c} /></span> },
    {
      key: 'status', label: 'Situação', render: (r) => (
        <span className="inline-flex items-center gap-1.5"><StatusPill status={baseStatus(r.c)} />
          {isQuebraGalho(r.c) && <StatusPill status="quebra_galho" />}
          {isWarming(r.c) && isStrong(r.c) && <StatusPill status="fortes" />}
          {r.c.status === 'estoque' && r.c.stage && r.c.stage !== 'aquecendo' && <span className="text-slate-400 text-xs">{STAGE[r.c.stage]}</span>}</span>
      ),
    },
    { key: 'celular', label: 'Celular', render: (r) => (r.c.celular ? celularLabel(r.c.celular) : blank(r.c)) },
    { key: 'wa_account', label: 'Conta WB', render: (r) => r.c.wa_account || '—' },
    {
      key: 'whats', label: 'WhatsApp', render: (r) => (
        <select value={whatsValue(r.c)} onClick={(e) => e.stopPropagation()} title="WhatsApp atualizado ou desatualizado"
          onChange={(e) => { const v = e.target.value; actions.updateChip(r.c.id, { whats_atualizado: v === 'sim' ? true : v === 'nao' ? false : null }, 'WhatsApp marcado como ' + (WHATS_OPTS.find((o) => o.value === v)?.label ?? '—')) }}
          className={cx('rounded-lg bg-transparent px-1.5 py-0.5 text-xs ring-1 cursor-pointer',
            r.c.whats_atualizado === true ? 'text-emerald-300 ring-emerald-500/30' : r.c.whats_atualizado === false ? 'text-amber-300 ring-amber-500/40' : 'text-slate-500 ring-white/10')}>
          {WHATS_OPTS.map((o) => <option key={o.value} value={o.value} className="bg-[#1a1a1a] text-slate-200">{o.label}</option>)}
        </select>
      ),
    },
    {
      key: 'duas', label: 'Duas Etapas', render: (r) => {
        const ok = !!r.c.duas_etapas_em
        return (
          <button onClick={(e) => { e.stopPropagation(); actions.updateChip(r.c.id, { duas_etapas_em: ok ? null : new Date().toISOString() }, ok ? 'Duas Etapas marcada como Falta Cadastrar' : 'Duas Etapas marcada como Cadastrado') }}
            title={ok ? `Duas etapas cadastrada em ${fmtDate(r.c.duas_etapas_em)}. Clique para desmarcar.` : 'Clique quando cadastrar a verificação em duas etapas no WhatsApp do chip'}
            className={cx('rounded-lg px-1.5 py-0.5 text-xs ring-1', ok ? 'text-emerald-300 ring-emerald-500/30' : 'text-amber-300 ring-amber-500/40 hover:bg-amber-400/10')}>
            {ok ? '✅ Cadastrado' : '⏳ Falta'}
          </button>
        )
      },
    },
    comEmail && {
      key: 'email', label: 'E-mail', render: (r) => {
        const cx0 = emailDe[r.c.id], ok = !!r.c.email_cadastrado_em
        if (!cx0 && !ok) return <span className="text-slate-600">—</span>
        return (
          <span className="inline-flex items-center gap-1.5">
            <button onClick={(e) => { e.stopPropagation(); actions.updateChip(r.c.id, { email_cadastrado_em: ok ? null : new Date().toISOString() }, ok ? 'E-mail marcado como Falta Cadastrar' : 'E-mail marcado como Cadastrado') }}
              title={ok ? `Cadastrado no WhatsApp em ${fmtDate(r.c.email_cadastrado_em)}. Clique para desmarcar.` : 'Clique quando cadastrar este e-mail no WhatsApp do chip'}
              className={cx('rounded-lg px-1.5 py-0.5 text-xs ring-1', ok ? 'text-emerald-300 ring-emerald-500/30' : 'text-amber-300 ring-amber-500/40 hover:bg-amber-400/10')}>
              {ok ? '✅ Cadastrado' : '⏳ Falta'}
            </button>
            {cx0 && <span className="text-xs text-slate-400 font-mono" title={cx0.endereco}>{cx0.endereco.split('@')[0]}</span>}
          </span>
        )
      },
    },
    { key: 'lastDrop', label: 'Última Queda', render: (r) => (r.st.lastDrop ? fmtDateTime(r.st.lastDrop) : '—') },
    {
      // última vez que alguém clicou em "Marcar como Visto Hoje" na ficha do chip; em rosa quando foi hoje
      key: 'visto', label: 'Visto no Dia', render: (r) => (r.c.visto_em ? (
        <span className={cx('whitespace-nowrap', seenToday(r.c) && 'text-pink-300 font-semibold')}
          title={`Visto em ${fmtDateTime(r.c.visto_em)}${r.c.visto_por ? ' por ' + derived.memberName(r.c.visto_por) : ''}`}>
          {seenToday(r.c) && '👁 '}{fmtDate(r.c.visto_em)}
        </span>
      ) : '—'),
    },
    { key: 'operation', label: 'Operação', render: (r) => sourceOf(r.c) || '—' },
    { key: 'drops', label: 'Quedas', num: true, render: (r) => r.st.drops },
    { key: 'recharge', label: 'Recarga Vence', render: (r) => (r.c.recharge_due_at ? fmtDate(r.c.recharge_due_at) : '—') },
    { key: 'assignee', label: 'Responsável', render: (r) => derived.memberName(r.c.assignee_id) || '—' },
    { key: 'notes', label: 'Problemas', render: (r) => <span className="block max-w-[340px] 2xl:max-w-[560px] truncate text-slate-400" title={r.c.notes}>{r.c.notes || '—'}</span> },
    { key: 'caracteristicas', label: 'Características', render: (r) => <span className="block max-w-[340px] 2xl:max-w-[560px] truncate text-slate-400" title={r.c.caracteristicas}>{r.c.caracteristicas || '—'}</span> },
  ].filter(Boolean)
  // "Número" fica sempre visível (é a coluna fixa da esquerda)
  const COLS = ALL_COLS.filter((c) => c.key === 'number' || !hidden.includes(c.key))

  function exportCSV() {
    const csv = toCSV(rows, [
      { label: 'Número', get: (r) => r.c.number },
      { label: 'Chip', get: (r) => r.c.nickname },
      { label: 'Situação', get: (r) => statusLabel(r.c) },
      { label: 'Celular', get: (r) => r.c.celular || '' },
      { label: 'Conta WB', get: (r) => r.c.wa_account },
      { label: 'WhatsApp', get: (r) => whatsLabel(r.c) },
      { label: 'Duas Etapas', get: (r) => (r.c.duas_etapas_em ? 'Sim' : 'Falta') },
      ...(comEmail ? [{ label: 'E-mail', get: (r) => emailDe[r.c.id]?.endereco ?? '' }, { label: 'E-mail Cadastrado', get: (r) => (r.c.email_cadastrado_em ? 'Sim' : emailDe[r.c.id] ? 'Falta' : '') }] : []),
      { label: 'Última Queda', get: (r) => (r.st.lastDrop ? fmtDateTime(r.st.lastDrop) : '') },
      { label: 'Visto no Dia', get: (r) => (r.c.visto_em ? fmtDate(r.c.visto_em) : '') },
      { label: 'Problemas', get: (r) => r.c.notes },
      { label: 'Características', get: (r) => r.c.caracteristicas },
    ])
    downloadFile(`todos-os-numeros-${todayISO()}.csv`, csv)
  }

  const head = (col) => (
    <th key={col.key} onClick={() => setSort((s) => ({ key: col.key, dir: s.key === col.key ? -s.dir : 1 }))}
      className={cx('px-3 py-2 font-medium text-slate-400 whitespace-nowrap cursor-pointer select-none hover:text-slate-200', col.num ? 'text-right' : 'text-left',
        col.key === 'number' && 'sticky left-0 z-20 bg-[#0a0a0a]')}>
      {col.label}{sort.key === col.key ? (sort.dir > 0 ? ' ▲' : ' ▼') : ''}
    </th>
  )

  return (
    <div className="space-y-3">
      {/* resumo */}
      <div className="flex flex-wrap gap-2 text-xs">
        <span className="rounded-full bg-white/5 ring-1 ring-white/10 px-3 py-1"><b className="text-slate-100">{data.chips.length}</b> números no total</span>
        {ALL_STATUSES.map((s) => (
          <button key={s.key} aria-pressed={situacoes.includes(s.key)} onClick={() => setStatus(alterna(s.key))}
            className={cx('rounded-full px-3 py-1 ring-1 flex items-center gap-1.5', situacoes.includes(s.key) ? cx(s.soft, s.text, s.ring) : 'ring-white/10 text-slate-400 hover:text-slate-200')}>
            <span className={cx('h-1.5 w-1.5 rounded-full', s.dot)} />{s.label} <b>{data.chips.filter((c) => inStatus(c, s.key)).length}</b>
          </button>
        ))}
        {situacoes.length + aparelhos.length > 0 && (
          <button onClick={() => { setStatus([]); setAparelho([]) }} className="rounded-full px-3 py-1 ring-1 ring-white/20 text-slate-200 hover:bg-white/10">
            Mostrando <b>{rows.length}</b> · ✕ Limpar
          </button>
        )}
      </div>

      {/* aparelhos: quantos chips em cada um (e quantos WhatsApps ele comporta) — toque para filtrar */}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="text-slate-500 mr-1">📱 Aparelhos:</span>
        {[...celularLista(), '-'].map((k) => {
          const n = data.chips.filter((c) => c.status !== 'perdido' && (k === '-' ? !c.celular : c.celular === k)).length
          const cap = aparelhoDe(k)
          if (k === '-' && !n) return null
          const cheio = cap?.whats && n >= cap.whats
          return (
            <button key={k} aria-pressed={aparelhos.includes(k)} onClick={() => setAparelho(alterna(k))} title={cap ? `${cap.label}${cap.whats ? `: ${cap.whats} WhatsApp(s)` : ''}${cap.info ? ` — ${cap.info}` : ''}` : undefined}
              className={cx('rounded-full px-2.5 py-1 ring-1', aparelhos.includes(k) ? 'bg-white text-black ring-white' : 'ring-white/10 text-slate-400 hover:text-slate-200')}>
              {k === '-' ? 'Sem celular' : celularLabel(k)} <b className={cx(!aparelhos.includes(k) && cheio && 'text-amber-300')}>{n}{cap?.whats ? '/' + cap.whats : ''}</b>
            </button>
          )
        })}
      </div>

      {/* Reposição: chips perdidos que ainda não ganharam um chip novo com o mesmo número */}
      {!situacoes.length && reposicao.faltam.length > 0 && (
        <div className="rounded-xl bg-red-500/10 ring-1 ring-red-500/40 px-4 py-2.5 text-sm text-red-100 flex flex-wrap items-center gap-2">
          <b>🚨 Repor {reposicao.faltam.length === 1 ? '1 Chip' : `${reposicao.faltam.length} Chips`}:</b>
          <span className="flex-1 min-w-[14rem]">{reposicao.faltam.map((c) => c.nickname || fmtPhone(c.number)).join(', ')}. Estão em Reposição e ainda não têm um chip novo com o mesmo número.</span>
          <Button size="sm" onClick={() => setStatus(['perdido'])}>Ver Reposição</Button>
        </div>
      )}

      {/* filtros */}
      <div className="flex flex-wrap gap-2">
        <Input className="flex-1 min-w-[240px]" placeholder="🔎 Buscar número, chip, conta, problema, característica…" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select className="!w-auto min-w-[170px] flex-1 sm:flex-none" value={situacoes.length > 1 ? '__varias' : situacoes[0] ?? ''} onChange={(e) => { if (e.target.value !== '__varias') setStatus(lista(e.target.value)) }}
          options={[{ value: '', label: 'Todas Situações' }, ...(situacoes.length > 1 ? [{ value: '__varias', label: `${situacoes.length} Situações` }] : []), ...ALL_STATUSES.map((s) => ({ value: s.key, label: s.label }))]} />
        <Select className="!w-auto min-w-[170px] flex-1 sm:flex-none" value={platform} onChange={(e) => { setPlatform(e.target.value); setSub('') }} options={PLATFORMS} />
        {platform ? <Select className="!w-auto min-w-[190px] flex-1 sm:flex-none" value={sub} onChange={(e) => setSub(e.target.value)} options={SUBFILTERS[platform].map(({ value, label }) => ({ value, label }))} />
          : null}
        <Select className="!w-auto min-w-[200px] flex-1 sm:flex-none" value={filtroDuas} onChange={(e) => setFiltroDuas(e.target.value)} options={DUAS_FILTROS} />
        {comEmail && <Select className="!w-auto min-w-[190px] flex-1 sm:flex-none" value={filtroEmail} onChange={(e) => setFiltroEmail(e.target.value)} options={EMAIL_FILTROS} />}
        <Button variant="primary" onClick={() => flows.openForm()}>+ Adicionar Número</Button>
        <Button onClick={() => setImporting(true)}>↑ Importar Planilha</Button>
        <Button onClick={exportCSV} disabled={!rows.length}>↓ Exportar Planilha</Button>
        <div className="relative">
          <Button onClick={() => setColsOpen((v) => !v)} aria-expanded={colsOpen}>▦ Colunas <span className="text-slate-500 text-xs">{COLS.length}/{ALL_COLS.length}</span></Button>
          {colsOpen && (<>
            <div className="fixed inset-0 z-40" onClick={() => setColsOpen(false)} />
            <div className="absolute right-0 top-full mt-1 z-50 w-56 rounded-xl bg-[#141414] ring-1 ring-white/10 shadow-xl p-2 text-sm">
              <div className="px-2 pb-1.5 text-[11px] text-slate-500">Mostrar Colunas</div>
              {[...ALL_COLS].sort((a, b) => (a.key === 'number' ? -1 : b.key === 'number' ? 1 : a.label.localeCompare(b.label, 'pt-BR'))).map((c) => (
                <label key={c.key} className={cx('flex items-center gap-2 rounded-lg px-2 py-1.5', c.key === 'number' ? 'text-slate-500' : 'cursor-pointer hover:bg-white/5')}>
                  <input type="checkbox" className="accent-white" checked={c.key === 'number' || !hidden.includes(c.key)} disabled={c.key === 'number'} onChange={() => toggleCol(c.key)} />
                  {c.label}{c.key === 'number' && <span className="text-[10px]">(fixa)</span>}
                </label>
              ))}
              <div className="flex gap-1 border-t border-white/10 mt-1 pt-1.5">
                <button className="flex-1 rounded-lg px-2 py-1 text-xs text-slate-300 hover:bg-white/5" onClick={() => setHidden([])}>Mostrar Todas</button>
                <button className="flex-1 rounded-lg px-2 py-1 text-xs text-slate-300 hover:bg-white/5" onClick={() => setHidden(DEFAULT_HIDDEN)}>Padrão</button>
              </div>
            </div>
          </>)}
        </div>
      </div>
      {importing && <ImportModal onClose={() => setImporting(false)} />}

      {/* tabela */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto max-h-[calc(100dvh-260px)]">
          <table className="w-full text-sm">
            <thead className="sticky top-0 z-30 bg-[#0a0a0a] border-b border-white/10">
              <tr>{COLS.map(head)}</tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.c.id} onClick={() => flows.openDetail(r.c)}
                  className={cx('border-b border-white/5 cursor-pointer hover:bg-white/[.04]', r.c.status === 'perdido' && 'opacity-60')}>
                  {COLS.map((col) => (
                    <td key={col.key} className={cx('px-3 py-2 whitespace-nowrap', col.num && 'text-right tabular-nums', col.cls)}>{col.render(r)}</td>
                  ))}
                </tr>
              ))}
              {!rows.length && (
                <tr><td colSpan={COLS.length} className="text-center text-slate-500 py-10">Nenhum número com esses filtros.</td></tr>
              )}
            </tbody>
            {rows.length > 0 && (
              <tfoot className="sticky bottom-0 bg-[#0a0a0a] border-t border-white/10 text-slate-300">
                <tr>
                  <td className="px-3 py-2 font-semibold sticky left-0 bg-[#0a0a0a]">{totals.n} número(s)</td>
                  <td colSpan={COLS.length - 1} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </Card>
      <p className="text-[11px] text-slate-500">Toque numa linha para abrir a ficha completa. Clique no título de uma coluna para ordenar. Chips em Reposição que já ganharam um chip novo com o mesmo número só aparecem no filtro Reposição; os que faltam repor aparecem esmaecidos.</p>
    </div>
  )
}
