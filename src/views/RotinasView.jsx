// Tela "Saúde das Rotinas": cada rotina, robô e função mostra quando rodou, se deu certo e em qual máquina.
// Dados: src/lib/rotinas.js. Aviso no Telegram: função rotinas-vigia (supabase/painel/rotinas-vigia.ts).
import { useMemo, useState } from 'react'
import { useNow } from '../components/ChipTimer'
import { Badge, Button, Card, Empty, Field, Input, Modal, SectionTitle, Select, Toggle } from '../components/ui'
import { DIAS, esperadoTexto, PING_URL, SITUACOES, situacao, trechos, useRotinas } from '../lib/rotinas'
import { useStore } from '../lib/store'
import { cx, fmtAgo, fmtDateTime } from '../lib/utils'

const ONDES = ['Supabase', 'PC', 'Mac']

function useCopiar() {
  const { toast } = useStore()
  return async (txt, msg = 'Copiado') => {
    try { await navigator.clipboard.writeText(txt) } catch {
      const t = document.createElement('textarea'); t.value = txt; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove()
    }
    toast(msg + ' ✓')
  }
}

function Pill({ sit, className }) {
  const s = SITUACOES[sit]
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 whitespace-nowrap', s.cls, className)}>
      <span className={cx('h-1.5 w-1.5 rounded-full', s.dot)} />{s.curto ?? s.label}
    </span>
  )
}

const fmtDur = (ms) => (ms == null ? '' : ms < 1000 ? ms + ' ms' : ms < 120_000 ? Math.round(ms / 1000) + ' s' : Math.round(ms / 60_000) + ' min')

