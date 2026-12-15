// Quedas e Pausas: o que o robô "queda-pausa-meta" (supabase/painel/queda-pausa-meta.ts) fez a cada queda de número
// da Leona. Lê a tabela public.quedas_pausas (supabase/sql/46_quedas_pausas.sql), que só o robô escreve.
// O robô só pausa das 19h às 09h (São Paulo); fora disso ele só registra. Esta tela só mostra, não muda nada.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useFlows } from '../components/flows'
import { Card, Input, Toggle } from '../components/ui'
import { supabase } from '../lib/backendSupabase'
import { IS_DEMO, useStore } from '../lib/store'
import { cx, DAY, digits, fmtPhone } from '../lib/utils'
import { aCadaComAbaVisivel } from '../lib/aoVivo'

const PERIODOS = [['7', '7 Dias'], ['30', '30 Dias'], ['tudo', 'Tudo']]

// o que o robô decidiu → nome, cor e se é algo que pede atenção
const RESULTADOS = {
  pausou: { label: 'Pausou', cls: 'bg-orange-500/15 text-orange-200 ring-orange-500/40', dot: 'bg-orange-500', pausa: true },
  pausou_com_falhas: { label: 'Pausou com Falhas', cls: 'bg-red-500/15 text-red-200 ring-red-500/40', dot: 'bg-red-500', pausa: true, alerta: true },
  erro: { label: 'Erro (Não Pausou)', cls: 'bg-red-500/15 text-red-200 ring-red-500/40', dot: 'bg-red-500', alerta: true },
  nenhuma_campanha: { label: 'Nenhuma Campanha', cls: 'bg-white/5 text-slate-300 ring-white/15', dot: 'bg-slate-400', queda: true },
  fora_da_janela: { label: 'Fora do Horário', cls: 'bg-white/5 text-slate-400 ring-white/10', dot: 'bg-slate-600', queda: true },
  leona_diz_conectado: { label: 'Alarme Falso', cls: 'bg-purple-500/15 text-purple-200 ring-purple-500/40', dot: 'bg-purple-500', queda: true },
  repetido: { label: 'Aviso Repetido', cls: 'bg-white/5 text-slate-500 ring-white/10', dot: 'bg-slate-700', ruido: true },
  evento_nao_e_queda: { label: 'Não Era Queda', cls: 'bg-white/5 text-slate-500 ring-white/10', dot: 'bg-slate-700', ruido: true },
  sem_numero_no_webhook: { label: 'Sem Número', cls: 'bg-white/5 text-slate-500 ring-white/10', dot: 'bg-slate-700', ruido: true },
}
const resInfo = (r) => RESULTADOS[r] ?? { label: r || '?', cls: 'bg-white/5 text-slate-400 ring-white/10', dot: 'bg-slate-500' }

// por que o robô fez (ou não fez) — frase curta para cada resultado
function porque(x) {
  const d = x.detalhe ?? {}
  switch (x.resultado) {
    case 'pausou': return 'Caiu no horário do robô (19h às 09h) e a Leona confirmou a queda.'
    case 'pausou_com_falhas': return 'Pausou parte das campanhas. As que falharam precisam ser pausadas na mão.'
    case 'erro': return `O robô deu erro e não pausou nada: ${d.erro ?? 'sem detalhe'}`
    case 'nenhuma_campanha': return 'Caiu no horário do robô, mas nenhuma campanha ativa começa com o final desse número.'
    case 'fora_da_janela': return `Caiu às ${d.hora ?? '?'}, fora do horário do robô (19h às 09h). Só registrou.`
    case 'leona_diz_conectado': return 'O aviso chegou, mas a Leona diz que o número está conectado. Não pausou.'
    case 'repetido': return 'Mesmo aviso de novo na mesma hora. Ignorado.'
    case 'evento_nao_e_queda': return `O aviso era de reconexão${d.status ? ` (${d.status})` : ''}, não de queda.`
    case 'sem_numero_no_webhook': return 'O aviso chegou sem número. Nada a fazer.'
    default: return ''
  }
}

const hora = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
const diaLabel = (iso) => {
  const d = new Date(iso); const hoje = new Date(); const ontem = new Date(Date.now() - DAY)
  if (d.toDateString() === hoje.toDateString()) return 'Hoje'
  if (d.toDateString() === ontem.toDateString()) return 'Ontem'
  const s = d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' })
  return s.charAt(0).toUpperCase() + s.slice(1)
}

// campanhas pausadas: versões novas do robô gravam nome e conta; as antigas só o ID
const pausadasDe = (x) => {
  const d = x.detalhe ?? {}
  if (Array.isArray(d.campanhas)) return d.campanhas
  return (d.pausadas ?? []).map((id) => ({ id, nome: null, conta: null }))
}
const falhasDe = (x) => (x.detalhe?.falhas ?? []).map((f) => ({ nome: f.camp?.name ?? f.camp?.id ?? '?', erro: f.erro }))

