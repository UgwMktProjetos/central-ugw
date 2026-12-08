// Timer por chip (Desconectados / Restrição): até quando esperar antes de tentar de novo.
// Fica gravado em chips.timer_until; o banco zera sozinho quando o chip muda de situação.
import { useEffect, useState } from 'react'
import { useStore } from '../lib/store'
import { cx } from '../lib/utils'
import { Button, Modal } from './ui'

export const TIMER_STATUSES = ['desconectado', 'restricao']
const PRESETS = [[1, '1 h'], [3, '3 h'], [6, '6 h'], [12, '12 h'], [24, '24 h'], [48, '2 dias'], [72, '3 dias'], [168, '7 dias']]

export function useNow(ms = 30_000) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t) }, [ms])
  return now
}

export function fmtLeft(ms) {
  const m = Math.max(1, Math.round(Math.abs(ms) / 60_000))
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60
  if (d) return `${d}d ${h}h`
  if (h) return `${h}h ${String(mm).padStart(2, '0')}min`
  return `${mm} min`
}
export const fmtWhen = (v) => new Date(v).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
export const toLocalInput = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)

/** Selo/botão do timer no card. Clique para definir, mudar ou tirar o timer daquele chip. */
export function ChipTimer({ chip }) {
  const now = useNow()
  const [open, setOpen] = useState(false)
  if (!TIMER_STATUSES.includes(chip.status)) return null
  const until = chip.timer_until ? new Date(chip.timer_until).getTime() : null
  const left = until != null ? until - now : null
  const done = left != null && left <= 0
  return (
    <span onClick={(e) => e.stopPropagation()}>
      <button onClick={() => setOpen(true)} title={until ? `Até ${fmtWhen(until)} — toque para editar` : 'Definir um timer para este chip'}
        className={cx('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium ring-1 transition',
          until == null ? 'ring-white/15 text-slate-400 hover:text-slate-200 hover:bg-white/5'
            : done ? 'bg-red-500 text-white ring-red-400 animate-pulse'
            : 'bg-cyan-500/15 text-cyan-200 ring-cyan-400/40 hover:bg-cyan-500/25')}>
        {until == null ? '⏱ Timer' : done ? `⏰ Tempo acabou há ${fmtLeft(left)}` : `⏱ faltam ${fmtLeft(left)}`}
      </button>
      {open && <TimerModal chip={chip} onClose={() => setOpen(false)} />}
    </span>
  )
}

function TimerModal({ chip, onClose }) {
  const { actions } = useStore()
  const [custom, setCustom] = useState(() => toLocalInput(chip.timer_until ? new Date(chip.timer_until) : new Date(Date.now() + 24 * 3_600_000)))
  const save = (date, msg) => { actions.updateChip(chip.id, { timer_until: date ? date.toISOString() : null }, msg); onClose() }
  const add = (h) => save(new Date(Date.now() + h * 3_600_000), `Timer de ${h >= 24 && h % 24 === 0 ? h / 24 + ' dia(s)' : h + ' h'} ⏱`)
  // duração digitada: qualquer número de minutos / horas / dias
  const [qtd, setQtd] = useState('')
  const [unit, setUnit] = useState('h')
  const UNITS = { min: [1 / 60, 'min'], h: [1, 'h'], d: [24, 'dia(s)'] }
  const n = Number(String(qtd).replace(',', '.'))
  const okQtd = n > 0 && n <= 9999
  const startTyped = () => okQtd && save(new Date(Date.now() + n * UNITS[unit][0] * 3_600_000), `Timer de ${n} ${UNITS[unit][1]} ⏱`)
  // ajustar o timer que já está rodando (soma / tira tempo do horário final)
  const shift = (min) => {
    const base = new Date(chip.timer_until).getTime()
    const next = new Date(base + min * 60_000)
    actions.updateChip(chip.id, { timer_until: next.toISOString() }, `Timer ${min > 0 ? '+' : '−'}${fmtLeft(min * 60_000)} → até ${fmtWhen(next)}`)
    setCustom(toLocalInput(next))
  }
  return (
    <Modal open onClose={onClose} title={<span>⏱ Timer — {chip.nickname || 'chip'}</span>}
      footer={<>
        {chip.timer_until && <Button variant="ghost" onClick={() => save(null, 'Timer removido')}>Tirar Timer</Button>}
        <Button variant="ghost" onClick={onClose}>Fechar</Button>
      </>}>
      {chip.timer_until && (
        <div className="mb-4 rounded-xl bg-cyan-500/10 ring-1 ring-cyan-400/30 p-3">
          <p className="text-sm text-slate-200 mb-2">Timer atual: até <b>{fmtWhen(chip.timer_until)}</b></p>
          <p className="text-xs text-slate-400 mb-1.5">Ajustar o timer atual:</p>
          <div className="flex flex-wrap gap-1.5">
            {[[-60, '−1 h'], [-30, '−30 min'], [-10, '−10 min'], [10, '+10 min'], [30, '+30 min'], [60, '+1 h'], [1440, '+1 dia']].map(([m, l]) => (
              <Button key={m} size="sm" variant="ghost" onClick={() => shift(m)}>{l}</Button>
            ))}
          </div>
        </div>
      )}
      <p className="text-xs text-slate-400 mb-2">Digite o tempo:</p>
      <div className="flex gap-2 mb-4">
        <input type="number" inputMode="decimal" min="1" placeholder="Ex.: 90" value={qtd} onChange={(e) => setQtd(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && startTyped()}
          className="w-28 rounded-xl bg-white/5 ring-1 ring-white/10 focus:ring-sky-500 outline-none px-3 py-2 text-sm" />
        <select value={unit} onChange={(e) => setUnit(e.target.value)}
          className="flex-1 rounded-xl bg-[#1a1a1a] ring-1 ring-white/10 focus:ring-sky-500 outline-none px-3 py-2 text-sm">
          <option value="min">minutos</option><option value="h">horas</option><option value="d">dias</option>
        </select>
        <Button disabled={!okQtd} onClick={startTyped}>Iniciar</Button>
      </div>
      <p className="text-xs text-slate-400 mb-2">Ou um atalho (conta a partir de agora):</p>
      <div className="grid grid-cols-4 gap-2 mb-4">
        {PRESETS.map(([h, l]) => <Button key={h} variant="ghost" onClick={() => add(h)}>{l}</Button>)}
      </div>
      <p className="text-xs text-slate-400 mb-2">Ou escolha dia e hora:</p>
      <div className="flex gap-2">
        <input type="datetime-local" value={custom} onChange={(e) => setCustom(e.target.value)}
          className="flex-1 rounded-xl bg-white/5 ring-1 ring-white/10 focus:ring-sky-500 outline-none px-3 py-2 text-sm [color-scheme:dark]" />
        <Button onClick={() => custom && save(new Date(custom), 'Timer salvo ⏱')}>Salvar</Button>
      </div>
      <p className="text-[11px] text-slate-500 mt-3">O timer some sozinho quando o chip sai de Desconectados/Restrição.</p>
    </Modal>
  )
}