export default function RotinasView() {
  const { dados, erro, salvar, excluir, testar, conferir } = useRotinas()
  const { toast } = useStore()
  const now = useNow(30_000)
  const [aberta, setAberta] = useState(null)
  const [comoLigar, setComoLigar] = useState(false)
  const [filtro, setFiltro] = useState('')
  const [ocupado, setOcupado] = useState(false)

  const lista = useMemo(() => {
    if (!dados) return []
    const erros24 = {}
    const desde = now - 24 * 3600_000
    for (const e of dados.execucoes) if (!e.ok && new Date(e.created_at).getTime() >= desde) erros24[e.rotina] = (erros24[e.rotina] ?? 0) + (e.vezes ?? 1)
    return dados.rotinas
      .map((r) => ({ ...r, sit: situacao(r, now), erros24: erros24[r.chave] ?? 0, silenciada: r.silenciar_ate && new Date(r.silenciar_ate).getTime() > now }))
      .sort((a, b) => SITUACOES[a.sit].ordem - SITUACOES[b.sit].ordem || (a.nome || a.chave).localeCompare(b.nome || b.chave, 'pt-BR'))
  }, [dados, now])

  const maquinas = useMemo(() => {
    const m = {}
    for (const r of lista) {
      const nome = r.ultima_maquina || r.maquina
      if (!nome || nome === 'Supabase' || nome === 'Central (Teste)') continue
      const x = (m[nome] ??= { nome, ultima: null, total: 0, ruins: 0 })
      x.total++
      if (r.sit === 'erro' || r.sit === 'atrasada') x.ruins++
      if (r.ultima_em && (!x.ultima || r.ultima_em > x.ultima)) x.ultima = r.ultima_em
    }
    return Object.values(m).sort((a, b) => a.nome.localeCompare(b.nome))
  }, [lista])

  if (erro) return <Empty>Não deu para carregar as rotinas: {erro}</Empty>
  if (!dados) return <Empty>Carregando…</Empty>

  const conta = lista.reduce((c, r) => ({ ...c, [r.sit]: (c[r.sit] ?? 0) + 1 }), {})
  const vigia = lista.find((r) => r.chave === 'rotinas-vigia')
  const vigiaParada = !dados.previa && (!vigia?.ultima_em || now - new Date(vigia.ultima_em).getTime() > 20 * 60_000)
  const grupos = [...ONDES, 'Outras'].map((o) => [o, lista.filter((r) => (ONDES.includes(r.onde) ? r.onde : 'Outras') === o && (!filtro || r.sit === filtro))]).filter(([, l]) => l.length)
  const rotinaAberta = aberta && lista.find((r) => r.chave === aberta)

  async function rodar(fn, okMsg) {
    setOcupado(true)
    try { const r = await fn(); toast(okMsg(r)) } catch (e) { toast(e.message || String(e), 'err', 7000) } finally { setOcupado(false) }
  }

  return (
    <div className="space-y-4">
      {dados.previa && (
        <div className="rounded-xl bg-amber-400/10 ring-1 ring-amber-400/40 px-4 py-3 text-sm text-amber-100">
          <b>Prévia com exemplos.</b> {dados.faltaSql ? 'Falta rodar o SQL 54 (supabase/sql/54_saude_rotinas.sql) no Supabase.' : 'No modo demonstração os dados são de exemplo.'} Depois disso, esta tela mostra as rotinas de verdade.
        </div>
      )}
      {vigiaParada && (
        <div className="rounded-xl bg-red-500/10 ring-1 ring-red-500/40 px-4 py-3 text-sm text-red-100">
          <b>A vigia não está rodando</b>, então ninguém recebe aviso no Telegram. Publique a função <b>rotinas-vigia</b> e rode o SQL 55. {vigia?.ultima_em && <>Última volta: {fmtAgo(vigia.ultima_em)}.</>}
        </div>
      )}

      {/* ---------- resumo */}
      <div className="flex flex-wrap items-center gap-2">
        {['erro', 'atrasada', 'ok', 'aguardando', 'pausada'].map((k) => (
          <button key={k} onClick={() => setFiltro((f) => (f === k ? '' : k))}
            className={cx('flex items-center gap-2 rounded-xl px-3 py-2 text-sm ring-1 transition', filtro === k ? 'bg-white text-black ring-white font-semibold' : 'ring-white/10 text-slate-300 hover:bg-white/5')}>
            <span className={cx('h-2 w-2 rounded-full', SITUACOES[k].dot)} />{SITUACOES[k].curto ?? SITUACOES[k].label}
            <span className={cx('rounded-full px-1.5 text-xs tabular-nums', filtro === k ? 'bg-black/10' : (k === 'erro' || k === 'atrasada') && conta[k] ? 'bg-red-500 text-white' : 'bg-white/10')}>{conta[k] ?? 0}</span>
          </button>
        ))}
        <div className="flex-1" />
        <Button size="sm" disabled={ocupado} onClick={() => rodar(conferir, (r) => r?.avisos ? `Vigia rodou: ${r.avisos} aviso(s) no Telegram` : 'Vigia rodou: nada novo para avisar')}>Conferir Agora</Button>
        <Button size="sm" variant="primary" onClick={() => setComoLigar(true)}>Como Ligar uma Rotina</Button>
      </div>

      {/* ---------- máquinas */}
      {maquinas.length > 0 && (
        <div>
          <SectionTitle>Máquinas</SectionTitle>
          <div className="grid gap-2 grid-cols-[repeat(auto-fill,minmax(210px,1fr))]">
            {maquinas.map((m) => {
              const silencio = m.ultima ? now - new Date(m.ultima).getTime() : Infinity
              const cor = m.ruins ? 'bg-red-500' : silencio > 6 * 3600_000 ? 'bg-amber-400' : 'bg-emerald-500'
              return (
                <Card key={m.nome} className="px-3 py-2.5">
                  <div className="flex items-center gap-2 font-medium"><span className={cx('h-2.5 w-2.5 rounded-full', cor)} />{m.nome}</div>
                  <div className="text-xs text-slate-400 mt-1">
                    {m.ultima ? <>Último sinal {fmtAgo(m.ultima)}</> : 'Nenhum sinal ainda'} · {m.total} rotina{m.total === 1 ? '' : 's'}
                    {m.ruins > 0 && <span className="text-red-300"> · {m.ruins} com problema</span>}
                  </div>
                </Card>
              )
            })}
          </div>
        </div>
      )}

      {/* ---------- rotinas por lugar */}
      {grupos.length === 0 && <Empty>Nenhuma rotina {filtro ? 'nessa situação' : 'registrada ainda'}.</Empty>}
      {grupos.map(([onde, itens]) => (
        <div key={onde}>
          <SectionTitle>{onde === 'Supabase' ? 'No Supabase da Central' : onde === 'PC' ? 'No PC' : onde === 'Mac' ? 'No Mac' : 'Outras'}</SectionTitle>
          <Card className="divide-y divide-white/5">
            {itens.map((r) => (
              <button key={r.chave} onClick={() => setAberta(r.chave)} className="w-full text-left px-3 py-2.5 hover:bg-white/[.03] flex flex-wrap items-center gap-x-3 gap-y-1">
                <div className="min-w-[180px] flex-1">
                  <div className="font-medium flex items-center gap-2">{r.nome || r.chave}{r.silenciada && <span title="Silenciada">🔕</span>}</div>
                  <div className="text-xs text-slate-500">{esperadoTexto(r)}{r.maquina && r.maquina !== 'Supabase' && <> · {r.maquina}</>}</div>
                </div>
                <div className="text-xs text-slate-400 min-w-[150px]">
                  {r.ultima_em ? <>Rodou {fmtAgo(r.ultima_em)} <span className="text-slate-600">({fmtDateTime(r.ultima_em)})</span></> : 'Ainda não registrou'}
                  {r.sit === 'erro' && r.ultima_msg && <div className="text-red-300 truncate max-w-[320px]">{r.ultima_msg}</div>}
                </div>
                {r.erros24 > 0 && <Badge tone="red">{r.erros24} erro{r.erros24 === 1 ? '' : 's'} em 24 h</Badge>}
                <Pill sit={r.sit} />
              </button>
            ))}
          </Card>
        </div>
      ))}

      <p className="text-xs text-slate-500">
        A vigia confere a cada 5 minutos e avisa no grupo do Telegram quando uma rotina dá erro ou não roda no horário, lembra a cada 24 h se continuar, e avisa quando volta ao normal.
        As funções do Supabase registram sozinhas; as rotinas do PC e do Mac precisam do trecho de "Como Ligar uma Rotina".
      </p>

      {rotinaAberta && <Detalhe r={rotinaAberta} dados={dados} onClose={() => setAberta(null)} salvar={salvar} excluir={excluir} />}
      <ComoLigar open={comoLigar} onClose={() => setComoLigar(false)} segredo={dados.segredo} testar={() => rodar(() => testar('teste-da-central'), () => 'Registro de teste gravado: aparece como "teste-da-central"')} ocupado={ocupado} />
    </div>
  )
}

