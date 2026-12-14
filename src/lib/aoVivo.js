// Economia de tráfego do Supabase (o plano grátis dá 5 GB de saída por mês para a organização toda).
// Quando o tempo real avisa que UMA linha mudou, aplica só essa linha na lista que já está na tela,
// em vez de baixar a tabela inteira de novo. Se o aviso vier incompleto, devolve null e quem chamou recarrega.

/**
 * @param {Array|null} lista linhas já carregadas
 * @param {object} payload aviso do tempo real (eventType, new, old)
 * @param {{ chave?: string, novasNoFim?: boolean }} [op] novasNoFim: a lista é do mais antigo para o mais novo
 * @returns {Array|null} lista nova, ou null quando é melhor recarregar
 */
export function aplicarMudanca(lista, payload, { chave = 'id', novasNoFim = false } = {}) {
  if (!Array.isArray(lista) || !payload || payload.errors?.length) return null
  const { eventType, new: novo, old } = payload
  if (eventType === 'INSERT' || eventType === 'UPDATE') {
    if (!novo || novo[chave] == null) return null
    let achou = false
    // junta com a linha antiga: colunas grandes que não mudaram podem não vir no aviso
    const l = lista.map((r) => (r[chave] === novo[chave] ? ((achou = true), { ...r, ...novo }) : r))
    if (achou) return l
    return novasNoFim ? [...l, novo] : [novo, ...l]
  }
  if (eventType === 'DELETE') {
    const id = old?.[chave]
    if (id == null) return null
    return lista.filter((r) => r[chave] !== id)
  }
  return null
}

export const abaVisivel = () => typeof document === 'undefined' || document.visibilityState === 'visible'

/** Chama fn a cada ms, mas só com a aba na frente (aba escondida não gasta nada). */
export function aCadaComAbaVisivel(fn, ms) {
  const t = setInterval(() => { if (abaVisivel()) fn() }, ms)
  return () => clearInterval(t)
}
