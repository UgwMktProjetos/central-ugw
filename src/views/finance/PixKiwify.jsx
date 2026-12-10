// Pix recebidos na Conta Digital Kiwify, mostrados no Banco (junto da Conta Simples).
// A função "kiwify-pix" grava cada Pix que entra (a cada 5 min) em fin_pix e avisa no Telegram quando é alto.
// Aqui: total do mês e de hoje, total por dia, e os Pix altos para marcar como conferidos.
// Lê direto do Supabase (não entra no carregamento geral do financeiro: são milhares de Pix pequenos por dia).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, Card, Empty, Input, SectionTitle } from '../../components/ui'
import { supabase } from '../../lib/backendSupabase'
import { daysInMonth, fmtMonth, parseMoney, useFinance } from '../../lib/finance'
import { IS_DEMO } from '../../lib/store'
import { cx } from '../../lib/utils'
import { fmtDia, money } from './common'

const hoje = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
const hora = (iso) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
const faltaTabela = (e) => /does not exist|schema cache|PGRST205|42P01|pix_limite/i.test(String(e?.message ?? e))

async function q(p) { const { data, error } = await p; if (error) throw error; return data }

export default function PixKiwify() {
  const { mes, local } = useFinance()
  const [dados, setDados] = useState(null)      // { dias, altos, limite }
  const [erro, setErro] = useState(null)
  const [filtro, setFiltro] = useState('conferir') // conferir | mes
  const [diaAberto, setDiaAberto] = useState(null)
  const timer = useRef(null)

  const fim = useMemo(() => mes.slice(0, 8) + String(daysInMonth(mes)).padStart(2, '0'), [mes])

  const carregar = useCallback(async () => {
    if (!supabase || IS_DEMO || local) return
    try {
      const [dias, altosMes, aConferir, cfg] = await Promise.all([
        q(supabase.from('fin_pix_dias').select('*').gte('dia', mes).lte('dia', fim).order('dia', { ascending: false })),
        q(supabase.from('fin_pix').select('*').eq('alto', true).gte('dia', mes).lte('dia', fim).order('quando', { ascending: false }).limit(500)),
        q(supabase.from('fin_pix').select('*').eq('alto', true).eq('conferido', false).order('quando', { ascending: false }).limit(200)),
        q(supabase.from('fin_config').select('pix_limite').eq('id', 1).maybeSingle()),
      ])
      setDados({ dias: dias ?? [], altosMes: altosMes ?? [], aConferir: aConferir ?? [], limite: Number(cfg?.pix_limite) || 100 })
      setErro(null)
    } catch (e) {
      setErro(faltaTabela(e) ? 'falta' : String(e?.message ?? e))
    }
  }, [mes, fim, local])

  useEffect(() => { carregar() }, [carregar])

  // tempo real: entra Pix novo ou alguém marca conferido → recarrega (agrupado, porque entram muitos Pix por minuto)
  useEffect(() => {
    if (!supabase || IS_DEMO || local) return
    const ch = supabase.channel('fin-pix')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'fin_pix' }, () => {
        clearTimeout(timer.current)
        timer.current = setTimeout(carregar, 4000)
      })
      .subscribe()
    return () => { clearTimeout(timer.current); supabase.removeChannel(ch) }
  }, [carregar, local])

  if (IS_DEMO || local) {
    return (
      <Card className="p-4 text-sm text-slate-400">
        <div className="font-semibold text-white mb-1">Pix da Kiwify</div>
        Depois de publicar, os Pix que entram na Conta Kiwify aparecem aqui sozinhos (a cada 5 minutos), e o Pix alto vai para o Telegram.
      </Card>
    )
  }
  if (erro === 'falta') {
    return (
      <Card className="p-4 text-sm text-slate-400">
        <div className="font-semibold text-white mb-1">Pix da Kiwify</div>
        Ainda não ligado: falta rodar o SQL <b>56_pix_kiwify.sql</b> no Supabase e publicar a função <b>kiwify-pix</b>.
      </Card>
    )
  }
  if (erro) return <Card className="p-4 text-sm text-red-300">Pix da Kiwify: {erro}</Card>
  if (!dados) return <Card className="p-4 text-sm text-slate-500">Pix da Kiwify: carregando…</Card>

  const totalMes = dados.dias.reduce((a, d) => a + Number(d.total), 0)
  const qtdMes = dados.dias.reduce((a, d) => a + d.qtd, 0)
  const dHoje = dados.dias.find((d) => d.dia === hoje())
  const lista = filtro === 'conferir' ? dados.aConferir : dados.altosMes

  const marcar = async (p) => {
    const conferido = !p.conferido
    const { data: u } = await supabase.auth.getUser()
    await q(supabase.from('fin_pix').update({ conferido, conferido_em: conferido ? new Date().toISOString() : null, conferido_por: conferido ? u?.user?.id ?? null : null }).eq('id', p.id))
    carregar()
  }

  return (
    <div className="space-y-3">
      <SectionTitle right={<Limite valor={dados.limite} onSalvo={carregar} />}>Pix da Kiwify</SectionTitle>

      <div className="grid gap-2 grid-cols-3">
        <Card className="p-3">
          <div className="text-xs text-slate-400">Pix no Mês</div>
          <div className="text-lg sm:text-xl font-bold tabular-nums text-emerald-300">{money(totalMes)}</div>
          <div className="text-[11px] text-slate-500 tabular-nums">{qtdMes.toLocaleString('pt-BR')} Pix</div>
        </Card>
        <Card className="p-3">
          <div className="text-xs text-slate-400">Hoje</div>
          <div className="text-lg sm:text-xl font-bold tabular-nums text-emerald-300">{money(dHoje?.total ?? 0)}</div>
          <div className="text-[11px] text-slate-500 tabular-nums">{(dHoje?.qtd ?? 0).toLocaleString('pt-BR')} Pix</div>
        </Card>
        <Card className={cx('p-3 cursor-pointer', dados.aConferir.length && 'ring-amber-500/50')} onClick={() => setFiltro('conferir')}>
          <div className="text-xs text-slate-400">Pix Altos a Conferir</div>
          <div className={cx('text-lg sm:text-xl font-bold tabular-nums', dados.aConferir.length ? 'text-amber-300' : 'text-slate-500')}>{dados.aConferir.length}</div>
          <div className="text-[11px] text-slate-500">a partir de {money(dados.limite)}</div>
        </Card>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {[['conferir', `A Conferir (${dados.aConferir.length})`], ['mes', `Pix Altos de ${fmtMonth(mes)} (${dados.altosMes.length})`]].map(([k, l]) => (
          <button key={k} onClick={() => setFiltro(k)}
            className={cx('rounded-lg px-2.5 py-1 text-xs ring-1', filtro === k ? 'bg-white text-black ring-white' : 'ring-white/10 text-slate-400 hover:bg-white/5')}>{l}</button>
        ))}
      </div>

      {!lista.length ? <Empty>{filtro === 'conferir' ? 'Nenhum Pix alto esperando conferência. ✓' : `Nenhum Pix alto em ${fmtMonth(mes)}.`}</Empty> : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-slate-400 border-b border-white/10">
              <tr><th className="text-left font-medium px-3 py-2">Quando</th><th className="text-left font-medium px-3 py-2">De Quem</th>
                <th className="text-right font-medium px-3 py-2">Valor</th><th className="text-left font-medium px-3 py-2">Situação</th></tr>
            </thead>
            <tbody>
              {lista.map((p) => (
                <tr key={p.id} className={cx('border-b border-white/5', !p.conferido && 'bg-amber-500/[.05]')}>
                  <td className="px-3 py-2 tabular-nums text-slate-400 whitespace-nowrap">{hora(p.quando)}</td>
                  <td className="px-3 py-2 min-w-[220px]">
                    <div className="truncate max-w-[380px]">{p.nome || 'Desconhecido'}</div>
                    <div className="text-[11px] text-slate-500">{[p.documento, p.banco, p.chave && 'chave ' + p.chave].filter(Boolean).join(' · ')}</div>
                    {p.e2e && <div className="text-[10px] text-slate-600 select-all">{p.e2e}</div>}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums font-semibold whitespace-nowrap text-amber-300">{money(p.valor)}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <Button size="sm" variant={p.conferido ? 'ghost' : 'warn'} onClick={() => marcar(p)} title={p.conferido && p.conferido_em ? 'Conferido em ' + hora(p.conferido_em) : 'Marcar como conferido'}>
                      {p.conferido ? '✓ Conferido' : 'Marcar Conferido'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {dados.dias.length > 0 && (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-slate-400 border-b border-white/10">
              <tr><th className="text-left font-medium px-3 py-2">Dia</th><th className="text-right font-medium px-3 py-2">Pix</th>
                <th className="text-right font-medium px-3 py-2">Recebido</th><th className="text-right font-medium px-3 py-2">Altos</th></tr>
            </thead>
            <tbody>
              {dados.dias.map((d) => (
                <FragmentoDia key={d.dia} d={d} aberto={diaAberto === d.dia} onClick={() => setDiaAberto(diaAberto === d.dia ? null : d.dia)} />
              ))}
            </tbody>
          </table>
        </Card>
      )}
      <p className="text-xs text-slate-500">
        A Central lê a Conta Kiwify a cada 5 minutos. Pix a partir do limite vai para o Telegram na hora; confira se foi intencional e, se foi engano, devolva pela Kiwify. Toque num dia para ver os Pix dele.
      </p>
    </div>
  )
}

function FragmentoDia({ d, aberto, onClick }) {
  const [pix, setPix] = useState(null)
  const [busca, setBusca] = useState('')
  useEffect(() => {
    if (!aberto || pix) return
    q(supabase.from('fin_pix').select('id, quando, valor, nome, banco, alto').eq('dia', d.dia).order('quando', { ascending: false }).limit(3000))
      .then(setPix).catch(() => setPix([]))
  }, [aberto, pix, d.dia])
  const filtrados = useMemo(() => {
    if (!pix) return []
    const b = busca.trim().toLowerCase()
    if (!b) return pix
    const v = parseMoney(b)
    return pix.filter((p) => p.nome.toLowerCase().includes(b) || (!Number.isNaN(v) && Math.abs(Number(p.valor) - v) < 0.005))
  }, [pix, busca])
  return (
    <>
      <tr className="border-b border-white/5 hover:bg-white/[.03] cursor-pointer" onClick={onClick}>
        <td className="px-3 py-2 tabular-nums text-slate-300 whitespace-nowrap">{aberto ? '▾ ' : '▸ '}{fmtDia(d.dia)}{d.dia === hoje() && <span className="text-sky-400"> · hoje</span>}</td>
        <td className="px-3 py-2 text-right tabular-nums text-slate-400">{d.qtd.toLocaleString('pt-BR')}</td>
        <td className="px-3 py-2 text-right tabular-nums font-medium text-emerald-300">{money(d.total)}</td>
        <td className={cx('px-3 py-2 text-right tabular-nums', d.altos ? 'text-amber-300' : 'text-slate-600')}>{d.altos}</td>
      </tr>
      {aberto && (
        <tr className="border-b border-white/5 bg-black/20">
          <td colSpan={4} className="px-3 py-2">
            {!pix ? <div className="text-xs text-slate-500">Carregando…</div> : (
              <>
                <Input placeholder="Buscar por nome ou valor (ex.: 9,90)" value={busca} onChange={(e) => setBusca(e.target.value)} className="mb-2 max-w-sm" />
                <div className="max-h-72 overflow-y-auto text-xs">
                  {filtrados.slice(0, 500).map((p) => (
                    <div key={p.id} className="flex gap-3 py-1 border-b border-white/5">
                      <span className="tabular-nums text-slate-500 w-12">{hora(p.quando).slice(-5)}</span>
                      <span className="flex-1 truncate text-slate-300">{p.nome || 'Desconhecido'}{p.banco && <span className="text-slate-600"> · {p.banco}</span>}</span>
                      <span className={cx('tabular-nums', p.alto ? 'text-amber-300 font-semibold' : 'text-emerald-300')}>{money(p.valor)}</span>
                    </div>
                  ))}
                  {filtrados.length > 500 && <div className="text-slate-500 py-1">… mais {filtrados.length - 500}. Use a busca.</div>}
                  {!filtrados.length && <div className="text-slate-500 py-1">Nenhum Pix.</div>}
                </div>
              </>
            )}
          </td>
        </tr>
      )}
    </>
  )
}

/** "Aviso a partir de R$ X": muda o limite do Pix alto (vale para os próximos Pix) */
function Limite({ valor, onSalvo }) {
  const [edit, setEdit] = useState(false)
  const [v, setV] = useState('')
  const salvar = async () => {
    const n = parseMoney(v)
    if (!(n > 0)) return setEdit(false)
    await q(supabase.from('fin_config').update({ pix_limite: n, updated_at: new Date().toISOString() }).eq('id', 1))
    setEdit(false); onSalvo()
  }
  if (!edit) return <button className="text-xs text-slate-400 hover:text-white" onClick={() => { setV(String(valor).replace('.', ',')); setEdit(true) }}>Aviso a partir de {money(valor)} ✎</button>
  return (
    <span className="flex items-center gap-1.5">
      <Input autoFocus value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && salvar()} className="w-24 !min-h-[32px] !py-1 text-xs" />
      <Button size="sm" variant="primary" onClick={salvar}>Salvar</Button>
    </span>
  )
}