const EXEMPLOS = () => {
  const t = (h) => new Date(Date.now() - h * 3600000).toISOString()
  return [
    { id: 1, created_at: t(2), numero: '5547999991683', resultado: 'pausou', teste: false, detalhe: { campanhas: [{ id: '1', nome: '1683 - ORQUIDEA - ABO', conta: 'Conta Exemplo' }, { id: '2', nome: '1683 - ORQUIDEA - CBO', conta: 'Conta Exemplo' }], falhas: [] } },
    { id: 2, created_at: t(5), numero: '5547988882210', resultado: 'fora_da_janela', teste: false, detalhe: { hora: '15:20' } },
    { id: 3, created_at: t(26), numero: '5547977774455', resultado: 'pausou_com_falhas', teste: false, detalhe: { campanhas: [{ id: '3', nome: '4455 - TESTE - CBO', conta: 'Conta Exemplo' }], falhas: [{ camp: { name: '4455 - TESTE - ABO' }, erro: 'Meta: limite de chamadas' }] } },
    { id: 4, created_at: t(30), numero: '5547966660001', resultado: 'nenhuma_campanha', teste: false, detalhe: {} },
    { id: 5, created_at: t(50), numero: '5547999991683', resultado: 'pausou', teste: true, detalhe: { campanhas: [{ id: '1', nome: '1683 - ORQUIDEA - ABO', conta: 'Conta Exemplo' }], falhas: [] } },
  ]
}

