// Fluxo do app (3 abas):
//   Ativos ──Desconectou──▶ Desconectados ──Subi para análise──▶ Em análise
//      ▲                        │ Reconectou                       │ Aprovado → Ativos
//      └────────────────────────┘                                  │ ⛔ Banido → Reposição
import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import { useStore } from '../lib/store'
import { cx, fmtPhone } from '../lib/utils'
import { Badge, Button, Modal } from './ui'
import ChipForm from './ChipForm'
import ChipDetail from './ChipDetail'

const FlowCtx = createContext(null)
export const useFlows = () => useContext(FlowCtx)

export function FlowsProvider({ children }) {
  const { data, actions } = useStore()
  const [modal, setModal] = useState(null) // {kind, chipId}
  const [detailId, setDetailId] = useState(null)
  const close = useCallback(() => setModal(null), [])
  const chipOf = (id) => data.chips.find((c) => c.id === id)

  const flows = useMemo(() => ({
    openDetail: (chip) => setDetailId(chip.id),
    openForm: (chip) => setModal({ kind: 'form', chipId: chip?.id }),
    openAppealTexts: (chip) => setModal({ kind: 'appeal', chipId: chip.id }),

    /** botões de um toque por aba */
    actionsFor(chip) {
      const st = (status, msg, extra = {}) => () => actions.setStatus(chip.id, status, extra, msg)
      // Número que voltou mas ainda não vai rodar tráfego: vai aquecer no Chip Flow (aba Aquecimento).
      // A sincronização não tira ele de lá por causa da conexão antiga caída na Leona.
      const toStock = { label: '♨ ChipFlow', variant: 'chipflow', onClick: st('estoque', 'Foi para ChipFlow ♨', { stage: 'aquecendo', platform: 'Chip Flow', operation: '' }) }
      // "Reconectado": SÓ para chip que veio de Chips Fortes (was_strong, gravado pelo banco na queda/restrição).
      // Volta para onde estava: Chip Flow → Aquecimento (pronto); Leona → Ativos.
      const reconnected = !chip.was_strong ? [] : [chip.platform === 'Chip Flow'
        ? { label: 'Reconectado', variant: 'ok', onClick: st('estoque', 'Reconectado — de volta ao ChipFlow ✔', { stage: 'pronto' }) }
        : { label: 'Reconectado', variant: 'ok', onClick: st('ativo', 'Reconectado — de volta à Leona ✔') }]
      switch (chip.status) {
        // Ativo → Desconectado é automático (sincronização com a Leona), sem botão
        case 'ativo': return []
        case 'desconectado': return [
          { label: 'Subi para Análise', variant: 'sky', onClick: st('em_analise', 'Movido para Em análise ✔') },
          // não caiu, só tomou restrição: aba Restrição (volta sozinho quando reconectar)
          { label: 'Restrição', variant: 'restricao', onClick: st('restricao', 'Movido para Restrição') },
          ...reconnected,
          toStock,
        ]
        // sai sozinho quando reconecta (Leona → Ativos, Chip Flow → Aquecimento)
        case 'restricao': return [
          ...reconnected,
          { label: 'Caiu de Vez → Análise', variant: 'sky', onClick: st('em_analise', 'Movido para Em análise ✔') },
          toStock,
        ]
        // Em análise: "Aprovado → Leona" SÓ para chip que veio de Chips Fortes (was_strong);
        // os demais têm apenas ⛔ Banido (→ Reposição) ou Aquecimento (ChipFlow)
        case 'em_analise': return [
          ...(chip.was_strong ? [{ label: 'Aprovado → Leona', variant: 'violet', onClick: st('ativo', 'Análise aprovada — de volta à Leona 🎉', { platform: 'Leona' }) }] : []),
          { label: '⛔ Banido', variant: 'danger', confirm: 'Chip banido? Ele sai das abas e vai para Reposição (continua no Histórico).', onClick: st('perdido', 'Chip banido — foi para Reposição ⛔') },
          toStock,
        ]
        // chip aquecendo no Chip Flow: sem "Colocar em uso" — quem decide é a plataforma (conectou na Leona → Ativos)
        case 'estoque': return chip.platform === 'Chip Flow' ? [] : [
          { label: 'Colocar em Uso', variant: 'ok', onClick: st('ativo', 'Chip em uso — foi para Leona', { activated_at: chip.activated_at || new Date().toLocaleDateString('en-CA') }) },
        ]
        case 'perdido': return [
          { label: 'Voltar para Leona', variant: 'ghost', onClick: st('ativo', 'Chip de volta à Leona') },
        ]
        default: return []
      }
    },
  }), [actions])

  const m = modal && (modal.chipId ? chipOf(modal.chipId) : null)
  const detail = detailId && chipOf(detailId)

  return (
    <FlowCtx.Provider value={flows}>
      {children}
      {detail && <ChipDetail chip={detail} onClose={() => setDetailId(null)} />}
      {modal?.kind === 'form' && <ChipForm chip={m} onClose={close} />}
      {modal?.kind === 'appeal' && m && <AppealTexts chip={m} onClose={close} />}
    </FlowCtx.Provider>
  )
}

// ---------------------------------------------------------------------------------------------
/** Modelos de texto de apelação para copiar com um toque */
function AppealTexts({ chip, onClose }) {
  const { data, toast } = useStore()
  const [copied, setCopied] = useState(null)
  async function copy(t) {
    try { await navigator.clipboard.writeText(t.body) } catch {
      const ta = Object.assign(document.createElement('textarea'), { value: t.body }); document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove()
    }
    setCopied(t.id); toast('Texto copiado')
  }
  return (
    <Modal open onClose={onClose} title="Textos de apelação" footer={<Button onClick={onClose}>Fechar</Button>}>
      <div className="text-sm text-slate-300 mb-3"><b>{chip.nickname || 'Chip'}</b> · {fmtPhone(chip.number)} · {chip.platform}</div>
      <p className="text-xs text-slate-400 mb-2">Toque em um modelo para copiar e cole no formulário de revisão do WhatsApp:</p>
      <div className="space-y-2">
        {data.templates.map((t) => (
          <button key={t.id} onClick={() => copy(t)}
            className={cx('w-full text-left rounded-xl p-3 ring-1 transition', copied === t.id ? 'bg-sky-500/15 ring-sky-500' : 'bg-white/5 ring-white/10 hover:bg-white/10')}>
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="text-sm font-medium">{t.title}</span>
              <Badge tone={copied === t.id ? 'sky' : 'slate'}>{copied === t.id ? 'Copiado ✓' : 'Copiar'}</Badge>
            </div>
            <p className="text-xs text-slate-400 line-clamp-3">{t.body}</p>
          </button>
        ))}
        {!data.templates.length && <p className="text-sm text-slate-500">Nenhum modelo salvo — cadastre em Ajustes.</p>}
      </div>
    </Modal>
  )
}
