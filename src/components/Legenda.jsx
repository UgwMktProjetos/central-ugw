// Legenda que também filtra: uma linha de etiquetas coloridas (clique para filtrar).
// "O que é cada cor?" abre a explicação de cada uma. Mesmo componente na Agenda, nas Anotações e nos Erros do Leona.
import { useState } from 'react'
import { cx } from '../lib/utils'

export default function Legenda({ itens, ativo, onAtivo, conta, className }) {
  const [explicar, setExplicar] = useState(false)
  return (
    <div className={cx('space-y-2', className)}>
      <div className="flex flex-wrap items-center gap-1.5">
        {itens.map((c) => (
          <button key={c.key} onClick={() => onAtivo(ativo === c.key ? '' : c.key)} title={c.porque}
            className={cx('flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs ring-1 transition',
              ativo === c.key ? 'bg-white text-black ring-white font-semibold' : 'ring-white/10 text-slate-300 hover:bg-white/5',
              ativo && ativo !== c.key && 'opacity-50')}>
            <span className={cx('h-2.5 w-2.5 rounded-full', c.dot, c.dot === 'bg-white' && 'ring-1 ring-black/30')} />
            {c.label}
            {conta && <span className="tabular-nums opacity-60">{conta[c.key] ?? 0}</span>}
          </button>
        ))}
        {ativo && <button onClick={() => onAtivo('')} className="px-1.5 text-xs text-slate-400 hover:text-white">✕ Limpar</button>}
        <button onClick={() => setExplicar((v) => !v)} className="px-1.5 text-xs text-slate-500 hover:text-white">{explicar ? 'Fechar' : 'O que é cada cor?'}</button>
      </div>
      {explicar && (
        <div className="grid gap-x-4 gap-y-1.5 rounded-xl bg-white/[.03] ring-1 ring-white/10 p-3 sm:grid-cols-2 xl:grid-cols-3">
          {itens.map((c) => (
            <div key={c.key} className="flex items-start gap-2 text-xs">
              <span className={cx('mt-0.5 h-3 w-3 shrink-0 rounded-[3px]', c.dot, c.dot === 'bg-white' && 'ring-1 ring-black/30')} />
              <span><b className="text-slate-200">{c.label}:</b> <span className="text-slate-400">{c.porque}</span></span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