export default function QuedasPausasView() {
  const { data } = useStore()
  const flows = useFlows()
  const [lista, setLista] = useState(null)
  const [erro, setErro] = useState('')
  const [periodo, setPeriodo] = useState('7')
  const [q, setQ] = useState('')
  const [tudo, setTudo] = useState(false)          // mostrar avisos repetidos / sem número / testes
  const [aberto, setAberto] = useState(null)

  const carregar = useCallback(async () => {
    if (IS_DEMO || !supabase) { setLista(EXEMPLOS()); return }
    const { data: rows, error } = await supabase.from('quedas_pausas')
      .select('id, created_at, numero, resultado, teste, detalhe').order('created_at', { ascending: false }).limit(1000)
    if (error) { setErro(error.message); setLista([]); return }
    setErro(''); setLista(rows ?? [])
  }, [])
  useEffect(() => { carregar(); return aCadaComAbaVisivel(carregar, 60000) }, [carregar]) // só com a aba na frente

  // número → chip (pelos 8 últimos dígitos)
  const chipDe = useMemo(() => {
    const m = new Map()
    for (const c of data.chips) { const d = digits(c.number); if (d.length >= 8) m.set(d.slice(-8), c) }
    return (n) => m.get(digits(n).slice(-8))
  }, [data.chips])

  const desde = periodo === 'tudo' ? 0 : Date.now() - Number(periodo) * DAY
  const dq = digits(q), lq = q.trim().toLowerCase()
  const filtrada = (lista ?? []).filter((x) => {
    if (new Date(x.created_at).getTime() < desde) return false
    if (!tudo && (x.teste || resInfo(x.resultado).ruido)) return false
    if (!lq) return true
    const chip = chipDe(x.numero)
    return (dq && digits(x.numero).includes(dq)) || (chip?.nickname ?? '').toLowerCase().includes(lq) ||
      pausadasDe(x).some((c) => (c.nome ?? '').toLowerCase().includes(lq))
  })

  const reais = filtrada.filter((x) => !x.teste)
  const campanhasPausadas = reais.reduce((s, x) => s + pausadasDe(x).length, 0)
  const quedasComPausa = reais.filter((x) => resInfo(x.resultado).pausa).length
  const quedas = reais.filter((x) => { const r = resInfo(x.resultado); return r.pausa || r.queda || r.alerta }).length
  const alertas = reais.filter((x) => resInfo(x.resultado).alerta).length

  const porDia = []
  for (const x of filtrada) {
    const k = new Date(x.created_at).toDateString()
    const g = porDia.at(-1)
    if (g?.k === k) g.itens.push(x); else porDia.push({ k, label: diaLabel(x.created_at), itens: [x] })
  }

  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-500">
        O que o robô fez a cada queda de número na Leona. Das 19h às 09h ele pausa na Meta as campanhas cujo nome começa com o final do número e avisa no Telegram. Fora desse horário ele só registra.
      </p>
      {IS_DEMO || !supabase ? <p className="text-xs text-amber-300/80">Prévia: estes são exemplos, não dados reais.</p> : null}
      {erro && (
        <Card className="p-3 text-sm text-red-200 ring-red-500/30">
          Não consegui ler o registro do robô ({erro}). Se for "permission denied", falta rodar o <b>supabase/sql/46_quedas_pausas.sql</b> no Supabase.
        </Card>
      )}

      <div className="grid gap-2 grid-cols-2 lg:grid-cols-4">
        <Card className="p-3"><div className="text-xs text-slate-400">Quedas Registradas</div><div className="text-xl font-bold tabular-nums">{quedas}</div></Card>
        <Card className="p-3"><div className="text-xs text-slate-400">Quedas com Pausa</div><div className={cx('text-xl font-bold tabular-nums', quedasComPausa ? 'text-orange-300' : 'text-slate-500')}>{quedasComPausa}</div></Card>
        <Card className="p-3"><div className="text-xs text-slate-400">Campanhas Pausadas</div><div className={cx('text-xl font-bold tabular-nums', campanhasPausadas ? 'text-orange-300' : 'text-slate-500')}>{campanhasPausadas}</div></Card>
        <Card className="p-3"><div className="text-xs text-slate-400">Falhas e Erros</div><div className={cx('text-xl font-bold tabular-nums', alertas ? 'text-red-300' : 'text-slate-500')}>{alertas}</div></Card>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-xl bg-white/5 ring-1 ring-white/10 p-0.5 text-sm">
          {PERIODOS.map(([k, l]) => <button key={k} onClick={() => setPeriodo(k)} className={cx('rounded-lg px-3 py-1.5', periodo === k ? 'bg-white text-black font-semibold' : 'text-slate-400 hover:text-white')}>{l}</button>)}
        </div>
        <Toggle checked={tudo} onChange={setTudo} label="Mostrar Testes e Repetidos" />
        <button onClick={carregar} className="text-xs text-slate-400 hover:text-white">↻ Atualizar</button>
        <div className="w-full sm:w-56 sm:ml-auto"><Input placeholder="🔎 Chip, número ou campanha…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>

      {lista == null ? <Card className="p-8 text-center text-sm text-slate-500">Carregando…</Card>
        : !porDia.length ? <Card className="p-8 text-center text-sm text-slate-500">Nada registrado pelo robô no período.</Card>
        : porDia.map((g) => (
          <section key={g.k}>
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">{g.label} · {g.itens.length} {g.itens.length === 1 ? 'registro' : 'registros'}</div>
            <Card className="divide-y divide-white/5">
              {g.itens.map((x) => {
                const r = resInfo(x.resultado)
                const chip = chipDe(x.numero)
                const camps = pausadasDe(x)
                const falhas = falhasDe(x)
                const open = aberto === x.id
                return (
                  <div key={x.id} className="px-3 py-2.5">
                    <button onClick={() => setAberto(open ? null : x.id)} className="w-full flex items-center gap-3 text-left">
                      <span className="tabular-nums text-sm text-slate-400 w-12 shrink-0">{hora(x.created_at)}</span>
                      <span className={cx('h-2.5 w-2.5 rounded-full shrink-0', r.dot)} />
                      <span className="min-w-0 flex-1">
                        <span className="font-semibold">{chip?.nickname || (x.numero ? `Final ${digits(x.numero).slice(-4)}` : 'Sem Número')}</span>
                        {x.teste && <span className="ml-2 rounded bg-sky-500/15 px-1.5 text-[11px] text-sky-200 ring-1 ring-sky-500/30">Teste</span>}
                        <span className="block text-xs text-slate-500 truncate">
                          {x.numero ? fmtPhone(x.numero) : ''}{camps.length ? ` · ${camps.length} campanha${camps.length === 1 ? '' : 's'} pausada${camps.length === 1 ? '' : 's'}` : ''}
                        </span>
                      </span>
                      <span className={cx('shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-medium ring-1', r.cls)}>{r.label}</span>
                    </button>
                    {open && (
                      <div className="mt-2 ml-[3.75rem] space-y-2 text-sm">
                        <p className="text-slate-400">{porque(x)}</p>
                        {camps.length > 0 && (
                          <div>
                            <div className="text-xs text-slate-500 mb-1">{x.teste ? 'Pausaria (teste, nada foi pausado):' : 'Pausadas na Meta:'}</div>
                            <ul className="space-y-0.5">
                              {camps.map((c) => <li key={c.id}>⏸️ {c.nome ?? <span className="text-slate-400">Campanha {c.id}</span>}{c.conta && <span className="text-xs text-slate-500"> · {c.conta}</span>}</li>)}
                            </ul>
                          </div>
                        )}
                        {falhas.length > 0 && (
                          <div>
                            <div className="text-xs text-red-300 mb-1">Não consegui pausar (pausar na mão):</div>
                            <ul className="space-y-0.5">{falhas.map((f, i) => <li key={i} className="text-red-200">• {f.nome} <span className="text-xs text-red-300/70">({f.erro})</span></li>)}</ul>
                          </div>
                        )}
                        {chip && <button onClick={() => flows.openDetail(chip)} className="text-xs text-slate-400 hover:text-white underline">Abrir o Chip</button>}
                      </div>
                    )}
                  </div>
                )
              })}
            </Card>
          </section>
        ))}
    </div>
  )
}
