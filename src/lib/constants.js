// As 3 abas do app
export const STATUSES = [
  { key: 'ativo',        label: 'Leona',         short: 'Leona',        dot: 'bg-purple-500',  border: 'border-l-purple-500',  text: 'text-purple-300',  ring: 'ring-purple-500/40',  soft: 'bg-purple-500/15',  icon: '●' },
  // Restrição: foi desconectado mas não caiu — fica um tempo sem poder conectar e volta sozinho
  { key: 'restricao',    label: 'Restrição',     short: 'Restrição',    dot: 'bg-yellow-400', border: 'border-l-yellow-400', text: 'text-yellow-300', ring: 'ring-yellow-400/40', soft: 'bg-yellow-400/10', icon: '◐' },
  { key: 'em_analise',   label: 'Em Análise',    short: 'Em Análise',   dot: 'bg-orange-500',   border: 'border-l-orange-500',   text: 'text-orange-300',   ring: 'ring-orange-500/40',   soft: 'bg-orange-500/10',   icon: '⏳' },
  { key: 'desconectado', label: 'Desconectados', short: 'Desconectado', dot: 'bg-red-500',     border: 'border-l-red-500',     text: 'text-red-400',     ring: 'ring-red-500/40',     soft: 'bg-red-500/10',     icon: '⚡' },
]
// Chip banido (análise negada): vai para a aba Reposição (grupo próprio, bolinha vermelha); continua no histórico e nas métricas
// Reposição: bolinha branca (selo preto com bordinha branca fina)
export const DISCARDED = { key: 'perdido', label: 'Reposição', short: 'Reposição', dot: 'bg-white', border: 'border-l-white/60', text: 'text-slate-200', ring: 'ring-white/50', soft: 'bg-black', icon: '⛔' }
// Chips que ainda não estão em uso (novo, aquecendo, pronto). Aparecem só em "Todos os números".
export const STOCK = { key: 'estoque', label: 'Estoque', short: 'Estoque', dot: 'bg-slate-400', border: 'border-l-slate-400', text: 'text-slate-300', ring: 'ring-slate-400/40', soft: 'bg-slate-400/10', icon: '♨' }
// Chips que estão no Chip Flow = Aquecimento (aba própria). No banco: status 'estoque' + platform 'Chip Flow'.
export const WARMING = { key: 'aquecimento', label: 'ChipFlow', short: 'ChipFlow', dot: 'bg-green-500', border: 'border-l-green-500', text: 'text-green-300', ring: 'ring-green-500/40', soft: 'bg-green-500/15', icon: '♨' }
export const isWarming = (c) => c.status === 'estoque' && c.platform === 'Chip Flow'

// Chips Fortes (aba própria): 15+ dias seguidos conectados na Leona, ou prontos no Chip Flow (a sincronização grava a etapa 'pronto')
export const STRONG_DAYS = 15
export const STRONG = { key: 'fortes', label: 'Chips Fortes', short: 'Forte', dot: 'bg-blue-500', border: 'border-l-blue-500', text: 'text-blue-300', ring: 'ring-blue-500/40', soft: 'bg-blue-500/10', icon: '💪' }
/** Desde quando o chip está seguido na Leona: última mudança de situação; se nunca mudou desde o cadastro, a data de ativação */
export function leonaSince(c) {
  const moved = c.status_changed_at && c.created_at && new Date(c.status_changed_at) - new Date(c.created_at) > 60_000
  return moved ? c.status_changed_at : (c.activated_at || c.created_at || c.status_changed_at)
}
export const daysInLeona = (c) => { const s = leonaSince(c); return s ? Math.floor((Date.now() - new Date(s).getTime()) / 86_400_000) : 0 }
// Chip Forte: 15+ dias no Leona, pronto no ChipFlow, ou veio pronto (forte) do ChipFlow para o Leona (stage continua 'pronto')
export const isStrong = (c) =>
  (c.status === 'ativo' && c.platform !== 'Chip Flow' && (daysInLeona(c) >= STRONG_DAYS || c.stage === 'pronto')) || (isWarming(c) && c.stage === 'pronto')

