// Visão Geral: avisos de tudo o que pede atenção agora + o dia de cada pessoa (tarefas da Agenda e Review do Dia).
import { Card, SectionTitle } from '../components/ui'
import { corItem, ehResp, respsDe, useAgenda } from '../lib/agenda'
import { useEmails } from '../lib/emails'
import { useFinance } from '../lib/finance'
import { useLeonaErros } from '../lib/leonaErros'
import { useStore } from '../lib/store'
import { cx, fmtMoney, todayISO } from '../lib/utils'

// cores da paleta única (src/lib/cores.js)
const TOM = {
  vermelho: 'bg-red-500/15 ring-red-500/40 text-red-200 hover:bg-red-500/25',
  laranja: 'bg-orange-500/15 ring-orange-500/40 text-orange-200 hover:bg-orange-500/25',
  amarelo: 'bg-yellow-400/15 ring-yellow-400/40 text-yellow-200 hover:bg-yellow-400/25',
  roxo: 'bg-purple-500/15 ring-purple-500/40 text-purple-200 hover:bg-purple-500/25',
  azul: 'bg-blue-500/15 ring-blue-500/40 text-blue-200 hover:bg-blue-500/25',
  branco: 'bg-white/5 ring-white/20 text-slate-200 hover:bg-white/10',
}
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`

export function Avisos({ nav, goStatus }) {
  const { data, derived } = useStore()
  const { itens, atrasadas } = useAgenda()
  const { lista: erros } = useLeonaErros()
  const { allowed: emailsOk, em } = useEmails()
  const { allowed: finOk, fin } = useFinance()
  const hoje = todayISO()
  const hora = new Date().getHours()

  const errosNovos = (erros ?? []).filter((e) => !e.visto && !e.teste)
  const valorErros = errosNovos.reduce((s, e) => s + (Number(e.valor) || 0), 0)
  const desconectados = derived.byStatus.desconectado?.length ?? 0
  const codigos = emailsOk ? (em?.mensagens ?? []).filter((m) => m.codigo && !m.lido && Date.now() - new Date(m.recebido_em).getTime() < 3_600_000).length : 0
  const aClassificar = finOk ? (fin?.banco?.filter((b) => !b.natureza).length ?? 0) : 0
  const fizeram = new Set((itens ?? []).filter((i) => i.tipo === 'review' && i.dia === hoje).map((i) => i.autor))
  const faltaReview = hora >= 17 ? (data.members ?? []).filter((m) => !fizeram.has(m.user_id)) : []

  const avisos = [
    desconectados > 0 && { tom: 'vermelho', txt: `⚡ ${plural(desconectados, 'chip desconectado', 'chips desconectados')}`, go: () => goStatus('desconectado') },
    errosNovos.length > 0 && { tom: 'vermelho', txt: `⚠ ${plural(errosNovos.length, 'erro do Leona não visto', 'erros do Leona não vistos')}${valorErros ? ` · ${fmtMoney(valorErros)}` : ''}`, go: () => nav('erros') },
    derived.dual.length > 0 && { tom: 'vermelho', txt: `⚠ ${plural(derived.dual.length, 'chip', 'chips')} no Leona e no ChipFlow ao mesmo tempo`, go: () => nav('painel') },
    atrasadas.length > 0 && { tom: 'laranja', txt: `⏰ ${plural(atrasadas.length, 'tarefa atrasada', 'tarefas atrasadas')}`, go: () => nav('agenda') },
    aClassificar > 0 && { tom: 'amarelo', txt: `⌂ ${plural(aClassificar, 'movimentação', 'movimentações')} da Conta Simples para classificar`, go: () => nav('banco') },
    codigos > 0 && { tom: 'azul', txt: `✉ ${plural(codigos, 'código novo', 'códigos novos')} nos e-mails`, go: () => nav('emails') },
    faltaReview.length > 0 && { tom: 'branco', txt: `📝 Review de hoje: falta ${faltaReview.map((m) => m.name).join(', ')}`, go: () => nav('agenda') },
  ].filter(Boolean)

  return (
    <section>
      <SectionTitle>Avisos</SectionTitle>
      {!avisos.length
        ? <Card className="p-3 text-sm text-slate-400">✓ Nada pedindo atenção agora.</Card>
        : (
          <div className="flex flex-wrap gap-2">
            {avisos.map((a) => (
              <button key={a.txt} onClick={a.go} className={cx('rounded-xl px-3 py-2 text-sm ring-1 text-left transition', TOM[a.tom])}>{a.txt} →</button>
            ))}
          </div>
        )}
    </section>
  )
}

export function TimeHoje({ nav }) {
  const { data, derived } = useStore()
  const { itens, act } = useAgenda()
  const me = derived.me
  const hoje = todayISO()
  if (!itens) return null
  const membros = [...(data.members ?? [])].sort((a, b) => (a.user_id === me?.user_id ? -1 : b.user_id === me?.user_id ? 1 : a.name.localeCompare(b.name)))
  const tarefas = itens.filter((i) => i.tipo === 'tarefa')
  const doDia = (uid) => tarefas.filter((t) => ehResp(t, uid) && (t.dia === hoje || (t.dia < hoje && !t.feito)))
    .sort((a, b) => Number(a.feito) - Number(b.feito) || a.dia.localeCompare(b.dia))
  const semDono = tarefas.filter((t) => !respsDe(t).length && !t.feito && t.dia <= hoje)
  const review = (uid) => itens.find((i) => i.tipo === 'review' && i.dia === hoje && i.autor === uid)

  return (
    <section>
      <SectionTitle right={<button className="text-xs text-slate-400 hover:text-white" onClick={() => nav('agenda')}>Abrir Agenda →</button>}>O Time Hoje</SectionTitle>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {membros.map((m) => {
          const lista = doDia(m.user_id)
          const feitas = lista.filter((t) => t.feito).length
          const r = review(m.user_id)
          return (
            <Card key={m.user_id} className={cx('p-4 space-y-2', m.user_id === me?.user_id && 'ring-white/25')}>
              <div className="flex items-center gap-2">
                <span className="h-8 w-8 rounded-full bg-white/10 grid place-items-center text-sm font-bold">{(m.name ?? '?').charAt(0).toUpperCase()}</span>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold truncate">{m.name}{m.user_id === me?.user_id && !/^voc[eê]$/i.test(m.name) ? ' (você)' : ''}</div>
                  <div className="text-xs text-slate-500">{lista.length ? `${feitas} de ${lista.length} ${lista.length === 1 ? 'tarefa feita' : 'tarefas feitas'}` : 'Sem tarefas para hoje'}</div>
                </div>
                <span title={r ? 'Review do Dia feito' : 'Review do Dia ainda não feito'}
                  className={cx('rounded-md px-1.5 py-0.5 text-[11px] ring-1', r ? 'bg-white text-black ring-white' : 'ring-white/15 text-slate-500')}>📝 {r ? 'Review ✓' : 'Review'}</span>
              </div>
              {lista.length > 0 && (
                <div className="h-1.5 rounded-full bg-white/10 overflow-hidden"><div className="h-full bg-blue-500" style={{ width: `${(feitas / lista.length) * 100}%` }} /></div>
              )}
              <ul className="space-y-1">
                {lista.slice(0, 6).map((t) => (
                  <li key={t.id} className="flex items-start gap-2 text-sm">
                    <button onClick={() => act.marcar(t, !t.feito)} title={t.feito ? 'Desmarcar' : 'Marcar como feita'}
                      className={cx('mt-0.5 h-4 w-4 shrink-0 rounded-[3px] ring-1 grid place-items-center text-[10px] font-bold', t.feito ? 'bg-white text-black ring-white' : 'ring-white/30 hover:bg-white/10')}>{t.feito ? '✓' : ''}</button>
                    <span className="shrink-0 text-xs mt-0.5" title={corItem(t).label}>{corItem(t).icon}</span>
                    <span className={cx('flex-1 min-w-0 break-words', t.feito && 'line-through text-slate-500')}>{t.texto}</span>
                    {t.dia < hoje && !t.feito && <span className="text-[10px] text-orange-300 shrink-0">atrasada</span>}
                  </li>
                ))}
                {lista.length > 6 && <li><button className="text-xs text-slate-400 hover:text-white" onClick={() => nav('agenda')}>+{lista.length - 6} na Agenda</button></li>}
              </ul>
              {r && (r.texto || r.pendente) && (
                <div className="rounded-lg bg-white/[.04] p-2 text-xs text-slate-300 space-y-0.5">
                  {r.texto && <div>⚠️ {r.texto}</div>}
                  {r.pendente && <div>⏳ {r.pendente}</div>}
                </div>
              )}
            </Card>
          )
        })}
      </div>
      {semDono.length > 0 && (
        <button onClick={() => nav('agenda')} className="mt-2 text-xs text-slate-400 hover:text-white">
          👥 {plural(semDono.length, 'tarefa', 'tarefas')} para todo o time, sem responsável →
        </button>
      )}
    </section>
  )
}
