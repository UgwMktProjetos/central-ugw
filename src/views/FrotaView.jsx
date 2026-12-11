// Frota de Aparelhos: cada celular, seus perfis de WhatsApp e o chip de cada perfil, ligado aos chips da Central.
// Mostra quem precisa reconectar (chip caído ou perfil sem abrir há quase 14 dias). Cadastro e edição à mão
// aqui; o Claude com o cabo ligado atualiza pela função frota_importar (botão Atualizar pelo Claude).
import { useEffect, useMemo, useState } from 'react'
import { useFlows } from '../components/flows'
import { Badge, Button, Card, Empty, Field, Input, Modal, Select, StatusPill, Textarea, Toggle } from '../components/ui'
import { APP, DIAS_AVISO, DIAS_LIMITE, labelDe, ROOT, SITUACAO, TIPO, useFrota } from '../lib/frota'
import { supabase } from '../lib/backendSupabase'
import { baseStatus } from '../lib/constants'
import { useStore } from '../lib/store'
import { cx, fmtAgo, fmtDateTime, fmtPhone } from '../lib/utils'

const chipNome = (c) => (c ? c.nickname || fmtPhone(c.number) : '')

export default function FrotaView() {
  const { frota, act, local, semTabela } = useFrota()
  const [filtro, setFiltro] = useState('todos')
  const [busca, setBusca] = useState('')
  const [editAp, setEditAp] = useState(null)
  const [editPf, setEditPf] = useState(null)
  const [claude, setClaude] = useState(false)

  if (!frota) return <Empty>Carregando a frota…</Empty>

  const b = busca.trim().toLowerCase()
  const bate = (p) => !b || [p.nome, p.chip?.nickname, p.chip?.number, p.aparelho.modelo, p.aparelho.codigo].some((v) => (v ?? '').toLowerCase().includes(b))
  const perfilVisivel = (p) => bate(p) && (filtro === 'todos' || (filtro === 'reconectar' && p.alerta?.nivel >= 1) || (filtro === 'semchip' && !p.chip) || (filtro === 'leona' && p.leonaAtivo))
  const aparelhos = frota.aparelhos
    .map((a) => ({ ...a, visiveis: a.perfis.filter((p) => perfilVisivel({ ...p, aparelho: a })) }))
    .filter((a) => a.visiveis.length || (filtro === 'todos' && (!b || [a.modelo, a.codigo].some((v) => v.toLowerCase().includes(b)))))

  const comChip = frota.perfis.filter((p) => p.chip).length
  const urgentes = frota.reconectar.filter((p) => p.alerta.nivel === 2).length

  return (
    <div className="space-y-4">
      {(local || semTabela) && (
        <div className="rounded-xl bg-amber-400/10 ring-1 ring-amber-400/40 px-4 py-3 text-sm text-amber-100">
          {semTabela
            ? <>A Frota ainda não está no banco: rode os scripts <b>52_frota_aparelhos.sql</b> e <b>53_frota_importar.sql</b> no Supabase (SQL Editor). Até lá, o que você editar fica só neste navegador.</>
            : <>Modo demonstração: a frota fica só neste navegador.</>}
        </div>
      )}

      {/* resumo */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <Resumo n={frota.aparelhos.length} label="Aparelhos" sub={`${frota.aparelhos.filter((a) => a.situacao !== 'ok').length} com aviso`} />
        <Resumo n={frota.perfis.length} label="Perfis de WhatsApp" sub={`${comChip} com chip · ${frota.perfis.length - comChip} sem chip`} />
        <Resumo n={frota.reconectar.length} label="Precisam Reconectar" sub={urgentes ? `${urgentes} já agora` : 'nenhum urgente'} tone={urgentes ? 'red' : frota.reconectar.length ? 'amber' : null} onClick={() => setFiltro('reconectar')} />
        <Resumo n={frota.naLeona.length} label="Na Leona: Não Abrir" sub="WhatsApp conectado na Leona" tone={frota.naLeona.length ? 'red' : null} onClick={() => setFiltro('leona')} />
      </div>

      {/* quem precisa reconectar */}
      {frota.reconectar.length > 0 && (
        <Card className="p-3 ring-red-500/30">
          <div className="flex items-center justify-between gap-2 mb-2">
            <h3 className="text-sm font-semibold text-red-200">⚠ Precisa Reconectar</h3>
            <span className="text-[11px] text-slate-500">Chip caído na Central, ou perfil fora da Leona sem uso há {DIAS_AVISO}+ dias (com {DIAS_LIMITE} o WhatsApp desconecta).</span>
          </div>
          <div className="divide-y divide-white/5">
            {frota.reconectar.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center gap-2 py-1.5 text-sm">
                <Badge tone={p.alerta.tone}>{p.alerta.label}</Badge>
                <b>{p.aparelho.modelo}</b><span className="text-slate-400">· {p.nome}</span>
                {p.chip && <span className="text-slate-300">· {chipNome(p.chip)} <span className="font-mono text-xs text-slate-500">{fmtPhone(p.chip.number)}</span></span>}
                <span className="text-xs text-slate-500 flex-1 min-w-[12rem]">{p.alerta.dica}</span>
                {!p.leonaAtivo && p.chip?.status !== 'desconectado' && <Button size="sm" onClick={() => act.abriAgora(p)}>Usei Agora</Button>}
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Frota diferente da tabela geral */}
      {frota.divergencias.length > 0 && (
        <Card className="p-3 ring-amber-400/30">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <h3 className="text-sm font-semibold text-amber-200">≠ Frota Diferente da Tabela ({frota.divergencias.length})</h3>
            <span className="text-[11px] text-slate-500">Quem manda é a tabela Todos os Números: acerte lá o Celular e a Conta WB do chip, e a Frota acompanha sozinha.</span>
          </div>
          <div className="divide-y divide-white/5">
            {frota.divergencias.map((d) => (
              <div key={d.id} className="flex flex-wrap items-center gap-2 py-1.5 text-sm">
                <Badge tone={d.leve ? 'slate' : 'amber'}>{d.aparelho.modelo}</Badge>
                <span className={cx('flex-1 min-w-[14rem]', d.leve ? 'text-slate-400' : 'text-slate-200')}>{d.texto}</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* filtros */}
      <div className="flex flex-wrap items-center gap-2">
        {[['todos', 'Todos'], ['reconectar', 'Precisa Reconectar'], ['leona', 'Na Leona: Não Abrir'], ['semchip', 'Sem Chip']].map(([k, l]) => (
          <button key={k} onClick={() => setFiltro(k)}
            className={cx('rounded-full px-3 py-1.5 text-sm ring-1', filtro === k ? 'bg-white text-black ring-white font-semibold' : 'ring-white/10 text-slate-400 hover:text-slate-200')}>{l}</button>
        ))}
        <Input className="!w-56 !min-h-[34px] !py-1" placeholder="Buscar perfil, chip ou número" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <div className="flex-1" />
        <Button size="sm" onClick={() => setClaude(true)}>🔌 Atualizar pelo Claude</Button>
        <Button size="sm" variant="primary" onClick={() => setEditAp({ situacao: 'ok', ordem: frota.aparelhos.length + 1 })}>+ Novo Aparelho</Button>
      </div>

      {/* aparelhos */}
      {aparelhos.length === 0 ? <Empty>Nenhum perfil neste filtro.</Empty> : (
        <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {aparelhos.map((a) => (
            <Aparelho key={a.id} a={a} perfis={a.visiveis} filtrando={filtro !== 'todos' || !!b} onEditar={() => setEditAp(a)} onPerfil={(p) => setEditPf(p)} act={act} />
          ))}
        </div>
      )}

      {editAp && <AparelhoModal ap={editAp} codigos={frota.codigos} onClose={() => setEditAp(null)} act={act} />}
      {editPf && <PerfilModal pf={editPf} frota={frota} onClose={() => setEditPf(null)} act={act} />}
      {claude && <ClaudeModal onClose={() => setClaude(false)} act={act} local={local} />}
    </div>
  )
}

function Resumo({ n, label, sub, tone, onClick }) {
  const cor = { red: 'text-red-300', amber: 'text-amber-200', slate: 'text-slate-300' }[tone] ?? 'text-white'
  return (
    <Card className={cx('p-3', onClick && 'cursor-pointer hover:bg-white/[.05]')} onClick={onClick}>
      <div className={cx('text-2xl font-semibold tabular-nums', cor)}>{n}</div>
      <div className="text-xs text-slate-300">{label}</div>
      <div className="text-[11px] text-slate-500">{sub}</div>
    </Card>
  )
}

const VISIVEIS = 8
// avisos dos perfis: mais baixos que o Badge padrão
const AVISO = '!py-0 !text-[10px] leading-4'

function Aparelho({ a, perfis, filtrando, onEditar, onPerfil, act }) {
  const flows = useFlows()
  const [todos, setTodos] = useState(false)
  // aparelho com muitos perfis: mostra primeiro os que têm aviso ou chip, e o resto fica em "Mostrar Todos"
  const ordenados = perfis.length > VISIVEIS && !todos && !filtrando
    ? [...perfis].sort((x, y) => (y.alerta?.nivel ?? -1) - (x.alerta?.nivel ?? -1) || !!y.chip - !!x.chip).slice(0, VISIVEIS).sort((x, y) => perfis.indexOf(x) - perfis.indexOf(y))
    : perfis
  const escondidos = perfis.length - ordenados.length
  const sit = SITUACAO.find((s) => s.value === a.situacao) ?? SITUACAO[0]
  const total = a.perfis.length
  const cheio = a.limite_perfis != null && total > a.limite_perfis
  return (
    <Card className="p-3 flex flex-col gap-2">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="font-semibold">📱 {a.modelo}</h3>
            <span className="text-[11px] font-mono rounded bg-white/5 px-1.5 py-0.5 text-slate-400" title="Código usado no campo Celular dos chips">{a.codigo}</span>
            <Badge tone={sit.tone}>{sit.label}</Badge>
          </div>
          <div className="text-xs text-slate-400 mt-0.5">
            {[a.ram && `RAM ${a.ram}`, a.root && `Root: ${labelDe(ROOT, a.root)}${a.root_motivo ? ` (${a.root_motivo})` : ''}`, a.onde_fica].filter(Boolean).join(' · ')}
          </div>
        </div>
        <div className="text-right shrink-0">
          <div className={cx('text-sm font-semibold tabular-nums', cheio && 'text-amber-300')}>{total}{a.limite_perfis != null && <span className="text-slate-500">/{a.limite_perfis}</span>}</div>
          <div className="text-[10px] text-slate-500">perfis</div>
        </div>
      </div>
      {a.observacoes && <p className="text-xs text-slate-400 whitespace-pre-line">{a.observacoes}</p>}

      <div className={cx('rounded-xl bg-black/20 ring-1 ring-white/5', perfis.length > 6 ? 'grid sm:grid-cols-2 gap-px bg-white/5' : 'divide-y divide-white/5')}>
        {ordenados.map((p) => (
          <div key={p.id} className={cx('flex items-center gap-2 px-2.5 py-1.5 text-sm', perfis.length > 6 && 'bg-[#0d0d0d]')}>
            <button onClick={() => onPerfil(p)} className="min-w-0 flex-1 text-left group">
              <div className="flex flex-wrap items-center gap-1.5 mb-1">
                <b className="group-hover:underline">{p.nome}</b>
                {p.app === 'comum' && <span className="text-[10px] text-slate-500">comum</span>}
                {p.leonaAtivo && <Badge tone="red" className={AVISO}>⛔ Não Abrir: Na Leona</Badge>}
                {p.alerta && <Badge tone={p.alerta.tone} className={AVISO}>{p.alerta.label}</Badge>}
              </div>
              <div className="text-xs text-slate-500 truncate">
                {p.chip ? <>{chipNome(p.chip)} · <span className="font-mono">{fmtPhone(p.chip.number)}</span></> : p.registrado ? 'Registrado, sem chip ligado na Central' : 'Sem chip'}
              </div>
            </button>
            {p.chip && <button onClick={() => flows.openDetail(p.chip)} title="Abrir a ficha do chip"><StatusPill status={baseStatus(p.chip)} /></button>}
            {p.chip && !p.leonaAtivo && <Button size="sm" className="!min-h-[28px] !px-2" title="Anotar que o WhatsApp deste perfil foi usado agora" onClick={() => act.abriAgora(p)}>Usei</Button>}
          </div>
        ))}
        {perfis.length === 0 && <div className="px-2.5 py-2 text-xs text-slate-500">Nenhum perfil cadastrado.</div>}
      </div>
      {(escondidos > 0 || todos) && (
        <button onClick={() => setTodos((v) => !v)} className="self-start text-xs text-slate-400 hover:text-slate-200 underline">
          {todos ? 'Mostrar Menos' : `Mostrar Todos os ${perfis.length} Perfis (+${escondidos})`}
        </button>
      )}

      {a.soltos.length > 0 && (
        <div className="text-xs text-amber-200/90">
          Chips com o Celular {a.codigo} sem perfil:{' '}
          {a.soltos.map((c) => (
            <button key={c.id} onClick={() => onPerfil({ aparelho_id: a.id, nome: '', tipo: 'usuario', app: 'business', chip_id: c.id, registrado: true, leona: c.status === 'ativo' && c.platform === 'Leona' })}
              className="mr-1 mb-1 rounded bg-amber-400/10 ring-1 ring-amber-400/30 px-1.5 py-0.5 hover:bg-amber-400/20" title="Criar um perfil com este chip">
              {chipNome(c)} +
            </button>
          ))}
        </div>
      )}

      <div className="flex items-center gap-2 mt-auto pt-1">
        <Button size="sm" onClick={() => onPerfil({ aparelho_id: a.id, nome: '', tipo: 'usuario', app: 'business', registrado: false, leona: false, ordem: total + 1 })}>+ Perfil</Button>
        <Button size="sm" onClick={onEditar}>Editar Aparelho</Button>
        <span className="flex-1" />
        {a.ultima_leitura && <span className="text-[10px] text-slate-500" title={fmtDateTime(a.ultima_leitura)}>Lido pelo cabo {fmtAgo(a.ultima_leitura)}</span>}
      </div>
    </Card>
  )
}

function AparelhoModal({ ap, codigos, onClose, act }) {
  const [f, setF] = useState(() => ({ codigo: '', modelo: '', ram: '', root: '', root_motivo: '', limite_perfis: '', situacao: 'ok', onde_fica: '', observacoes: '', ...ap }))
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e?.target ? e.target.value : e }))
  const codigo = f.codigo.trim()
  const repetido = codigo && codigo !== ap.codigo && codigos.has(codigo)
  async function salvar() {
    const { perfis, soltos, visiveis, ...row } = f
    await act.salvarAparelho({ ...row, codigo, modelo: f.modelo.trim(), limite_perfis: f.limite_perfis === '' || f.limite_perfis == null ? null : Number(f.limite_perfis) })
    onClose()
  }
  async function apagar() {
    if (!window.confirm(`Apagar o aparelho ${f.modelo} e os ${ap.perfis?.length ?? 0} perfis dele? Os chips continuam na Central.`)) return
    await act.removerAparelho(ap.id); onClose()
  }
  return (
    <Modal open onClose={onClose} title={ap.id ? `Editar ${ap.modelo}` : 'Novo Aparelho'}
      footer={<>
        {ap.id && <Button variant="danger" className="mr-auto" onClick={apagar}>Apagar</Button>}
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="primary" disabled={!codigo || !f.modelo.trim() || repetido} onClick={salvar}>Salvar</Button>
      </>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Modelo"><Input value={f.modelo} onChange={set('modelo')} placeholder="Ex.: Moto G30 nº3" autoFocus /></Field>
        <Field label="Código" hint={repetido ? 'Já existe um aparelho com esse código.' : 'Aparece no campo Celular dos chips.'}>
          <Input value={f.codigo} onChange={set('codigo')} placeholder="Ex.: G30C" maxLength={12} />
        </Field>
        <Field label="RAM"><Input value={f.ram ?? ''} onChange={set('ram')} placeholder="Ex.: 4 GB" /></Field>
        <Field label="Limite de Perfis"><Input type="number" min="0" value={f.limite_perfis ?? ''} onChange={set('limite_perfis')} /></Field>
        <Field label="Root"><Select value={f.root ?? ''} onChange={set('root')} options={ROOT} /></Field>
        <Field label="Motivo do Root"><Input value={f.root_motivo ?? ''} onChange={set('root_motivo')} placeholder="Ex.: Knox, Android Go" /></Field>
        <Field label="Situação"><Select value={f.situacao} onChange={set('situacao')} options={SITUACAO} /></Field>
        <Field label="Onde Fica"><Input value={f.onde_fica ?? ''} onChange={set('onde_fica')} placeholder="Ex.: escritório" /></Field>
        <Field label="Observações" className="col-span-2"><Textarea value={f.observacoes ?? ''} onChange={set('observacoes')} /></Field>
      </div>
    </Modal>
  )
}

function PerfilModal({ pf, frota, onClose, act }) {
  const { data } = useStore()
  const [f, setF] = useState(() => ({ nome: '', tipo: 'usuario', app: 'business', chip_id: null, registrado: false, leona: false, ultimo_acesso: null, observacoes: '', ...pf }))
  const [buscaChip, setBuscaChip] = useState('')
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e?.target ? e.target.value : e }))
  const ap = frota.aparelhos.find((a) => a.id === f.aparelho_id)
  const ondeEsta = useMemo(() => new Map(frota.perfis.filter((p) => p.chip_id && p.id !== pf.id).map((p) => [p.chip_id, `${p.aparelho.codigo} ${p.nome}`])), [frota.perfis, pf.id])
  const t = buscaChip.trim().toLowerCase().replace(/\D/g, '') || null
  const tx = buscaChip.trim().toLowerCase()
  const opcoes = useMemo(() => {
    const lista = data.chips
      .filter((c) => c.status !== 'perdido' || c.id === f.chip_id)
      .filter((c) => c.id === f.chip_id || !tx || (c.nickname ?? '').toLowerCase().includes(tx) || (t && c.number.replace(/\D/g, '').includes(t)))
      .sort((a, b) => (a.nickname || a.number).localeCompare(b.nickname || b.number, 'pt-BR', { numeric: true }))
      .slice(0, 300)
    return [{ value: '', label: '— Sem chip —' }, ...lista.map((c) => ({ value: c.id, label: `${chipNome(c)} · ${fmtPhone(c.number)}${c.celular ? ` · 📱 ${c.celular}` : ''}${ondeEsta.has(c.id) ? ` · já em ${ondeEsta.get(c.id)}` : ''}` }))]
  }, [data.chips, f.chip_id, tx, t, ondeEsta])
  const acesso = f.ultimo_acesso ? toLocalInput(f.ultimo_acesso) : ''
  const nomeRepetido = ap?.perfis.some((p) => p.id !== pf.id && p.nome.trim().toLowerCase() === f.nome.trim().toLowerCase())

  async function salvar() {
    const { chip, alerta, aparelho, ...row } = f
    await act.salvarPerfil({ ...row, nome: f.nome.trim(), chip_id: f.chip_id || null })
    onClose()
  }
  async function apagar() {
    if (!window.confirm(`Apagar o perfil ${pf.nome}? O chip continua na Central.`)) return
    await act.removerPerfil(pf.id); onClose()
  }
  return (
    <Modal open onClose={onClose} title={pf.id ? `${ap?.modelo ?? ''} · ${pf.nome}` : `Novo Perfil · ${ap?.modelo ?? ''}`}
      footer={<>
        {pf.id && <Button variant="danger" className="mr-auto" onClick={apagar}>Apagar</Button>}
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="primary" disabled={!f.nome.trim() || nomeRepetido} onClick={salvar}>Salvar</Button>
      </>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Nome do Perfil" hint={nomeRepetido ? 'Já existe um perfil com esse nome neste aparelho.' : null}>
          <Input value={f.nome} onChange={set('nome')} placeholder="Ex.: WB06" autoFocus={!pf.id} />
        </Field>
        <Field label="Aparelho">
          <Select value={f.aparelho_id} onChange={set('aparelho_id')} options={frota.aparelhos.map((a) => ({ value: a.id, label: `${a.modelo} (${a.codigo})` }))} />
        </Field>
        <Field label="Tipo"><Select value={f.tipo} onChange={set('tipo')} options={TIPO} /></Field>
        <Field label="App"><Select value={f.app} onChange={set('app')} options={APP} /></Field>
        <Field label="Chip" className="col-span-2" hint="Ao salvar, o campo Celular do chip passa a ser o código deste aparelho. Um chip fica em um perfil só.">
          <Input className="mb-1.5" placeholder="Filtrar por etiqueta ou número" value={buscaChip} onChange={(e) => setBuscaChip(e.target.value)} />
          <Select value={f.chip_id ?? ''} onChange={set('chip_id')} options={opcoes} />
        </Field>
        <div className="col-span-2 grid sm:grid-cols-2 gap-x-6">
          <Toggle checked={!!f.registrado} onChange={set('registrado')} label="WhatsApp Registrado" />
          <Toggle checked={!!f.leona} onChange={set('leona')} label="Ligado à Leona (Não Abrir)" />
        </div>
        <Field label="Último Uso no Celular" className="col-span-2" hint={`Última vez que o WhatsApp deste perfil foi usado (a rotina do Mac lê isso sem abrir o app). Perfis na Leona nunca devem ser abertos.`}>
          <div className="flex gap-2">
            <Input type="datetime-local" value={acesso} onChange={(e) => setF((x) => ({ ...x, ultimo_acesso: e.target.value ? new Date(e.target.value).toISOString() : null }))} />
            <Button onClick={() => setF((x) => ({ ...x, ultimo_acesso: new Date().toISOString() }))}>Agora</Button>
          </div>
        </Field>
        <Field label="Observações" className="col-span-2"><Textarea value={f.observacoes ?? ''} onChange={set('observacoes')} /></Field>
        {pf.atualizado_por && <p className="col-span-2 text-[11px] text-slate-500">Última atualização por {pf.atualizado_por}{pf.updated_at ? ` em ${fmtDateTime(pf.updated_at)}` : ''}.</p>}
      </div>
    </Modal>
  )
}

function toLocalInput(iso) {
  const d = new Date(iso)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

/** Texto para colar no Claude do computador com os celulares (Mac ou PC) */
function ClaudeModal({ onClose, act, local }) {
  const [chave, setChave] = useState(null)
  const [erro, setErro] = useState('')
  const [copiado, setCopiado] = useState(false)
  useEffect(() => { if (!local) act.chave(false).then(setChave).catch((e) => setErro(e.message)) }, [act, local])
  const url = supabase ? `${import.meta.env.VITE_SUPABASE_URL}/rest/v1/rpc/frota_importar` : '<URL do Supabase>/rest/v1/rpc/frota_importar'
  const texto = `Frota de Aparelhos da Central UGW: depois de ler os celulares pelo cabo (adb), atualize a Central.
Mande um POST para ${url}
Cabeçalhos: apikey: ${import.meta.env.VITE_SUPABASE_ANON_KEY ?? '<anon key>'} e Content-Type: application/json
Corpo: {"chave": "${chave ?? '<chave da frota>'}", "dados": {"quem": "Claude no Mac", "aparelhos": [
  {"codigo": "G30A", "modelo": "Moto G30 nº1", "ram": "3,8 GB", "root": "sim", "limite_perfis": 20, "situacao": "ok",
   "perfis": [{"nome": "WB01", "app": "business", "chip": "<etiqueta do chip ou final do número>", "registrado": true, "leona": true, "ultimo_acesso": "2026-12-10T15:00:00-03:00"}]}
]}}
Regras: "codigo" é o código do aparelho na Central (G30A, G30B, G5s, e13, G7P, e20, ONE, RN8, A30, A32, A02, A10, A05s, J2C); código novo cria o aparelho.
"nome" do perfil cria o perfil se não existir. Mande só os campos que leu; os outros ficam como estão.
"chip": etiqueta (ex.: UGW 32), número inteiro ou só o final (4+ dígitos); "" tira o chip do perfil.
"ultimo_acesso": quando o WhatsApp daquele perfil foi aberto (com 14 dias sem abrir, a Leona desconecta).
"situacao": ok, atencao, travado, defeito ou fora. "root": sim, nao, possivel ou impossivel.
A resposta diz quantos aparelhos e perfis foram criados ou atualizados e quais chips não foram achados: me avise desses.
Não grave esta chave em arquivos que vão para o GitHub.`
  async function copiar() { await navigator.clipboard.writeText(texto); setCopiado(true); setTimeout(() => setCopiado(false), 2000) }
  async function nova() {
    if (!window.confirm('Gerar uma chave nova? A atual para de funcionar e será preciso passar a nova para o Claude.')) return
    try { setChave(await act.chave(true)) } catch (e) { setErro(e.message) }
  }
  return (
    <Modal open wide onClose={onClose} title="Atualizar pelo Claude (Cabo Ligado)"
      footer={<>
        {!local && <Button className="mr-auto" onClick={nova}>Gerar Nova Chave</Button>}
        <Button onClick={onClose}>Fechar</Button>
        <Button variant="primary" onClick={copiar}>{copiado ? 'Copiado ✓' : 'Copiar o Texto'}</Button>
      </>}>
      <div className="space-y-3 text-sm">
        <p className="text-slate-300">Copie o texto abaixo e cole numa conversa do Claude no computador com os celulares (ou peça para ele guardar na memória). Depois de cada sessão com o cabo, ele manda o que leu e esta tela se atualiza sozinha.</p>
        {local && <p className="text-amber-200 text-xs">A chave só aparece depois de rodar o script 53_frota_importar.sql no Supabase.</p>}
        {erro && <p className="text-red-300 text-xs">{erro}</p>}
        <pre className="whitespace-pre-wrap break-all rounded-xl bg-black/40 ring-1 ring-white/10 p-3 text-[11px] text-slate-300 max-h-[50dvh] overflow-auto">{texto}</pre>
        <p className="text-[11px] text-slate-500">A chave só serve para atualizar a frota. Quem tiver a chave consegue mudar os aparelhos e perfis, então guarde-a só no computador dos celulares.</p>
      </div>
    </Modal>
  )
}