/** espelho do trigger chips_nome_final: no Leona, "TIM 148" vira "TIM 148 - 8744" (4 últimos do telefone) */
export function nomeComFinal(c) {
  const fim = String(c.number ?? '').replace(/\D/g, '').slice(-4)
  const nick = c.nickname ?? ''
  const m = nick.match(/^\s*([A-Za-zÀ-ú]+\s*\d+)(.*)$/)
  if (c.status !== 'ativo' || fim.length !== 4 || nick.includes(fim) || !m) return nick
  const resto = m[2].replace(/^\s*-\s*/, '').trim()
  return `${m[1]} - ${fim}${resto ? ' - ' + resto : ''}`
}

/** Dias aquecendo no Chip Flow: do início do aquecimento até hoje (ou até cair, se saiu do Aquecimento) */
export function warmDays(c) {
  if (!c.warmup_started_at) return null
  const end = isWarming(c) ? Date.now() : new Date(c.status_changed_at || Date.now()).getTime()
  return Math.max(0, Math.floor((end - new Date(c.warmup_started_at).getTime()) / 86_400_000))
}

/** Etiqueta "Chip Forte💪": é forte agora, ou veio de Chips Fortes (caiu / restrição / análise) */
export const showsStrong = (c) => isStrong(c) || !!c.was_strong

// Quebra Galho (aba própria): chips aquecendo no Chip Flow entre 5 e 7 dias — dá para usar numa emergência.
// Passou de 7 dias: sai do Quebra Galho, fica só em Aquecimento e espera virar Chip Forte.
export const QUEBRA_MIN = 5
export const QUEBRA_MAX = 7
export const QUEBRA = { key: 'quebra_galho', label: 'Quebra Galho', short: 'Quebra Galho', dot: 'bg-teal-400', border: 'border-l-teal-400', text: 'text-teal-300', ring: 'ring-teal-400/40', soft: 'bg-teal-400/10', icon: '🔧' }
export const isQuebraGalho = (c) => { const d = warmDays(c); return isWarming(c) && !isStrong(c) && d != null && d >= QUEBRA_MIN && d <= QUEBRA_MAX }

/** Situação para exibir: Chips Fortes / Quebra Galho / Aquecimento, senão o status gravado */
export const viewStatus = (c) => (isStrong(c) ? 'fortes' : isQuebraGalho(c) ? 'quebra_galho' : isWarming(c) ? 'aquecimento' : c.status)
/** Situação principal (sem as etiquetas): ChipFlow vale também para os chips de Quebra Galho / Chips Fortes do Chip Flow */
export const baseStatus = (c) => (isWarming(c) ? 'aquecimento' : c.status)
/** O chip entra nesse filtro? ChipFlow não exclui Quebra Galho nem Chips Fortes; Quebra Galho e Chips Fortes se excluem.
 *  Leona vale para todos os chips conectados na Leona, inclusive os Chips Fortes (é o mesmo número do menu). */
export function inStatus(c, key) {
  // Chips Fortes: todos, em qualquer situação (Leona, ChipFlow e os que caíram sendo fortes)
  if (key === 'fortes') return showsStrong(c)
  if (key === 'quebra_galho') return isQuebraGalho(c)
  if (key === 'aquecimento') return isWarming(c)
  return c.status === key && !isWarming(c)
}
// Ordem usada nos filtros da tabela geral
export const ALL_STATUSES = [...STATUSES, STRONG, QUEBRA, WARMING, STOCK, DISCARDED]
export const STATUS = Object.fromEntries(ALL_STATUSES.map((s) => [s.key, s]))

// Etapa de um chip em estoque
export const STAGES = [
  { key: 'novo', label: 'Novo' },
  { key: 'cadastrado', label: 'Cadastrado' },
  { key: 'aquecendo', label: 'Aquecendo' },
  { key: 'pronto', label: 'Pronto' },
]
export const STAGE = Object.fromEntries(STAGES.map((s) => [s.key, s.label]))

export const PLATFORMS = ['Leona', 'Chip Flow']