// ------------------------------------------------------------------------------------------- detalhe
function Detalhe({ r, dados, onClose, salvar, excluir }) {
  const { toast } = useStore()
  const copiar = useCopiar()
  const [f, setF] = useState(() => ({
    nome: r.nome || '', descricao: r.descricao || '', onde: r.onde || '', maquina: r.maquina || '',
    modo: r.a_cada_min ? 'intervalo' : r.horarios?.length ? 'horarios' : 'nenhum',
    a_cada_min: r.a_cada_min ?? 30, horarios: (r.horarios ?? []).join(', '), dias: r.dias ?? [], tolerancia_min: r.tolerancia_min ?? 15, vigiar: r.vigiar,
  }))
  const [salvando, setSalvando] = useState(false)
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e?.target ? e.target.value : e }))
  const execs = dados.execucoes.filter((e) => e.rotina === r.chave).slice(0, 40)
  const t = trechos(dados.segredo, r.chave, r.maquina && r.maquina !== 'Supabase' ? r.maquina : 'PC-Vinicius')

  async function gravar() {
    const horarios = f.horarios.split(/[\s,;]+/).map((h) => h.trim()).filter(Boolean)
    if (f.modo === 'horarios' && (!horarios.length || horarios.some((h) => !/^\d{1,2}:\d{2}$/.test(h)))) return toast('Escreva os horários assim: 07:40, 18:00', 'err')
    setSalvando(true)
    try {
      await salvar(r.chave, {
        nome: f.nome.trim() || r.chave, descricao: f.descricao.trim() || null, onde: f.onde || null, maquina: f.maquina.trim() || null,
        a_cada_min: f.modo === 'intervalo' ? Math.max(1, Number(f.a_cada_min) || 1) : null,
        horarios: f.modo === 'horarios' ? horarios.map((h) => h.padStart(5, '0')) : null,
        dias: f.modo === 'horarios' && f.dias.length && f.dias.length < 7 ? f.dias : null,
        tolerancia_min: Math.max(0, Number(f.tolerancia_min) || 0), vigiar: f.vigiar,
      })
      toast('Rotina salva')
      onClose()
    } catch (e) { toast(e.message || String(e), 'err', 6000) } finally { setSalvando(false) }
  }
  const silenciar = async (horas) => {
    try { await salvar(r.chave, { silenciar_ate: horas ? new Date(Date.now() + horas * 3600_000).toISOString() : null }); toast(horas ? `Sem aviso no Telegram por ${horas} h` : 'Avisos de volta') } catch (e) { toast(e.message, 'err') }
  }

  return (
    <Modal open onClose={onClose} wide title={r.nome || r.chave}
      footer={<>
        <Button variant="danger" size="sm" className="mr-auto" onClick={async () => { if (confirm('Apagar esta rotina e o histórico dela da tela? Se ela mandar registro de novo, volta a aparecer.')) { await excluir(r.chave); onClose() } }}>Apagar</Button>
        <Button onClick={onClose}>Fechar</Button>
        <Button variant="primary" disabled={salvando} onClick={gravar}>{salvando ? 'Salvando…' : 'Salvar'}</Button>
      </>}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Pill sit={r.sit} />
          <span className="text-slate-400">Código: <code className="text-slate-200">{r.chave}</code></span>
          {r.silenciada
            ? <><Badge tone="amber">🔕 Sem aviso até {fmtDateTime(r.silenciar_ate)}</Badge><Button size="sm" onClick={() => silenciar(0)}>Voltar a Avisar</Button></>
            : <><Button size="sm" onClick={() => silenciar(24)}>Silenciar 24 h</Button><Button size="sm" onClick={() => silenciar(24 * 7)}>Silenciar 7 Dias</Button></>}
        </div>
        {r.sit === 'erro' && r.ultima_msg && <div className="rounded-xl bg-red-500/10 ring-1 ring-red-500/30 px-3 py-2 text-sm text-red-100 break-words">{r.ultima_msg}</div>}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nome"><Input value={f.nome} onChange={set('nome')} /></Field>
          <Field label="Máquina" hint="Onde ela deveria rodar (PC-Vinicius, Mac…)"><Input value={f.maquina} onChange={set('maquina')} /></Field>
          <Field label="Onde Fica"><Select value={f.onde} onChange={set('onde')} options={[{ value: '', label: 'Outras' }, ...ONDES]} /></Field>
          <Field label="Quando Deveria Rodar">
            <Select value={f.modo} onChange={set('modo')} options={[{ value: 'intervalo', label: 'A Cada X Minutos' }, { value: 'horarios', label: 'Em Horários do Dia' }, { value: 'nenhum', label: 'Sem Horário (Só Avisa Erro)' }]} />
          </Field>
          {f.modo === 'intervalo' && <Field label="A Cada (Minutos)"><Input type="number" min={1} value={f.a_cada_min} onChange={set('a_cada_min')} /></Field>}
          {f.modo === 'horarios' && <Field label="Horários (São Paulo)" hint="Separe com vírgula: 07:40, 18:00"><Input value={f.horarios} onChange={set('horarios')} placeholder="07:40" /></Field>}
          {f.modo !== 'nenhum' && <Field label="Tolerância (Minutos)" hint="Quanto atraso aceitar antes de avisar"><Input type="number" min={0} value={f.tolerancia_min} onChange={set('tolerancia_min')} /></Field>}
          {f.modo === 'horarios' && (
            <Field label="Dias" hint="Nenhum marcado = todos os dias">
              <div className="flex flex-wrap gap-1">
                {DIAS.map((d, i) => {
                  const on = f.dias.includes(i)
                  return <button key={d} type="button" onClick={() => setF((x) => ({ ...x, dias: on ? x.dias.filter((y) => y !== i) : [...x.dias, i] }))}
                    className={cx('rounded-lg px-2 py-1 text-xs ring-1', on ? 'bg-white text-black ring-white' : 'ring-white/10 text-slate-400')}>{d}</button>
                })}
              </div>
            </Field>
          )}
          <Field label="Descrição" className="sm:col-span-2"><Input value={f.descricao} onChange={set('descricao')} /></Field>
          <div className="sm:col-span-2"><Toggle checked={f.vigiar} onChange={(v) => setF((x) => ({ ...x, vigiar: v }))} label="Vigiar esta rotina (avisar no Telegram se der erro ou atrasar)" /></div>
        </div>

        <div>
          <SectionTitle>Últimas Execuções</SectionTitle>
          {execs.length === 0 ? <p className="text-sm text-slate-500">Nenhum registro nos últimos 7 dias.</p> : (
            <div className="rounded-xl ring-1 ring-white/10 divide-y divide-white/5 text-sm max-h-72 overflow-y-auto">
              {execs.map((e) => (
                <div key={e.id} className="px-3 py-2 flex flex-wrap gap-x-3 gap-y-0.5 items-baseline">
                  <span className={e.ok ? 'text-emerald-400' : 'text-red-400'}>{e.ok ? '✓' : '✗'}</span>
                  <span className="tabular-nums text-slate-300">{fmtDateTime(e.created_at)}{e.vezes > 1 && <> até {fmtDateTime(e.ate)} <span className="text-slate-500">({e.vezes} vezes)</span></>}</span>
                  {e.maquina && <span className="text-xs text-slate-500">{e.maquina}</span>}
                  {e.duracao_ms != null && <span className="text-xs text-slate-500">{fmtDur(e.duracao_ms)}</span>}
                  {e.mensagem && <span className={cx('basis-full text-xs break-words', e.ok ? 'text-slate-500' : 'text-red-300')}>{String(e.mensagem).slice(0, 300)}</span>}
                </div>
              ))}
            </div>
          )}
        </div>

        {r.onde !== 'Supabase' && (
          <div>
            <SectionTitle right={<Button size="sm" onClick={() => copiar(t.prompt, 'Texto copiado')}>Copiar</Button>}>Texto para o Fim do Prompt da Rotina do Claude</SectionTitle>
            <pre className="rounded-xl bg-black/40 ring-1 ring-white/10 p-3 text-[11px] text-slate-300 whitespace-pre-wrap break-all">{t.prompt}</pre>
          </div>
        )}
      </div>
    </Modal>
  )
}

