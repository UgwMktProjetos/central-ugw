// Aba "Erros do Leona": cada erro que o fluxo do Leona avisa (tipo, valor, funil, lead) aparece aqui na hora.
import { useMemo, useState } from 'react'
import { useNow } from '../components/ChipTimer'
import Legenda from '../components/Legenda'
import { Button, Card, Empty, Select } from '../components/ui'
import { CATEGORIAS, categoriaDe, corTipo, LEONA_ERRO_HEADER, LEONA_ERRO_URL, nomeTipo, useLeonaErros, variavelVazia } from '../lib/leonaErros'
import { useStore } from '../lib/store'
import { cx, fmtAgo, fmtDateTime, fmtMoney, fmtPhone } from '../lib/utils'

const EXEMPLO = `{
  "tipo": "pagamento_recusado",
  "valor": 97.00,
  "funil": "MELHORA DE FUNIL",
  "nome": "{{nome da lead}}",
  "telefone": "{{telefone da lead}}"
}`

// telefone da lead: México (+52) no formato de lá; o resto como no app
function fmtLead(t) {
  const d = String(t ?? '').replace(/D/g, '')
  if (d.startsWith('52') && d.length >= 12) { const n = d.slice(-10); return '+52 ' + n.slice(0, 2) + ' ' + n.slice(2, 6) + ' ' + n.slice(6) }
  return fmtPhone(d)
}

function useCopiar() {
  const { toast } = useStore()
  return async (txt, msg = 'Copiado') => {
    try { await navigator.clipboard.writeText(txt) } catch {
      const t = document.createElement('textarea'); t.value = txt; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove()
    }
    toast(msg + ' ✓')
  }
}

