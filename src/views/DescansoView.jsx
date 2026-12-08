// Aba "Descanso": chips que voltaram para a Leona e ainda não podem disparar.
// Entram sozinhos quando o chip vira Leona vindo de Desconectados / Restrição / Em Análise (caiu e voltou)
// ou do ChipFlow; "Conectado Direto" é para o chip que foi direto para a Leona.
// Cada chip tem até quando descansa (chips.descanso_ate). Acabou o tempo: aparece em "Prontos para Usar".
import { useMemo, useState } from 'react'
import { fmtLeft, fmtWhen, useNow } from '../components/ChipTimer'
import { useFlows } from '../components/flows'
import { Badge, Button, Card, Empty, Input, Modal } from '../components/ui'
import { celularLabel, DEFAULT_SETTINGS, DESCANSO_ORIGENS, descansoAcabou, inDescanso, sourceOf } from '../lib/constants'
import { useStore } from '../lib/store'
import { EmailDoChip } from '../lib/emails'
import { byChipNumber, cx, digits, fmtPhone } from '../lib/utils'

const horasDe = (s, origem) => Number(s?.[DESCANSO_ORIGENS[origem].setting] ?? DEFAULT_SETTINGS[DESCANSO_ORIGENS[origem].setting])
const fmtHoras = (h) => (h >= 24 && h % 24 === 0 ? `${h / 24} dia(s)` : `${h} h`)

export default function DescansoView() {
  const { data } = useStore()
  const now = useNow()
  const [q, setQ] = useState('')
  const [origem, setOrigem] = useState('')
  const [ajustar, setAjustar] = useState(null)
  const [direto, setDireto] = useState(false)

  const todos = useMemo(() => data.chips.filter(inDescanso), [data.chips])
  const lista = useMemo(() => {
    const dq = digits(q), lq = q.toLowerCase()
    return todos.filter((c) => (!origem || c.descanso_origem === origem) &&
      (!q || (dq && digits(c.number).includes(dq)) || (c.nickname ?? '').toLowerCase().includes(lq)))
  }, [todos, q, origem])
  const prontos = lista.filter((c) => descansoAcabou(c, now)).sort(byChipNumber)
  const descansando = lista.filter((c) => !descansoAcabou(c, now)).sort((a, b) => a.descanso_ate.localeCompare(b.descanso_ate))
  const proximo = descansando[0]

  return (
    <div className="space-y-4">
      <div className="grid gap-2 grid-cols-3">
        <Card className="p-3"><div className="text-xs text-slate-400">Descansando</div><div className="text-xl font-bold tabular-nums text-indigo-300">{todos.length - todos.filter((c) => descansoAcabou(c, now)).length}</div></Card>
        <Card className={cx('p-3', todos.some((c) => descansoAcabou(c, now)) && 'ring-emerald-500/40')}><div className="text-xs text-slate-400">Prontos para Usar</div><div className="text-xl font-bold tabular-nums text-emerald-300">{todos.filter((c) => descansoAcabou(c, now)).length}</div></Card>
        <Card className="p-3"><div className="text-xs text-slate-400">Próximo Libera</div>
          <div className="text-xl font-bold tabular-nums text-slate-100">{proximo ? fmtLeft(new Date(proximo.descanso_ate).getTime() - now) : '—'}</div>
          {proximo && <div className="text-[11px] text-slate-500 truncate">{proximo.nickname || fmtPhone(proximo.number)}</div>}</Card>
      </div>

      <div className="flex flex-wrap gap-2 items-center">
        <Input placeholder="🔎 Buscar número ou chip…" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-sm flex-1 min-w-[200px]" />
        <div className="flex flex-wrap gap-1.5">
          {[['', 'Todos'], ...Object.entries(DESCANSO_ORIGENS).map(([k, v]) => [k, `${v.icon} ${v.label}`])].map(([k, l]) => (
            <button key={k} onClick={() => setOrigem(k)} className={cx('rounded-lg px-2.5 py-1.5 text-xs ring-1', origem === k ? 'bg-white text-black ring-white' : 'ring-white/10 text-slate-400 hover:bg-white/5')}>
              {l} <span className="opacity-60">{k ? todos.filter((c) => c.descanso_origem === k).length : todos.length}</span>
            </button>
          ))}
        </div>
        <Button variant="primary" className="ml-auto" onClick={() => setDireto(true)}>⇢ Conectado Direto</Button>
      </div>

      {!lista.length && <Empty>{todos.length ? 'Nenhum chip com esse filtro.' : 'Nenhum chip descansando agora.'}</Empty>}

      {prontos.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-emerald-300">✓ Prontos para Usar <span className="text-xs text-slate-500 font-normal">{prontos.length}</span></h3>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {prontos.map((c) => <DescansoCard key={c.id} c={c} now={now} onAjustar={() => setAjustar(c)} />)}
          </div>
        </section>
      )}
      {descansando.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-indigo-300">😴 Descansando <span className="text-xs text-slate-500 font-normal">{descansando.length} · o que libera primeiro vem antes</span></h3>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {descansando.map((c) => <DescansoCard key={c.id} c={c} now={now} onAjustar={() => setAjustar(c)} />)}
          </div>
        </section>
      )}

      <p className="text-xs text-slate-500">
        Tempo padrão de descanso: {Object.values(DESCANSO_ORIGENS).map((o) => `${o.label} ${fmtHoras(horasDe(data.settings, Object.keys(DESCANSO_ORIGENS).find((k) => DESCANSO_ORIGENS[k] === o)))}`).join(' · ')}. Muda em Ajustes.
        Se o chip cair de novo, ele sai do descanso e vai para Desconectados.
      </p>

      {ajustar && <AjustarModal chip={ajustar} onClose={() => setAjustar(null)} />}
      {direto && <DiretoModal onClose={() => setDireto(false)} />}
    </div>
  )
}

