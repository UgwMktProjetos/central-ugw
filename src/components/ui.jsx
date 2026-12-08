import { useEffect } from 'react'
import { showsStrong, STATUS } from '../lib/constants'
import { cx } from '../lib/utils'

const BTN = {
  primary: 'bg-white hover:bg-neutral-200 text-black font-semibold',
  ghost: 'bg-white/5 hover:bg-white/10 text-slate-200 ring-1 ring-white/10',
  danger: 'bg-red-600 hover:bg-red-500 text-white',
  ok: 'bg-emerald-600 hover:bg-emerald-500 text-white',
  warn: 'bg-amber-500 hover:bg-amber-400 text-slate-950',
  sky: 'bg-orange-500 hover:bg-orange-400 text-black', // "Subi para análise" (laranja = em análise)
  violet: 'bg-purple-600 hover:bg-purple-500 text-white', // Aprovado → Leona (roxo = Leona)
  restricao: 'bg-orange-500 hover:bg-orange-400 text-white', // Restrição: laranja
  chipflow: 'bg-green-500 hover:bg-green-400 text-black font-semibold', // ChipFlow: verde com preto
  slate: 'bg-slate-600 hover:bg-slate-500 text-white',
}

export function Button({ variant = 'ghost', size = 'md', className, ...p }) {
  return (
    <button
      {...p}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-xl font-medium transition active:scale-[.97] disabled:opacity-40 disabled:pointer-events-none select-none',
        size === 'sm' ? 'px-2.5 py-1.5 text-xs min-h-[32px]' : size === 'lg' ? 'px-5 py-3 text-base min-h-[48px]' : 'px-3.5 py-2 text-sm min-h-[40px]',
        BTN[variant], className,
      )}
    />
  )
}

export function Modal({ open, onClose, title, children, footer, wide }) {
  useEffect(() => {
    if (!open) return
    const k = (e) => e.key === 'Escape' && onClose?.()
    window.addEventListener('keydown', k)
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = '' }
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className={cx('relative w-full bg-[#141414] ring-1 ring-white/10 shadow-2xl flex flex-col max-h-[92dvh]',
        'rounded-t-2xl sm:rounded-2xl', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')}>
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/10">
          <h2 className="font-semibold text-base truncate">{title}</h2>
          <button onClick={onClose} className="h-9 w-9 rounded-full hover:bg-white/10 text-slate-400 text-xl leading-none" aria-label="Fechar">×</button>
        </div>
        <div className="overflow-y-auto px-4 py-4 flex-1">{children}</div>
        {footer && <div className="px-4 py-3 border-t border-white/10 flex flex-wrap gap-2 justify-end pb-[max(.75rem,env(safe-area-inset-bottom))]">{footer}</div>}
      </div>
    </div>
  )
}

export function Field({ label, hint, children, className }) {
  return (
    <label className={cx('block', className)}>
      <span className="block text-xs font-medium text-slate-400 mb-1">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-slate-500 mt-1">{hint}</span>}
    </label>
  )
}

const inputCls = 'w-full rounded-xl bg-white/5 ring-1 ring-white/10 focus:ring-sky-500 outline-none px-3 py-2 text-sm placeholder:text-slate-600 min-h-[40px]'
export const Input = (p) => <input {...p} className={cx(inputCls, p.className)} />
export const Textarea = (p) => <textarea rows={3} {...p} className={cx(inputCls, p.className)} />
export function Select({ options, className, ...p }) {
  return (
    <select {...p} className={cx(inputCls, 'appearance-none bg-[#1a1a1a]', className)}>
      {options.map((o) => (typeof o === 'string' ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>))}
    </select>
  )
}
export function Toggle({ checked, onChange, label }) {
  return (
    <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
      <span className="text-sm">{label}</span>
      <button type="button" onClick={() => onChange(!checked)}
        className={cx('relative h-6 w-11 shrink-0 rounded-full transition', checked ? 'bg-sky-600' : 'bg-white/15')}>
        <span className={cx('absolute top-0.5 h-5 w-5 rounded-full bg-white transition', checked ? 'left-[22px]' : 'left-0.5')} />
      </button>
    </label>
  )
}

/** Etiqueta discreta "💎 Chip Forte 💎" ao lado do nome do chip forte */
export function StrongTag({ chip, className }) {
  if (!chip || !showsStrong(chip)) return null
  // preto com dourado, discreto
  return (
    <span className={cx('shrink-0 inline-flex items-center gap-0.5 rounded-full px-1.5 py-px text-[10px] font-semibold bg-black ring-1 ring-amber-400/60 shadow-[0_0_8px_rgba(251,191,36,.15)]', className)}>
      💎<span className="bg-gradient-to-r from-amber-200 via-amber-400 to-yellow-200 bg-clip-text text-transparent">Chip Forte</span>💎
    </span>
  )
}

export function StatusPill({ status, className }) {
  const s = STATUS[status]
  if (!s) return null
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1', s.soft, s.text, s.ring, className)}>
      <span className={cx('h-1.5 w-1.5 rounded-full', s.dot)} />{s.short}
    </span>
  )
}

export function Badge({ children, tone = 'slate', className }) {
  const tones = {
    slate: 'bg-white/5 text-slate-300 ring-white/10',
    red: 'bg-red-500/15 text-red-300 ring-red-500/40',
    amber: 'bg-amber-400/15 text-amber-200 ring-amber-400/40',
    orange: 'bg-orange-500/15 text-orange-200 ring-orange-500/40',
    yellow: 'bg-yellow-400/15 text-yellow-200 ring-yellow-400/40',
    green: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/40',
    sky: 'bg-sky-500/15 text-sky-300 ring-sky-500/40',
    violet: 'bg-violet-500/15 text-violet-200 ring-violet-500/40',
    pink: 'bg-pink-500/15 text-pink-200 ring-pink-500/40',
  }
  return <span className={cx('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium ring-1 whitespace-nowrap', tones[tone], className)}>{children}</span>
}

export function Card({ className, ...p }) {
  return <div {...p} className={cx('rounded-2xl bg-white/[.03] ring-1 ring-white/10', className)} />
}

export function Empty({ children }) {
  return <div className="text-center text-sm text-slate-500 py-12">{children}</div>
}

export function SectionTitle({ children, right }) {
  return (
    <div className="flex items-center justify-between gap-2 mb-2 mt-1">
      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">{children}</h3>
      {right}
    </div>
  )
}