// ------------------------------------------------------------------------------------------- como ligar
function ComoLigar({ open, onClose, segredo, testar, ocupado }) {
  const copiar = useCopiar()
  const [rotina, setRotina] = useState('cambio-do-dia')
  const [tipo, setTipo] = useState('prompt')
  if (!open) return null
  const chave = rotina.trim().toLowerCase().replace(/\s+/g, '-') || 'nome-da-rotina'
  const t = trechos(segredo, chave)
  const TIPOS = [
    ['prompt', 'Rotina do Claude', 'Cole no fim do prompt da rotina agendada do Claude (PC ou Mac). O Claude roda o comando ao terminar.'],
    ['powershell', 'PowerShell (Windows)', 'Para scripts .ps1 ou tarefas do Windows.'],
    ['bash', 'Terminal (Mac)', 'Para scripts .sh ou tarefas do Mac.'],
    ['node', 'Node (servidor.js)', 'Para o servidor local do Copiloto e outros programas em Node.'],
    ['agendador', 'Sinal de Vida do PC', 'Cole no PowerShell do PC uma vez: cria uma tarefa do Windows que avisa a cada 15 min que o PC está ligado. Use a rotina pc-vinicius-ligado.'],
    ['link', 'Link Simples', 'Abrir este endereço já registra que rodou. Serve para qualquer coisa que consiga abrir um link.'],
    ['sql', 'Dentro do Supabase', 'Para funções do banco. As funções chamadas pelo cron da Central já registram sozinhas.'],
  ]
  const atual = TIPOS.find(([k]) => k === tipo)
  return (
    <Modal open onClose={onClose} wide title="Como Ligar uma Rotina"
      footer={<><Button disabled={ocupado} onClick={testar}>Enviar Registro de Teste</Button><Button variant="primary" onClick={onClose}>Fechar</Button></>}>
      <div className="space-y-4 text-sm">
        <p className="text-slate-300">Cada rotina, ao terminar, chama o endereço da Central dizendo se deu certo. Se ela não chamar no horário, ou chamar com erro, a vigia avisa no Telegram.</p>
        {!segredo && <div className="rounded-xl bg-amber-400/10 ring-1 ring-amber-400/40 px-3 py-2 text-amber-100">O segredo aparece aqui depois que o SQL 54 for rodado. Por enquanto os trechos mostram SEGREDO no lugar dele.</div>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Código da Rotina" hint="Use letras minúsculas e hífen. Cada rotina tem o seu."><Input value={rotina} onChange={(e) => setRotina(e.target.value)} /></Field>
          <Field label="Endereço">
            <div className="flex gap-2"><Input readOnly value={PING_URL} /><Button size="sm" onClick={() => copiar(PING_URL, 'Endereço copiado')}>Copiar</Button></div>
          </Field>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {TIPOS.map(([k, l]) => (
            <button key={k} onClick={() => setTipo(k)} className={cx('rounded-full px-3 py-1.5 text-xs ring-1', tipo === k ? 'bg-white text-black ring-white font-semibold' : 'ring-white/10 text-slate-400 hover:text-slate-200')}>{l}</button>
          ))}
        </div>
        <p className="text-slate-400">{atual[2]}</p>
        <div className="relative">
          <pre className="rounded-xl bg-black/40 ring-1 ring-white/10 p-3 pr-20 text-[11px] text-slate-300 whitespace-pre-wrap break-all">{t[tipo]}</pre>
          <Button size="sm" className="absolute top-2 right-2" onClick={() => copiar(t[tipo], 'Trecho copiado')}>Copiar</Button>
        </div>
        <p className="text-xs text-slate-500">Para dizer que deu errado, troque <code>ok</code> para falso ($false, false ou ok=0) e ponha o motivo em <code>mensagem</code>. Rotina nova aparece sozinha na lista: depois é só clicar nela e dizer o horário em que deveria rodar. O segredo é da equipe: não coloque em nada público.</p>
      </div>
    </Modal>
  )
}