function DescansoCard({ c, now, onAjustar }) {
  const { actions } = useStore()
  const flows = useFlows()
  const o = DESCANSO_ORIGENS[c.descanso_origem] ?? DESCANSO_ORIGENS.direto
  const ini = new Date(c.descanso_desde || c.status_changed_at || now).getTime(), fim = new Date(c.descanso_ate).getTime()
  const pct = Math.min(100, Math.max(0, ((now - ini) / Math.max(1, fim - ini)) * 100))
  const pronto = fim <= now
  const liberar = () => actions.updateChip(c.id, { descanso_ate: null, descanso_origem: null, descanso_desde: null }, `${c.nickname || 'Chip'} liberado para uso ✓`)
  return (
    <Card className={cx('p-3 border-l-4', pronto ? 'border-l-emerald-500 ring-emerald-500/30' : 'border-l-indigo-400')}>
      <button className="text-left w-full min-w-0" onClick={() => flows.openDetail(c)}>
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-sm truncate">{c.nickname || 'Sem nome'}</span>
          <Badge tone={c.descanso_origem === 'caiu' ? 'red' : c.descanso_origem === 'chipflow' ? 'green' : 'sky'}>{o.icon} {o.label}</Badge>
        </div>
        <div className="text-xs text-slate-400 font-mono mt-0.5">{fmtPhone(c.number)}<span className="font-sans"> · {sourceOf(c)}{c.celular && ` · 📱 ${celularLabel(c.celular)}`}</span></div>
        <EmailDoChip chip={c} />
      </button>
      <div className="mt-2.5">
        <div className="flex justify-between text-xs mb-1 tabular-nums">
          {pronto
            ? <span className="text-emerald-300 font-semibold">✓ Pode usar desde {fmtWhen(fim)}</span>
            : <span className="text-indigo-200">Pode usar em <b>{fmtLeft(fim - now)}</b></span>}
          {!pronto && <span className="text-slate-500">{fmtWhen(fim)}</span>}
        </div>
        <div className="h-1.5 rounded-full bg-white/10 overflow-hidden"><div className={cx('h-full rounded-full', pronto ? 'bg-emerald-500' : 'bg-indigo-400')} style={{ width: pct + '%' }} /></div>
      </div>
      <div className="flex gap-1.5 mt-2.5">
        <Button size="sm" variant={pronto ? 'ok' : 'ghost'} onClick={liberar}>{pronto ? '✓ Usar' : 'Liberar Já'}</Button>
        <Button size="sm" variant="ghost" onClick={onAjustar}>⏱ Ajustar</Button>
      </div>
    </Card>
  )
}

