// Painel "E-mails": Gmails da empresa (encaminham para o domínio de entrada) e endereços no domínio próprio,
// tudo numa caixa de entrada só,
// com o código do Meta / WhatsApp destacado para copiar.
import { useEffect, useMemo, useState } from 'react'
import { useNow } from '../components/ChipTimer'
import { Badge, Button, Card, Empty, Input, Modal } from '../components/ui'
import { faixasDe, limparLocal, naFaixa, nomeAleatorio, numeroDoChip, PLATAFORMAS, useEmails } from '../lib/emails'
import { useStore } from '../lib/store'
import { byChipNumber, cx, digits, fmtAgo, fmtDateTime, fmtPhone } from '../lib/utils'

const TODAS = '__todas', SOLTOS = '__soltos'
// e-mail de confirmação de encaminhamento do Gmail: não traz código, só um link

function useCopiar() {
  const { toast } = useStore()
  return async (txt, msg = 'Copiado') => {
    try { await navigator.clipboard.writeText(txt) } catch {
      const t = document.createElement('textarea'); t.value = txt; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove()
    }
    toast(msg + ' ✓')
  }
}

export default function EmailsView() {
  const { em, act, local, allowed } = useEmails()
  const { data, actions } = useStore()
  const limpeza = data.settings?.email_limpeza_auto !== false
  const now = useNow(30_000)
  const copiar = useCopiar()
  const [sel, setSel] = useState(TODAS)
  const [q, setQ] = useState('')
  const [plat, setPlat] = useState('')
  const [soNaoLidas, setSoNaoLidas] = useState(false)
  const [gerar, setGerar] = useState(false)
  const [dominios, setDominios] = useState(false)
  const [aberta, setAberta] = useState(null)
  const [ordem, setOrdem] = useState('recentes') // 'recentes' | 'chip'

  const chipDe = useMemo(() => Object.fromEntries(data.chips.map((c) => [c.id, c])), [data.chips])

  if (!allowed) return <Empty>Você não tem acesso aos e-mails. Peça ao dono para liberar em Ajustes.</Empty>
  if (!em) return <Empty>Carregando…</Empty>

  const caixas = em.caixas.filter((c) => !c.arquivado)
  const enderecosGerados = new Set(em.caixas.map((c) => c.endereco))
  const soltos = em.mensagens.filter((m) => !enderecosGerados.has(m.para))
  const naoLidas = (lista) => lista.filter((m) => !m.lido).length
  const caixaSel = em.caixas.find((c) => c.id === sel)

  const lq = q.trim().toLowerCase()
  const caixasFiltradas = caixas
    .filter((c) => !lq || c.endereco.includes(lq) || (c.obs ?? '').toLowerCase().includes(lq) || (faixaTxt(c) ?? '').toLowerCase().includes(lq) || (chipDe[c.chip_id]?.nickname ?? '').toLowerCase().includes(lq))
    .sort((a, b) => {
      const ultima = (c) => em.porEndereco[c.endereco]?.[0]?.recebido_em ?? c.created_at
      if (fixa(a) !== fixa(b)) return fixa(b) - fixa(a)
      if (ordem === 'chip') return ordemChip(a, chipDe) - ordemChip(b, chipDe) || ultima(b).localeCompare(ultima(a))
      return ultima(b).localeCompare(ultima(a))
    })
  const caixaDoEndereco = Object.fromEntries(em.caixas.map((c) => [c.endereco, c]))
  const chipDoEndereco = (end) => chipDe[caixaDoEndereco[end]?.chip_id]

  let msgs = sel === TODAS ? em.mensagens : sel === SOLTOS ? soltos : (em.porEndereco[caixaSel?.endereco] ?? [])
  if (plat) msgs = msgs.filter((m) => (m.plataforma || 'outro') === plat)
  if (soNaoLidas) msgs = msgs.filter((m) => !m.lido)
  if (lq && sel === TODAS) msgs = msgs.filter((m) => m.para.includes(lq) || (m.assunto ?? '').toLowerCase().includes(lq) || (m.de_nome ?? '').toLowerCase().includes(lq) || (m.codigo ?? '').includes(lq) || (chipDoEndereco(m.para)?.nickname ?? '').toLowerCase().includes(lq))
  if (ordem === 'chip') msgs = [...msgs].sort((a, b) => numChip(chipDoEndereco(a.para)) - numChip(chipDoEndereco(b.para)) || b.recebido_em.localeCompare(a.recebido_em))

  const umaHora = em.mensagens.filter((m) => m.codigo && now - new Date(m.recebido_em).getTime() < 3_600_000).length
  const dominiosAtivos = em.dominios.filter((d) => d.ativo)

  return (
    <div className="space-y-4">
      {local && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-amber-200">
          <span className="rounded-md bg-amber-400/10 ring-1 ring-amber-400/30 px-2 py-1">Prévia com exemplos: o domínio ainda não está ligado.</span>
          <button className="text-slate-400 hover:text-white disabled:opacity-50" onClick={() => act.simular(caixaSel ?? caixas[0])} disabled={!caixas.length}>✉ Simular e-mail</button>
          <button className="text-slate-400 hover:text-white" onClick={act.resetPrevia}>↺ Zerar prévia</button>
        </div>
      )}

      <div className="grid gap-2 grid-cols-2 sm:max-w-md">
        <Stat label="Não Lidas" value={naoLidas(em.mensagens)} sub={`${caixas.length} e-mails`} />
        <Stat label="Códigos na Última Hora" value={umaHora} cls={umaHora ? 'text-green-300' : ''} sub={dominiosAtivos.map((d) => d.dominio).join(' · ') || 'nenhum domínio ligado'} />
      </div>

      <div className="flex flex-wrap gap-2 items-center">
        <Input placeholder="🔎 Buscar e-mail, código ou assunto…" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-sm flex-1 min-w-[200px]" />
        <div className="flex flex-wrap gap-1.5">
          {[['', 'Todas'], ...Object.entries(PLATAFORMAS).map(([k, v]) => [k, `${v.icon} ${v.label}`])].map(([k, l]) => (
            <button key={k} onClick={() => setPlat(k)} className={cx('rounded-lg px-2.5 py-1.5 text-xs ring-1', plat === k ? 'bg-white text-black ring-white' : 'ring-white/10 text-slate-400 hover:bg-white/5')}>{l}</button>
          ))}
          <div className="flex rounded-lg ring-1 ring-white/10 p-0.5 text-xs">
            {[['recentes', '🕒 Mais recentes'], ['chip', '📱 Nº do chip']].map(([k, l]) => (
              <button key={k} onClick={() => setOrdem(k)} className={cx('rounded-md px-2 py-1', ordem === k ? 'bg-white text-black font-semibold' : 'text-slate-400 hover:text-white')}>{l}</button>
            ))}
          </div>
          <button onClick={() => setSoNaoLidas((v) => !v)} className={cx('rounded-lg px-2.5 py-1.5 text-xs ring-1', soNaoLidas ? 'bg-sky-500 text-black ring-sky-500' : 'ring-white/10 text-slate-400 hover:bg-white/5')}>● Só não lidas</button>
        </div>
        <div className="flex gap-2 ml-auto">
          <button onClick={() => actions.updateSettings({ email_limpeza_auto: !limpeza })}
            title={limpeza ? 'Mensagens com mais de 30 dias são apagadas sozinhas. Clique para desligar.' : 'Desligado: as mensagens ficam guardadas para sempre. Clique para ligar.'}
            className={cx('rounded-lg px-2.5 py-1.5 text-xs ring-1', limpeza ? 'ring-green-500/40 text-green-300 bg-green-500/10' : 'ring-white/10 text-slate-500')}>
            🧹 Limpeza 30 dias: {limpeza ? 'ligada' : 'desligada'}
          </button>
          <Button variant="ghost" onClick={() => setDominios(true)}>⚙ Domínios</Button>
          <Button variant="primary" onClick={() => setGerar(true)}>+ Cadastrar E-mail</Button>
        </div>
      </div>

      {/* celular: escolhe a caixa numa lista */}
      <select value={sel} onChange={(e) => setSel(e.target.value)} className="lg:hidden w-full rounded-xl bg-[#1a1a1a] ring-1 ring-white/10 px-3 py-2 text-sm">
        <option value={TODAS}>📥 Todas as caixas ({naoLidas(em.mensagens)} não lidas)</option>
        {caixasFiltradas.map((c) => <option key={c.id} value={c.id}>{c.endereco}{naoLidas(em.porEndereco[c.endereco] ?? []) ? ` (${naoLidas(em.porEndereco[c.endereco])})` : ''}</option>)}
        {soltos.length > 0 && <option value={SOLTOS}>Outros endereços ({soltos.length})</option>}
      </select>

      <div className="grid gap-4 lg:grid-cols-[340px_1fr] items-start">
        {/* ---------- caixas */}
        <Card className="hidden lg:block p-1.5 max-h-[calc(100dvh-260px)] overflow-y-auto sticky top-20">
          <CaixaItem ativo={sel === TODAS} onClick={() => setSel(TODAS)} titulo="📥 Todas as caixas" sub={`${em.mensagens.length} mensagens`} nl={naoLidas(em.mensagens)} />
          <div className="h-px bg-white/10 my-1.5" />
          {!caixasFiltradas.length && <div className="p-3 text-xs text-slate-500">{caixas.length ? 'Nenhum e-mail com essa busca.' : 'Nenhum e-mail cadastrado ainda.'}</div>}
          {caixasFiltradas.map((c) => {
            const lista = em.porEndereco[c.endereco] ?? []
            const chip = chipDe[c.chip_id]
            return (
              <CaixaItem key={c.id} ativo={sel === c.id} onClick={() => setSel(c.id)} titulo={c.endereco} mono nl={naoLidas(lista)} leona={noLeona(chip)}
                sub={[chip && `📱 ${chip.nickname || fmtPhone(chip.number)}`, faixaTxt(c) && `📱 ${faixaTxt(c)}`, cadastradosTxt(c, data.chips), c.obs, lista[0] ? `última ${fmtAgo(lista[0].recebido_em)}` : 'nada recebido'].filter(Boolean).join(' · ')}
                onCopy={() => copiar(c.endereco, 'E-mail copiado')} />
            )
          })}
          {soltos.length > 0 && <>
            <div className="h-px bg-white/10 my-1.5" />
            <CaixaItem ativo={sel === SOLTOS} onClick={() => setSel(SOLTOS)} titulo="Outros endereços" sub="chegou em endereço que não está cadastrado aqui" nl={naoLidas(soltos)} />
          </>}
        </Card>

        {/* ---------- mensagens */}
        <div className="space-y-2 min-w-0">
          {caixaSel && <CaixaHeader c={caixaSel} chip={chipDe[caixaSel.chip_id]} copiar={copiar} onApagou={() => setSel(TODAS)} />}
          <div className="flex items-center gap-1.5 px-1 text-[11px] text-slate-500"><span className="h-2.5 w-2.5 rounded-full bg-purple-500" /> Roxo: e-mail de um chip que está no Leona</div>
          <div className="flex items-center justify-between text-xs text-slate-500 px-1">
            <span>{msgs.length} mensage{msgs.length === 1 ? 'm' : 'ns'}{sel === TODAS ? ' em todas as caixas' : ''}</span>
            {naoLidas(msgs) > 0 && <button className="underline hover:text-slate-300" onClick={() => act.marcarLido(msgs.filter((m) => !m.lido).map((m) => m.id))}>Marcar todas como lidas</button>}
          </div>
          {!msgs.length && <Card><Empty>{caixaSel ? <>Nada chegou em <b className="font-mono">{caixaSel.endereco}</b> ainda.</> : 'Nenhuma mensagem.'}</Empty></Card>}
          {msgs.slice(0, 300).map((m) => (
            <Mensagem key={m.id} m={m} chip={chipDoEndereco(m.para)} mostrarPara={sel === TODAS || sel === SOLTOS} aberta={aberta === m.id} copiar={copiar}
              onToggle={() => { setAberta(aberta === m.id ? null : m.id); if (!m.lido) act.marcarLido([m.id]) }}
              onIrCaixa={() => { const c = em.caixas.find((x) => x.endereco === m.para); if (c) setSel(c.id) }} />
          ))}
        </div>
      </div>

      {gerar && <GerarModal onClose={() => setGerar(false)} onAbrir={(id) => setSel(id)} />}
      {dominios && <DominiosModal onClose={() => setDominios(false)} />}
    </div>
  )
}