// Contas da Leona = operações. O app lê as conexões de cada uma (token no Supabase → Secrets).
export const OPERATIONS = [
  { key: 'vinicius', label: 'Operação Vinícius', secret: 'LEONA_TOKEN_VINICIUS', match: /VIN/i },
  { key: 'ugw',      label: 'Operação UGW',      secret: 'LEONA_TOKEN_UGW',      match: /UGW/i },
]
// Outros lugares onde o chip roda (coluna "onde roda" da planilha), fora da Leona e do Chip Flow
export const OTHER_SOURCES = [
  { label: 'API Oficial', match: /\bAPI\b|\bBM\b/i },
  { label: 'Robô Afiliado', match: /ROB[OÔ]/i },
]
export const NO_SOURCE = 'Sem operação'
// Duas contas do Chip Flow (chips compartilhados, sem operação). A sincronização grava em chips.chipflow_account.
export const CHIPFLOW_ACCOUNTS = ['Vinícius', 'UGW']
export const chipflowLabel = (account) => (account ? 'Chip Flow ' + account : 'Chip Flow')
// Filtro "operação": as duas contas da Leona + as duas do Chip Flow + outros
export const SOURCES = [...OPERATIONS.map((o) => o.label), ...CHIPFLOW_ACCOUNTS.map(chipflowLabel), 'Chip Flow', ...OTHER_SOURCES.map((o) => o.label), NO_SOURCE]

/** Operação de um chip, só para exibir (não altera o dado salvo).
 *  Usa o campo gravado pela sincronização; sem ele, deduz de "onde roda" da planilha (Leona Vini / Leona UGW / API / Robô). */
export function sourceOf(chip) {
  if (chip.platform === 'Chip Flow') return chipflowLabel(chip.chipflow_account)
  if (chip.operation) return chip.operation
  const ro = chip.running_on || ''
  return (OPERATIONS.find((o) => o.match.test(ro)) ?? OTHER_SOURCES.find((o) => o.match.test(ro)))?.label ?? NO_SOURCE
}

/** Ativo que a planilha diz ser da Leona, mas que a sincronização não achou em nenhuma conexão da Leona */
export const missingInLeona = (chip) =>
  chip.status === 'ativo' && chip.platform !== 'Chip Flow' && !chip.operation && !chip.connection_ref &&
  OPERATIONS.some((o) => o.label === sourceOf(chip))