/** campo de tempo editável: número + horas/dias */
function TempoInput({ valor, setValor, unidade, setUnidade, onEnter, autoFocus }) {
  return (
    <div className="flex gap-2">
      <input type="number" inputMode="decimal" min="0" step="any" autoFocus={autoFocus} value={valor} onChange={(e) => setValor(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && onEnter?.()}
        className="w-28 rounded-xl bg-white/5 ring-1 ring-white/10 focus:ring-sky-500 outline-none px-3 py-2 text-sm tabular-nums" />
      <select value={unidade} onChange={(e) => setUnidade(e.target.value)}
        className="flex-1 rounded-xl bg-[#1a1a1a] ring-1 ring-white/10 focus:ring-sky-500 outline-none px-3 py-2 text-sm">
        <option value="d">dias</option><option value="h">horas</option>
      </select>
    </div>
  )
}
const paraHoras = (v, u) => { const n = Number(String(v).replace(',', '.')); return n > 0 ? (u === 'd' ? n * 24 : n) : 0 }
const arred = (n) => String(Math.round(n * 100) / 100).replace('.', ',')

/** Ajustar: o tempo total de descanso (contado de quando o chip voltou para a Leona), editável */
function AjustarModal({ chip, onClose }) {
  const { actions } = useStore()
  const desde = new Date(chip.descanso_desde || chip.status_changed_at || Date.now())
  const horasAtuais = (new Date(chip.descanso_ate) - desde) / 3_600_000
  const emDias = horasAtuais >= 24 && Math.abs(horasAtuais / 24 - Math.round(horasAtuais / 24)) < 0.01
  const [valor, setValor] = useState(arred(emDias ? horasAtuais / 24 : horasAtuais))
  const [unidade, setUnidade] = useState(emDias ? 'd' : 'h')
  const h = paraHoras(valor, unidade)
  const ate = new Date(desde.getTime() + h * 3_600_000)
  const salvar = () => { if (!h) return; actions.updateChip(chip.id, { descanso_ate: ate.toISOString() }, `Descanso até ${fmtWhen(ate)}`); onClose() }
  return (
    <Modal open onClose={onClose} title={<span>⏱ Descanso — {chip.nickname || 'chip'}</span>}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" disabled={!h} onClick={salvar}>Salvar</Button></>}>
      <p className="text-xs text-slate-400 mb-1.5">Tempo de descanso (contado de quando voltou para a Leona, {fmtWhen(desde)}):</p>
      <TempoInput autoFocus valor={valor} setValor={setValor} unidade={unidade} setUnidade={setUnidade} onEnter={salvar} />
      <p className="text-sm text-slate-300 mt-3">{h ? <>Pode usar a partir de <b>{fmtWhen(ate)}</b>{ate <= new Date() && <span className="text-emerald-300"> (já pode usar)</span>}.</> : 'Digite o tempo.'}</p>
    </Modal>
  )
}

/** Conectado Direto: escolhe um chip da Leona (que não está descansando) e põe em descanso */
function DiretoModal({ onClose }) {
  const { data, actions } = useStore()
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(null)
  const base = horasDe(data.settings, 'direto')
  const [valor, setValor] = useState(() => arred(base % 24 === 0 ? base / 24 : base))
  const [unidade, setUnidade] = useState(base % 24 === 0 ? 'd' : 'h')
  const dq = digits(q), lq = q.toLowerCase()
  const opcoes = data.chips.filter((c) => c.status === 'ativo' && !inDescanso(c) &&
    (!q || (dq && digits(c.number).includes(dq)) || (c.nickname ?? '').toLowerCase().includes(lq))).sort(byChipNumber).slice(0, 60)
  const h = paraHoras(valor, unidade)
  const ok = sel && h > 0
  const salvar = async () => {
    const agora = new Date()
    await actions.updateChip(sel.id, { descanso_origem: 'direto', descanso_desde: agora.toISOString(), descanso_ate: new Date(agora.getTime() + h * 3_600_000).toISOString() }, `${sel.nickname || 'Chip'} em descanso (Conectado Direto)`)
    onClose()
  }
  return (
    <Modal open onClose={onClose} title="⇢ Conectado Direto"
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" disabled={!ok} onClick={salvar}>Pôr em Descanso</Button></>}>
      <p className="text-xs text-slate-400 mb-3">Chip que foi conectado direto na Leona, sem passar pelo ChipFlow. Escolha o chip e por quanto tempo ele descansa.</p>
      <Input autoFocus placeholder="🔎 Buscar número ou chip da Leona…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="mt-2 max-h-64 overflow-y-auto rounded-xl ring-1 ring-white/10 divide-y divide-white/5">
        {!opcoes.length && <div className="p-3 text-sm text-slate-500">Nenhum chip da Leona fora do descanso.</div>}
        {opcoes.map((c) => (
          <button key={c.id} onClick={() => setSel(c)} className={cx('w-full text-left px-3 py-2 text-sm flex justify-between gap-2', sel?.id === c.id ? 'bg-white text-black' : 'hover:bg-white/5')}>
            <span className="font-medium truncate">{c.nickname || 'Sem nome'}</span>
            <span className={cx('font-mono text-xs', sel?.id === c.id ? 'text-black/60' : 'text-slate-400')}>{fmtPhone(c.number)}</span>
          </button>
        ))}
      </div>
      <p className="text-xs text-slate-400 mt-3 mb-1.5">Tempo de descanso (a partir de agora):</p>
      <TempoInput valor={valor} setValor={setValor} unidade={unidade} setUnidade={setUnidade} onEnter={() => ok && salvar()} />
    </Modal>
  )
}
