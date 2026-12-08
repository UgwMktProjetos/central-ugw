// Ordem "mais / menos aquecidos" — usada em Aquecimento, Desconectados e Em análise.
// Padrão: número do chip. A escolha fica lembrada neste aparelho (por aba).
import { useState } from 'react'
import { warmDays } from './constants'
import { byChipNumber } from './utils'

export const WARM_ORDERS = [
  { value: 'numero', label: 'Ordem: Número do Chip' },
  { value: 'mais', label: 'Mais Aquecidos Primeiro' },
  { value: 'menos', label: 'Menos Aquecidos Primeiro' },
]

/** comparador para a ordem escolhida; chip sem dias de aquecimento vai para o fim */
export function warmSorter(order) {
  if (order === 'mais') return (a, b) => (warmDays(b) ?? -1) - (warmDays(a) ?? -1) || byChipNumber(a, b)
  if (order === 'menos') return (a, b) => (warmDays(a) ?? Infinity) - (warmDays(b) ?? Infinity) || byChipNumber(a, b)
  return byChipNumber
}

/** [ordem, mudarOrdem] lembrando a escolha por aba */
export function useWarmOrder(tab) {
  const read = (t) => { try { return localStorage.getItem('cc-ordem-' + t) || 'numero' } catch { return 'numero' } }
  const [state, setState] = useState(() => ({ tab, order: read(tab) }))
  // trocou de aba na mesma tela (ex.: Desconectados → Em análise): usa a ordem guardada da outra aba
  const order = state.tab === tab ? state.order : read(tab)
  const change = (v) => { setState({ tab, order: v }); try { localStorage.setItem('cc-ordem-' + tab, v) } catch { /* sem armazenamento */ } }
  return [order, change]
}

// Desconectados / Em análise: ordem pelo tempo que o chip está NAQUELA aba
export const TAB_ORDERS = [
  { value: 'numero', label: 'Ordem: Número do Chip' },
  { value: 'mais', label: 'Há Mais Tempo nesta Aba' },
  { value: 'menos', label: 'Há Menos Tempo nesta Aba' },
]
/** desde quando está na aba (em análise conta do envio da análise) */
const sinceTab = (c) => new Date((c.status === 'em_analise' && c.analysis_submitted_at) || c.status_changed_at || 0).getTime()
export function tabSorter(order) {
  if (order === 'mais') return (a, b) => sinceTab(a) - sinceTab(b) || byChipNumber(a, b)
  if (order === 'menos') return (a, b) => sinceTab(b) - sinceTab(a) || byChipNumber(a, b)
  return byChipNumber
}