/** chip ligado ao e-mail está no Leona */
/** caixa do Gmail da UGW (ugwmkt@gmail.com encaminha para ugwmkt@domínio): sempre no topo */
const fixa = (c) => Number(/^ugwmkt@/.test(c.endereco))
const noLeona = (chip) => chip?.status === 'ativo'
/** domínio que só recebe o que os Gmails encaminham (Cloudflare → Central) */
export const ENTRADA = 'mailugw.online'
const GMAIL = /^(gmail|googlemail)\.com$/
/** para onde o Gmail encaminha: mesmo nome antes do @, no domínio de entrada */
export const encaminharPara = (c) => (c.dominio === ENTRADA ? null : c.endereco.split('@')[0] + '@' + ENTRADA)
/** "✅ 3/10 no WhatsApp": quantos chips da faixa já têm o e-mail cadastrado no WhatsApp */
function cadastradosTxt(c, chips) {
  if (c.faixa_de == null && c.faixa2_de == null) return null
  const daFaixa = chips.filter((x) => x.status !== 'perdido' && naFaixa(c, numeroDoChip(x)))
  if (!daFaixa.length) return null
  return `✅ ${daFaixa.filter((x) => x.email_cadastrado_em).length}/${daFaixa.length} no WhatsApp`
}
/** "Chips 1–10" (faixa de chips que usam o e-mail) */
export const faixaTxt = (c) => { const f = faixasDe(c); return f.length ? 'Chips ' + f.map(([de, ate]) => de + (ate !== de ? '–' + ate : '')).join(' e ') : null }
const ordemChip = (c, chipDe) => { const n = numChip(chipDe[c.chip_id]); return n !== Infinity ? n : faixasDe(c)[0]?.[0] ?? Infinity }
/** número do chip pelo nome ("TIM 12 - 0509" → 12); sem chip vai para o fim */
const numChip = (chip) => { const m = (chip?.nickname ?? '').match(/\d+/); return m ? Number(m[0]) : Infinity }