// Celular físico onde o chip está (preenchido à mão)
// Aparelhos com vários WhatsApps (perfis, perfil de trabalho, Dual Messenger…) — tracking-aparelhos de 09/12/2026
// whats = quantos WhatsApps o aparelho comporta hoje (já configurado)
export const APARELHOS = [
  { value: 'G30A', label: 'Moto G30 nº1', whats: 20, info: 'root · perfis WB01–WB20' },
  { value: 'G30B', label: 'Moto G30 nº2', whats: 1, info: 'sem root · porta USB com defeito (ADB por Wi-Fi)' },
  { value: 'ONE', label: 'Motorola One Action', whats: 1, info: '1 perfil de WhatsApp (root impossível)' },
  { value: 'G5s', label: 'Moto G5s', whats: 5, info: 'root · perfis WB1–WB5 (limite 20, fluido ~10)' },
  { value: 'e13', label: 'Moto e13', whats: 4, info: 'sem root · 4 perfis' },
  { value: 'e20', label: 'Moto e20', whats: 1, info: 'Android Go · 1 (ou 2 com WhatsApp comum + Business)' },
  { value: 'G7P', label: 'Moto G7 Play', whats: 4, info: '4 perfis WB1–WB4 configurados' },
  { value: 'A05s', label: 'Galaxy A05s', whats: 3, info: 'app + Dual Messenger + Espaço Privado' },
  { value: 'A02', label: 'Galaxy A02', whats: 2, info: 'Business + perfil de trabalho (Business)' },
  { value: 'A10', label: 'Galaxy A10', whats: 2, info: 'Business + perfil de trabalho (Business) · RAM apertada' },
  { value: 'A30', label: 'Galaxy A30', whats: 2, info: 'principal + perfil de trabalho' },
  { value: 'A32', label: 'Galaxy A32', whats: 2, info: 'principal + perfil de trabalho' },
  { value: 'RN8', label: 'Redmi Note 8', whats: 1, info: '1 conta de WhatsApp Business' },
  { value: 'J2C', label: 'Galaxy J2 Core', whats: 1, info: 'Android Go · 1 WhatsApp' },
]
export const CELULARES = ['A', 'B', 'C', 'D', 'E', 'F', ...APARELHOS.map((a) => a.value)]
// Aparelhos cadastrados na Frota (tabela public.aparelhos). A Frota é quem manda: o campo Celular aceita
// qualquer código cadastrado lá. Preenchido por useCelulares() (lib/frota.js) ao abrir a Central.
const FROTA = new Map()
export function registrarFrota(lista) {
  FROTA.clear()
  for (const a of lista ?? []) FROTA.set(a.codigo, a)
}
const capDe = (v) => {
  const f = FROTA.get(v)
  if (f) return { value: v, label: f.modelo, whats: f.limite_perfis ?? null, info: f.observacoes ?? '' }
  return APARELHOS.find((a) => a.value === v) ?? null
}
/** aparelho do código (da Frota, ou da lista fixa antiga): { value, label, whats, info } */
export const aparelhoDe = capDe
/** todos os códigos: letras A–F, aparelhos da lista fixa e os cadastrados na Frota (na ordem da Frota) */
export function celularLista() {
  const out = ['A', 'B', 'C', 'D', 'E', 'F']
  for (const v of [...FROTA.keys(), ...APARELHOS.map((a) => a.value)]) if (!out.includes(v)) out.push(v)
  // ordem crescente pelo nome que aparece na tela, com números comparados como número (CEL 8 < CEL 10 < CEL 101)
  return out.sort((x, y) => celularLabel(x).localeCompare(celularLabel(y), 'pt-BR', { numeric: true, sensitivity: 'base' }))
}
/** "Celular A" para as letras; nome do aparelho para os novos (ex.: "Moto G5s") */
export function celularLabel(v) {
  if (!v) return ''
  return capDe(v)?.label ?? 'Celular ' + v
}
/** opções do seletor de Celular: "—", letras e aparelhos (Frota + lista fixa) com a capacidade */
export function celularOptions() {
  return [
    { value: '', label: '—' },
    ...celularLista().map((v) => {
      const a = capDe(v)
      if (!a) return { value: v, label: 'Celular ' + v }
      const w = a.whats ? ` — ${a.whats} WhatsApp${a.whats > 1 ? 's' : ''}` : ''
      return { value: v, label: `${a.label}${w}${a.info ? ` (${a.info})` : ''}` }
    }),
  ]
}
export const CELULAR_OPTIONS = celularOptions()
// faixa padrão pelo número do chip: 1–35 F · 36–74 A · 75–115 B · 116–165 C · 166–205 D · 206–246 E
export const CELULAR_RANGES = [[1, 35, 'F'], [36, 74, 'A'], [75, 115, 'B'], [116, 165, 'C'], [166, 205, 'D'], [206, 246, 'E']]
export function celularFor(nickname) {
  const n = Number(nickname?.match(/\d+/)?.[0])
  return CELULAR_RANGES.find(([a, b]) => n >= a && n <= b)?.[2] ?? null
}
export const CARRIERS = ['Vivo', 'Claro', 'TIM', 'Oi', 'Outra']

export const BAN_REASONS = [
  { key: 'volume',       label: 'Volume de Disparos' },
  { key: 'denuncias',    label: 'Denúncias' },
  { key: 'chip_novo',    label: 'Chip Novo' },
  { key: 'conteudo',     label: 'Conteúdo' },
  { key: 'desconhecido', label: 'Desconhecido' },
]
export const REASON = Object.fromEntries(BAN_REASONS.map((r) => [r.key, r.label]))

export const EVENT_TYPES = {
  created:            { label: 'Cadastro',             color: 'text-slate-300',   icon: '＋' },
  disconnected:       { label: 'Desconexão',           color: 'text-red-400',     icon: '⚡' },
  reconnected:        { label: 'Reconexão',            color: 'text-emerald-400', icon: '⟲' },
  activated:          { label: 'Colocado em Uso',      color: 'text-emerald-400', icon: '▶' },
  banned:             { label: 'Banimento',            color: 'text-red-400',     icon: '⛔' },
  analysis_submitted: { label: 'Enviado p/ Análise',   color: 'text-orange-300',    icon: '⏫' },
  analysis_resent:    { label: 'Análise Reenviada',    color: 'text-orange-200',    icon: '↻' },
  approved:           { label: 'Análise Aprovada', color: 'text-emerald-400', icon: '✓' },
  denied:             { label: 'Banido → Reposição',   color: 'text-red-400',     icon: '⛔' },
  lost:               { label: 'Foi para Reposição',   color: 'text-red-400',     icon: '⛔' },
  to_reserve:         { label: 'Movido p/ Reserva',    color: 'text-violet-300',  icon: '♨' },
  restricted:         { label: 'Tomou Restrição',      color: 'text-yellow-300', icon: '◐' },
  to_stock:           { label: 'Voltou p/ Estoque',    color: 'text-violet-300',  icon: '📦' },
  status_change:      { label: 'Mudou de Situação',    color: 'text-slate-300',   icon: '↔' },
  offer_change:       { label: 'Troca de Oferta',      color: 'text-fuchsia-300', icon: '⇄' },
  recharge:           { label: 'Recarga',              color: 'text-lime-300',    icon: '💳' },
  assignee_change:    { label: 'Novo Responsável',     color: 'text-slate-300',   icon: '👤' },
  swap:               { label: 'Substituição',         color: 'text-cyan-300',    icon: '⇆' },
  troca_instancia:    { label: 'Troca de instância (voltou em menos de 3 min, não conta como queda)', color: 'text-slate-400', icon: '⇄' },
  liberado_uso:       { label: 'Liberado para uso (saiu do descanso da Leona)', color: 'text-indigo-300', icon: '▶' },
}

