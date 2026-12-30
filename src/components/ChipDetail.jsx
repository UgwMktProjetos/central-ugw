import { useEffect, useRef, useState } from 'react'
import { celularOptions, celularLabel, sourceOf, baseStatus, isQuebraGalho, isWarming, seenToday, warmDays } from '../lib/constants'
import { useCelulares } from '../lib/frota'
import { EmailDoChip } from '../lib/emails'
import { usePref } from '../lib/prefs'
import { backend, IS_DEMO, useStore } from '../lib/store'
import { cx, daysSince, fmtDate, fmtDateTime, fmtMoney, fmtPhone } from '../lib/utils'
import { ActionButtons, ChipBadges } from './ChipCard'
import { useFlows } from './flows'
import Timeline from './Timeline'
import { TestesDoChip } from '../views/TestesConexaoView'
import { useTestes } from '../lib/testes'
import { Button, Field, Input, Modal, Select, StatusPill, StrongTag } from './ui'

const STATUS_OPTIONS = [
  ['leona', 'Leona'],
  ['chipflow', 'ChipFlow'],
  ['desconectado', 'Desconectado'],
  ['em_analise', 'Análise'],
  ['restricao', 'Restrição'],
]
/** opção do campo Status para a situação atual do chip ('' = estoque comum / descartado) */
function statusOption(c) {
  if (c.status === 'ativo') return 'leona'
  if (c.status === 'estoque' && c.platform === 'Chip Flow') return 'chipflow'
  return ['desconectado', 'em_analise', 'restricao'].includes(c.status) ? c.status : ''
}

// Campos da ficha. O botão "Campos" escolhe quais aparecem (fica salvo neste navegador).
// Celular, WhatsApp e Responsável já estão nos seletores de cima, então começam escondidos aqui.
const FICHA = [
  { key: 'nickname', label: 'Chip', get: (c) => c.nickname },
  { key: 'operation', label: 'Operação', get: (c) => sourceOf(c) },
  { key: 'offer', label: 'Oferta / Funil', get: (c) => c.offer },
  { key: 'celular', label: 'Celular', get: (c) => celularLabel(c.celular) },
  { key: 'wa_account', label: 'Conta WB', get: (c) => c.wa_account },
  { key: 'whats', label: 'WhatsApp', get: (c) => (c.whats_atualizado === true ? '✅ Atualizado' : c.whats_atualizado === false ? '⚠️ Desatualizado' : '') },
  { key: 'assignee', label: 'Responsável', get: (c, d) => (c.assignee_id ? d.memberName(c.assignee_id) : '') },
  // tempo aquecendo (igual ao das abas ChipFlow / Quebra Galho); se já saiu do aquecimento, quantos dias aqueceu
  { key: 'warmup', label: 'Aquecimento', get: (c) => (warmDays(c) == null ? '' : isWarming(c) ? `♨ ${warmDays(c)} dia(s) aquecendo` : `♨ aqueceu ${warmDays(c)} dia(s)`) },
  { key: 'last_recharge', label: 'Última Recarga', get: (c) => (c.last_recharge_at ? fmtDate(c.last_recharge_at) : '') },
  { key: 'cost', label: 'Custo', get: (c) => (Number(c.cost) ? fmtMoney(c.cost) : '') },
  { key: 'analysis', label: 'Subiu p/ Análise', get: (c, d) => (c.analysis_submitted_at ? `${fmtDateTime(c.analysis_submitted_at)} por ${d.memberName(c.analysis_submitted_by)}` : '') },
]
const FICHA_DEFAULT = { hidden: ['celular', 'wa_account', 'whats', 'assignee'], hideEmpty: true }
const FICHA_KEY = 'ficha.campos'
function loadFicha() {
  try { const v = JSON.parse(localStorage.getItem(FICHA_KEY)); if (v && Array.isArray(v.hidden)) return v } catch { /* sem localStorage */ }
  return FICHA_DEFAULT
}