export default function LeonaErrosView() {
  const { lista, act, local } = useLeonaErros()
  const now = useNow(30_000)
  const copiar = useCopiar()
  const { toast } = useStore()
  const [funil, setFunil] = useState('')
  const [soNovos, setSoNovos] = useState(false)
  const [comoLigar, setComoLigar] = useState(false)
  const [menu, setMenu] = useState(false)
  const [cat, setCat] = useState('')
  const [testando, setTestando] = useState(false)
  const [aberto, setAberto] = useState(null)

  const contaCat = useMemo(() => { const c = {}; for (const e of lista ?? []) { const k = categoriaDe(e.tipo).key; c[k] = (c[k] ?? 0) + 1 } return c }, [lista])
  const funis = useMemo(() => [...new Set((lista ?? []).map((e) => e.funil).filter(Boolean))].sort(), [lista])
  if (!lista) return <Empty>Carregando…</Empty>

  let itens = lista
  if (cat) itens = itens.filter((e) => categoriaDe(e.tipo).key === cat)
  if (funil) itens = itens.filter((e) => e.funil === funil)
  if (soNovos) itens = itens.filter((e) => !e.visto)

  const hoje = new Date(); hoje.setHours(0, 0, 0, 0)
  const deHoje = lista.filter((e) => new Date(e.created_at) >= hoje && !e.teste)
  const naoVistos = lista.filter((e) => !e.visto)
  const valorHoje = deHoje.reduce((s, e) => s + (Number(e.valor) || 0), 0)

  const testar = async () => {
    setTestando(true)
    try {
      const r = await act.testar()
      // diz se o Telegram foi junto
      if (r?.ok) toast(r.telegram ? 'Teste enviado: chegou aqui e no Telegram' : local ? 'Teste enviado (prévia: só aqui)' : 'Teste chegou aqui, mas o Telegram não foi (confira o grupo em Ajustes)', r.telegram || local ? 'ok' : 'warn', 6000)
    } catch { /* o erro já aparece no aviso */ } finally { setTestando(false) }
  }

  return (
    <div className="space-y-4">
      {local && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-amber-200">
          <span className="rounded-md bg-amber-400/10 ring-1 ring-amber-400/30 px-2 py-1">Prévia com exemplos: o Leona ainda não está ligado aqui.</span>
          <button className="text-slate-400 hover:text-white" onClick={act.resetPrevia}>↺ Zerar prévia</button>
        </div>
      )}

      <div className="grid gap-2 grid-cols-2 sm:max-w-md">
        <Stat label="Não Vistos" value={naoVistos.length} cls={naoVistos.length ? 'text-red-300' : ''} />
        <Stat label="Valor Envolvido Hoje" value={fmtMoney(valorHoje)} sub={`${deHoje.length} ${deHoje.length === 1 ? 'erro' : 'erros'} hoje`} />
      </div>

      <Legenda itens={CATEGORIAS} ativo={cat} onAtivo={setCat} conta={contaCat} />

      <div className="flex flex-wrap gap-2 items-center">
        {funis.length > 1 && <div className="w-full sm:w-52"><Select value={funil} onChange={(e) => setFunil(e.target.value)} options={[{ value: '', label: 'Todos os funis' }, ...funis.map((f) => ({ value: f, label: f }))]} /></div>}
        <button onClick={() => setSoNovos((v) => !v)} className={cx('rounded-lg px-2.5 py-1.5 text-xs ring-1', soNovos ? 'bg-red-500 text-white ring-red-500' : 'ring-white/10 text-slate-400 hover:bg-white/5')}>● Só não vistos</button>
        <div className="relative flex gap-2 ml-auto">
          {naoVistos.length > 0 && <Button variant="ghost" onClick={() => act.marcarVisto(naoVistos.map((e) => e.id))}>✓ Marcar todos como vistos</Button>}
          <Button variant="ghost" onClick={() => setMenu((v) => !v)} aria-label="Mais opções" title="Mais opções">⋯</Button>
          {menu && (
            <div className="absolute right-0 top-full mt-1 z-20 w-56 rounded-xl bg-neutral-900 ring-1 ring-white/15 p-1 shadow-xl text-sm">
              <button className="w-full text-left rounded-lg px-3 py-2 hover:bg-white/5" onClick={() => { setComoLigar((v) => !v); setMenu(false) }}>🔌 Como ligar o Leona</button>
              <button className="w-full text-left rounded-lg px-3 py-2 hover:bg-white/5 disabled:opacity-50" disabled={testando} onClick={() => { testar(); setMenu(false) }}>{testando ? 'Enviando…' : '⚡ Enviar aviso de teste'}</button>
            </div>
          )}
        </div>
      </div>

      {comoLigar && (
        <Card className="p-4 space-y-3 text-sm">
          <div className="font-semibold">Como ligar o Leona à Central</div>
          <p className="text-slate-400 text-xs">No bloco de webhook (requisição HTTP) de cada erro do fluxo, preencha:</p>
          <Linha label="Método" valor="POST" />
          <Linha label="URL" valor={LEONA_ERRO_URL} copiar={copiar} />
          <Linha label="Cabeçalho" valor={LEONA_ERRO_HEADER} copiar={copiar} sub="Valor: a chave secreta (a mesma salva no Supabase como LEONA_ERRO_SECRET)." />
          <Linha label="Content-Type" valor="application/json" />
          <div>
            <div className="text-xs text-slate-400 mb-1 flex items-center gap-2">Corpo (JSON) <button className="text-sky-300 hover:underline" onClick={() => copiar(EXEMPLO, 'Modelo copiado')}>Copiar</button></div>
            <pre className="rounded-lg bg-black/40 ring-1 ring-white/10 p-3 text-xs overflow-x-auto">{EXEMPLO}</pre>
            <p className="text-xs text-slate-500 mt-1">Troque o “tipo” em cada erro (por exemplo, pagamento_recusado ou pix_expirado). Só o “tipo” é obrigatório; campos extras também ficam guardados.</p>
          </div>
        </Card>
      )}

      {!itens.length ? <Empty>{lista.length ? 'Nenhum erro com esse filtro.' : 'Nenhum erro do Leona ainda. 🎉'}</Empty> : (
        <div className="space-y-2">
          {itens.map((e) => (
            <Card key={e.id} className={cx('p-3 border-l-4', e.visto ? 'border-white/10 opacity-70' : 'border-red-500')}>
              <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5">
                <span className={cx('rounded-md px-2 py-0.5 text-xs font-semibold ring-1', corTipo(e.tipo))} title={categoriaDe(e.tipo).label + ': ' + categoriaDe(e.tipo).porque}>{nomeTipo(e.tipo)}</span>
                {e.teste && <span className="rounded-md px-1.5 py-0.5 text-[10px] ring-1 ring-white/20 text-slate-400">TESTE</span>}
                {e.valor != null && <span className="font-semibold tabular-nums">{fmtMoney(e.valor)}</span>}
                {e.funil && <span className="text-xs text-slate-400">🎯 {e.funil}</span>}
                <span className="ml-auto text-xs text-slate-500" title={fmtDateTime(e.created_at)}>{fmtAgo(e.created_at, now)}</span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                {e.nome && !variavelVazia(e.nome) && <span>👤 {e.nome}</span>}
                {[e.nome, e.dados?.nome, e.telefone, e.dados?.telefone].some(variavelVazia) && (
                  <span className="text-xs text-amber-300" title="O Leona mandou o nome da variável em vez do valor. Confira como a variável é escrita no Leona.">⚠ O Leona não preencheu {[e.dados?.nome, e.dados?.telefone].filter(variavelVazia).join(' e ') || 'a lead'}</span>
                )}
                {e.telefone && !variavelVazia(e.telefone) && <>
                  <button className="font-mono text-xs text-slate-300 hover:text-sky-300" title="Copiar telefone" onClick={() => copiar(e.telefone, 'Telefone copiado')}>{fmtLead(e.telefone)} ⧉</button>
                  <a className="text-xs text-green-300 hover:underline" href={`https://wa.me/${e.telefone}`} target="_blank" rel="noreferrer">Abrir no WhatsApp ↗</a>
                </>}
                <span className="ml-auto flex items-center gap-2 text-xs">
                  {e.telegram_ok === false && !e.teste && <span className="text-amber-300" title="O aviso não saiu no Telegram">✈ Não foi para o Telegram</span>}
                  <button className="text-slate-400 hover:text-white" onClick={() => setAberto(aberto === e.id ? null : e.id)}>{aberto === e.id ? 'Fechar' : 'Detalhes'}</button>
                  {e.visto
                    ? <button className="text-slate-500 hover:text-white" title={e.visto_por ? `Visto por ${e.visto_por}` : ''} onClick={() => act.marcarVisto([e.id], false)}>✓ Visto{e.visto_por ? ` · ${e.visto_por}` : ''}</button>
                    : <Button size="sm" onClick={() => act.marcarVisto([e.id])}>✓ Visto</Button>}
                </span>
              </div>
              {aberto === e.id && (
                <div className="mt-2 space-y-2">
                  <pre className="rounded-lg bg-black/40 ring-1 ring-white/10 p-2 text-[11px] overflow-x-auto">{JSON.stringify(e.dados ?? {}, null, 2)}</pre>
                  <button className="text-xs text-red-300 hover:underline" onClick={() => window.confirm('Apagar este aviso?') && act.excluir(e.id)}>Apagar aviso</button>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}

function Stat({ label, value, sub, cls }) {
  return (
    <Card className="p-3">
      <div className="text-[11px] uppercase tracking-wider text-slate-500">{label}</div>
      <div className={cx('text-xl font-semibold mt-0.5 tabular-nums', cls)}>{value}</div>
      {sub && <div className="text-[11px] text-slate-500 truncate">{sub}</div>}
    </Card>
  )
}

function Linha({ label, valor, copiar, sub }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3">
      <span className="w-28 text-xs text-slate-400">{label}</span>
      <code className="text-xs bg-black/40 ring-1 ring-white/10 rounded px-2 py-1 break-all">{valor}</code>
      {copiar && <button className="text-xs text-sky-300 hover:underline" onClick={() => copiar(valor, label + ' copiado')}>Copiar</button>}
      {sub && <span className="basis-full text-[11px] text-slate-500 ml-[124px]">{sub}</span>}
    </div>
  )
}