export const SWAP_CHECKLIST = [
  'Conectar o chip reserva na plataforma (ler QR)',
  'Atualizar fluxos padrão da conexão',
  'Atualizar anúncios / links (wa.me, bio, landing)',
  'Avisar a equipe',
]

// Descanso: chip que voltou para a Leona (caiu e reconectou, saiu do ChipFlow, ou foi conectado direto)
// fica um tempo sem disparar. chips.descanso_ate = quando pode usar; o banco preenche sozinho quando o chip vira Leona.
export const DESCANSO = { key: 'descanso', label: 'Descanso', short: 'Descanso', dot: 'bg-indigo-400', border: 'border-l-indigo-400', text: 'text-indigo-300', ring: 'ring-indigo-400/40', soft: 'bg-indigo-400/10', icon: '😴' }
export const DESCANSO_ORIGENS = {
  caiu:     { label: 'Caiu e Voltou',     icon: '⚡', hint: 'Estava em Desconectados, Restrição ou Em Análise e reconectou na Leona', setting: 'descanso_horas_caiu' },
  chipflow: { label: 'Veio do ChipFlow',  icon: '♨', hint: 'Saiu do aquecimento no ChipFlow e foi conectado na Leona', setting: 'descanso_horas_chipflow' },
  direto:   { label: 'Conectado Direto',  icon: '⇢', hint: 'Foi conectado direto na Leona, sem passar pelo ChipFlow', setting: 'descanso_horas_direto' },
}
/** de onde o chip veio quando entrou na Leona (null = não entra em descanso) */
export function origemDescanso(old) {
  if (['desconectado', 'restricao', 'em_analise', 'perdido'].includes(old.status)) return 'caiu'
  if (old.status === 'estoque' && old.platform === 'Chip Flow') return 'chipflow'
  if (['estoque', 'reserva'].includes(old.status)) return 'direto'
  return null
}
export const inDescanso = (c) => c.status === 'ativo' && !!c.descanso_ate
export const descansoAcabou = (c, now = Date.now()) => inDescanso(c) && new Date(c.descanso_ate).getTime() <= now

export const DEFAULT_SETTINGS = {
  descanso_horas_caiu: 120, // 5 dias
  email_limpeza_auto: true, // apaga sozinho mensagens de e-mail com mais de 30 dias (supabase/sql/25_email_limpeza.sql)
  descanso_horas_chipflow: 120,
  descanso_horas_direto: 120,
  analysis_alert_days: 3,
  analysis_alert_hours: 30, // em análise há mais que isso sem reconectar → destaque no app + aviso no Telegram
  warmup_ready_days: 14,
  min_reserve: 3,
  recharge_warn_days: 5,
  recharge_cycle_days: 30,
  check_interval_min: 3,
  daily_summary_hour: 7,
  alert_email: false, alert_email_to: '',
  alert_telegram: false, telegram_chat_id: '',
  alert_whatsapp: false, whatsapp_group_id: '',
  leona_monitor: true, chipflow_monitor: false,
  invite_code: '',
}

// "Vistos hoje": chip marcado como visto no dia de hoje (ninguém mais mexe nele hoje)
const dayOf = (v) => new Date(v).toLocaleDateString('en-CA')
export const seenToday = (c) => !!c.visto_em && dayOf(c.visto_em) === dayOf(Date.now())
