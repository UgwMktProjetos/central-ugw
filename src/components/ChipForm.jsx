import { useState } from 'react'
import { CELULARES, STAGES } from '../lib/constants'
import { normalizePhone } from '../lib/importSheet'
import { useStore } from '../lib/store'
import { addDaysISO, digits, fmtPhone } from '../lib/utils'
import { Button, Field, Input, Modal, Select, Textarea } from './ui'

const EMPTY = {
  number: '', nickname: '', carrier: '', connection_ref: '', offer: '',
  device: '', slot: '', activated_at: '', warmup_started_at: '', last_recharge_at: '', recharge_due_at: '',
  cost: '', notes: '', caracteristicas: '', status: 'ativo', stage: 'novo', assignee_id: '', running_on: '', wa_account: '', celular: '',
}
const TEXT_FIELDS = ['nickname', 'carrier', 'connection_ref', 'offer', 'device', 'notes', 'caracteristicas', 'running_on', 'wa_account']
const DATE_FIELDS = ['activated_at', 'warmup_started_at', 'last_recharge_at', 'recharge_due_at']
// DDD + 8 últimos dígitos: acha o mesmo número com ou sem 55 / com ou sem o 9
const phoneKey = (n) => { let d = digits(n); if (d.length >= 12 && d.startsWith('55')) d = d.slice(2); return d.length >= 10 ? d.slice(0, 2) + d.slice(-8) : d }

/** Ficha do chip. Sem `chip` = adicionar número (formulário curto, com as colunas de "Todos os números"). */
export default function ChipForm({ chip, onClose, onSaved }) {
  const { data, actions } = useStore()
  const isNew = !chip
  const [f, setF] = useState(() => (chip
    ? { ...EMPTY, ...Object.fromEntries(Object.entries(chip).map(([k, v]) => [k, v ?? ''])), stage: chip.stage || 'novo' }
    : EMPTY))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k) => (e) => { setError(''); setF((x) => ({ ...x, [k]: e.target.value })) }
  const offers = [...new Set(data.chips.map((c) => c.offer).filter(Boolean))]

  async function save(e) {
    e.preventDefault()
    const number = normalizePhone(f.number)
    if (!number) return setError('Número inválido. Use DDD + número, ex.: 11 98765-4321')
    const dup = data.chips.find((c) => c.id !== chip?.id && phoneKey(c.number) === phoneKey(number))
    if (dup) return setError(`Esse número já está cadastrado${dup.nickname ? ` como ${dup.nickname}` : ''}.`)

    const payload = { number }
    TEXT_FIELDS.forEach((k) => (payload[k] = String(f[k] ?? '').trim()))
    DATE_FIELDS.forEach((k) => (payload[k] = f[k] || null))
    payload.cost = Number(String(f.cost).replace(',', '.')) || 0
    payload.assignee_id = f.assignee_id || null
    payload.celular = f.celular || null

    setBusy(true)
    try {
      let saved
      if (isNew) {
        // número novo entra no Estoque; se estiver conectado na Leona, a sincronização leva para Ativos
        const extra = { platform: 'Leona', status: 'estoque', stage: 'novo' }
        saved = await actions.createChip({ ...payload, ...extra })
      } else {
        if (chip.status === 'estoque') payload.stage = f.stage
        saved = await actions.updateChip(chip.id, payload, 'Ficha atualizada')
      }
      onSaved?.(saved)
      onClose()
    } catch { /* toast já exibido */ } finally { setBusy(false) }
  }

  const normalized = f.number && normalizePhone(f.number)
  const showStage = !isNew && chip.status === 'estoque'

  return (
    <Modal open onClose={onClose} title={isNew ? 'Adicionar número' : `Editar ${chip.nickname || fmtPhone(chip.number)}`} wide={!isNew}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" type="submit" form="chip-form" disabled={busy}>{busy ? 'Salvando…' : isNew ? 'Adicionar' : 'Salvar'}</Button></>}>
      <form id="chip-form" onSubmit={save} className={isNew ? 'grid grid-cols-2 gap-3' : 'grid grid-cols-2 sm:grid-cols-3 gap-3'}>
        <Field label="Número *" className="col-span-2 sm:col-span-1"
          hint={normalized ? `Fica salvo como ${fmtPhone(normalized)}` : 'DDD + número. O 55 e o 9 são colocados sozinhos.'}>
          <Input required autoFocus={isNew} inputMode="tel" placeholder="11 98765-4321" value={f.number} onChange={set('number')} />
        </Field>
        <Field label="Chip"><Input placeholder="TIM 99" value={f.nickname} onChange={set('nickname')} /></Field>

        {showStage && <Field label="Etapa (Estoque)"><Select value={f.stage} onChange={set('stage')} options={STAGES.map((s) => ({ value: s.key, label: s.label }))} /></Field>}

        <Field label="Celular"><Select value={f.celular} onChange={set('celular')} options={[{ value: '', label: '—' }, ...CELULARES.map((l) => ({ value: l, label: 'Celular ' + l }))]} /></Field>
        <Field label="Conta WB"><Input value={f.wa_account} onChange={set('wa_account')} placeholder="WB 32" /></Field>

        {!isNew && (
          <>
            <Field label="Conta / Conexão Vinculada" hint="ID da conexão na plataforma (preenchido pela sincronização)"><Input value={f.connection_ref} onChange={set('connection_ref')} /></Field>
            <Field label="Oferta / Funil / Fluxo" className="col-span-2">
              <Input list="offers" value={f.offer} onChange={set('offer')} placeholder="Ex.: Emagrecimento — Funil VSL" />
              <datalist id="offers">{offers.map((o) => <option key={o} value={o} />)}</datalist>
            </Field>
            <Field label="Custo do Chip (R$)"><Input inputMode="decimal" value={f.cost} onChange={set('cost')} placeholder="25,00" /></Field>
            <Field label="Responsável">
              <Select value={f.assignee_id} onChange={set('assignee_id')} options={[{ value: '', label: '— Ninguém —' }, ...data.members.map((m) => ({ value: m.user_id, label: m.name }))]} />
            </Field>
            <Field label="Data de Ativação"><Input type="date" value={f.activated_at} onChange={set('activated_at')} /></Field>
            <Field label="Início do Aquecimento"><Input type="date" value={f.warmup_started_at} onChange={set('warmup_started_at')} /></Field>
            <Field label="Última Recarga">
              <Input type="date" value={f.last_recharge_at} onChange={(e) => setF((x) => ({ ...x, last_recharge_at: e.target.value,
                recharge_due_at: e.target.value && !x.recharge_due_at ? addDaysISO(e.target.value, data.settings.recharge_cycle_days) : x.recharge_due_at }))} />
            </Field>
            <Field label="Vencimento da Recarga"><Input type="date" value={f.recharge_due_at} onChange={set('recharge_due_at')} /></Field>
          </>
        )}
        <Field label="⚠ Problemas (Conexão do Chip)" className={isNew ? 'col-span-2' : 'col-span-2 sm:col-span-3'}><Textarea rows={2} value={f.notes} onChange={set('notes')} placeholder="Ex.: aguardando código, caiu na API oficial…" /></Field>
        <Field label="★ Características (nas Ofertas)" className={isNew ? 'col-span-2' : 'col-span-2 sm:col-span-3'}><Textarea rows={2} value={f.caracteristicas} onChange={set('caracteristicas')} placeholder="Ex.: bom para disparo, aguenta volume, oferta X…" /></Field>
        {error && <p className="col-span-full text-sm text-red-400">{error}</p>}
      </form>
    </Modal>
  )
}