// Caixa de anotação editável direto no cartão (salva ao sair do campo)
function NoteBox({ chip, field, label, hint, tone }) {
  const { actions } = useStore()
  const [v, setV] = useState(chip[field] ?? '')
  useEffect(() => { setV(chip[field] ?? '') }, [chip.id, chip[field]]) // eslint-disable-line react-hooks/exhaustive-deps
  // guarda o texto atual para salvar também se o cartão for fechado sem sair do campo (ex.: Esc)
  const latest = useRef({ v, saved: chip[field] ?? '' })
  latest.current = { v, saved: chip[field] ?? '' }
  const save = () => {
    const { v: cur, saved } = latest.current
    if ((cur ?? '').trim() !== saved.trim()) { latest.current.saved = cur.trim(); actions.updateChip(chip.id, { [field]: cur.trim() }, label + ' salvo') }
  }
  useEffect(() => () => save(), []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <label className={cx('block rounded-xl ring-1 p-3', tone)}>
      <span className="text-xs font-medium">{label}</span>
      <span className="text-[11px] text-slate-500 ml-2">{hint}</span>
      <textarea rows={2} value={v} onChange={(e) => setV(e.target.value)} onBlur={save} placeholder="—"
        className="mt-1 w-full resize-y bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-600" />
    </label>
  )
}

function Tile({ k, v }) {
  return (
    <div className="rounded-lg bg-white/[.03] ring-1 ring-white/5 px-3 py-2 min-w-0">
      <div className="text-[11px] text-slate-500 leading-tight">{k}</div>
      <div className={cx('text-sm break-words leading-snug mt-0.5', !v && 'text-slate-600')}>{v || '—'}</div>
    </div>
  )
}

