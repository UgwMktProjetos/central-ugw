// Aba "Chips Fortes": entram sozinhos
//   • Leona: 15 dias seguidos conectados (sem cair nem mudar de situação)
//   • Chip Flow: quando o Chip Flow marca o chip como pronto (fim do aquecimento)
// Se um chip forte cair, vai para Desconectados normalmente.
import { useMemo, useState } from 'react'
import { useFlows } from '../components/flows'
import { Card, Empty, Input, StrongTag } from '../components/ui'
import { celularLabel, daysInLeona, isWarming, SOURCES, sourceOf, STRONG_DAYS } from '../lib/constants'
import { useStore } from '../lib/store'
import { EmailDoChip } from '../lib/emails'
import { byChipNumber, digits, fmtPhone } from '../lib/utils'

export default function StrongView() {
  const { derived } = useStore()
  const flows = useFlows()
  const [q, setQ] = useState('')
  const all = derived.strong

  const groups = useMemo(() => {
    const dq = digits(q); const lq = q.toLowerCase()
    const list = all.filter((c) => !q || (dq && digits(c.number).includes(dq)) || (c.nickname ?? '').toLowerCase().includes(lq))
    const by = {}
    for (const c of list) (by[sourceOf(c)] ??= []).push(c)
    return Object.keys(by).sort((a, b) => SOURCES.indexOf(a) - SOURCES.indexOf(b)).map((k) => [k, by[k].sort(byChipNumber)])
  }, [all, q])

  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-500"><b className="text-slate-300">{STRONG_DAYS} dias seguidos na Leona</b> ou prontos no Chip Flow.</p>
      <Input placeholder="🔎 Buscar número ou chip…" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-md" />

      {!groups.length && <Empty>{all.length ? 'Nenhum chip com essa busca.' : `Ainda nenhum chip forte. Os da Leona entram após ${STRONG_DAYS} dias seguidos conectados.`}</Empty>}

      {groups.map(([src, items]) => (
        <section key={src} className="space-y-2">
          <div className="flex items-baseline gap-2">
            <h3 className="text-sm font-semibold">{src.startsWith('Chip Flow') ? src.replace('Chip Flow ', 'Chip Flow — ') : `Leona — ${src}`}</h3>
            <span className="text-xs text-slate-500">{items.length}</span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6">
            {items.map((c) => (
              <Card key={c.id} className="p-3">
                <button className="text-left w-full min-w-0" onClick={() => flows.openDetail(c)}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 min-w-0"><span className="font-semibold text-sm truncate">{c.nickname || 'Sem nome'}</span><StrongTag chip={c} /></span>
                    <span className="text-[11px] text-blue-300 shrink-0">💪 {isWarming(c) ? 'pronto no Chip Flow' : `${daysInLeona(c)} dias na Leona`}</span>
                  </div>
                  <div className="text-xs text-slate-400 font-mono">{fmtPhone(c.number)}{c.celular && <span className="font-sans text-slate-300"> · 📱 {celularLabel(c.celular)}</span>}</div>
                  <EmailDoChip chip={c} />
                  {c.notes?.trim() && <div className="mt-1 text-xs text-slate-300 line-clamp-2">⚠ {c.notes.trim()}</div>}
                  {c.caracteristicas?.trim() && <div className="mt-1 text-xs text-sky-200/80 line-clamp-2">★ {c.caracteristicas.trim()}</div>}
                </button>
              </Card>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
