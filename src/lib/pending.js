// "Pendentes": números cujas observações pedem alguma ação ou estão vagas.
// A observação é dividida nos trechos separados por " · " (formato da importação da planilha).
// Cada trecho vira um motivo; trecho que só informa (ex.: "Chip em celular físico") não gera pendência.

const strip = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()

// trechos que não geram pendência: informação (celular físico) e status em branco na planilha
const INFO = [/CHIP EM CELULAR FISICO/, /SEM STATUS/]

// Número que entrou sozinho (Leona / Chip Flow): campos que a plataforma não informa ficam em branco para preencher
export const FICHA_FIELDS = [['celular', 'Celular']]
export const missingFicha = (c) => (c?.needs_info ? FICHA_FIELDS.filter(([k]) => !String(c[k] ?? '').trim()).map(([, l]) => l) : [])

export const PENDING_REASONS = [
  { key: 'ficha', label: 'Completar Ficha', action: 'Preencher os campos em branco (Editar ficha)', tone: 'sky', test: null },
  { key: 'recarga', label: 'Precisa de Recarga', action: 'Recarregar o chip', tone: 'amber', test: /RECARG|RECARR/ },
  { key: 'duplicado', label: 'Possível Duplicado', action: 'Conferir na planilha qual é o certo', tone: 'sky', test: /REPETIDO|TAMBEM APARECE|OUTRO NUMERO/ },
  { key: 'cadastro', label: 'Cadastro / Conexão Pendente', action: 'Terminar o cadastro ou conectar o WhatsApp', tone: 'sky', test: /AGUARDANDO CODIGO|SEM WHATS|TERMINAR CADASTRO|NAO DEU PRA CONECTAR|INDISPONIVEL/ },
  { key: 'faltando', label: 'Chip ou Aparelho Faltando', action: 'Localizar o chip / aparelho', tone: 'red', test: /FALTA|SEM CELULAR|SUMIU/ },
  { key: 'caiu', label: 'Caiu em Outra Conexão', action: 'Ver se dá para reconectar ou descartar', tone: 'red', test: /CAIU/ },
  { key: 'vaga', label: 'Observação Vaga', action: 'Escrever o que precisa ser feito', tone: 'slate', test: null },
]
export const PENDING_REASON = Object.fromEntries(PENDING_REASONS.map((r) => [r.key, r]))

export const splitNotes = (notes) => String(notes ?? '').split(/\s+·\s+/).map((x) => x.trim()).filter(Boolean)
const isInfo = (frag) => INFO.some((re) => re.test(strip(frag)))

/** null = sem pendência; senão { reasons: [keys], fragments: [trechos que geraram pendência] } */
export function pendingOf(chip) {
  if (!chip || chip.status === 'perdido') return null // descartado não precisa de ação
  const frags = splitNotes(chip.notes).filter((f) => !isInfo(f))
  const missing = missingFicha(chip)
  if (!frags.length && !missing.length) return null
  const reasons = new Set(missing.length ? ['ficha'] : [])
  for (const f of frags) {
    const s = strip(f)
    const r = PENDING_REASONS.find((x) => x.test && x.test.test(s))
    reasons.add(r ? r.key : 'vaga')
  }
  const fragments = [...(missing.length ? ['Falta preencher: ' + missing.join(', ')] : []), ...new Set(frags)]
  return { reasons: PENDING_REASONS.filter((r) => reasons.has(r.key)).map((r) => r.key), fragments, missing }
}

/** Observação que fica depois de resolver: mantém só os trechos informativos */
export function notesAfterResolve(notes) {
  return [...new Set(splitNotes(notes).filter(isInfo))].join(' · ')
}