export default function ChipDetail({ chip, onClose }) {
  const { data, actions, derived, toast, user } = useStore()
  useCelulares()
  const seen = seenToday(chip)
  const flows = useFlows()
  const [tab, setTab] = useState('ficha')
  const [ficha, setFicha] = usePref('ficha.campos', loadFicha)
  const [camposOpen, setCamposOpen] = useState(false)
  const toggleCampo = (k) => setFicha((f) => ({ ...f, hidden: f.hidden.includes(k) ? f.hidden.filter((x) => x !== k) : [...f.hidden, k] }))
  const tiles = FICHA.map((f) => ({ ...f, v: f.get(chip, derived) }))
    .filter((f) => !ficha.hidden.includes(f.key) && (!ficha.hideEmpty || f.v))
  const events = data.events.filter((e) => e.chip_id === chip.id)
  const nTestes = useTestes()?.lista?.filter((t) => t.chip_id === chip.id).length ?? 0

  // Status: Leona (Ativos) · ChipFlow (Aquecimento) · Desconectado · Análise · Restrição
  async function setStatusOption(opt) {
    if (!opt || opt === statusOption(chip)) return
    if (opt === 'leona') return actions.setStatus(chip.id, 'ativo', { platform: 'Leona' }, 'Movido para Leona ✔')
    if (opt === 'chipflow') return actions.setStatus(chip.id, 'estoque', { platform: 'Chip Flow', operation: '', stage: chip.stage === 'pronto' ? 'pronto' : 'aquecendo' }, 'Movido para Chip Flow (Aquecimento) ♨')
    await actions.setStatus(chip.id, opt)
  }
  async function del() {
    if (!window.confirm(`Excluir definitivamente o chip ${fmtPhone(chip.number)}? O histórico continua salvo, mas a ficha some. Não dá para desfazer.`)) return
    await actions.deleteChip(chip.id)
    onClose()
  }
  // copia sem o 55 do Brasil: 5547997109758 → 47997109758
  const copyNumber = async () => {
    const n = String(chip.number ?? '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '')
    try { await navigator.clipboard.writeText(n); toast('Número copiado: ' + n) } catch { /* */ }
  }

  return (
    <Modal open onClose={onClose} wide title={<span className="flex items-center gap-2">{chip.nickname || fmtPhone(chip.number)} <StrongTag chip={chip} /> <StatusPill status={baseStatus(chip)} />{isQuebraGalho(chip) && <StatusPill status="quebra_galho" />}</span>}
      footer={<>
        <Button size="sm" variant="ghost" className="mr-auto text-red-300" onClick={del}>Excluir</Button>
        <Button size="sm" onClick={() => flows.openForm(chip)}>✎ Editar Ficha</Button>
      </>}>
      {/* número, tempo no status e selos na mesma linha */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3">
        <button onClick={copyNumber} className="font-mono text-lg hover:text-sky-300" title="Copiar número">{fmtPhone(chip.number)} ⧉</button>
        <span className="text-xs text-slate-500">no status há {daysSince(chip.status_changed_at) ?? 0} dia(s)</span>
        <ChipBadges chip={chip} className="flex flex-wrap items-center gap-2" />
        <EmailDoChip chip={chip} className="basis-full text-xs" />
      </div>
      {chip.dupla_plataforma && (
        <div className="mb-3 rounded-xl bg-red-500/15 ring-1 ring-red-500/50 px-3 py-2 text-sm text-red-100">
          ⚠ <b>Este número está conectado na Leona e no ChipFlow ao mesmo tempo.</b> Leona: {chip.dupla_plataforma.leona ?? '?'} · ChipFlow: conta {chip.dupla_plataforma.chipflow ?? '?'}.
          {' '}Os dois não podem ficar juntos — desconecte de uma das plataformas. O aviso some sozinho quando resolver.
        </div>
      )}
      <ActionButtons chip={chip} size="md" className="mb-3" />

      {/* Vistos hoje: quem viu o chip hoje — os outros não mexem nele hoje */}
      {seen ? (
        <div className="flex flex-wrap items-center gap-2 mb-4 rounded-xl bg-pink-500/10 ring-1 ring-pink-500/30 px-3 py-2 text-sm">
          <span className="text-pink-200">👁 <b>Visto hoje</b> às {new Date(chip.visto_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} — não mexer hoje. Responsável:</span>
          <Select className="!w-auto !py-1 !min-h-0 text-sm" value={chip.visto_por ?? ''} onChange={(e) => actions.updateChip(chip.id, { visto_por: e.target.value || null }, 'Responsável do dia atualizado')}
            options={[{ value: '', label: '—' }, ...data.members.map((m) => ({ value: m.user_id, label: m.name }))]} />
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => actions.updateChip(chip.id, { visto_em: null, visto_por: null }, 'Tirado de Vistos hoje')}>Desmarcar</Button>
        </div>
      ) : (
        <Button size="sm" className="mb-4" onClick={() => actions.updateChip(chip.id, { visto_em: new Date().toISOString(), visto_por: user.id }, 'Marcado como visto hoje 👁')}>👁 Marcar como Visto Hoje</Button>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2 mb-4">
        <Field label="Responsável">
          <Select value={chip.assignee_id ?? ''} onChange={(e) => actions.updateChip(chip.id, { assignee_id: e.target.value || null }, 'Responsável atualizado')}
            options={[{ value: '', label: '— Ninguém —' }, ...data.members.map((m) => ({ value: m.user_id, label: m.name }))]} />
        </Field>
        <Field label="Celular">
          <Select value={chip.celular ?? ''} onChange={(e) => actions.updateChip(chip.id, { celular: e.target.value || null }, 'Celular atualizado')}
            options={celularOptions()} />
        </Field>
        <Field label="Conta WB">
          <Input key={chip.id + (chip.wa_account ?? '')} defaultValue={chip.wa_account ?? ''} placeholder="WB 32"
            onBlur={(e) => { const v = e.target.value.trim(); if (v !== (chip.wa_account ?? '')) actions.updateChip(chip.id, { wa_account: v || null }, 'Conta WB atualizada') }}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
        </Field>
        <Field label="WhatsApp">
          <Select value={chip.whats_atualizado === true ? 'sim' : chip.whats_atualizado === false ? 'nao' : ''}
            onChange={(e) => { const v = e.target.value; actions.updateChip(chip.id, { whats_atualizado: v === 'sim' ? true : v === 'nao' ? false : null }, 'WhatsApp atualizado na ficha') }}
            options={[{ value: '', label: '—' }, { value: 'sim', label: '✅ Atualizado' }, { value: 'nao', label: '⚠️ Desatualizado' }]} />
        </Field>
        <Field label="Status">
          <Select value={statusOption(chip)} onChange={(e) => setStatusOption(e.target.value)}
            options={[...(statusOption(chip) ? [] : [{ value: '', label: '—' }]), ...STATUS_OPTIONS.map(([value, label]) => ({ value, label }))]} />
        </Field>
      </div>

      <div className="flex items-center gap-2 mb-3">
        <div className="flex gap-1 bg-white/5 rounded-xl p-1 w-fit">
          {[['ficha', 'Ficha'], ['hist', `Histórico (${events.length})`], ['testes', `Testes de Conexão (${nTestes})`]].map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} className={`px-3 py-1.5 rounded-lg text-sm ${tab === k ? 'bg-white/10 text-white' : 'text-slate-400'}`}>{l}</button>
          ))}
        </div>
        {tab === 'ficha' && (
          <Button size="sm" className={cx('ml-auto', camposOpen && 'bg-white/10')} onClick={() => setCamposOpen((v) => !v)} aria-expanded={camposOpen}>
            ▦ Campos <span className="text-slate-500">{tiles.length}/{FICHA.length}</span>
          </Button>
        )}
      </div>

      {/* filtro de campos: toque num campo para mostrar/esconder */}
      {tab === 'ficha' && camposOpen && (
        <div className="mb-3 rounded-xl bg-white/[.03] ring-1 ring-white/10 p-3">
          <div className="flex flex-wrap items-center gap-2 mb-2 text-xs">
            <span className="text-slate-500">Mostrar na Ficha:</span>
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-300">
              <input type="checkbox" className="accent-white" checked={ficha.hideEmpty} onChange={() => setFicha((f) => ({ ...f, hideEmpty: !f.hideEmpty }))} />
              Esconder Campos Vazios
            </label>
            <span className="ml-auto flex gap-1">
              <button className="rounded-lg px-2 py-1 text-slate-300 hover:bg-white/5" onClick={() => setFicha({ hidden: [], hideEmpty: false })}>Mostrar Tudo</button>
              <button className="rounded-lg px-2 py-1 text-slate-300 hover:bg-white/5" onClick={() => setFicha(FICHA_DEFAULT)}>Padrão</button>
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {FICHA.map((f) => {
              const on = !ficha.hidden.includes(f.key)
              return (
                <button key={f.key} onClick={() => toggleCampo(f.key)} aria-pressed={on}
                  className={cx('rounded-full px-2.5 py-1 text-xs ring-1 transition', on ? 'bg-white/10 text-slate-100 ring-white/20' : 'text-slate-500 ring-white/10 line-through hover:text-slate-300')}>
                  {on ? '✓ ' : ''}{f.label}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {tab === 'ficha' ? (
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
          {tiles.map((f) => <Tile key={f.key} k={f.label} v={f.v} />)}
          {!tiles.length && <p className="col-span-full text-sm text-slate-500 py-2">Nenhum campo para mostrar. Ajuste em “Campos”.</p>}
          {/* anotações divididas: Problemas (conexão) e Características (nas ofertas) */}
          <div className="col-span-full grid sm:grid-cols-2 gap-2 mt-1">
            <NoteBox chip={chip} field="notes" label="⚠ Problemas" hint="Conexão do Chip" tone="bg-red-500/[.06] ring-red-500/20 text-red-200" />
            <NoteBox chip={chip} field="caracteristicas" label="★ Características" hint="Como o Chip Vai nas Ofertas" tone="bg-sky-500/[.06] ring-sky-500/20 text-sky-200" />
          </div>
          <div className="col-span-full flex flex-wrap gap-2 mt-2 empty:hidden">
            {['desconectado', 'em_analise'].includes(chip.status) && (
              <Button size="sm" onClick={() => flows.openAppealTexts(chip)}>📋 Textos de Apelação</Button>
            )}
            {IS_DEMO && chip.status === 'ativo' && (
              <Button size="sm" variant="ghost" onClick={() => backend.simulateDisconnect(chip.id)}>🧪 Simular queda (monitor)</Button>
            )}
          </div>
        </div>
      ) : (
        tab === 'testes' ? <TestesDoChip chip={chip} /> : <Timeline events={events} />
      )}
    </Modal>
  )
}