function Stat({ label, value, sub, cls }) {
  return (
    <Card className="p-3 min-w-0">
      <div className="text-xs text-slate-400">{label}</div>
      <div className={cx('text-xl font-bold tabular-nums', cls || 'text-slate-100')}>{value}</div>
      {sub && <div className="text-[11px] text-slate-500 truncate">{sub}</div>}
    </Card>
  )
}

function CaixaItem({ ativo, onClick, titulo, sub, nl, mono, onCopy, leona }) {
  return (
    <div className={cx('group flex items-center gap-2 rounded-xl px-2.5 py-2 cursor-pointer border-l-2', leona ? 'border-purple-500 bg-purple-500/10' : 'border-transparent', ativo ? 'bg-white/10' : leona ? 'hover:bg-purple-500/20' : 'hover:bg-white/5')} onClick={onClick}>
      <div className="min-w-0 flex-1">
        <div className={cx('text-sm truncate', mono && 'font-mono text-[13px]', nl ? 'text-white font-semibold' : 'text-slate-300')}>{titulo}</div>
        <div className="text-[11px] text-slate-500 truncate">{sub}</div>
      </div>
      {nl > 0 && <span className="text-[10px] font-bold rounded-full bg-sky-500 text-black min-w-[18px] h-[18px] grid place-items-center px-1">{nl}</span>}
      {onCopy && <button title="Copiar e-mail" onClick={(e) => { e.stopPropagation(); onCopy() }} className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-white text-xs px-1">⧉</button>}
    </div>
  )
}

function CaixaHeader({ c, chip, copiar, onApagou }) {
  const { act } = useEmails()
  const [editar, setEditar] = useState(false)
  return (
    <Card className="p-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <div className="font-mono text-sm sm:text-base font-semibold break-all">{c.endereco}</div>
          <div className="text-xs text-slate-500">
            Criado em {fmtDateTime(c.created_at)}{chip && <> · 📱 {chip.nickname || fmtPhone(chip.number)}</>}{faixaTxt(c) && <> · 📱 {faixaTxt(c)}</>}{c.obs && <> · {c.obs}</>}
          </div>
          {encaminharPara(c) && (
            <div className="text-xs text-slate-400 mt-1">
              No Gmail, encaminhar para <button className="font-mono text-sky-300 underline decoration-dotted" onClick={() => copiar(encaminharPara(c), 'Endereço de encaminhamento copiado')}>{encaminharPara(c)}</button>
              <span className="text-slate-500"> (Configurações → Encaminhamento e POP/IMAP)</span>
            </div>
          )}
        </div>
        <Button size="sm" variant="primary" onClick={() => copiar(c.endereco, 'E-mail copiado')}>⧉ Copiar E-mail</Button>
        <Button size="sm" variant="ghost" onClick={() => setEditar(true)}>✎ Editar</Button>
      </div>
      {editar && <EditarCaixaModal c={c} onClose={() => setEditar(false)} onApagou={onApagou} act={act} />}
    </Card>
  )
}

function Mensagem({ m, chip, mostrarPara, aberta, onToggle, copiar, onIrCaixa }) {
  const { act } = useEmails()
  // a lista vem sem o HTML (gasta menos do Supabase): ao abrir, busca o HTML deste e-mail para achar o link
  useEffect(() => { if (aberta && m.html === undefined) act.carregarHtml?.(m.id) }, [aberta, m.id, m.html, act])
  const p = PLATAFORMAS[m.plataforma] ?? PLATAFORMAS.outro
  const leona = noLeona(chip)
  return (
    <Card className={cx('overflow-hidden', leona ? 'ring-purple-500/50 bg-purple-500/[.10] border-l-4 border-l-purple-500' : !m.lido && 'ring-sky-500/40 bg-sky-500/[.04]')}>
      <div className="flex items-stretch">
        <button onClick={onToggle} className="flex-1 min-w-0 text-left px-3 py-2.5 hover:bg-white/[.03]">
          <div className="flex items-center gap-2 min-w-0">
            {!m.lido && <span className="h-2 w-2 rounded-full bg-sky-400 shrink-0" />}
            <Badge tone={p.tone}>{p.icon} {p.label}</Badge>
            <span className={cx('text-sm truncate', !m.lido ? 'font-semibold text-white' : 'text-slate-300')}>{m.de_nome || m.de}</span>
            <span className="ml-auto text-[11px] text-slate-500 shrink-0 tabular-nums" title={fmtDateTime(m.recebido_em)}>{fmtAgo(m.recebido_em)}</span>
          </div>
          <div className={cx('text-sm truncate mt-0.5', !m.lido ? 'text-slate-100' : 'text-slate-400')}>{m.assunto || '(sem assunto)'}</div>
          {(mostrarPara || chip) && (
            <div className="text-[11px] text-slate-500 truncate mt-0.5">
              {chip && <span className={cx('mr-1.5', leona ? 'text-purple-300 font-semibold' : 'text-slate-400')}>📱 {chip.nickname || fmtPhone(chip.number)}{leona ? ' · Leona' : ''}</span>}
              {mostrarPara && <>para <span className="font-mono">{m.para}</span></>}
            </div>
          )}
        </button>
        {m.codigo && (
          <button onClick={() => copiar(m.codigo, `Código ${m.codigo} copiado`)} title="Copiar código"
            className="shrink-0 flex flex-col items-center justify-center px-3 sm:px-4 border-l border-white/10 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-200">
            <span className="font-mono font-bold text-lg sm:text-xl tracking-widest tabular-nums">{m.codigo}</span>
            <span className="text-[10px] text-emerald-300/80">⧉ copiar</span>
          </button>
        )}
        {!m.codigo && m.link && (
          <a href={m.link} target="_blank" rel="noopener noreferrer" title="Abrir o link de confirmação numa aba nova"
            className="shrink-0 flex flex-col items-center justify-center px-3 sm:px-4 border-l border-white/10 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-200">
            <span className="font-bold text-sm sm:text-base">Confirmar ↗</span>
            <span className="text-[10px] text-emerald-300/80">abrir o link</span>
          </a>
        )}
      </div>
      {aberta && (
        <div className="border-t border-white/10 px-3 py-3 space-y-2">
          <div className="text-xs text-slate-500 break-all">
            De <span className="text-slate-300">{m.de_nome} &lt;{m.de}&gt;</span> · para{' '}
            <button className="font-mono text-slate-300 underline decoration-dotted" onClick={onIrCaixa}>{m.para}</button> · {fmtDateTime(m.recebido_em)}
          </div>
          {m.link && (
            <div className="space-y-1.5">
              <a href={m.link} target="_blank" rel="noopener noreferrer"
                className="block rounded-xl bg-emerald-500/15 ring-1 ring-emerald-400/40 hover:bg-emerald-500/25 px-3 py-2.5 text-sm text-emerald-100">
                {/google\.com\/mail\//.test(m.link)
                  ? <>✅ <b>Confirmar o encaminhamento deste Gmail</b>
                    <span className="block text-xs text-emerald-300/80 mt-0.5">Este e-mail não tem código: é só clicar aqui e confirmar na página do Google.</span></>
                  : <>✅ <b>Abrir o Link de Confirmação</b>
                    <span className="block text-xs text-emerald-300/80 mt-0.5">Abre numa aba nova.</span></>}
              </a>
              <div className="flex items-center gap-1.5 min-w-0">
                <Button size="sm" variant="ghost" onClick={() => copiar(m.link, 'Link copiado')}>⧉ Copiar Link</Button>
                <span className="text-[11px] text-slate-500 truncate">{m.link}</span>
              </div>
            </div>
          )}
          {m.texto
            ? <div className="text-sm text-slate-200 whitespace-pre-wrap break-words rounded-xl bg-black/30 p-3 max-h-96 overflow-y-auto">{m.texto}</div>
            : m.html
              ? <iframe title="mensagem" sandbox="" srcDoc={m.html} className="w-full h-96 rounded-xl bg-white" />
              : <div className="text-sm text-slate-500">(mensagem vazia)</div>}
          <MsgAcoes m={m} />
        </div>
      )}
    </Card>
  )
}

function MsgAcoes({ m }) {
  const { act } = useEmails()
  return (
    <div className="flex gap-1.5">
      <Button size="sm" variant="ghost" onClick={() => act.marcarLido([m.id], false)}>● Marcar como não lida</Button>
      <Button size="sm" variant="ghost" className="ml-auto text-red-300" onClick={() => confirm('Apagar esta mensagem?') && act.excluirMsg(m.id)}>Apagar</Button>
    </div>
  )
}

/** escolher um chip (opcional) para ligar ao e-mail */
function ChipPicker({ value, onChange }) {
  const { data } = useStore()
  const [q, setQ] = useState('')
  const sel = data.chips.find((c) => c.id === value)
  const dq = digits(q), lq = q.toLowerCase()
  const opcoes = q ? data.chips.filter((c) => (dq && digits(c.number).includes(dq)) || (c.nickname ?? '').toLowerCase().includes(lq)).sort(byChipNumber).slice(0, 30) : []
  if (sel) return (
    <div className="flex items-center gap-2 rounded-xl bg-white/5 ring-1 ring-white/10 px-3 py-2 text-sm">
      <span className="flex-1 truncate">📱 {sel.nickname || 'Sem nome'} <span className="font-mono text-xs text-slate-400">{fmtPhone(sel.number)}</span></span>
      <button className="text-xs text-slate-400 hover:text-white" onClick={() => onChange(null)}>✕ tirar</button>
    </div>
  )
  return (
    <div>
      <Input placeholder="🔎 Buscar chip (opcional)…" value={q} onChange={(e) => setQ(e.target.value)} />
      {opcoes.length > 0 && (
        <div className="mt-1 max-h-44 overflow-y-auto rounded-xl ring-1 ring-white/10 divide-y divide-white/5">
          {opcoes.map((c) => (
            <button key={c.id} onClick={() => { onChange(c.id); setQ('') }} className="w-full text-left px-3 py-1.5 text-sm flex justify-between gap-2 hover:bg-white/5">
              <span className="truncate">{c.nickname || 'Sem nome'}</span><span className="font-mono text-xs text-slate-400">{fmtPhone(c.number)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function GerarModal({ onClose, onAbrir }) {
  const { em, act } = useEmails()
  const copiar = useCopiar()
  const ativos = em.dominios.filter((d) => d.ativo)
  const [dominio, setDominio] = useState((ativos.find((d) => GMAIL.test(d.dominio)) ?? ativos[0])?.dominio ?? '')
  const aleatorio = !GMAIL.test(dominio) // no domínio próprio sorteia nomes; Gmail já existe, é só digitar
  const [faixa, setFaixa] = useState({ de: '', ate: '' })
  const [qtd, setQtd] = useState(1)
  const [nomes, setNomes] = useState([''])
  const [chip, setChip] = useState(null)
  const [obs, setObs] = useState('')
  const [feitos, setFeitos] = useState(null)
  const [busy, setBusy] = useState(false)

  const n = Math.min(50, Math.max(1, Number(qtd) || 1))
  const novoNome = () => (aleatorio ? nomeAleatorio() : '')
  useEffect(() => { setNomes((a) => (a.length === n ? a : n < a.length ? a.slice(0, n) : [...a, ...Array.from({ length: n - a.length }, novoNome)])) }, [n])
  // trocar de domínio: sorteia (domínio próprio) ou limpa (Gmail)
  useEffect(() => { setNomes((a) => a.map(() => novoNome())) }, [aleatorio])
  const existentes = new Set(em.caixas.map((c) => c.endereco))
  const enderecos = nomes.map((l) => `${limparLocal(l.split('@')[0])}@${dominio}`)
  const repetidos = enderecos.filter((e, i) => existentes.has(e) || enderecos.indexOf(e) !== i)
  const ok = dominio && nomes.every((l) => limparLocal(l.split('@')[0]).length >= 3) && !repetidos.length

  async function salvar() {
    setBusy(true)
    try {
      const fx = n === 1 ? lerFaixa(faixa) : { faixa_de: null, faixa_ate: null }
      const rows = enderecos.map((endereco) => ({ endereco, dominio, chip_id: n === 1 ? chip : null, obs: obs.trim() || null, ...fx }))
      const r = await act.gerar(rows, n === 1 ? null : `${n} e-mails cadastrados`)
      setFeitos(r)
      if (n === 1 && r?.[0]) { onAbrir(r[0].id); if (aleatorio) copiar(r[0].endereco, 'E-mail gerado e copiado') }
    } catch { /* toast já mostrou */ } finally { setBusy(false) }
  }

  if (feitos) return (
    <Modal open onClose={onClose} title="✓ E-mails cadastrados"
      footer={<><Button onClick={onClose}>Fechar</Button><Button variant="primary" onClick={() => copiar(feitos.map((f) => f.endereco).join('\n'), feitos.length > 1 ? 'Lista copiada' : 'E-mail copiado')}>⧉ Copiar {feitos.length > 1 ? 'Todos' : 'E-mail'}</Button></>}>
      <p className="text-xs text-slate-400 mb-2">{aleatorio ? 'Já podem receber e-mail. Tudo o que chegar aparece na caixa de entrada única.' : 'Falta ligar o encaminhamento em cada Gmail (Configurações → Encaminhamento e POP/IMAP) para o endereço ao lado. O código de confirmação do Gmail chega aqui mesmo.'}</p>
      <div className="rounded-xl ring-1 ring-white/10 divide-y divide-white/5 max-h-80 overflow-y-auto">
        {feitos.map((f) => (
          <div key={f.id} className="flex items-center gap-2 px-3 py-1.5">
            <span className="font-mono text-sm flex-1 truncate">{f.endereco}{encaminharPara(f) && <span className="text-slate-500"> → {encaminharPara(f)}</span>}</span>
            <button className="text-xs text-slate-400 hover:text-white" onClick={() => copiar(f.endereco, 'E-mail copiado')}>⧉</button>
          </div>
        ))}
      </div>
    </Modal>
  )

  return (
    <Modal open onClose={onClose} title="+ Cadastrar E-mail"
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" disabled={!ok || busy} onClick={salvar}>{busy ? 'Salvando…' : n === 1 ? 'Cadastrar E-mail' : `Cadastrar ${n} E-mails`}</Button></>}>
      {!ativos.length ? (
        <p className="text-sm text-amber-200">Nenhum domínio ligado ainda. Adicione em <b>⚙ Domínios</b>.</p>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-[1fr_96px] gap-2">
            <label className="text-xs text-slate-400">Domínio
              <select value={dominio} onChange={(e) => setDominio(e.target.value)} className="mt-1 w-full rounded-xl bg-[#1a1a1a] ring-1 ring-white/10 px-3 py-2 text-sm text-slate-100">
                {ativos.map((d) => <option key={d.id} value={d.dominio}>@{d.dominio}</option>)}
              </select>
            </label>
            <label className="text-xs text-slate-400">Quantos
              <input type="number" min="1" max="50" value={qtd} onChange={(e) => setQtd(e.target.value)} className="mt-1 w-full rounded-xl bg-white/5 ring-1 ring-white/10 px-3 py-2 text-sm text-slate-100 tabular-nums" />
            </label>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
              <span>{!aleatorio ? (n === 1 ? 'Endereço (o que vem antes do @)' : 'Endereços (o que vem antes do @)') : n === 1 ? 'Endereço (pode editar)' : 'Endereços (nomes aleatórios, pode editar)'}</span>
              {aleatorio && <button className="text-slate-300 hover:text-white" onClick={() => setNomes(Array.from({ length: n }, nomeAleatorio))}>🎲 Sortear {n === 1 ? 'outro' : 'de novo'}</button>}
            </div>
            <div className={cx('space-y-1', n > 6 && 'max-h-64 overflow-y-auto pr-1')}>
              {nomes.map((l, i) => {
                const end = `${limparLocal(l.split('@')[0])}@${dominio}`
                const rep = repetidos.includes(end)
                return (
                  <div key={i} className={cx('flex items-center rounded-xl bg-white/5 ring-1 focus-within:ring-sky-500', rep ? 'ring-red-500/60' : 'ring-white/10')}>
                    <input value={l} placeholder={aleatorio ? '' : 'ex.: leandro.moura1560'} onChange={(e) => setNomes((a) => a.map((x, j) => (j === i ? e.target.value : x)))}
                      className="flex-1 min-w-0 bg-transparent outline-none px-3 py-2 text-sm font-mono" />
                    <span className="pr-3 text-sm font-mono text-slate-500 truncate max-w-[45%]">@{dominio}</span>
                  </div>
                )
              })}
            </div>
            {repetidos.length > 0 && <p className="text-xs text-red-300 mt-1">Esse endereço já existe. Sorteie outro ou edite.</p>}
          </div>

          {n === 1 && <FaixaCampos faixa={faixa} setFaixa={setFaixa} />}
          {n === 1 && (
            <label className="block text-xs text-slate-400">Ligar a um chip <span className="text-slate-500">(opcional)</span>
              <div className="mt-1"><ChipPicker value={chip} onChange={setChip} /></div>
            </label>
          )}
          <label className="block text-xs text-slate-400">Observação <span className="text-slate-500">(opcional — ex.: BM 3, perfil Ana)</span>
            <Input className="mt-1" value={obs} onChange={(e) => setObs(e.target.value)} placeholder={n > 1 ? 'Vale para todos' : ''} />
          </label>
        </div>
      )}
    </Modal>
  )
}

function EditarCaixaModal({ c, onClose, onApagou, act }) {
  const [chip, setChip] = useState(c.chip_id)
  const [obs, setObs] = useState(c.obs ?? '')
  const [faixa, setFaixa] = useState({ de: c.faixa_de ?? '', ate: c.faixa_ate ?? '' })
  const [faixa2, setFaixa2] = useState({ de: c.faixa2_de ?? '', ate: c.faixa2_ate ?? '' })
  const salvar = async () => {
    const f2 = lerFaixa(faixa2)
    await act.atualizarCaixa(c.id, { chip_id: chip, obs: obs.trim() || null, ...lerFaixa(faixa), faixa2_de: f2.faixa_de, faixa2_ate: f2.faixa_ate }); onClose()
  }
  const arquivar = async () => { await act.atualizarCaixa(c.id, { arquivado: true }, 'E-mail arquivado'); onClose(); onApagou() }
  return (
    <Modal open onClose={onClose} title={<span className="font-mono text-base break-all">{c.endereco}</span>}
      footer={<><Button variant="ghost" className="mr-auto" onClick={arquivar}>Arquivar</Button><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={salvar}>Salvar</Button></>}>
      <div className="space-y-3">
        <FaixaCampos faixa={faixa} setFaixa={setFaixa} />
        <FaixaCampos faixa={faixa2} setFaixa={setFaixa2} titulo="Segunda faixa" />
        <label className="block text-xs text-slate-400">Chip ligado <span className="text-slate-500">(um só, opcional)</span><div className="mt-1"><ChipPicker value={chip} onChange={setChip} /></div></label>
        <label className="block text-xs text-slate-400">Observação<Input className="mt-1" value={obs} onChange={(e) => setObs(e.target.value)} /></label>
        <p className="text-[11px] text-slate-500">Arquivar tira o e-mail da lista, mas ele continua recebendo (as mensagens aparecem em "Todas as caixas").</p>
      </div>
    </Modal>
  )
}

/** faixa de chips que usam o e-mail (ex.: 1 a 10) */
function FaixaCampos({ faixa, setFaixa, titulo = 'Chips que usam este e-mail' }) {
  const campo = (k, ph) => (
    <input type="number" min="1" value={faixa[k]} placeholder={ph} onChange={(e) => setFaixa((f) => ({ ...f, [k]: e.target.value }))}
      className="w-20 rounded-xl bg-white/5 ring-1 ring-white/10 px-3 py-2 text-sm text-slate-100 tabular-nums" />
  )
  return (
    <div className="text-xs text-slate-400">{titulo} <span className="text-slate-500">(opcional)</span>
      <div className="mt-1 flex items-center gap-2">{campo('de', 'de')}<span>a</span>{campo('ate', 'até')}</div>
    </div>
  )
}
const lerFaixa = (f) => {
  const de = f.de === '' || f.de == null ? null : Number(f.de)
  const ate = f.ate === '' || f.ate == null ? de : Number(f.ate)
  return { faixa_de: de, faixa_ate: de == null ? null : Math.max(de, ate) }
}

function DominiosModal({ onClose }) {
  const { em, act, local } = useEmails()
  const [novo, setNovo] = useState('')
  const limpo = novo.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '').replace(/^@/, '')
  const valido = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(limpo)
  const add = async () => { if (!valido) return; await act.addDominio(limpo); setNovo('') }
  return (
    <Modal open onClose={onClose} title="⚙ Domínios" footer={<Button onClick={onClose}>Fechar</Button>}>
      <div className="space-y-3">
        <div className="rounded-xl ring-1 ring-white/10 divide-y divide-white/5">
          {!em.dominios.length && <div className="p-3 text-sm text-slate-500">Nenhum domínio ainda.</div>}
          {em.dominios.map((d) => {
            const qtd = em.caixas.filter((c) => c.dominio === d.dominio).length
            return (
              <div key={d.id} className="flex items-center gap-2 px-3 py-2">
                <div className="flex-1 min-w-0">
                  <div className="font-mono text-sm truncate">@{d.dominio}</div>
                  <div className="text-[11px] text-slate-500">{d.dominio === ENTRADA ? 'entrada: recebe o que os Gmails encaminham · ' : ''}{qtd} e-mail(s)</div>
                </div>
                <Badge tone={d.ativo ? 'green' : 'slate'}>{d.ativo ? 'em uso' : 'pausado'}</Badge>
                <Button size="sm" variant="ghost" onClick={() => act.atualizarDominio(d.id, { ativo: !d.ativo })}>{d.ativo ? 'Pausar' : 'Usar'}</Button>
                {!qtd && <Button size="sm" variant="ghost" className="text-red-300" onClick={() => act.excluirDominio(d.id)}>✕</Button>}
              </div>
            )
          })}
        </div>
        <div className="flex gap-2">
          <Input placeholder="novodominio.com" value={novo} onChange={(e) => setNovo(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
          <Button variant="primary" disabled={!valido} onClick={add}>Adicionar</Button>
        </div>
        <p className="text-[11px] text-slate-500">
          "Pausado" = não aparece mais para gerar e-mails novos, mas os que já existem continuam recebendo. Para um domínio novo receber e-mails,
          ele precisa estar na Cloudflare com o Email Routing ligado{local ? ' (eu configuro quando vocês comprarem)' : ''}.
        </p>
      </div>
    </Modal>
  )
}
